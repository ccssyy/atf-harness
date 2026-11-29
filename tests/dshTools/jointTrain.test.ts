/**
 * 训练准备的装配（「按段推进」atf_pipeline_stage 的 training_prep 段）测试锚。
 *
 * 2026-11-29 起「联合训练」工具退役：装配由训练准备承担——不带 doc_type 的 training_prep＝装配，
 * 带了 doc_type＝只给这一类做准备。原联合训练工具上的能力各归其位，本文件照新形态测：
 * - 参数面：oversample（按单据类型的倍率）与 seed（随机种子）两个可选参数在位；
 * - 形态校验与装配前检查（跑内核之前就拒，不留下半截产物）：倍率值或键集非法、种子非法、
 *   槽位缺失、某类数据为空、已登记单据与已备槽位不一致、登记清单形态非法；
 * - 装配之后：倍率落到内核的合并数据上（行级账驱动、行内容逐字不动、行序确定），倍率账
 *   harness-oversample.json 落盘（没给倍率＝全 1、不碰合并件；账每次装配都写）；随机种子记账；
 * - 传了倍率而本次没有装配 → 不生效，回执写明原因与怎么让它生效；
 * - 纯函数 applyOversample 三态锚、槽位枚举单源；
 * - 状态面（atf-ui jointTrainState）三条不动。
 * 段命令替身＝tests/fixtures/mock_pipeline_assemble.mjs（argv 回显＋按内核装配的落点形态产件）。
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyOversample, buildPipelineTool, OVERSAMPLE_NOTE_FILENAME } from "../../packages/extensions/atf-tools/src/pipelineFace.js";
import { seedAssemblableRun, withAssemblableRun } from "../fixtures/trainingLaunchStub.js";
import { buildJointTrainMessage, jointSpecIssues, normalizeJointFieldSpec } from "../../packages/extensions/atf-ui/src/jointTrainState.js";
import { listDocSlots } from "../../packages/extensions/atf-ui/src/docSlots.js";

const tempRoots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "prep-assemble-"));
  tempRoots.push(root);
  return root;
};
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const fakeExec = { callId: "t", agent: { session: { id: "sess-prep-assemble" } } };
type Tool = { name: string; parameters: Record<string, unknown>; execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>> };

const MOCK_ASSEMBLE = join(import.meta.dirname, "..", "fixtures", "mock_pipeline_assemble.mjs");
const MOCK_ARGV_ECHO = join(import.meta.dirname, "..", "fixtures", "mock_pipeline_params.mjs");

/** 一个工作区：其下 runs/<runId> 里每类一个已登记的单据槽位（rows＝每类行数）；返回工作区根。 */
const workspaceWith = (runId: string, rows: Readonly<Record<string, number>> = { pl: 1 }): string =>
  withAssemblableRun(tempRoot(), runId, rows, "v3");

/** 跑一次训练准备（缺省带基模型路径；装配不产合并件、只回显参数的替身可用 command 换）。 */
const trainingPrep = async (ws: string, runId: string, args: Record<string, unknown> = {}, command: string = `node ${MOCK_ASSEMBLE}`): Promise<Record<string, unknown>> => {
  const tool = buildPipelineTool({ get: () => undefined }, command, 30_000) as unknown as Tool;
  const modelDir = join(ws, "models", "fake-model");
  mkdirSync(modelDir, { recursive: true });
  return await tool.execute({ stage: "training_prep", run_id: runId, workspace_path: ws, base_model_path: modelDir, ...args }, fakeExec);
};
const notePathOf = (ws: string, runId: string): string => join(ws, "runs", runId, "data", "variants", OVERSAMPLE_NOTE_FILENAME);
const mergedRowsOf = (ws: string, runId: string): string[] =>
  readFileSync(join(ws, "runs", runId, "data", "variants", "train.jsonl"), "utf8").trim().split("\n").map((line) => (JSON.parse(line) as { row: string }).row);

describe("训练准备的装配——参数面", () => {
  it("oversample 与 seed 两个可选参数在位（说明写清只在训练准备段且本次实际装配时生效）", () => {
    const tool = buildPipelineTool({ get: () => undefined }, `node ${MOCK_ARGV_ECHO}`, 30_000) as unknown as Tool;
    const props = (tool.parameters as { properties?: Record<string, unknown> }).properties ?? tool.parameters;
    expect((props["oversample"] as { type?: string }).type).toBe("object");
    expect((props["seed"] as { type?: string }).type).toBe("integer");
    for (const key of ["oversample", "seed"]) {
      const description = String((props[key] as { description?: string }).description);
      expect(description, key).toContain("training_prep");
      expect(description, key).toContain("本次实际装配时生效");
    }
  });
});

describe("训练准备的装配——形态校验与装配前检查（跑内核之前就拒）", () => {
  it("零槽位：任务里还没有单据数据 → 拒并指路（先每类各带类型跑一次，再不带类型跑装配）", async () => {
    const ws = tempRoot();
    mkdirSync(join(ws, "runs"), { recursive: true });
    const result = await trainingPrep(ws, "bare-run");
    expect(result["ok"]).toBe(false);
    expect(result["error"]).toBe("assemble_slots_missing");
    expect(String(result["note"])).toContain("单据槽位");
    expect(String(result["note"])).toContain("不带 doc_type");
    expect(String(result["note"])).not.toMatch(/prep\/|data\//); // 业务语言，不漏内部路径
    expect(result["summary"]).toBeUndefined(); // 没跑内核
  });

  it("某类槽位的训练数据是空的（0 行）→ 拒并点名是哪一类", async () => {
    const ws = workspaceWith("empty-slot", { pl: 2, swb: 0 });
    const result = await trainingPrep(ws, "empty-slot");
    expect(result["error"]).toBe("assemble_slot_empty");
    expect(result["empty"]).toEqual(["swb"]);
    expect(String(result["note"])).toContain("swb");
    expect(result["summary"]).toBeUndefined();
  });

  it("倍率值非法（<1、非整数）→ 拒并回显是哪一类什么值；不是对象由宿主参数校验拒", async () => {
    const ws = workspaceWith("bad-ratio", { pl: 1 });
    const zero = await trainingPrep(ws, "bad-ratio", { oversample: { pl: 0 } });
    expect(zero["error"]).toBe("oversample_invalid");
    expect(zero["doc_type"]).toBe("pl");
    expect(zero["value"]).toBe(0);
    expect(String(zero["note"])).toContain("倍率须为 ≥1 的整数");
    const fraction = await trainingPrep(ws, "bad-ratio", { oversample: { pl: 1.5 } });
    expect(fraction["error"]).toBe("oversample_invalid");
    // 不是对象：宿主的参数校验在工具执行之前就拒（进不到工具回执）
    await expect(trainingPrep(ws, "bad-ratio", { oversample: "pl:2" })).rejects.toThrow(/must be an object/);
  });

  it("种子非法（负数）→ 拒并回显原值；非整数由宿主参数校验拒", async () => {
    const ws = workspaceWith("bad-seed", { pl: 1 });
    const negative = await trainingPrep(ws, "bad-seed", { seed: -1 });
    expect(negative["error"]).toBe("seed_invalid");
    expect(negative["seed"]).toBe(-1); // 原值回显
    await expect(trainingPrep(ws, "bad-seed", { seed: 1.5 })).rejects.toThrow(/must be an integer/);
  });

  it("倍率键集与槽位类型不一致 → 拒，回执指明缺哪些键、多哪些键", async () => {
    const ws = workspaceWith("keyset", { pl: 1, swb: 2 });
    const missing = await trainingPrep(ws, "keyset", { oversample: { pl: 1 } });
    expect(missing["error"]).toBe("oversample_keyset_mismatch");
    expect(missing["missing_keys"]).toEqual(["swb"]);
    expect(missing["extra_keys"]).toEqual([]);
    const extra = await trainingPrep(ws, "keyset", { oversample: { pl: 1, swb: 1, ci: 2 } });
    expect(extra["error"]).toBe("oversample_keyset_mismatch");
    expect(extra["missing_keys"]).toEqual([]);
    expect(extra["extra_keys"]).toEqual(["ci"]);
    expect(existsSync(notePathOf(ws, "keyset"))).toBe(false);
  });

  it("已登记两类只备了一类的数据 → 拒，回执指明缺哪一类的槽位（不会静默只装配其余类）", async () => {
    const ws = tempRoot();
    const runDir = seedAssemblableRun(join(ws, "runs", "partial-prep"), { do: 2 }, "v3");
    // 再登记一类 swb（登记清单是多类的，数据只备了 do）
    writeFileSync(join(runDir, "run.json"), `${JSON.stringify({
      run_id: "partial-prep", layout_version: "RunLayout/v3",
      docs: [{ doc_type: "do" }, { doc_type: "swb" }],
    })}\n`);
    const result = await trainingPrep(ws, "partial-prep");
    expect(result["error"]).toBe("assemble_docs_slots_mismatch");
    expect(result["missing_slots"]).toEqual(["swb"]);
    expect(result["registered"]).toEqual(["do", "swb"]);
    expect(result["prepared_slots"]).toEqual(["do"]);
    expect(String(result["note"])).toContain("不会静默只装配其余类");
    expect(String(result["note"])).toContain("先对缺的类逐类跑数据准备段");
  });

  it("槽位里有没登记的类型 → 拒，回执指明哪一类没登记", async () => {
    const ws = tempRoot();
    const runDir = seedAssemblableRun(join(ws, "runs", "unreg-slot"), { do: 1, swb: 1 }, "v3");
    writeFileSync(join(runDir, "run.json"), `${JSON.stringify({
      run_id: "unreg-slot", layout_version: "RunLayout/v3", docs: [{ doc_type: "do" }],
    })}\n`);
    const result = await trainingPrep(ws, "unreg-slot");
    expect(result["error"]).toBe("assemble_docs_slots_mismatch");
    expect(result["unregistered_slots"]).toEqual(["swb"]);
    expect(String(result["note"])).toContain("来历与登记记录不一致");
  });

  it("登记清单（run.json 的 docs）形态非法 → 拒（清单不可信即不装配）", async () => {
    const ws = tempRoot();
    const runDir = seedAssemblableRun(join(ws, "runs", "broken-docs"), { do: 1 }, "v3");
    writeFileSync(join(runDir, "run.json"), `${JSON.stringify({ run_id: "broken-docs", layout_version: "RunLayout/v3", docs: "not-a-list" })}\n`);
    const result = await trainingPrep(ws, "broken-docs");
    expect(result["error"]).toBe("assemble_docs_registry_invalid");
    expect(String(result["note"])).toContain("形态非法");
  });

  it("没有登记清单的存量任务（v2 布局，按登记摘要探测）：槽位与摘要对得上就放行，倍率账落在合并件旁边", async () => {
    const ws = tempRoot();
    const runDir = join(ws, "runs", "legacy-run");
    for (const doc of ["pl", "swb"]) {
      mkdirSync(join(runDir, "prep", "variants", doc), { recursive: true });
      writeFileSync(join(runDir, "prep", "variants", doc, "train.jsonl"), `{"row":"${doc}-0"}\n`);
      writeFileSync(join(runDir, `stage-register.${doc}.summary.json`), "{}\n");
    }
    const result = await trainingPrep(ws, "legacy-run");
    expect(result["ok"]).toBe(true);
    expect(result["assemble_effective"]).toBe(true);
    expect(existsSync(join(runDir, "prep", "variants", OVERSAMPLE_NOTE_FILENAME))).toBe(true);
  });

  it("带了单据类型的那一次不做装配前检查（它不装配——槽位有没有交给内核裁决）", async () => {
    const ws = tempRoot();
    mkdirSync(join(ws, "runs"), { recursive: true });
    const result = await trainingPrep(ws, "typed-run", { doc_type: "pl" }, `node ${MOCK_ARGV_ECHO}`);
    expect(result["ok"]).toBe(true);
    expect(result["assemble_effective"]).toBe(false);
  });
});

describe("训练准备的装配——装配之后：倍率、倍率账与随机种子", () => {
  it("一类单据、没给倍率：装配下传 --assemble（不带 --doc-type）；倍率全 1 不碰合并件；倍率账落盘", async () => {
    const ws = workspaceWith("n1-run", { pl: 3 });
    const result = await trainingPrep(ws, "n1-run");
    expect(result["ok"]).toBe(true);
    const argv = (result["summary"] as { argv: string[] }).argv;
    expect(argv).toContain("--assemble");
    expect(argv).not.toContain("--doc-type");
    expect(argv).not.toContain("--base-model-family"); // 缺省家族不透传
    expect(result["assemble_effective"]).toBe(true);
    expect(result["oversample_applied"]).toBe(false);
    expect(result["oversample"]).toEqual({ pl: 1 });
    expect(result["seed"]).toBe(0);
    expect(result["oversample_note"]).toBe(notePathOf(ws, "n1-run"));
    const mergedText = readFileSync(join(ws, "runs", "n1-run", "data", "variants", "train.jsonl"), "utf8");
    expect(mergedRowsOf(ws, "n1-run")).toEqual(["pl-0", "pl-1", "pl-2"]);
    const note = JSON.parse(readFileSync(notePathOf(ws, "n1-run"), "utf8")) as Record<string, unknown>;
    expect(note["schema_version"]).toBe("JointOversampleNote/v1"); // 倍率账格式不变（启动确认卡读它）
    expect(note["seed"]).toBe(0);
    expect(note["ratios"]).toEqual({ pl: 1 });
    expect(note["classes"]).toEqual([{ doc_type: "pl", source_rows: 3, ratio: 1, final_rows: 3 }]);
    expect(note["merged"]).toMatchObject({ row_count: 3, passthrough: true, sha256: createHash("sha256").update(mergedText).digest("hex") });
  });

  it("多类单据、带一个不为 1 的倍率与种子：合并数据按类重复行（行内容逐字不动、行序确定），倍率账记下倍率与种子", async () => {
    const ws = workspaceWith("n2-run", { pl: 3, swb: 2 });
    const result = await trainingPrep(ws, "n2-run", { oversample: { pl: 1, swb: 2 }, seed: 42, base_model_family: "internvl" });
    expect(result["ok"]).toBe(true);
    expect(result["oversample_applied"]).toBe(true);
    expect(result["oversample"]).toEqual({ pl: 1, swb: 2 });
    expect(result["seed"]).toBe(42);
    expect(result["merged_rows"]).toBe(7); // 3×1＋2×2
    expect(mergedRowsOf(ws, "n2-run")).toEqual(["pl-0", "pl-1", "pl-2", "swb-0", "swb-0", "swb-1", "swb-1"]);
    const note = JSON.parse(readFileSync(notePathOf(ws, "n2-run"), "utf8")) as Record<string, unknown>;
    expect(note["seed"]).toBe(42);
    expect(note["ratios"]).toEqual({ pl: 1, swb: 2 });
    expect(note["classes"]).toEqual([
      { doc_type: "pl", source_rows: 3, ratio: 1, final_rows: 3 },
      { doc_type: "swb", source_rows: 2, ratio: 2, final_rows: 4 },
    ]);
    expect(note["merged"]).toMatchObject({ row_count: 7, passthrough: false });
    // 非缺省基模型家族随段命令下传
    const argv = (result["summary"] as { argv: string[] }).argv;
    expect(argv[argv.indexOf("--base-model-family") + 1]).toBe("internvl");
    // 倍率与种子是 harness 侧的账，不教给内核
    expect(argv.some((token) => token.includes("oversample") || token === "--seed")).toBe(false);
  });

  it("倍率全 1 但显式给了：不碰内核合并件（逐字节不变），账面记直通", async () => {
    const ws = workspaceWith("all-one", { pl: 2 });
    const result = await trainingPrep(ws, "all-one", { oversample: { pl: 1 }, seed: 7 });
    expect(result["oversample_applied"]).toBe(false);
    const mergedText = readFileSync(join(ws, "runs", "all-one", "data", "variants", "train.jsonl"), "utf8");
    const manifest = JSON.parse(readFileSync(join(ws, "runs", "all-one", "data", "variants", "merge_manifest.json"), "utf8")) as { merged: { sha256: string } };
    expect(createHash("sha256").update(mergedText).digest("hex")).toBe(manifest.merged.sha256); // 与内核装配产出的一致
    expect(JSON.parse(readFileSync(notePathOf(ws, "all-one"), "utf8"))).toMatchObject({ seed: 7, merged: { passthrough: true } });
  });

  it("传了倍率但本次没有装配（带了单据类型走单类模式）→ 倍率不生效，回执写明原因与怎么让它生效", async () => {
    const ws = workspaceWith("typed", { pl: 2, swb: 2 });
    const result = await trainingPrep(ws, "typed", { doc_type: "swb", oversample: { pl: 1, swb: 2 }, seed: 42 });
    expect(result["ok"]).toBe(true);
    expect(result["assemble_effective"]).toBe(false);
    expect(result["oversample_applied"]).toBe(false);
    expect(result["oversample"]).toBeUndefined();
    expect(result["seed"]).toBeUndefined();
    expect(String(result["oversample_skipped_reason"])).toContain("本次没有装配");
    expect(String(result["oversample_skipped_reason"])).toContain("不带 doc_type 跑一次训练准备");
    expect(existsSync(notePathOf(ws, "typed"))).toBe(false); // 没装配就没有倍率账
  });

  it("没装配也没传倍率：回执只有「未生效」一个事实，不写原因", async () => {
    const ws = workspaceWith("typed-plain", { pl: 2 });
    const result = await trainingPrep(ws, "typed-plain", { doc_type: "pl" });
    expect(result["oversample_applied"]).toBe(false);
    expect(result["oversample_skipped_reason"]).toBeUndefined();
  });

  it("装配失败（内核拒绝）→ 不应用倍率、不写倍率账，回执写明", async () => {
    const ws = workspaceWith("fail-run", { pl: 2 });
    const failMock = join(ws, "fail_pipeline.mjs");
    writeFileSync(failMock, "process.exit(2);\n");
    const result = await trainingPrep(ws, "fail-run", { oversample: { pl: 2 }, seed: 42 }, `node ${failMock}`);
    expect(result["ok"]).toBe(false);
    expect(result["exit_code"]).toBe(2);
    expect(result["oversample_applied"]).toBe(false);
    expect(String(result["oversample_skipped_reason"])).toContain("装配未完成");
    expect(existsSync(notePathOf(ws, "fail-run"))).toBe(false);
  });

  it("纯函数 applyOversample 三态锚：行数不一致拒／坏行拒／×2 复制行序确定＋全 1 直通逐字节不变", () => {
    const rows = [
      { row_index: 0, doc_type: "pl" },
      { row_index: 1, doc_type: "swb" },
    ];
    expect(applyOversample('{"a":1}\n', rows, { pl: 1 }).ok).toBe(false); // 账 2 行 vs 文件 1 行
    expect(applyOversample('{"a":1}\n{"b":2}\n', [{ row_index: 0 }, { row_index: 1, doc_type: "swb" }], { swb: 2 }).ok).toBe(false); // 坏行（缺 doc_type）
    const text = '{"a":1}\n{"b":2}\n';
    const pass = applyOversample(text, rows, { pl: 1, swb: 1 });
    expect(pass).toMatchObject({ ok: true, changed: false, text, final_rows: 2 }); // 全 1 直通
    const doubled = applyOversample(text, rows, { pl: 1, swb: 2 });
    expect(doubled.ok).toBe(true);
    expect(doubled.text).toBe('{"a":1}\n{"b":2}\n{"b":2}\n');
    expect(doubled.final_rows).toBe(3);
  });

  it("槽位枚举单源：装配前检查与 listDocSlots 同一读侧（E8 H2 红线——禁第二套实现）", () => {
    const ws = tempRoot();
    const runDir = seedAssemblableRun(join(ws, "runs", "mono"), { aa: 1, zz: 1 }, "v3");
    mkdirSync(join(runDir, "data", "variants", "notype"), { recursive: true }); // 无 train.jsonl 不构成类
    expect(listDocSlots(runDir).map((s) => s.doc_type)).toEqual(["aa", "zz"]);
  });
});

describe("E8——状态面单 run（jointTrainState 收敛：{run_id, classes 来自槽位, oversample, seed, base_model_family}）", () => {
  it("buildJointTrainMessage：文案＝「本次训练（N 类）」——run 单值；不出现 target run／落点与 prep/joint；字段规格槽位登记句在位", () => {
    const message = buildJointTrainMessage({
      run_id: "run-x",
      classes: [
        { doc_type: "pl", rows: 3410, field_count: 12 },
        { doc_type: "swb", rows: 1205 },
      ],
      oversample: { pl: 1, swb: 2 },
      seed: 42,
      base_model_family: "qwen3_vl",
      estimated_rows: 5820,
    });
    expect(message).toContain("本次训练（2 类：pl、swb → run run-x）：");
    expect(message).toContain("run_id：run-x");
    expect(message).toContain('oversample：{"pl":1,"swb":2}');
    expect(message).toContain("seed：42");
    expect(message).toContain("base_model_family：qwen3_vl");
    expect(message).toContain("pl 3,410 行 · 12 字段");
    expect(message).toContain("swb 1,205 行");
    expect(message).toContain("已按类登记在 experiment-setup（field-config.json）");
    expect(message).toContain("预计 5,820 行");
    // 禁词（E8：不出现 target run／落点实验概念与 prep/joint 落点指引；无 datasets 语义
    // ——atf_joint_train 工具名本身含 joint，禁的是路径指引非工具名）
    expect(message).not.toContain("target");
    expect(message).not.toContain("落点");
    expect(message).not.toContain("prep");
    expect(message).not.toContain("datasets：");
  });

  it("倍率/seed/基座族缺省形态：oversample 省略行在位；seed/base_model_family/预计行缺省不打行（不造数）", () => {
    const message = buildJointTrainMessage({ run_id: "run-y", classes: [{ doc_type: "only" }] });
    expect(message).toContain("本次训练（1 类：only → run run-y）：");
    expect(message).toContain("oversample：省略（全部类型 1 倍）");
    expect(message).not.toContain("seed：");
    expect(message).not.toContain("base_model_family：");
    expect(message).not.toContain("预计");
    expect(message).toContain("类型与数据：only");
    expect(message).not.toContain("行 · ");
  });

  it("共享判定单源：jointSpecIssues（UI 同锚——E8 类草稿无 run_id）与 normalizeJointFieldSpec 形态（locators 归一/group 闭集/选中过滤）", () => {
    expect(jointSpecIssues([{ doc_type: "pl", document_zh: "单据甲", fields: [{ field_id: "f", zh: "中", group: "goods", definition: "d", selected: true }] }])).toEqual([]);
    const issues = jointSpecIssues([
      { doc_type: "pl", document_zh: "", fields: [] },
      { doc_type: "pl", document_zh: "单据甲", fields: [{ field_id: "", zh: "x", group: "goods", definition: "" }] },
    ]);
    expect(issues.map((i) => i.code)).toEqual(["joint_document_zh_missing", "joint_field_missing", "joint_doc_type_duplicate"]);
    const spec = normalizeJointFieldSpec("pl", "单据甲", [
      { field_id: "a", zh: "甲", group: "non_goods", definition: "d1", locator_keywords: ["K1"] },
      { field_id: "b", zh: "乙", definition: "d2", selected: false },
      { field_id: "c", zh: "丙", definition: "d3" },
    ]);
    expect(spec).toEqual({
      schema_version: "FieldSpec/v1", doc_type: "pl", document_zh: "单据甲",
      fields: [
        { field_id: "a", zh: "甲", group: "non_goods", definition: "d1", locators: ["K1"] },
        { field_id: "c", zh: "丙", group: "goods", definition: "d3", locators: [] },
      ],
    });
  });
});

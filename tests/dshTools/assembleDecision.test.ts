/**
 * D3 测试锚——training_prep 的启动件可发现性 + 装配判定。
 *
 * 现场依据（2026-10-28 dev）：八段链跑完 training_prep 后 launch/、training/、
 * config/iteration-config 三个目录都是空的——内核 manual 档只产数据面，启动件归 assemble；
 * 而 assemble 缺省不传、回执不提，agent 只能 ls 才发现，又没有参数可补。
 *
 * 装配判定（L-修8，2026-11-29）：训练只有一种——每类各准备一次（带 doc_type）→ 最后不带
 * doc_type 跑一次完成装配并生成启动件。带了单据类型就不自动装配：此前「任务里已有多类
 * 数据时自动装配」会让带类型的那一次同时下传 --doc-type 与 --assemble，内核见到两者
 * 同在即报互斥。
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { withAssemblableRun } from "../fixtures/trainingLaunchStub.js";
import { assembleDecisionOf, buildPipelineTool, launchArtifactsOf, slotDocCountOf } from "../../packages/extensions/atf-tools/src/pipelineFace.js";

const tempRoots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "assemble-decision-"));
  tempRoots.push(root);
  return root;
};
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("D3 assembleDecisionOf（装配判定）", () => {
  it("显式 true 恒装配（用户说了算）", () => {
    expect(assembleDecisionOf(true, false)).toEqual({ assemble: true, source: "explicit_on" });
    expect(assembleDecisionOf(true, true)).toEqual({ assemble: true, source: "explicit_on" });
  });

  it("L-修8 带了 doc_type → 不自动装配（带类型＝给这一类做准备，与任务里已有几类数据无关）", () => {
    expect(assembleDecisionOf(undefined, true)).toEqual({ assemble: false, source: "doc_type_given" });
  });

  it("没给 doc_type → 自动装配（没有单类入口，不装配就产不出启动件）", () => {
    expect(assembleDecisionOf(undefined)).toEqual({ assemble: true, source: "no_doc_type" });
    expect(assembleDecisionOf(undefined, false)).toEqual({ assemble: true, source: "no_doc_type" });
  });

  it("显式 false 压过自动推断（用户说不要，工具不得替他改主意）", () => {
    expect(assembleDecisionOf(false, false)).toEqual({ assemble: false, source: "explicit_off" });
    expect(assembleDecisionOf(false, true)).toEqual({ assemble: false, source: "explicit_off" });
  });
});

// ── L-修8：判定落到下传参数上（替身段命令记录收到的参数，argv 回显在 summary.argv）──

/** 记录收到的参数的替身段命令（tests/fixtures/mock_pipeline_params.mjs——恒 exit 0）。 */
const MOCK_PIPELINE_PARAMS = join(import.meta.dirname, "..", "fixtures", "mock_pipeline_params.mjs");

/** 走一次训练准备段，取替身段命令收到的参数与回执。 */
const trainingPrep = async (
  root: string,
  runId: string,
  args: Record<string, unknown>,
  opts: { withoutBaseModel?: boolean } = {},
): Promise<{ argv: string[]; receipt: Record<string, unknown> }> => {
  const ctx = { get: () => undefined };
  const tool = buildPipelineTool(ctx, `node ${MOCK_PIPELINE_PARAMS}`, 30_000) as unknown as {
    execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>>;
  };
  const receipt = await tool.execute(
    { stage: "training_prep", run_id: runId, workspace_path: root, ...(opts.withoutBaseModel ? {} : { base_model_path: join(root, "models", "fake") }), ...args },
    { callId: "assemble-decision" },
  );
  return { argv: (receipt["summary"] as { argv?: string[] } | undefined)?.argv ?? [], receipt };
};

describe("L-修8 带了单据类型就不自动装配（带类型＝给这一类做准备；不带类型＝装配）", () => {
  it("带 doc_type 重跑训练准备、任务里已有两类数据 → 只给这一类做准备：--doc-type 在、--assemble 不在", async () => {
    const root = tempRoot();
    withAssemblableRun(root, "two-docs", { pl: 1, swb: 1 });
    const { argv, receipt } = await trainingPrep(root, "two-docs", { doc_type: "swb" });
    expect(argv, `实际下传：${JSON.stringify(argv)}`).toContain("--doc-type");
    expect(argv, `实际下传：${JSON.stringify(argv)}`).not.toContain("--assemble");
    expect(receipt["assemble_effective"]).toBe(false);
    expect(receipt["assemble_auto"]).toBe("doc_type_given");
    // 启动件没生成（替身不产件）→ 指路「不带单据类型再跑一次」，不再指向任何别的工具
    expect(String(receipt["launch_next"])).toContain("不带单据类型");
  });

  it("不带 doc_type → 装配：--assemble 在、--doc-type 不在", async () => {
    const root = tempRoot();
    withAssemblableRun(root, "two-docs", { pl: 1, swb: 1 });
    const { argv, receipt } = await trainingPrep(root, "two-docs", {});
    expect(argv, `实际下传：${JSON.stringify(argv)}`).toContain("--assemble");
    expect(argv).not.toContain("--doc-type");
    expect(receipt["assemble_effective"]).toBe(true);
    expect(receipt["assemble_auto"]).toBe("no_doc_type");
  });

  it("显式 assemble=true 与 doc_type 同在 → 只下传 --assemble（单据类型被忽略，E8·H1 互斥），回执如实标注已忽略", async () => {
    const root = tempRoot();
    withAssemblableRun(root, "two-docs", { pl: 1, swb: 1 });
    const { argv, receipt } = await trainingPrep(root, "two-docs", { assemble: true, doc_type: "swb" });
    expect(argv, `实际下传：${JSON.stringify(argv)}`).toContain("--assemble");
    expect(argv, `实际下传：${JSON.stringify(argv)}`).not.toContain("--doc-type"); // 装配按槽位枚举，不按单类执行
    expect(receipt["assemble_auto"]).toBe("explicit_on");
    expect(receipt["assemble_effective"]).toBe(true);
    expect(receipt["doc_type_ignored"]).toBe("本次显式装配，已忽略单据类型 swb"); // 不静默丢参数
    // 没给单据类型的装配：回执不出这条标注
    const plain = await trainingPrep(root, "two-docs", { assemble: true });
    expect(plain.receipt["assemble_effective"]).toBe(true);
    expect(plain.receipt["doc_type_ignored"]).toBeUndefined();
    const auto = await trainingPrep(root, "two-docs", {});
    expect(auto.receipt["assemble_effective"]).toBe(true);
    expect(auto.receipt["doc_type_ignored"]).toBeUndefined();
  });
});

describe("基模型必填的豁免按本次是否装配（显式 assemble=true，或不带单据类型的自动装配）", () => {
  it("不带单据类型、不带 base_model_path → 照常装配，argv 不含 --base-model（基模型由内核盘上再水合）", async () => {
    const root = tempRoot();
    withAssemblableRun(root, "assemble-no-base", { pl: 1 });
    const { argv, receipt } = await trainingPrep(root, "assemble-no-base", {}, { withoutBaseModel: true });
    expect(receipt["error"], JSON.stringify(receipt)).toBeUndefined();
    expect(argv).toContain("--assemble");
    expect(argv).not.toContain("--base-model");
    expect(argv).not.toContain("--doc-type");
  });

  it("带了单据类型（只给这一类做准备）、不带 base_model_path → 仍必填：base_model_path_missing", async () => {
    const root = tempRoot();
    withAssemblableRun(root, "typed-no-base", { pl: 1 });
    const { receipt } = await trainingPrep(root, "typed-no-base", { doc_type: "pl" }, { withoutBaseModel: true });
    expect(receipt["error"]).toBe("base_model_path_missing");
  });
});

describe("D3 slotDocCountOf（槽位探测两布局都认）", () => {
  it("data/prep/variants/<doc> 与 data/variants/<doc> 都计入，取较大者", () => {
    const runDir = tempRoot();
    mkdirSync(join(runDir, "data", "prep", "variants", "awb"), { recursive: true });
    writeFileSync(join(runDir, "data", "prep", "variants", "awb", "train.jsonl"), "{}\n", "utf8");
    mkdirSync(join(runDir, "data", "variants", "swb"), { recursive: true });
    writeFileSync(join(runDir, "data", "variants", "swb", "train.jsonl"), "{}\n", "utf8");
    mkdirSync(join(runDir, "data", "variants", "pl"), { recursive: true });
    writeFileSync(join(runDir, "data", "variants", "pl", "train.jsonl"), "{}\n", "utf8");
    expect(slotDocCountOf(runDir)).toBe(2);
  });

  it("目录缺席/不可读按 0（保守：不误判成多类）", () => {
    expect(slotDocCountOf(join(tempRoot(), "nope"))).toBe(0);
  });

  it("文件不算槽位（只认目录）", () => {
    const runDir = tempRoot();
    const variants = join(runDir, "data", "variants");
    mkdirSync(variants, { recursive: true });
    writeFileSync(join(variants, "readme.txt"), "x", "utf8");
    expect(slotDocCountOf(runDir)).toBe(0);
  });

  it("只认含 train.jsonl 的单据目录——images/ 不算（现场实测：1 个单据曾被算成 2 个）", () => {
    const runDir = tempRoot();
    const variants = join(runDir, "data", "variants");
    mkdirSync(join(variants, "awb"), { recursive: true });
    writeFileSync(join(variants, "awb", "train.jsonl"), "{}\n", "utf8");
    mkdirSync(join(variants, "images"), { recursive: true });
    writeFileSync(join(variants, "images", "a.png"), "x", "utf8");
    expect(slotDocCountOf(runDir)).toBe(1);
  });
});

describe("D3 launchArtifactsOf（启动件在场判定）", () => {
  it("v3 树两件齐备 → present 且给相对路径（回执只进相对，不外泄绝对路径）", () => {
    const runDir = tempRoot();
    // 布局身份单源＝run.json 的 layout_version（不按目录名猜）；v3 树的迭代配置在 config/ 下
    writeFileSync(join(runDir, "run.json"), JSON.stringify({ layout_version: "RunLayout/v3" }), "utf8");
    mkdirSync(join(runDir, "launch"), { recursive: true });
    mkdirSync(join(runDir, "config", "iteration-config"), { recursive: true });
    writeFileSync(join(runDir, "launch", "train.sh"), "#!/usr/bin/env bash\n", "utf8");
    writeFileSync(join(runDir, "config", "iteration-config", "iteration-config.json"), "{}", "utf8");
    const artifacts = launchArtifactsOf(runDir);
    expect(artifacts.present).toBe(true);
    expect(artifacts.train_sh).toBe("launch/train.sh");
    expect(artifacts.iteration_config).toBe("config/iteration-config/iteration-config.json");
    expect(artifacts.reason).toBeNull();
  });

  it("v2 存量树同口径识别（迭代配置在 prep/ 下）——布局知识走单源，不在这里复制", () => {
    const runDir = tempRoot();
    mkdirSync(join(runDir, "launch"), { recursive: true });
    mkdirSync(join(runDir, "prep", "iteration-config"), { recursive: true });
    writeFileSync(join(runDir, "launch", "train.sh"), "#!/usr/bin/env bash\n", "utf8");
    writeFileSync(join(runDir, "prep", "iteration-config", "iteration-config.json"), "{}", "utf8");
    const artifacts = launchArtifactsOf(runDir);
    expect(artifacts.present).toBe(true);
    expect(artifacts.iteration_config).toBe("prep/iteration-config/iteration-config.json");
  });

  it("两件都缺且槽位 0 → reason=variants_slots_absent + verdict_basis 带槽位计数（M2:真实判定依据；1112 真机堵点即此形态）", () => {
    const artifacts = launchArtifactsOf(tempRoot());
    expect(artifacts.present).toBe(false);
    expect(artifacts.train_sh).toBeNull();
    expect(artifacts.iteration_config).toBeNull();
    expect(artifacts.reason).toBe("variants_slots_absent");
    expect(artifacts.verdict_basis).toContain("0");
  });

  it("槽位在盘但启动件缺 → assemble_not_requested 且 verdict_basis 带真实槽位数（装配没跑，不是没输入）", () => {
    const runDir = tempRoot();
    mkdirSync(join(runDir, "data", "variants", "bl"), { recursive: true });
    writeFileSync(join(runDir, "data", "variants", "bl", "train.jsonl"), "{}\n", "utf8");
    const artifacts = launchArtifactsOf(runDir);
    expect(artifacts.present).toBe(false);
    expect(artifacts.reason).toBe("assemble_not_requested");
    expect(artifacts.verdict_basis).toContain("1");
  });

  it("只产一半 → assemble_incomplete（说清是装配没跑完，不是没跑）", () => {
    const runDir = tempRoot();
    writeFileSync(join(runDir, "run.json"), JSON.stringify({ layout_version: "RunLayout/v3" }), "utf8");
    mkdirSync(join(runDir, "launch"), { recursive: true });
    writeFileSync(join(runDir, "launch", "train.sh"), "#!/usr/bin/env bash\n", "utf8");
    const artifacts = launchArtifactsOf(runDir);
    expect(artifacts.present).toBe(false);
    expect(artifacts.train_sh).toBe("launch/train.sh");
    expect(artifacts.reason).toBe("assemble_incomplete");
  });
});

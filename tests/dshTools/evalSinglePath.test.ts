/**
 * 评估与坏例分析并成一套——条款级用例（任务书 docs/task-briefs/20261129-eval-badcase-single-path.md，
 * 第一次「接通」：C2 的 E-修1 到 E-修7）。用例名以条款号起头，每条合同条款至少一条。
 *
 * 判据只落用户可见面：工具回执、产物文件、确认卡文本、网页数据与源码检索；替身只替内核子步
 * 与编排脚本，坏例分析（E-基2）走真内核脚本——内核仓根取 ATF_KERNEL_SOURCE，未设如实跳过。
 * 入口并一迁移：评估启动经抽出的执行体 executeEvalStart（工具入口薄壳调的同一份）——确认卡
 * 的交互面留经「按段推进」checkpoint_eval 段的代表用例（E-基1，真执行体注入）；E-基5/E-修6
 * 的用户面三句按 instrument 层同一组成（decorateOutcome＋evalUserSummaryOf）补挂。
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildEvalTools, buildPublishModelTool, checkModelPublishPrereq, evalStatus, evalUserSummaryOf, executeEvalStart, resolveEvalInstanceRoot } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { buildPipelineTool } from "../../packages/extensions/atf-tools/src/pipelineFace.js";
import { decorateOutcome, receiptIsFailure, resetToolFailureCounts } from "../../packages/extensions/atf-tools/src/receiptSummary.js";
import { buildArtifactsSnapshot } from "../../packages/extensions/atf-ui/src/snapshot.js";
import { scanRunDir } from "../../packages/extensions/atf-ui/src/server.js";
import { evalOrchSessionBase, resolveLaunchSessionName } from "@atf/dsh-atf-core";
import { stubEvalRound } from "./evalRoundStub.js";
import { tmuxTestOk } from "../fixtures/tmuxTestSocket.js";
import {
  MODEL, ROUND, confirmCardCtx, realEvalEnvPresent, seedCheckpoint, seedEvalOutputs, seedLegacyEvalLayout, seedLegacyNoSlotRun,
  seedRealKernelInputs, seedServiceConfig, seedSlotRun, writeMockPin,
  type OrchBehavior,
} from "./evalSinglePathFixture.js";

type Tool = { name: string; execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>>; /** 输出声明（宿主按它校验回执）。 */ output?: { schema?: unknown } };
type EvalCfg = Parameters<typeof buildEvalTools>[1] & { /** 起编排后等它落状态件的时间（生产缺省 3000；用例缩短）。 */ evalLaunchSettleMs?: number };

const RUN_ONE = "run-one-doc";
const RUN_TWO = "run-two-doc";
const ONE_DOC = ["bl"] as const;
const TWO_DOC = ["adoc", "bdoc"] as const;
const fakeExec = { callId: "eval-sp", agent: { session: { id: "eval-sp-session" } } };
const KERNEL_DIR = process.env["ATF_KERNEL_SOURCE"];
const REPO_ROOT = process.cwd();

const roots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "eval-single-path-"));
  roots.push(root);
  return root;
};
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
beforeEach(() => { resetToolFailureCounts(); });

const toolOf = (name: string, cfg: EvalCfg, ctx: { get(name: string): unknown }): Tool => {
  const tools = buildEvalTools(ctx, cfg) as unknown as Tool[];
  const tool = tools.find((entry) => entry.name === name);
  if (tool === undefined) throw new Error(`${name} 未挂载`);
  return tool;
};
/** 替身内核脚本目录下的评估启动配置（轮号走 stub；探活等待缩短）。 */
const mockEvalCfg = (root: string, pin: string): EvalCfg =>
  ({ resolveEvalRound: stubEvalRound, runsRoot: root, logDir: join(root, "logs"), kernelDir: pin, evalLaunchSettleMs: 600 });
const mockAnalyzeTool = (root: string, pin: string): Tool =>
  toolOf("atf_analyze_badcases", { runsRoot: root, logDir: join(root, "logs"), kernelDir: pin }, { get: () => undefined });

// 入口并一迁移：评估启动经抽出的执行体（工具入口薄壳调的同一份），取 .receipt——
// 断言面与旧经工具回执逐键一致（retired 入参等扩展键由调用方收紧）。
type EvalStartArgs = Parameters<typeof executeEvalStart>[2];
const evalStartOf = async (cfg: EvalCfg, ctx: { get(name: string): unknown }, args: Record<string, unknown>, exec: unknown): Promise<Record<string, unknown>> =>
  (await executeEvalStart(ctx, cfg, args as EvalStartArgs, exec as { agent?: unknown; callId?: string; signal?: unknown })).receipt;
const mockEvalStart = (root: string, pin: string, ctx: { get(name: string): unknown }, args: Record<string, unknown>, exec: unknown): Promise<Record<string, unknown>> =>
  evalStartOf(mockEvalCfg(root, pin), ctx, args, exec);

/** 走完整启动链到起编排：确认卡替身答确认，返回回执并收尾测试命名域里的编排会话。
 *  入口并一迁移：启动经抽出的执行体（旧经工具 start 分支——同一执行体）。user_summary 是
 *  工具面 instrument 层挂的键，此处按其同一组成补挂（decorateOutcome＋evalUserSummaryOf——
 *  本文件各用例单次调用不达升级阈值，无升级改写分支），断言面逐键一致。 */
const startOrchestration = async (behavior: OrchBehavior, docs: readonly string[]): Promise<{ result: Record<string, unknown>; runDir: string; root: string; pin: string }> => {
  const root = tempRoot();
  const pin = tempRoot();
  writeMockPin(pin, { behavior });
  const runDir = seedSlotRun(join(root, RUN_ONE), docs);
  const ckpt = seedCheckpoint(runDir, 141);
  const serviceConfig = seedServiceConfig(root);
  const card = confirmCardCtx("confirm");
  const receipt = (await executeEvalStart(
    card.ctx,
    mockEvalCfg(root, pin),
    { run_id: RUN_ONE, adapter_path: ckpt, service_config: serviceConfig, env_profile: "fixture-profile" }, fakeExec,
  )).receipt;
  const ok = !receiptIsFailure(receipt);
  const result = decorateOutcome(receipt, null, "atf_evaluate", ok, evalUserSummaryOf(receipt, ok));
  tmuxTestOk(`kill-session -t ${resolveLaunchSessionName(evalOrchSessionBase(RUN_ONE))}`);
  return { result, runDir, root, pin };
};

/** 只给不论几类单据都要的参数（任务目录由内核按单据类型自己带）。 */
const baseStartArgs = (root: string, runId: string): EvalStartArgs => {
  const runDir = join(root, runId);
  seedSlotRun(runDir, runId === RUN_ONE ? ONE_DOC : TWO_DOC);
  return { run_id: runId, adapter_path: seedCheckpoint(runDir, 141), service_config: seedServiceConfig(root), env_profile: "fixture-profile" };
};

/** 第 15 段替身内核方法：只判「本段还没有评估结果」（exit 2＋reason_codes 平铺键）——
 *  启动链本体由注入的执行体（生产装配同款）真实执行，内核段方法不在本用例的锚面上。 */
const writeStageMethodMock = (pin: string): string => {
  const script = join(pin, "skills", "atf-admit-training-data", "scripts", "walkthrough_pipeline.py");
  writeFileSync(script, [
    "#!/usr/bin/env python3",
    "import json, sys",
    'print(json.dumps({"results": [{"reason_codes": ["walkthrough_eval_result_missing"], "missing": []}]}))',
    "sys.exit(2)",
    "",
  ].join("\n"));
  return script;
};

/** 经段入口（checkpoint_eval）装配：真执行体注入（与 index.ts 装配同款——适配器目录由
 *  界面侧从任务目录解析，评估服务配置与环境档案经 eval_config/env_profile 传入）。 */
const stageEvalTool = (root: string, pin: string, ctx: { get(name: string): unknown }): Tool => {
  const stageScript = writeStageMethodMock(pin);
  const evalCfg = { ...mockEvalCfg(root, pin), canonicalRoots: [root] };
  return buildPipelineTool(ctx, `python3 ${stageScript}`, 120_000, {
    startEvaluation: (branchArgs, exec) => executeEvalStart(ctx, evalCfg, branchArgs, exec),
  }) as unknown as Tool;
};

// E-基1 迁移（入口并一）：确认卡的交互面走「按段推进」checkpoint_eval 段——启动动作退役后
// 这是模型可达的唯一评估启动入口（adapter 由界面侧从任务目录解析，评估服务配置经 eval_config
// 传入）；断言面不变（出一次卡、答暂停没启动、不是缺参数）。
describe("E-基1 一类单据的评估不要求单值参数（经按段推进 checkpoint_eval 段）", () => {
  for (const [label, runId, docs] of [["一类", RUN_ONE, ONE_DOC], ["多类", RUN_TWO, TWO_DOC]] as const) {
    it(`E-基1：${label}单据只给评估配置（adapter 由界面侧从任务目录解析）→ 走到评估确认卡；替身答暂停 → 没启动，且不是缺参数`, async () => {
      const root = tempRoot();
      const pin = tempRoot();
      writeMockPin(pin, { behavior: "alive" });
      // 经段走正式布局任务目录（界面侧从 training/ 解析最新检查点）
      const runDir = seedSlotRun(join(root, "experiments", "eval-single-path", runId), docs);
      seedCheckpoint(runDir, 141);
      const serviceConfig = seedServiceConfig(root);
      const card = confirmCardCtx("pause");
      const result = await stageEvalTool(root, pin, card.ctx).execute(
        { stage: "checkpoint_eval", run_id: runId, experiment: "eval-single-path", workspace_path: root, eval_config: serviceConfig, env_profile: "fixture-profile" }, fakeExec);
      expect(card.asked()).toBe(1);
      expect(result["started"]).not.toBe(true);
      expect(result["error"]).toBe("eval_release_paused_by_user");
      // 卡面：字段配置写逐类派生；口径行不再出现（与多类现状一致）
      expect(card.lastDetail()).toContain(`字段配置：逐类派生（${docs.length} 类单据`);
      expect(card.lastDetail()).not.toContain("评测口径：");
      expect(card.lastDetail()).toContain("确认摘要：");
    });
  }
});

describe("E-基3 传了单值参数 → 不论几类单据都拒绝", () => {
  // 前三个是任务书点名的单值入参；后两个分别是字段配置与分区清单的附属开关，主参数退役后没有独立意义
  const retired: Array<[string, unknown]> = [
    ["eval_assets_dir", "/abs/assets"], ["field_config", "/abs/field-config.json"], ["assets_split_manifest", "/abs/split-manifest.json"],
    ["accept_template_drift", true], ["assets_external_confirm", true],
  ];
  for (const [label, runId] of [["一类", RUN_ONE], ["多类", RUN_TWO]] as const) {
    for (const [name, value] of retired) {
      it(`E-基3：${label}单据传 ${name} → 拒绝，回执说明不再需要、评估输入由内核按单据类型自动带`, async () => {
        const root = tempRoot();
        const pin = tempRoot();
        writeMockPin(pin, { behavior: "alive" });
        const args = baseStartArgs(root, runId);
        const card = confirmCardCtx("confirm");
        // 入口并一迁移：退役入参的拒绝在抽出的启动执行体第一段（run 解析后、一切产物前）
        const result = await mockEvalStart(root, pin, card.ctx, { ...args, [name]: value }, fakeExec);
        expect(card.asked()).toBe(0);
        expect(result["started"]).toBe(false);
        expect(result["error"]).toBe("eval_inputs_not_needed");
        expect(result["retired_inputs"]).toEqual([name]);
        expect(String(result["note"])).toContain("不再需要");
        expect(String(result["note"])).toContain("内核按单据类型");
        expect(String(result["note"])).not.toContain("eval_inputs_not_needed");
      });
    }
  }
});

describe("E-修1／E-修2 评估工具一套入参，参数组装只留一种形态", () => {
  for (const [label, docs] of [["一类", ONE_DOC], ["多类", TWO_DOC]] as const) {
    it(`E-修1／E-修2：${label}单据启动时交给编排生成器的是任务目录，没有任何单值参数；回执固定写逐类派生`, async () => {
      const { result, pin, runDir } = await startOrchestration("alive", docs);
      expect(result["started"]).toBe(true);
      expect(result["error"]).toBeUndefined();
      const argv = JSON.parse(readFileSync(join(pin, "skills", "atf-evaluate-checkpoints", "scripts", "orch-argv.json"), "utf8")) as string[];
      const at = argv.indexOf("--run");
      expect(at).toBeGreaterThan(-1);
      expect(argv[at + 1]).toBe(runDir);
      for (const flag of ["--assets", "--field-config", "--split-manifest", "--assets-external-confirm"]) expect(argv).not.toContain(flag);
      expect(result["field_config"]).toBeNull();
      expect(result["field_config_source"]).toBe("per_doc_derived");
      expect(result["eval_caliber"]).toBeNull();
    });
  }
});

describe("E-基2 一类单据的坏例分析走同一个入口", () => {
  const kernelIt = KERNEL_DIR === undefined ? it.skip : it;
  const analyze = async (root: string, runId: string, docs: readonly string[]): Promise<Record<string, unknown>> => {
    seedSlotRun(join(root, runId), docs, { evalRound: true });
    // 每次调用用全新的替身会话：换绑溯源键（rebound_from）只随会话的绑定历史出现，与单据类型的数量无关；
    // 共用会话会让「一类与多类回执顶层键相同」的比对被上一个用例的绑定史污染。会话号不能重复使用——
    // 绑定账本跨运行留在主目录里，上一次运行用过的会话号已经绑在同一个任务上，回执就不带这个键
    const exec = { callId: "eval-sp", agent: { session: { id: `eval-sp-analyze-${randomUUID()}` } } };
    return toolOf("atf_analyze_badcases", { runsRoot: root, logDir: join(root, "logs"), kernelDir: KERNEL_DIR as string }, { get: () => undefined })
      .execute({ run_id: runId }, exec);
  };

  kernelIt("E-基2【需设 ATF_KERNEL_SOURCE】：一类单据、评估轮的逐类目录有产物 → 坏例分析成功，报告与查看器文件在，回执给可点开的地址", async () => {
    const result = await analyze(tempRoot(), RUN_ONE, ONE_DOC);
    expect(result["ok"]).toBe(true);
    expect(existsSync(String(result["report"]))).toBe(true);
    expect(existsSync(String(result["viewer"]))).toBe(true);
    expect(result["doc_types"]).toEqual(["bl"]);
    // 全新会话＋显式 run_id＝首次绑定：回执带 rebound_from 为 null（不是换绑时的旧 run）
    expect(result["rebound_from"]).toBeNull();
    expect(result["viewer_url"]).toBe(`/atf-ui/viewer/${RUN_ONE}/`);
    expect(result["review_coverage"]).toMatchObject({ pages_total: 1 });
    expect(String(result["note"])).not.toContain("multi_doc");
  }, 120_000);

  it("E-基2：三个工具的输出声明都收得下 rebound_from 为 null（宿主按声明校验回执；只写 string 时真模型首次调用报 INVALID_TOOL_OUTPUT——2026-12-03 回放实测）", () => {
    const root = tempRoot();
    const admitsNull = (node: unknown): boolean => {
      const n = node as { type?: unknown; oneOf?: unknown[] };
      return n.type === "null" || (Array.isArray(n.oneOf) && n.oneOf.some((item) => (item as { type?: unknown }).type === "null"));
    };
    const ctx = { get: () => undefined };
    // 发布模型工具不在评估那组构造函数里，从它自己的构造函数取
    const toolsOf = (name: string): Tool => (name === "atf_publish_model"
      ? buildPublishModelTool(ctx, { runsRoot: root }) as unknown as Tool
      : toolOf(name, { runsRoot: root, logDir: join(root, "logs"), kernelDir: root }, ctx));
    for (const name of ["atf_evaluate", "atf_analyze_badcases", "atf_publish_model"]) {
      const tool = toolsOf(name);
      const props = (tool.output?.schema as { properties?: Record<string, unknown> }).properties;
      expect(admitsNull(props?.["rebound_from"]), `${name} 的 rebound_from 声明`).toBe(true);
    }
  });

  it("E-基2：审阅件两个入参给相对路径 → 按会话工作区解析成绝对路径再交给内核；绝对路径原样（回放实测：原样交给内核时相对路径报找不到文件）", async () => {
    const root = tempRoot();
    // 替身联合入口：只把收到的参数记到产物目录
    const scriptDir = join(root, "pin", "skills", "atf-analyze-badcases", "scripts");
    mkdirSync(scriptDir, { recursive: true });
    writeFileSync(join(scriptDir, "run_joint_analysis.py"), [
      "import json, os, sys",
      "args = sys.argv[1:]",
      "out = args[args.index('--output-dir') + 1]",
      "os.makedirs(out, exist_ok=True)",
      "open(os.path.join(out, 'argv.json'), 'w').write(json.dumps(args))",
      "print(json.dumps({'ok': True}))",
    ].join("\n"));
    seedSlotRun(join(root, RUN_ONE), ONE_DOC, { evalRound: true });
    const cwd = join(root, "ws");
    const exec = { callId: "eval-sp", agent: { session: { id: `eval-sp-review-path-${randomUUID()}`, header: { cwd } } } };
    const absolute = join(root, "abs", "check.json");
    const result = await toolOf("atf_analyze_badcases", { runsRoot: root, logDir: join(root, "logs"), kernelDir: join(root, "pin") }, { get: () => undefined })
      .execute({ run_id: RUN_ONE, cluster_reviews: "analysis/review/cluster-reviews.v1.json", review_check: absolute }, exec);
    expect(result["ok"]).toBe(true);
    const argv = JSON.parse(readFileSync(join(root, RUN_ONE, "analysis", "argv.json"), "utf8")) as string[];
    expect(argv[argv.indexOf("--cluster-reviews") + 1]).toBe(join(cwd, "analysis/review/cluster-reviews.v1.json"));
    expect(argv[argv.indexOf("--review-check") + 1]).toBe(absolute);
  });

  kernelIt("E-基2：多类同样成功；一类与多类的回执顶层键相同", async () => {
    const one = await analyze(tempRoot(), RUN_ONE, ONE_DOC);
    const two = await analyze(tempRoot(), RUN_TWO, TWO_DOC);
    expect(two["ok"]).toBe(true);
    expect(existsSync(String(two["report"]))).toBe(true);
    expect(existsSync(String(two["viewer"]))).toBe(true);
    expect(two["doc_types"]).toEqual(["adoc", "bdoc"]);
    expect(Object.keys(one).sort()).toEqual(Object.keys(two).sort());
  }, 120_000);

  const retiredAnalyze: Array<[string, unknown]> = [
    ["eval_assets_dir", "/abs/assets"], ["doc_type", "bl"], ["style_cluster_manifest", "/abs/style.json"],
    ["coordinate_space", "qwen_axis_1000"], ["gt_coordinate_space", "original_pixel"],
  ];
  for (const [name, value] of retiredAnalyze) {
    it(`E-基2：坏例分析传了单类专用入参 ${name} → 拒绝，回执说明不再需要`, async () => {
      const root = tempRoot();
      const pin = tempRoot();
      writeMockPin(pin, { behavior: "alive" });
      seedSlotRun(join(root, RUN_ONE), ONE_DOC, { evalRound: true });
      const result = await mockAnalyzeTool(root, pin).execute({ run_id: RUN_ONE, [name]: value }, fakeExec);
      expect(result["ok"]).toBe(false);
      expect(result["error"]).toBe("analyze_inputs_not_needed");
      expect(result["retired_inputs"]).toEqual([name]);
      expect(String(result["note"])).toContain("不再需要");
    });
  }
});

describe("E-基4 状态查询读新位置", () => {
  const statusCfg = (root: string) => ({ runsRoot: root, kernelDir: root });

  it("E-基4：评估产物与状态件在该轮的 outputs/ 下 → 认作完成轮，返回四件套清单、指标与编排状态", async () => {
    const root = tempRoot();
    const runDir = seedSlotRun(join(root, RUN_ONE), ONE_DOC, { evalRound: true });
    seedEvalOutputs(runDir);
    const out = await evalStatus(RUN_ONE, statusCfg(root));
    expect(out["eval_round"]).toBe(join(runDir, "eval", ROUND));
    expect(out["files"]).toEqual(["raw_predictions.jsonl", "metrics_summary.json", "badcases.jsonl", "indexes.csv"]);
    expect(out["metrics_summary"]).toMatchObject({ model: MODEL, micro: { f1: 0.61 } });
    expect(out["orchestration"]).toMatchObject({ ingest: { state: "eval_complete" } });
    expect(out["model_matches_manifest"]).toBe(true);
  });

  it("E-基4：只有旧位置有文件（编排目录下那一层、eval 根）→ 不再被认作完成轮", async () => {
    const root = tempRoot();
    const runDir = seedSlotRun(join(root, RUN_ONE), ONE_DOC);
    seedLegacyEvalLayout(runDir);
    const out = await evalStatus(RUN_ONE, statusCfg(root));
    expect(out["eval_round"]).toBeNull();
    expect(out["note"]).toBe("尚无完成的评估轮");
    expect(out["metrics_summary"]).toBeUndefined();
    expect(out["files"]).toBeUndefined();
  });
});

describe("E-基5／E-基6／E-修6 评估回执", () => {
  it("E-基5：编排停在等待放行 → 回执「没起来·等放行」，带登记与编排两边查的账本", async () => {
    const { result } = await startOrchestration("waiting", ONE_DOC);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("eval_orchestration_waiting_for_release");
    const ledgers = result["release_ledger"] as Record<string, unknown>;
    expect(String(ledgers["recorded"])).toMatch(/approval-ledger\/eval-release\.jsonl$/);
    expect(String(ledgers["orchestration"])).toMatch(/approval-ledger\/eval-release\.jsonl$/);
    expect(String(result["note"])).toContain("等放行");
    expect(String(result["note"])).toContain("同一本账");
    expect(String(result["note"])).toContain(String(ledgers["recorded"]));
    expect(String(result["note"])).toContain(String(ledgers["orchestration"]));
    // 用户面三句话：说没起来，不含内部码
    const summary = result["user_summary"] as { conclusion: string; stage: string; next: string };
    expect(summary.conclusion).toContain("没起来");
    expect(summary.stage).toContain("放行");
    expect(JSON.stringify(summary)).not.toContain("eval_orchestration_waiting_for_release");
    // 放行记录确实登记过——回执如实说
    expect(String(result["note"])).toContain("放行记录已登记");
  });

  it("E-基6：编排起来即退、没有产物 → 回执「没起来·起来即退」，带编排日志尾部", async () => {
    const { result } = await startOrchestration("exit-early", ONE_DOC);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("eval_orchestration_exited_early");
    expect(typeof result["log_tail"]).toBe("string");
    const summary = result["user_summary"] as { conclusion: string };
    expect(summary.conclusion).toContain("没起来");
  });

  it("E-修6：编排在跑、已有部分产物 → 回执「已启动」（不误报）", async () => {
    const { result } = await startOrchestration("alive", ONE_DOC);
    expect(result["started"]).toBe(true);
    expect(result["error"]).toBeUndefined();
    expect(result["user_summary"]).toMatchObject({ conclusion: "评估已启动" });
  });

  it("E-修6：编排很快跑完并写了完成状态 → 回执「已启动」并说明已完成", async () => {
    const { result } = await startOrchestration("complete", ONE_DOC);
    expect(result["started"]).toBe(true);
    expect(String(result["note"])).toContain("已完成");
  });

  it("E-修6：编排起来后在某一步失败、留下失败块 → 回执没起来，带失败块原文（修复指令不丢）", async () => {
    const { result } = await startOrchestration("block", ONE_DOC);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("eval_orchestration_exited_early");
    expect(result["orchestration_block"]).toMatchObject({ block: "service_not_ready", next_action: "check service.log then rerun" });
  });

  it("E-修6：没起来时不登记评估段事实（段事实文件不含评估段）", async () => {
    const { runDir } = await startOrchestration("waiting", ONE_DOC);
    for (const rel of ["runtime/webui/segments.json", "webui/segments.json"]) {
      const path = join(runDir, rel);
      if (existsSync(path)) expect(readFileSync(path, "utf8")).not.toContain('"evaluate"');
    }
  });
});

describe("E-基9／E-基10 网页、段灯与发布就绪读新位置", () => {
  const seeded = (): { root: string; runDir: string } => {
    const root = tempRoot();
    const runDir = seedSlotRun(join(root, RUN_ONE), ONE_DOC);
    seedEvalOutputs(runDir);
    return { root, runDir };
  };

  it("E-基9：评估产物在 outputs/ 下 → 网页读到这一轮的 F1 与轮名", () => {
    const { root } = seeded();
    expect(scanRunDir(root, RUN_ONE).metrics).toMatchObject({ round: ROUND, f1: 0.61, model: MODEL });
  });

  it("E-基9：段灯判评估完成", () => {
    const { root } = seeded();
    expect(scanRunDir(root, RUN_ONE, { nowMs: Date.now() + 600_000 }).segments.evaluate).toBe(true);
  });

  it("E-基9：产物清单里评估文件的路径指向实际存在的文件（四件套各一行）", () => {
    const { root } = seeded();
    const rows = buildArtifactsSnapshot([scanRunDir(root, RUN_ONE)]).runs[0]?.artifacts ?? [];
    const evalRows = rows.filter((row) => row.name.startsWith("eval "));
    expect(evalRows.map((row) => row.name)).toEqual(expect.arrayContaining([
      `eval metrics_summary（${ROUND}）`, "eval badcases.jsonl", "eval raw_predictions.jsonl", "eval indexes.csv",
    ]));
    expect(evalRows).toHaveLength(4);
    for (const row of evalRows) {
      expect(row.path).toContain(`eval/${ROUND}/outputs/`);
      expect(existsSync(join(root, row.path))).toBe(true);
    }
  });

  it("E-基9：网页端脚本不再自己拼评估产物路径", () => {
    const clientSource = readFileSync(join(REPO_ROOT, "packages/extensions/atf-ui/client.js"), "utf8");
    expect(clientSource).not.toMatch(/orch\/eval/);
    expect(clientSource).not.toMatch(/'eval\/' \+ metrics\.round/);
  });

  it("E-基10：评估四件套在 outputs/ 下 → 发布模型的就绪判定为就绪", () => {
    const { runDir } = seeded();
    expect(checkModelPublishPrereq(runDir)).toEqual({ ok: true, four_set_ready: true });
  });

  it("E-基9／E-基10：只有旧位置有文件 → 网页无指标、段灯不亮、发布未就绪", () => {
    const root = tempRoot();
    const runDir = seedSlotRun(join(root, RUN_ONE), ONE_DOC);
    seedLegacyEvalLayout(runDir);
    expect(scanRunDir(root, RUN_ONE).metrics).toBeNull();
    expect(scanRunDir(root, RUN_ONE, { nowMs: Date.now() + 600_000 }).segments.evaluate).toBe(false);
    expect(checkModelPublishPrereq(runDir).ok).toBe(false);
  });
});

describe("E-基11 手拼旧位置清零（守卫）", () => {
  /** 评估产物的旧位置写法：编排目录下那一层、eval 根、轮根（含三段式 join 的最后一段是四件套而中间一段不是 outputs）。
   *  罩不住的一种：两段式 join 的第一段是变量——`join(outputs, "metrics_summary.json")` 与旧写法
   *  `join(roundDir, "metrics_summary.json")` 在文本上分不开。读处的目录只能来自 evalOutputsDirOf，这一条靠评审时看。 */
  const LEGACY_EVAL_PATH: RegExp[] = [
    /orch\/eval/,
    /["'`]orch["'`]\s*,\s*["'`]eval["'`]/,
    /["'`]eval["'`]\s*,\s*["'`](?:metrics_summary\.json|badcases\.jsonl|raw_predictions\.jsonl|indexes\.csv)["'`]/,
    /\bevalRoot\s*,\s*["'`]metrics_summary\.json["'`]/,
    /(^|[^A-Za-z0-9_./-])eval\/(?:metrics_summary\.json|badcases\.jsonl|raw_predictions\.jsonl|indexes\.csv)/,
    /join\([^,()]+,(?!\s*["'`]outputs["'`]\s*,)\s*[^,()]*,\s*["'`](?:metrics_summary\.json|badcases\.jsonl|raw_predictions\.jsonl|indexes\.csv)["'`]\s*\)/,
  ];
  interface Violation { file: string; line: number; message: string }
  /** 对单文件文本做检查（导出供演练与样例断言复用）。注释里的旧位置写法同样算——不留豁免。 */
  function checkText(relPath: string, text: string): Violation[] {
    const hits: Violation[] = [];
    text.split("\n").forEach((lineText, idx) => {
      if (LEGACY_EVAL_PATH.some((pattern) => pattern.test(lineText))) {
        hits.push({
          file: relPath, line: idx + 1,
          message: "手拼了评估产物的旧位置。评估产物与状态件只在该轮的 outputs/ 下：改调 atf-core 的 evalOutputsDirOf(轮目录) 取目录，再拼文件名；网页端用服务端下发的相对路径，不自己拼",
        });
      }
    });
    return hits;
  }
  const listSources = (dir: string, out: string[] = []): string[] => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) listSources(full, out);
      else if (/\.(ts|js)$/.test(entry.name)) out.push(full);
    }
    return out;
  };

  it("E-基11：守卫对样例报红并指出文件、行号与改法", () => {
    for (const sample of [
      'const d = join(roundDir, "orch", "eval");',
      "const p = `${rid}/eval/${round}/orch/eval/metrics_summary.json`;",
      'if (existsSync(join(evalRoot, "metrics_summary.json"))) return true;',
      'if (has("eval/badcases.jsonl")) rows.push(x);',
      'if (existsSync(join(evalRoot, roundName, "metrics_summary.json"))) return true;',
    ]) {
      const hits = checkText("some/new/file.ts", sample);
      expect(hits, sample).toHaveLength(1);
      expect(hits[0]?.line).toBe(1);
      expect(hits[0]?.message).toContain("evalOutputsDirOf");
    }
    // 新位置的写法不报
    expect(checkText("a.ts", 'const outputs = evalOutputsDirOf(roundDir); const p = join(outputs, "metrics_summary.json");')).toHaveLength(0);
    expect(checkText("a.ts", 'const progress = join(roundDir, "orch", "progress.jsonl");')).toHaveLength(0);
    expect(checkText("a.ts", 'const p = join(roundDir, "outputs", "metrics_summary.json");')).toHaveLength(0);
    expect(checkText("a.ts", 'const s = readJsonFile(join(evalOutputsDirOf(join(evalRoot, best.round)), "metrics_summary.json"));')).toHaveLength(0);
  });

  it("E-基11：三个扩展包与网页端脚本里不再出现手拼的评估产物旧位置", () => {
    const sources = [
      ...["atf-core", "atf-tools", "atf-ui"].flatMap((pkg) => listSources(join(REPO_ROOT, "packages/extensions", pkg, "src"))),
      join(REPO_ROOT, "packages/extensions/atf-ui/client.js"),
    ];
    const violations = sources.flatMap((file) => checkText(relative(REPO_ROOT, file), readFileSync(file, "utf8")));
    expect(violations.map((v) => `${v.file}:${v.line}`)).toEqual([]);
  });
});

describe("E-基12 两条对抗（真内核：启动链走到编排计划那一步，由内核拒）", () => {
  const kernelIt = KERNEL_DIR !== undefined && realEvalEnvPresent() ? it : it.skip;
  /** 真内核的评估启动执行体（轮号也由真内核定），确认卡替身答确认；返回回执与确认卡被问到的次数。 */
  const realStart = async (runId: string, seed: (runDir: string) => void): Promise<{ result: Record<string, unknown>; asked: number }> => {
    const root = tempRoot();
    // 真内核按正式布局认任务目录（<工作区>/experiments/<批次>/<任务>）——工作区当规范根，与真机同形
    const runDir = join(root, "experiments", "eval-single-path", runId);
    seed(runDir);
    const inputs = seedRealKernelInputs(root, runDir, resolveEvalInstanceRoot().root, 12);
    const card = confirmCardCtx("confirm");
    // 入口并一迁移：经抽出的评估启动执行体（工具入口薄壳调的同一份），配置与旧经工具时同值
    const result = await evalStartOf(
      { runsRoot: join(root, "runs"), logDir: join(root, "logs"), kernelDir: KERNEL_DIR as string, canonicalRoots: [root] },
      card.ctx,
      { run_id: runId, adapter_path: inputs.adapter, service_config: inputs.serviceConfig, env_profile: inputs.envProfile },
      fakeExec,
    );
    return { result, asked: card.asked() };
  };

  kernelIt("E-基12：没有数据准备槽位的旧式任务 → 评估拒绝，回执带内核给的「无槽位」原因与改法", async () => {
    const { result, asked } = await realStart("run-legacy", seedLegacyNoSlotRun);
    expect(asked).toBe(1);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("orchestration_plan_failed");
    // 内核的原话随回执带回：原因（无槽位）与改法（逐类输入全部由槽位表派生）
    expect(String(result["stderr_tail"])).toContain("eval_slot_input_missing");
    expect(String(result["stderr_tail"])).toContain("无数据准备槽位");
    expect(typeof result["eval_round"]).toBe("string");
    expect(existsSync(join(String(result["eval_round"]), "orch", "eval_orchestration.sh"))).toBe(false);
  }, 90_000);

  kernelIt("E-基12：某一类单据缺评估资产 → 评估拒绝，回执指明哪一类缺什么", async () => {
    const { result } = await realStart("run-two-doc", (runDir) => { seedSlotRun(runDir, TWO_DOC, { unpublished: new Set(["bdoc"]) }); });
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("orchestration_plan_failed");
    expect(String(result["stderr_tail"])).toContain("类 bdoc 缺评估输入");
    expect(String(result["stderr_tail"])).not.toContain("adoc");
    expect(existsSync(join(String(result["eval_round"]), "orch", "eval_orchestration.sh"))).toBe(false);
  }, 90_000);
});

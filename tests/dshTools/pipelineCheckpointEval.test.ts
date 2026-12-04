/**
 * 入口并一——「按段推进」第 15 段（checkpoint_eval）判据先行（任务书
 * docs/task-briefs/20261204-pipeline-entry-merge.md C1 第 15 段与 P-基24）。
 *
 * 断言的键面照实施记录「两仓的约定」：next_stage／eval_state／orchestration_block／
 * eval_round／metrics_summary／eval_outputs／started／card_shown；不通过的原因码断言回执
 * 顶层 reason_codes 数组（harness 把内核摘要文档 summary.results[0].reason_codes 平铺到
 * 顶层——约定是平铺动作，替身／真内核摘要文档保持原样，不为断言好写去加顶层键）。
 * 现状（未实现）应红：第 15 段不接启动评估执行体、没有评估叫醒、回执没有新事实键；
 * P-基24 的②原是现状入口的回归锚——入口并一迁移后②也走新入口（checkpoint_eval 段），
 * 三点断言（错误码、note 人话、用户面不含「补端口」）不变。
 *
 * 判据只落可见行为：回执键、确认卡、放行账本、tmux 会话、会话叫醒——不 import 尚不存在的
 * 符号。装配注入（P-修8 甲案「装配时注入」）＝buildPipelineTool 的第 4 个实参
 * { startEvaluation }（生产装配在 index.ts 把启动评估执行体传进来）：实现未落地时该实参
 * 被忽略、按段推进不接执行体——红＝断言失败；实现落地后若注入形态不同，只需改
 * mergedPipelineTool 一处包装（断言面不变）。
 *
 * 真内核段方法经 ATF_KERNEL_SOURCE（内核仓根；未设如实跳过）；P-基24 三现场的评估链
 * 用真内核脚本（真机的评估环境与量化基座在场才跑——evalSinglePath 同款闸）。
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildPipelineTool } from "../../packages/extensions/atf-tools/src/pipelineFace.js";
import { executeEvalStart, resolveEvalInstanceRoot } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { resetToolFailureCounts } from "../../packages/extensions/atf-tools/src/receiptSummary.js";
import { evalOrchSessionBase, resolveLaunchSessionName } from "@atf/dsh-atf-core";
import { stubEvalRound } from "./evalRoundStub.js";
import { tmuxTestOk } from "../fixtures/tmuxTestSocket.js";
import { ROUND, realEvalEnvPresent, seedEvalOutputs, seedRealKernelInputs } from "./evalSinglePathFixture.js";
import {
  ENTRY_EXP, recordCardCtx, releaseLedgerLines, seedEntryRun, seedTrainingComplete, writeEntryPin,
} from "./pipelineCheckpointEvalFixture.js";

type Tool = { execute: (args: Record<string, unknown>, exec: unknown) => Promise<Record<string, unknown>> };

const KERNEL_DIR = process.env["ATF_KERNEL_SOURCE"];
const kernelIt = KERNEL_DIR === undefined ? it.skip : it;
// P-基24 的评估链跑真内核脚本——真机评估环境（venv 三件＋量化基座）在场才跑
const realChainIt = KERNEL_DIR !== undefined && realEvalEnvPresent() ? kernelIt : it.skip;

const tempRoots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "pem-entry-"));
  tempRoots.push(root);
  return root;
};
afterEach(() => { for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true }); });
beforeEach(() => { resetToolFailureCounts(); });

/** 替身会话号用 randomUUID——不复用（绑定账本跨运行留在主目录里）。 */
const freshRunId = (): string => `pem-${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const execOf = (tag: string, followup?: (msg: unknown) => void): { callId: string; agent: Record<string, unknown> } => ({
  callId: `pem-${tag}-${randomUUID().slice(0, 8)}`,
  agent: {
    session: { id: `pem-session-${randomUUID()}` },
    ...(followup !== undefined ? { followup } : {}),
  },
});
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (pred: () => boolean, timeoutMs: number, stepMs = 2_000): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pred()) return true;
    await sleep(stepMs);
  }
  return pred();
};

/* （入口并一迁移）P-基24② 原经现状入口 atf_evaluate 的 start 动作（currentEntryEvalTool
 * helper）——start 对模型退役后该入口不再可达，②改走新入口（mergedPipelineTool 的
 * checkpoint_eval 段带 eval_config），三点断言不变。 */

/**
 * 评估结束叫醒的轮询间隔（夹具注入的短间隔——缺省 60 秒一拍是为真机设计的，
 * 按 60 秒的话「同一会话同一任务只投一次」的观察窗要等几分钟）。
 */
const EVAL_WAKE_POLL_MS = 400;

/**
 * 新入口（按段推进第 15 段）装配：真内核 walkthrough 段命令＋启动评估执行体注入——与
 * index.ts 装配处同款（import executeEvalStart、按它的传法给配置；适配器目录由实现从
 * 任务目录解析、eval_config/env_profile 由段分支折算成执行体入参，夹具不再代折）。
 */
const mergedPipelineTool = (root: string, pin: string, ctx: { get(name: string): unknown }): Tool => {
  const evalCfg = {
    runsRoot: join(root, "runs"), logDir: join(root, "logs"), kernelDir: pin,
    resolveEvalRound: stubEvalRound, evalLaunchSettleMs: 600, canonicalRoots: [root],
    evalWakePollMs: EVAL_WAKE_POLL_MS,
  };
  return buildPipelineTool(ctx, `python3 ${join(KERNEL_DIR as string, "skills", "atf-admit-training-data", "scripts", "walkthrough_pipeline.py")}`, 120_000, {
    startEvaluation: (branchArgs, exec) => executeEvalStart(ctx, evalCfg, branchArgs, exec),
  }) as unknown as Tool;
};

/** 只跑段判定的按段推进工具（P-基8/9/10——现场里段结果由内核判，不经启动评估执行体）。 */
const stageOnlyTool = (root: string): Tool =>
  buildPipelineTool({ get: () => undefined }, `python3 ${join(KERNEL_DIR as string, "skills", "atf-admit-training-data", "scripts", "walkthrough_pipeline.py")}`, 120_000) as unknown as Tool;

/** 训练完成现场＋真内核输入（正式布局任务目录＋适配器闭集＋确认值记录＋Token 预算）。 */
const seedDoneRun = (root: string, runId: string, opts: { trainSh?: boolean } = {}): { runDir: string; serviceConfig: string } => {
  const runDir = seedEntryRun(root, runId);
  const inputs = seedRealKernelInputs(root, runDir, resolveEvalInstanceRoot().root, 141);
  seedTrainingComplete(runDir, opts);
  return { runDir, serviceConfig: inputs.serviceConfig };
};

const receiptText = (value: unknown): string => JSON.stringify(value ?? {});

describe("入口并一·第 15 段（checkpoint_eval）判据先行（现状应红）", () => {
  it("P-基6：训练完成后第 15 段带评估配置 → 出一次评估放行卡、放行账本多一行、编排起了，回执说已启动并等叫醒", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeEntryPin(pin, "alive");
    const runId = freshRunId();
    const { serviceConfig } = seedDoneRun(root, runId);
    const card = recordCardCtx("confirm");
    const ledgerBefore = releaseLedgerLines().length;
    const orchName = resolveLaunchSessionName(evalOrchSessionBase(runId));
    let result: Record<string, unknown> | undefined;
    try {
      result = await mergedPipelineTool(root, pin, card.ctx).execute(
        { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root, eval_config: serviceConfig, env_profile: "fixture-real-profile" },
        execOf("p6"),
      );
      // 评估放行卡出了一次，问题 id 以 eval-release- 起
      expect(card.asked()).toBe(1);
      expect(card.lastId()).toMatch(/^eval-release-/);
      // 评估放行账本多一行
      expect(releaseLedgerLines().length).toBe(ledgerBefore + 1);
      // 编排起了（测试命名域里的评估编排会话在场）
      expect(tmuxTestOk(`has-session -t ${orchName}`)).toBe(true);
      // 回执：已启动、出过卡、下一步仍是本段（等叫醒后再调）
      expect(result?.["started"]).toBe(true);
      expect(result?.["card_shown"]).toBe(true);
      expect(result?.["next_stage"]).toBe("checkpoint_eval");
      expect(`${String(result?.["note"] ?? "")}${receiptText(result?.["user_summary"])}`).toContain("叫醒");
    } finally {
      tmuxTestOk(`kill-session -t ${orchName}`);
    }
  }, 180_000);

  it("P-基25：第 15 段不带评估配置 → 不出卡、不起编排，回执点名列出必填键并指路带上配置路径再调本段", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeEntryPin(pin, "alive");
    const runId = freshRunId();
    seedDoneRun(root, runId);
    const card = recordCardCtx("confirm");
    const orchName = resolveLaunchSessionName(evalOrchSessionBase(runId));
    const result = await mergedPipelineTool(root, pin, card.ctx).execute(
      { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root },
      execOf("p25"),
    );
    // 评估放行卡没出；编排没起
    expect(card.asked()).toBe(0);
    expect(tmuxTestOk(`has-session -t ${orchName}`)).toBe(false);
    // 回执带要写哪些必填项的说明与「写好后带上配置路径再调本段」
    const guidance = `${String(result?.["note"] ?? "")}${receiptText(result?.["user_summary"])}`;
    for (const key of ["run_id", "base_model_name", "tensor_parallel_size", "gpu_memory_utilization", "port", "mm_processor"]) {
      expect(guidance).toContain(key);
    }
    expect(guidance).toContain("配置路径");
    // 指路不点专用工具的名字
    expect(String(result?.["note"] ?? "")).not.toContain("atf_evaluate");
    expect(String(result?.["note"] ?? "")).not.toContain("atf_run_training");
    expect(String(result?.["note"] ?? "")).not.toContain("atf_analyze_badcases");
  }, 120_000);

  it("P-基8：评估完成（四件套全在、回灌件 state=eval_complete）→ 段通过，回执带指标摘要、四件套路径与下一段指路", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    const { runDir } = seedDoneRun(root, runId);
    seedEvalOutputs(runDir);
    const result = await stageOnlyTool(root).execute(
      { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root },
      execOf("p8"),
    );
    expect(result?.["ok"]).toBe(true);
    // 指标摘要：对象且有键，F1 在
    const metrics = result?.["metrics_summary"];
    expect(metrics !== null && typeof metrics === "object").toBe(true);
    expect(Object.keys(metrics as object).length).toBeGreaterThan(0);
    expect(receiptText(metrics)).toContain("f1");
    // 四件套路径（件名为键）
    const outputs = result?.["eval_outputs"] as Record<string, unknown> | undefined;
    expect(outputs !== null && typeof outputs === "object").toBe(true);
    for (const name of ["raw_predictions.jsonl", "metrics_summary.json", "badcases.jsonl", "indexes.csv"]) {
      expect(Object.keys(outputs as object)).toContain(name);
    }
    // 本轮目录名与下一段指路
    expect(String(result?.["eval_round"] ?? "")).toContain(ROUND);
    expect(result?.["next_stage"]).toBe("badcase_analysis");
  }, 120_000);

  it("P-基9：轮目录有编排失败块 → 段不通过，回执带失败块五个键；不许重试时说交给用户决定", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    const { runDir } = seedDoneRun(root, runId);
    seedEvalOutputs(runDir, {
      fourSet: false, ingest: false,
      block: {
        schema_version: "OrchestrationBlock/v1", block: "service_not_ready", detail: "服务在 1200s 内未就绪",
        attempts: 2, retry_forbidden: true, next_action: "检查 service.log 的报错，处理后重跑本脚本",
        diagnosis_hints: "编排日志与 service.log 在轮目录下", ts: "2026-12-03T03:18:50Z",
      },
    });
    const result = await stageOnlyTool(root).execute(
      { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root },
      execOf("p9"),
    );
    // 段不通过；不通过原因＝回执顶层 reason_codes 平铺（harness 动作）
    expect(result?.["ok"]).toBe(false);
    const reasonCodes9 = result?.["reason_codes"] as unknown;
    expect(Array.isArray(reasonCodes9)).toBe(true);
    expect(reasonCodes9).toContain("walkthrough_eval_blocked");
    // 失败块五个键在回执顶层
    const block = result?.["orchestration_block"] as Record<string, unknown> | undefined;
    for (const key of ["block", "detail", "attempts", "retry_forbidden", "next_action"]) {
      expect(block !== null && typeof block === "object" && key in block).toBe(true);
    }
    // retry_forbidden=true → 用户面说交给用户决定
    expect(receiptText(result?.["user_summary"])).toContain("交给用户决定");
  }, 120_000);

  it("P-基10①：状态件说等放行 → 不通过，回执说在等放行并带两处账本不是同一本的说明", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    const { runDir } = seedDoneRun(root, runId);
    seedEvalOutputs(runDir, { fourSet: false, ingest: false, waitingForStart: true });
    const result = await stageOnlyTool(root).execute(
      { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root },
      execOf("p10a"),
    );
    expect(result?.["ok"]).toBe(false);
    const reasonCodes10a = result?.["reason_codes"] as unknown;
    expect(Array.isArray(reasonCodes10a)).toBe(true);
    expect(reasonCodes10a).toContain("walkthrough_eval_waiting_for_release");
    expect(result?.["eval_state"]).toBe("waiting_for_release");
    // 用户面：在等放行＋两处账本不是同一本（片 0 口径），且不带内部码
    const summary = result?.["user_summary"] as { conclusion?: string } | undefined;
    expect(String(summary?.conclusion ?? "")).toContain("等放行");
    const summaryText = receiptText(summary);
    expect(summaryText).toContain("两处账本");
    expect(summaryText).toContain("同一本账");
    expect(summaryText).not.toContain("walkthrough_eval_waiting_for_release");
  }, 120_000);

  it("P-基10②：有轮目录、没有终局件、状态件没说等放行 → 不通过，说评估在跑", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    const { runDir } = seedDoneRun(root, runId);
    seedEvalOutputs(runDir, { fourSet: false, ingest: false });
    const result = await stageOnlyTool(root).execute(
      { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root },
      execOf("p10b"),
    );
    expect(result?.["ok"]).toBe(false);
    const reasonCodes10b = result?.["reason_codes"] as unknown;
    expect(Array.isArray(reasonCodes10b)).toBe(true);
    expect(reasonCodes10b).toContain("walkthrough_eval_running");
    expect(result?.["eval_state"]).toBe("running");
  }, 120_000);

  it("P-基11 完成现场：编排以 0 退出并写回灌件 → 发起会话收到一次「评估完成」叫醒；同一会话同一任务不重投", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeEntryPin(pin, "complete");
    const runId = freshRunId();
    const { serviceConfig } = seedDoneRun(root, runId);
    const card = recordCardCtx("confirm");
    const wakes: unknown[] = [];
    const orchName = resolveLaunchSessionName(evalOrchSessionBase(runId));
    try {
      const result = await mergedPipelineTool(root, pin, card.ctx).execute(
        { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root, eval_config: serviceConfig, env_profile: "fixture-real-profile" },
        execOf("p11a", (msg) => wakes.push(msg)),
      );
      // 编排确实起了（没有启动就没有叫醒可言——先自证启动面）
      expect(result?.["started"]).toBe(true);
      const registeredAt = Date.now();
      // 叫醒到达（夹具注入短间隔 EVAL_WAKE_POLL_MS——一两拍内应到）
      expect(await waitFor(() => wakes.length > 0, 30_000)).toBe(true);
      const wakeText = receiptText(wakes);
      expect(wakeText).toContain("评估完成");
      expect(wakeText).toContain("badcase_analysis");
      // 同一会话同一任务只投一次：等到多个拍间隔过后（注册后 ≥5 拍）仍是这一次
      await waitFor(() => Date.now() - registeredAt >= EVAL_WAKE_POLL_MS * 5, 30_000, 200);
      expect(wakes).toHaveLength(1);
    } finally {
      tmuxTestOk(`kill-session -t ${orchName}`);
    }
  }, 300_000);

  it("P-基11 失败现场：编排以非 0 退出并写失败块 → 发起会话收到「评估没起来」叫醒并带 detail", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeEntryPin(pin, "block");
    const runId = freshRunId();
    const { serviceConfig } = seedDoneRun(root, runId);
    const card = recordCardCtx("confirm");
    const wakes: unknown[] = [];
    const orchName = resolveLaunchSessionName(evalOrchSessionBase(runId));
    try {
      const result = await mergedPipelineTool(root, pin, card.ctx).execute(
        { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root, eval_config: serviceConfig, env_profile: "fixture-real-profile" },
        execOf("p11b", (msg) => wakes.push(msg)),
      );
      expect(result?.["started"]).toBe(true);
      expect(await waitFor(() => wakes.length > 0, 30_000)).toBe(true);
      const wakeText = receiptText(wakes);
      expect(wakeText).toContain("没起来");
      expect(wakeText).toContain("900s");
    } finally {
      tmuxTestOk(`kill-session -t ${orchName}`);
    }
  }, 240_000);
});

describe("P-基24 评估启动链第一步失败：回执带真因的人话（P-修14）", () => {
  /** 三个现场的公共种法：真内核输入＋训练完成（无 launch/train.sh——训练确认值缺席要两侧都缺）。
   *  返回回调里再按现场收尾（删确认值记录／删预算／删来源标注），改完的服务配置路径返回。 */
  const seedP24Scene = (root: string, runId: string): { runDir: string; serviceConfig: string } => {
    const { runDir, serviceConfig } = seedDoneRun(root, runId, { trainSh: false });
    // 服务配置去掉显式 max_model_len——推理窗口改走 Token 预算派生，预算缺失/缺来源才会暴露
    const config = JSON.parse(readFileSync(serviceConfig, "utf8")) as Record<string, unknown>;
    delete config["max_model_len"];
    writeFileSync(serviceConfig, JSON.stringify(config));
    return { runDir, serviceConfig };
  };

  realChainIt("P-基24① 缺训练确认值记录（经新入口）：错误码不是 machine_facts_missing，note 说缺的是什么，用户面不再说补端口/显存/绑卡", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    const { runDir, serviceConfig } = seedP24Scene(root, runId);
    rmSync(join(runDir, "config", "iteration-config", "iteration-config.json"), { force: true });
    const result = await mergedPipelineTool(root, KERNEL_DIR as string, { get: () => undefined }).execute(
      { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root, eval_config: serviceConfig, env_profile: "fixture-real-profile" },
      execOf("p24a"),
    );
    expect(result?.["error"]).toBe("eval_iteration_config_missing");
    expect(result?.["error"]).not.toBe("machine_facts_missing");
    expect(String(result?.["note"] ?? "")).toContain("训练确认值");
    expect(receiptText(result?.["user_summary"])).not.toContain("补端口");
  }, 180_000);

  realChainIt("P-基24② 缺 Token 预算（经新入口，回归锚）：错误码是 token_budget_missing，note 有那句人话，用户面不含补端口", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    const { runDir, serviceConfig } = seedP24Scene(root, runId);
    rmSync(join(runDir, "config", "token_budget.json"), { force: true });
    const result = await mergedPipelineTool(root, KERNEL_DIR as string, { get: () => undefined }).execute(
      { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root, eval_config: serviceConfig, env_profile: "fixture-real-profile" },
      execOf("p24b"),
    );
    expect(result?.["error"]).toBe("token_budget_missing");
    expect(String(result?.["note"] ?? "")).toContain("预算文件缺失");
    expect(receiptText(result?.["user_summary"])).not.toContain("补端口");
  }, 180_000);

  realChainIt("P-基24③ 预算缺来源标注（经新入口）：错误码不是 machine_facts_missing，note 说缺的是什么，用户面不再说补端口/显存/绑卡", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    const { runDir, serviceConfig } = seedP24Scene(root, runId);
    const budgetPath = join(runDir, "config", "token_budget.json");
    const budget = JSON.parse(readFileSync(budgetPath, "utf8")) as Record<string, unknown>;
    delete budget["provenance"];
    writeFileSync(budgetPath, JSON.stringify(budget));
    const result = await mergedPipelineTool(root, KERNEL_DIR as string, { get: () => undefined }).execute(
      { stage: "checkpoint_eval", run_id: runId, experiment: ENTRY_EXP, workspace_path: root, eval_config: serviceConfig, env_profile: "fixture-real-profile" },
      execOf("p24c"),
    );
    expect(result?.["error"]).toBe("token_budget_provenance_missing");
    expect(result?.["error"]).not.toBe("machine_facts_missing");
    expect(String(result?.["note"] ?? "")).toContain("来源");
    expect(receiptText(result?.["user_summary"])).not.toContain("补端口");
  }, 180_000);
});

/**
 * 入口并一（work/20261204-pipeline-entry-merge）判据先行——「按段推进」第 14 段（训练启动）
 * 与第 15 段的前序闸。
 *
 * 覆盖面（用例名以任务书条款号起头；条款见 docs/task-briefs/20261204-pipeline-entry-merge.md）：
 *   P-基1  启动件齐、训练未起：调 training_run 段 → 出训练启动卡一次（问题 id 以 launch-confirm-
 *          起），确认后放行账本多一行、tmux 起训练会话；回执 started/card_shown/next_stage=
 *          training_run，指路说「训练完成会叫醒，届时再调本段」；
 *   P-基2  无人值守档：不出卡、放行记录决定方 agent、照起训练；
 *   P-基3  训练完成（完成记录 ok＋步数达成）：段通过；回执 training_completion 带 steps_done/
 *          steps_expected/final_loss/checkpoint；next_stage=checkpoint_eval；
 *   P-基4  有目录但没完成三现场：①完成记录 failed（卡替身答「暂停，我要改参数」——用户取消
 *          不重起）；②status=ok 但步数未达；③完成记录不在、started.at 在（在跑）。断言段都
 *          不通过＋各自的事实键与指路（reason_codes 断回执顶层——harness 从内核摘要
 *          results[0] 平铺，约定 2026-12-04 更正）；
 *   P-基5  训练失败后再调本段（有人值守）：出卡一次（卡面带退出码与日志路径）、训练重起；
 *   P-基7  训练没完成就调 checkpoint_eval：不出卡、不起编排、next_stage=training_run
 *          （前序失败时取内核 raw_response.upstream_stage——约定 2026-12-04 补）；
 *   对抗   任务书「对抗用例」行，主会话 2026-12-04 裁定按无人值守档理解：完成记录 failed、
 *          无人值守档再调第 14 段 → 不出卡（card_shown=false）、直接重起、账上记 agent——
 *          有人值守的同一现场由 P-基5 管（出卡重起）。
 *
 * 判据先行基线（未改动的代码上应红，红因必须是断言失败）：P-基1/2/5/对抗红在「不出卡、
 * 不放行、不起训练」；P-基3/4 红在「目录非空就通过、回执无 training_completion 等事实键、
 * 无 next_stage 指路」；P-基7 红在 next_stage 缺席。
 *
 * 回执 ok 口径（主会话 2026-12-04 定）：按段推进真起了训练之后回执 ok 为真——不随内核段
 * 方法「未完成」的 exit 2 走（段未通过的码仍在 reason_codes；ok 为假会被外层记成失败、
 * 触发连续失败升级，模型也会当成出错重试，而启动训练是正常流程）；用户在卡上暂停、
 * 什么都没起时 ok 为假（P-基4①②）。
 *
 * 夹具：真内核驱动脚本（ATF_KERNEL_SOURCE 指内核工作区，经 tools/walkthrough_pipeline.py
 * 转发壳，与生产 pipelineCommand 同形态）；工作区手工搭 RunLayout/v3 canonical 最小盘面
 * （run.json＋datasets 登记面一份类＋splits 切分证据＋publish-ws-* 唯一目录＝training_run
 * 段前序三键的再水合源）；启动件照 trainingLaunchSingleEntry 的 seedLaunch/seedTrainSh
 * （替身 train.sh：DRY_RUN 校验遍＋真跑遍查放行账本写标记，真 tmux 跑 4 秒自退）；训练产物
 * 目录照实施记录第二节约定第 9 条造（completion.json/exit.code/started.at/trainer_state/
 * train_results/launch.json 的 log_dir/train-stdout.log/适配器闭集/checkpoint-* 目录/launch_manifest
 * 派预期步数）。卡替身＝提问通道收集问题原样问题；放行账本读替身内核登记的清单声明落点。
 *
 * 装配形态：buildPipelineTool(ctx, pipelineCommand, timeout) 与生产 index.ts:231 同款三参。
 * P-修8 落地若按实现方案第三节 harness 仓第 1 条「装配时注入」给本工厂加执行体参数，本行随
 * index.ts 同步更新即可——下面的判据断言只钉回执键、卡、账本、tmux，不钉构造形态。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPipelineTool } from "../../packages/extensions/atf-tools/src/pipelineFace.js";
import { executeTrainingStart } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { evalOrchSessionBase, registerCompletionWriter, releaseSubjectShaOf, resolveLaunchSessionName, trainingSessionBase } from "@atf/dsh-atf-core";
import { readReleaseLedger, type StubAskQuestion } from "../fixtures/trainingLaunchStub.js";
import { guardTrainingLock } from "../fixtures/trainingLock.js";
import { tmuxTestOk } from "../fixtures/tmuxTestSocket.js";

// 285 条 C5-③：注册断言用部分替身（importOriginal 保真其余导出）——真写者每 5 秒才一拍，
// 本文件用例生命周期内从不拍，替身与真行为在既有断言面上等价。
vi.mock("@atf/dsh-atf-core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@atf/dsh-atf-core")>();
  return { ...actual, registerCompletionWriter: vi.fn(() => () => {}) };
});

// 批㊶-K 同款：GPU 排队不等待真实窗口（窗口经配置注入，不依赖真机显卡）。
process.env["ATF_GPU_POLL_MS"] = "0";
// 真内核脚本被反复 spawn——不在内核工作区落 __pycache__（共享工作区，不添杂物）。
process.env["PYTHONDONTWRITEBYTECODE"] = "1";

const REAL_KERNEL_DIR = process.env["ATF_KERNEL_SOURCE"];
const kernelScript = REAL_KERNEL_DIR === undefined ? null : join(REAL_KERNEL_DIR, "tools", "walkthrough_pipeline.py");
const KERNEL_CMD = kernelScript !== null && existsSync(kernelScript) ? `python3 ${kernelScript}` : null;
const KERNEL_SKIP_NOTE = KERNEL_CMD === null ? "【跳过：未设 ATF_KERNEL_SOURCE 或内核转发壳不在场】" : "";

type Tool = { execute: (args: Record<string, unknown>, exec: unknown) => Promise<Record<string, unknown>> };
type Receipt = Record<string, unknown>;

/** 装配形态照生产 index.ts:231（buildPipelineTool 四参——deps 注入抽出的真执行体，照
 *  index.ts 的传法传函数闭包；cfg 照 trainingLaunchSingleEntry 的 helper 同款，
 *  canonicalRoots 指本次工作区——执行体按 canonical 实验树解析 run 目录）。 */
const pipelineToolOf = (ctx: { get(service: string): unknown }, ws: string): Tool =>
  buildPipelineTool(ctx, KERNEL_CMD as string, 120_000, {
    startTraining: (args, exec) => executeTrainingStart(ctx, {
      runsRoot: ws, logDir: join(ws, "train-logs"), kernelDir: REAL_KERNEL_DIR as string, ctx, canonicalRoots: [ws],
    }, args, exec),
  }) as unknown as Tool;

const tempRoots: string[] = [];
const runIds: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "pem-training-run-"));
  tempRoots.push(root);
  return root;
};

/** 等本文件的训练会话消失（替身脚本真跑遍约 4 秒自退），退不出就按名清掉——不留 tmux 会话。 */
const awaitSessionGone = async (name: string): Promise<void> => {
  const deadline = Date.now() + 15_000;
  while (tmuxTestOk(`has-session -t ${name}`) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  tmuxTestOk(`kill-session -t ${name} 2>/dev/null`);
};
afterEach(async () => {
  for (const runId of runIds.splice(0)) await awaitSessionGone(launchName(runId));
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const launchName = (runId: string): string => resolveLaunchSessionName(trainingSessionBase(runId));
const evalName = (runId: string): string => resolveLaunchSessionName(evalOrchSessionBase(runId));

/** 无会话身份的 exec（档位两轴读不到＝guarded 档）。 */
const PLAIN_EXEC = { callId: "pem" };
/** 无人值守＝全自动预设 atf-unattended ＋ 沙箱 danger-full-access（trainingLaunchSingleEntry 同轴）。 */
const UNATTENDED_AXES = { preset: "atf-unattended", sandbox: "danger-full-access" } as const;
const SESSION_EXEC = { callId: "pem", agent: { session: { id: "sess-pem-training-run" } } };

/** 档位两轴＋两条通道都可观测的 ctx（trainingLaunchSingleEntry 的 tierCtx 同款注入）。
 *  asks 记每一次提问的原样问题。 */
const tierCtx = (
  axes: { preset: string | null; sandbox: string } = { preset: null, sandbox: "workspace-write" },
  opts: {
    answer?: string;
    onAsk?: (questions: ReadonlyArray<StubAskQuestion>) => void;
  } = {},
): { ctx: { get(service: string): unknown }; asks: ReadonlyArray<StubAskQuestion>[] } => {
  const asks: ReadonlyArray<StubAskQuestion>[] = [];
  const ctx = {
    get: (service: string) => {
      if (service === "permissionPresets") {
        return { current: () => "tier", resolve: () => ({ sandbox: axes.sandbox, approval: "ask" }) };
      }
      if (service === "sessionProjections") {
        return { stateOf: (_session: unknown, key: string) => (key === "agentPreset" ? axes.preset : key === "sandboxMode" ? axes.sandbox : undefined) };
      }
      if (service === "approval") {
        return { request: async () => "allowed-once" };
      }
      if (service === "userQuestions") {
        return {
          ask: async ({ questions }: { questions: ReadonlyArray<StubAskQuestion> }) => {
            asks.push(questions.map((question) => ({ ...question })));
            opts.onAsk?.(questions);
            return {
              answers: questions.map((question) => ({
                id: question.id,
                selected: [opts.answer ?? "确认启动"],
                custom: "",
              })),
            };
          },
        };
      }
      return undefined;
    },
  };
  return { ctx, asks };
};

interface PemFixture {
  ws: string;
  runId: string;
  runDir: string;
  launchDir: string;
  trainingDir: string;
  logDir: string;
  trainSh: string;
  configPath: string;
  manifestPath: string;
  ledger: string;
  marker: string;
  execLog: string;
}

/** RunLayout/v3 冻结骨架（run.json 的 dirs 声明闭集——内核 _declared_dirs 校验面）。 */
const RUN_LAYOUT_V3_DIRS = [
  "config", "config/iteration-config", "config/experiment-setup", "config/bootstrap",
  "data", "data/variants", "data/l1", "data/risk-signals",
  "stage", "launch", "training", "eval",
  "analysis", "analysis/decisions", "analysis/journal", "analysis/verification",
  "publish", "publish/models", "runtime", "runtime/webui", "runtime/loop",
];

/** 训练完成检查的适配器 11 文件闭集（内核 build_train_completion_check.py ADAPTER_FILE_SET 同单）。 */
const ADAPTER_FILES = [
  "adapter_config.json", "adapter_model.safetensors", "added_tokens.json",
  "chat_template.jinja", "merges.txt", "special_tokens_map.json", "tokenizer.json",
  "tokenizer_config.json", "vocab.json", "preprocessor_config.json", "video_preprocessor_config.json",
];

/** 预期步数（实施记录第二节约定第 9 条）：epochs × ceil(train_samples / global_batch)。
 *  2 × ceil(8/4) = 4 步；completed 现场步数达 4，incomplete/running 现场步数 2。 */
const EXPECTED_STEPS = 4;

let nextPort = 40_121;
let nextRunSeq = 0;

/** 一个可推进 training_run 段的任务目录（RunLayout/v3 canonical）＋可启动的启动件：
 *  run.json 合法身份；datasets/walkthrough-pl@<pin12> 唯一登记类（内核 doc-type 推断单源）；
 *  splits/walkthrough-pl/split_manifest.json（row_digest≥40＝commit_pin 再水合源）；
 *  publish-ws-x 唯一在场（publish_ws 再水合源）；launch/train.sh 替身＋启动清单（指纹、账本、
 *  summary_card/global_batch 派预期步数）＋iteration-config 与 TRAIN_CMD 同值（方案对账过闸）；
 *  prelaunch 报告。training/ 不建——启动前现场（P-基1/2）。 */
const seedPipelineRun = async (): Promise<PemFixture> => {
  const runId = `pem-r${(nextRunSeq += 1)}`;
  const ws = tempRoot();
  const runDir = join(ws, "experiments", "exp-1", runId);
  const launchDir = join(runDir, "launch");
  const trainingDir = join(runDir, "training");
  mkdirSync(join(runDir, "config", "iteration-config"), { recursive: true });
  mkdirSync(launchDir, { recursive: true });
  mkdirSync(join(runDir, "stage"), { recursive: true });
  mkdirSync(join(runDir, "publish-ws-x"), { recursive: true });
  mkdirSync(join(ws, "datasets", "walkthrough-pl@0123456789ab"), { recursive: true });
  mkdirSync(join(ws, "splits", "walkthrough-pl"), { recursive: true });
  writeFileSync(join(runDir, "run.json"), `${JSON.stringify({
    layout_version: "RunLayout/v3",
    workspace_id: "pem-ws",
    run_id: runId,
    experiment_id: "exp-1",
    created_at: "2026-12-04T00:00:00Z",
    dirs: RUN_LAYOUT_V3_DIRS,
  }, null, 1)}\n`);
  writeFileSync(join(ws, "splits", "walkthrough-pl", "split_manifest.json"), `${JSON.stringify({
    row_digest: "a".repeat(64),
    total: 8,
  }, null, 1)}\n`);
  const modelDir = join(ws, "models", "fake-model");
  mkdirSync(modelDir, { recursive: true });
  writeFileSync(join(modelDir, "config.json"), "{}\n");
  const configPath = join(runDir, "config", "iteration-config", "iteration-config.json");
  writeFileSync(configPath, `${JSON.stringify({
    schema_version: "IterationConfig/v1",
    base_model: { path: modelDir },
    output: { run_name: runId },
    training: { learning_rate: "1e-4", num_train_epochs: 2, per_device_train_batch_size: 2, nproc_per_node: 1 },
  }, null, 1)}\n`);
  const ledger = join(ws, "approval-ledger", "training-release.jsonl");
  const marker = join(launchDir, "release-marker.txt");
  const execLog = join(launchDir, "exec-log.txt");
  const port = nextPort;
  nextPort += 1;
  const trainSh = join(launchDir, "train.sh");
  const subject = await releaseSubjectShaOf(readFileSync(configPath));
  writeFileSync(trainSh, [
    "#!/bin/bash",
    `export MASTER_PORT=\${MASTER_PORT:-${port}}`,
    "export NPROC_PER_NODE=1",
    `TRAIN_DIR='${launchDir}'`,
    `RELEASE_SUBJECT='${subject}'`,
    `export ATF_APPROVAL_LEDGER='${ledger}'`,
    `echo "\${DRY_RUN:-0}" >> '${execLog}'`,
    `if [ "\${DRY_RUN:-0}" = "1" ]; then echo 'ADMISSION=pass keys=1'; exit 0; fi`,
    // 放行闸口径同真 train.sh：账本里有本配置 subject 的记录才算放行；结果落标记文件供断言
    `if grep -q '"subject_sha256": *"'"\${RELEASE_SUBJECT}"'"' "\${ATF_APPROVAL_LEDGER}" 2>/dev/null; then echo recorded > '${marker}'; else echo missing > '${marker}'; fi`,
    "TRAIN_CMD=( '--learning_rate' '1e-4' '--num_train_epochs' '2' '--per_device_train_batch_size' '2' )",
    "echo 'SHA=pass entries=1'",
    "echo 'ADMISSION=pass keys=1'",
    "sleep 4",
    "exit 0",
  ].join("\n") + "\n");
  writeFileSync(join(launchDir, "prelaunch-report.md"), "# 训练前报告\n");
  // 启动清单：登记面两键（指纹与账本——启动执行体读）＋预期步数三键（内核段方法读——约定第 9 条）
  const manifestPath = join(launchDir, "launch_manifest.json");
  writeFileSync(manifestPath, `${JSON.stringify({
    iteration_config_sha256: subject,
    approval_ledger: ledger,
    summary_card: { epochs: 2, train_samples: 8 },
    global_batch: 4,
  }, null, 1)}\n`);
  runIds.push(runId);
  return { ws, runId, runDir, launchDir, trainingDir, logDir: join(trainingDir, "logs"), trainSh, configPath, manifestPath, ledger, marker, execLog };
};

/** 训练产物目录现场（实施记录第二节约定第 9 条＋completion.ts 的记录形态）。
 *  - completed：ok＋步数达预期＋loss＋checkpoint＋适配器闭集＋日志含 Training completed；
 *  - failed：completion failed／exit.code 1／日志带致命错；
 *  - incomplete：ok＋exit 0 但步数未达（退出码 0 却没跑够——早停形态）；
 *  - running：完成记录不在、exit.code 不在、started.at 在（内核判「在跑」的自己的文件）＋步数 2。 */
const seedTrainingDir = (f: PemFixture, scene: "completed" | "failed" | "incomplete" | "running"): void => {
  mkdirSync(f.logDir, { recursive: true });
  const steps = scene === "completed" ? EXPECTED_STEPS : 2;
  if (scene !== "running") {
    writeFileSync(join(f.trainingDir, "exit.code"), scene === "failed" ? "1" : "0");
    writeFileSync(join(f.trainingDir, "completion.json"), `${JSON.stringify({
      status: scene === "failed" ? "failed" : "ok",
      exit_code: scene === "failed" ? 1 : 0,
      checkpoint: join(f.trainingDir, `checkpoint-${steps}`),
      started: "2026-12-04T09:00:00Z",
      finished: "2026-12-04T09:10:00Z",
    }, null, 1)}\n`);
  }
  writeFileSync(join(f.trainingDir, "started.at"), "2026-12-04T09:00:00Z");
  writeFileSync(join(f.trainingDir, "launch.json"), `${JSON.stringify({ log_dir: f.logDir }, null, 1)}\n`);
  writeFileSync(join(f.trainingDir, "trainer_state.json"), `${JSON.stringify({
    global_step: steps, epoch: steps / EXPECTED_STEPS * 2, max_steps: EXPECTED_STEPS,
  }, null, 1)}\n`);
  writeFileSync(join(f.trainingDir, "train_results.json"), `${JSON.stringify({
    train_loss: scene === "completed" ? 0.431 : 0.812, epoch: steps / EXPECTED_STEPS * 2,
  }, null, 1)}\n`);
  mkdirSync(join(f.trainingDir, `checkpoint-${steps}`), { recursive: true });
  for (const name of ADAPTER_FILES) {
    writeFileSync(join(f.trainingDir, `checkpoint-${steps}`, name), "{}\n");
  }
  if (scene === "completed") {
    // 完成判据（内核 check_run）：最终适配器闭集在训练输出目录根
    for (const name of ADAPTER_FILES) writeFileSync(join(f.trainingDir, name), "{}\n");
    writeFileSync(join(f.logDir, "train-stdout.log"), "epoch 1/2 done\nTraining completed successfully.\n");
  } else if (scene === "incomplete") {
    writeFileSync(join(f.logDir, "train-stdout.log"), "Training completed successfully.\n");
  } else if (scene === "failed") {
    writeFileSync(join(f.logDir, "train-stdout.log"), "Traceback (most recent call last):\nRuntimeError: CUDA out of memory\n");
  } else {
    writeFileSync(join(f.logDir, "train-stdout.log"), "epoch 1/2 ... 50%\n");
  }
};

const runStage = async (
  ctx: { get(service: string): unknown },
  f: PemFixture,
  stage: string,
  exec: unknown = PLAIN_EXEC,
): Promise<Receipt> => {
  const tool = pipelineToolOf(ctx, f.ws);
  return await tool.execute({ stage, run_id: f.runId, workspace_path: f.ws }, exec);
};

const noteOf = (receipt: Receipt): string => String(receipt["note"] ?? "");
/** 指路文字面（约定第 4 条：note 与 user_summary.next——不含 how_to_fix 等其余键）。 */
const guidanceTextOf = (receipt: Receipt): string =>
  noteOf(receipt) + "\n" + JSON.stringify(receipt["user_summary"] ?? {});

/** 判据先行的红要能自证现状：主断言失败时失败消息里带上现状回执的关键键。
 *  reason_codes 读回执顶层（harness 从内核摘要 results[0] 平铺——约定 2026-12-04 更正）。 */
const receiptSnapshot = (receipt: Receipt): string =>
  JSON.stringify({
    ok: receipt["ok"],
    exit_code: receipt["exit_code"],
    reason_codes: receipt["reason_codes"] ?? null,
    started: receipt["started"],
    card_shown: receipt["card_shown"],
    next_stage: receipt["next_stage"],
    note: receipt["note"],
  });

describe("P-基1／P-基2——启动件齐、训练未起：出卡放行起训练；无人值守不出卡记 agent", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it.skipIf(KERNEL_CMD === null)(`P-基1 有人值守：调 training_run 段出训练启动卡一次，确认后放行、起训练，回执说完成会叫醒${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    const observed = tierCtx({ preset: null, sandbox: "workspace-write" }, { answer: "确认启动" });
    const before = readReleaseLedger(f.ledger).length;
    const receipt = await runStage(observed.ctx, f, "training_run");
    // 训练启动卡出了一次，问题 id 以 launch-confirm- 起
    expect(observed.asks, `现状回执快照：${receiptSnapshot(receipt)}`).toHaveLength(1);
    const questionIds = observed.asks.flatMap((questions) => questions.map((question) => question.id));
    expect(questionIds[0]?.startsWith("launch-confirm-")).toBe(true);
    // 训练放行账本多一行
    const rows = readReleaseLedger(f.ledger);
    expect(rows).toHaveLength(before + 1);
    expect(rows[rows.length - 1]).toMatchObject({ gate: "training_release", decision: "approved", decided_by: "user" });
    // tmux 起了训练会话；替身脚本真跑遍读到放行记录
    expect(tmuxTestOk(`has-session -t ${launchName(f.runId)}`)).toBe(true);
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded");
    // 回执：段 ok 为真（主会话 2026-12-04 定——训练起了是正常流程，ok 不随段方法的 exit 2 走）、
    // 已启动、出过卡、下一段还是本段（等叫醒）
    expect(receipt["ok"]).toBe(true);
    expect(receipt["started"]).toBe(true);
    expect(receipt["card_shown"]).toBe(true);
    expect(receipt["next_stage"]).toBe("training_run");
    // 指路含关键词：训练完成会叫醒，届时再调本段（不断言全文）
    const guidance = guidanceTextOf(receipt);
    expect(guidance).toContain("叫醒");
    expect(guidance).toContain("training_run");
  }, 120_000);

  it.skipIf(KERNEL_CMD === null)(`P-基2 无人值守档：不出卡、放行记录决定方是 agent、照起训练${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    const observed = tierCtx(UNATTENDED_AXES, { answer: "确认启动" });
    const receipt = await runStage(observed.ctx, f, "training_run", SESSION_EXEC);
    // 卡没出
    expect(observed.asks).toHaveLength(0);
    expect(receipt["card_shown"] === true).toBe(false);
    // 放行记录的决定方是 agent；训练起了
    const rows = readReleaseLedger(f.ledger);
    expect(rows, `现状回执快照：${receiptSnapshot(receipt)}`).toHaveLength(1);
    expect(rows[0]).toMatchObject({ gate: "training_release", decision: "approved", decided_by: "agent" });
    expect(tmuxTestOk(`has-session -t ${launchName(f.runId)}`)).toBe(true);
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded");
    expect(receipt["started"]).toBe(true);
    expect(receipt["next_stage"]).toBe("training_run");
  }, 120_000);
});

describe("P-基3——训练完成：段通过、回执带完成事实、指 checkpoint_eval", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it.skipIf(KERNEL_CMD === null)(`P-基3 完成记录 ok 且步数达成：段通过，回执 training_completion 带步数/loss/checkpoint，指 checkpoint_eval${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    seedTrainingDir(f, "completed");
    const observed = tierCtx({ preset: null, sandbox: "workspace-write" }, { answer: "确认启动" });
    const receipt = await runStage(observed.ctx, f, "training_run");
    // 段通过；通过不出卡
    expect(receipt["ok"]).toBe(true);
    expect(observed.asks).toHaveLength(0);
    // 完成事实键（实施记录第二节约定第 2 条）：步数、预期步数、最终 loss、checkpoint
    expect(receipt["training_completion"]).toMatchObject({
      status: "ok",
      exit_code: 0,
      steps_done: EXPECTED_STEPS,
      steps_expected: EXPECTED_STEPS,
      final_loss: 0.431,
    });
    expect(String((receipt["training_completion"] as Record<string, unknown> | undefined)?.["checkpoint"] ?? "")).toContain("checkpoint-4");
    // 指路是下一段
    expect(receipt["next_stage"]).toBe("checkpoint_eval");
  }, 120_000);
});

describe("P-基4——有目录但没完成：三个现场都不通过", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it.skipIf(KERNEL_CMD === null)(`P-基4① 完成记录 failed：段不通过，回执带失败事实与退出码、diagnose 指路；用户答暂停不重起${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    seedTrainingDir(f, "failed");
    // 正常卡替身、答「暂停，我要改参数」——卡出不出与卡面内容不在本条断言（P-基5 管）
    const observed = tierCtx({ preset: null, sandbox: "workspace-write" }, { answer: "暂停，我要改参数" });
    const receipt = await runStage(observed.ctx, f, "training_run");
    expect(receipt["ok"]).toBe(false);
    // 顶层 reason_codes（harness 从内核摘要 results[0] 平铺——约定 2026-12-04 更正）
    expect(receipt["reason_codes"]).toContain("walkthrough_training_failed");
    expect(receipt["training_completion"]).toMatchObject({ status: "failed", exit_code: 1 });
    expect(guidanceTextOf(receipt)).toContain("diagnose");
    // 用户答了暂停——不起训练
    expect(receipt["started"] === true).toBe(false);
  }, 120_000);

  it.skipIf(KERNEL_CMD === null)(`P-基4② status=ok 但步数未达：段不通过，回执带实际步数与预期步数${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    seedTrainingDir(f, "incomplete");
    const observed = tierCtx({ preset: null, sandbox: "workspace-write" }, { answer: "暂停，我要改参数" });
    const receipt = await runStage(observed.ctx, f, "training_run");
    expect(receipt["ok"]).toBe(false);
    // 顶层 reason_codes（harness 从内核摘要 results[0] 平铺）
    expect(receipt["reason_codes"]).toContain("walkthrough_training_incomplete");
    expect(receipt["training_completion"]).toMatchObject({ status: "ok", exit_code: 0, steps_done: 2, steps_expected: EXPECTED_STEPS });
    // 用户答了暂停——不起训练（卡面不在本条断言，P-基5 管）
    expect(receipt["started"] === true).toBe(false);
  }, 120_000);

  it.skipIf(KERNEL_CMD === null)(`P-基4③ 完成记录不在、started.at 在（训练在跑）：段不通过，回执说在跑并带已跑步数${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    seedTrainingDir(f, "running");
    const observed = tierCtx({ preset: null, sandbox: "workspace-write" });
    const receipt = await runStage(observed.ctx, f, "training_run");
    expect(receipt["ok"]).toBe(false);
    // 顶层 reason_codes（harness 从内核摘要 results[0] 平铺）
    expect(receipt["reason_codes"]).toContain("walkthrough_training_running");
    // 已跑步数与预期步数（内核状态文件在才有——约定第 2 条）
    expect(receipt["steps_done"]).toBe(2);
    expect(receipt["steps_expected"]).toBe(EXPECTED_STEPS);
    // 在跑不起训练、不出卡
    expect(observed.asks).toHaveLength(0);
    expect(Boolean(receipt["started"])).toBe(false);
    expect(tmuxTestOk(`has-session -t ${launchName(f.runId)}`)).toBe(false);
  }, 120_000);
});

describe("P-基5——训练失败后再调本段：出卡重起，卡面带上次失败的事实", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it.skipIf(KERNEL_CMD === null)(`P-基5 完成记录 failed 再调 training_run：出卡一次（卡面带退出码与日志路径），确认后训练重起${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    seedTrainingDir(f, "failed");
    const observed = tierCtx({ preset: null, sandbox: "workspace-write" }, { answer: "确认启动" });
    const receipt = await runStage(observed.ctx, f, "training_run");
    // 卡出了一次
    expect(observed.asks, `现状回执快照：${receiptSnapshot(receipt)}`).toHaveLength(1);
    const question = observed.asks[0]?.[0];
    expect(question?.id.startsWith("launch-confirm-")).toBe(true);
    // 卡面带上次失败的事实：退出码与日志路径
    const cardText = JSON.stringify([question?.question ?? "", question?.detail ?? ""]);
    expect(/退出码|exit_code/.test(cardText)).toBe(true);
    expect(cardText).toContain(f.logDir);
    // 确认后：放行、重起；段 ok 为真（主会话 2026-12-04 定——训练起了是正常流程）
    expect(readReleaseLedger(f.ledger)).toHaveLength(1);
    expect(tmuxTestOk(`has-session -t ${launchName(f.runId)}`)).toBe(true);
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded");
    expect(receipt["ok"]).toBe(true);
    expect(receipt["started"]).toBe(true);
    expect(receipt["card_shown"]).toBe(true);
    expect(receipt["card_answer"]).toBe("确认启动");
  }, 120_000);
});

describe("P-基7——训练没完成就调第 15 段：不出卡、不起编排、指回第 14 段", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it.skipIf(KERNEL_CMD === null)(`P-基7 训练没起（training/ 不存在）调 checkpoint_eval：不出卡不起编排，next_stage 是 training_run${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    const observed = tierCtx({ preset: null, sandbox: "workspace-write" }, { answer: "确认启动" });
    const receipt = await runStage(observed.ctx, f, "checkpoint_eval");
    // 段不通过（前序检查拦）；不出卡、不起编排
    expect(receipt["ok"]).toBe(false);
    expect(observed.asks).toHaveLength(0);
    expect(Boolean(receipt["started"])).toBe(false);
    expect(tmuxTestOk(`has-session -t ${evalName(f.runId)}`)).toBe(false);
    // 指回第 14 段
    expect(receipt["next_stage"]).toBe("training_run");
  }, 120_000);

  it.skipIf(KERNEL_CMD === null)(`P-基7 完成记录 failed（training/ 非空）调 checkpoint_eval：不出卡不起编排，next_stage 是 training_run${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    seedTrainingDir(f, "failed");
    const observed = tierCtx({ preset: null, sandbox: "workspace-write" }, { answer: "确认启动" });
    const receipt = await runStage(observed.ctx, f, "checkpoint_eval");
    expect(receipt["ok"]).toBe(false);
    expect(observed.asks).toHaveLength(0);
    expect(Boolean(receipt["started"])).toBe(false);
    expect(tmuxTestOk(`has-session -t ${evalName(f.runId)}`)).toBe(false);
    expect(receipt["next_stage"]).toBe("training_run");
  }, 120_000);
});

describe("对抗——完成记录 failed、无人值守档再调第 14 段：不出卡直接重起（主会话 2026-12-04 裁定；有人值守同一现场由 P-基5 管）", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it.skipIf(KERNEL_CMD === null)(`对抗 无人值守档：第 14 段不通过、不出卡（card_shown=false）、直接重起、放行账本记 agent${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    seedTrainingDir(f, "failed");
    const observed = tierCtx(UNATTENDED_AXES, { answer: "确认启动" });
    const receipt = await runStage(observed.ctx, f, "training_run", SESSION_EXEC);
    // 段不通过但训练直接重起——ok 为真（主会话 2026-12-04 定；码仍在 reason_codes）。
    // 现状首红点在后一条 card_shown（目录非空就通过，回执无该键）
    expect(receipt["ok"]).toBe(true);
    // 不出卡
    expect(observed.asks).toHaveLength(0);
    expect(receipt["card_shown"]).toBe(false);
    // 直接重起：放行账本多一行且决定方是 agent、tmux 训练会话在
    const rows = readReleaseLedger(f.ledger);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ gate: "training_release", decision: "approved", decided_by: "agent" });
    expect(tmuxTestOk(`has-session -t ${launchName(f.runId)}`)).toBe(true);
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded");
    expect(receipt["started"]).toBe(true);
  }, 120_000);
});

describe("第 14 段把任务目录传给启动执行体——工作区未在宿主注册、不在运行根下也走到确认卡（上线预演带出的事实）", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it.skipIf(KERNEL_CMD === null)(`工作区既不在运行根下、也没注册（canonicalRoots 空）：段调训练启动段仍走到确认卡，答暂停后训练没起${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    // 执行体的运行根指另一个空目录（本工作区不在其下）、canonicalRoots 空（工作区未注册）
    // ——旧的三档解析（注册工作区→运行根平铺→桶）全落空；第 14 段把自己解析出的任务目录（run_dir）带给
    // 执行体后按段推进手里的同一个任务目录落位，走到确认卡。
    const otherRunsRoot = tempRoot();
    const observed = tierCtx({ preset: null, sandbox: "workspace-write" }, { answer: "暂停，我要改参数" });
    const tool = buildPipelineTool(observed.ctx, KERNEL_CMD as string, 120_000, {
      startTraining: (args, exec) => executeTrainingStart(observed.ctx, {
        runsRoot: otherRunsRoot, logDir: join(otherRunsRoot, "train-logs"), kernelDir: REAL_KERNEL_DIR as string, ctx: observed.ctx, canonicalRoots: [],
      }, args, exec),
    }) as unknown as Tool;
    const receipt = await tool.execute({ stage: "training_run", run_id: f.runId, workspace_path: f.ws }, PLAIN_EXEC);
    // 确认卡出了一次（问题 id 以 launch-confirm- 起——走到了确认卡，不是被 iteration_config_missing 拒在卡前）
    expect(observed.asks, `现状回执快照：${receiptSnapshot(receipt)}`).toHaveLength(1);
    const questionIds = observed.asks.flatMap((questions) => questions.map((question) => question.id));
    expect(questionIds[0]?.startsWith("launch-confirm-")).toBe(true);
    // 卡替身答暂停：训练没起、卡出了
    expect(receipt["started"]).toBe(false);
    expect(receipt["card_shown"]).toBe(true);
  }, 120_000);
});

describe("285 条——启动成功出口注册完成记录写者（registerCompletionWriter）", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it.skipIf(KERNEL_CMD === null)(`启动成功出口注册写者：registerCompletionWriter 以 (runDir, 5000, 150) 调用一次${KERNEL_SKIP_NOTE}`, async () => {
    const f = await seedPipelineRun();
    const observed = tierCtx(UNATTENDED_AXES, { answer: "确认启动" });
    const receipt = await runStage(observed.ctx, f, "training_run", SESSION_EXEC);
    expect(receipt["started"]).toBe(true);
    expect(vi.mocked(registerCompletionWriter)).toHaveBeenCalledTimes(1);
    const call = vi.mocked(registerCompletionWriter).mock.calls[0];
    expect(call?.[0]).toBe(f.runDir);
    expect(call?.[1]).toBe(5_000);
    expect(call?.[2]).toBe(150);
  }, 120_000);
});

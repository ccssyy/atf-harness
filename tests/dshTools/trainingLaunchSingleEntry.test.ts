/**
 * 训练启动并成一个执行体（work/20261129-training-launch-single-entry）对抗用例——「启动训练」
 * （atf_run_training）自己：确认 → 登记放行记录 → 启动；以及它前面的那一步：训练准备的装配。
 *
 * 覆盖面（用例名以任务书条款号起头）：
 *   L-基1  启动训练先写放行记录（有人值守：用户在确认卡上确认 → 替身脚本读到记录、账本新增一行）；
 *   L-基2  找不到训练配置不启动（不执行脚本、不写记录、回执带两条改法）；
 *   L-修1  登记的位置与失败处置（登记失败不启动／指纹不一致不启动／重复启动不新增行／回执带结果）；
 *   L-修9  有人值守只留一张确认卡（两个档各一张；几块内容＋三句话；零审批请求；暂停与通道故障不启动；
 *          有倍率账时卡上有单据清单、各类行数×倍率、数据装配随机种子；训练随机种子取自启动脚本的 --seed；
 *          参数表带 DeepSpeed 档位与量化方式——训练配置里有才出，量化两项配置里没有时取启动脚本的命令行）；
 *   L-修10 无人值守档（不出卡、agent 决定并记账；同一任务已有训练在跑时不启动、不清场）；
 *   L-修10 同一任务的训练在跑、占着主端口时再启动：先问后清（确认卡如实说、不先终止在跑的训练；
 *          请示同意后清旧会话并确认端口让出，然后才登记放行；请示未通过时在跑训练的日志也不被轮转；
 *          无人值守档不终止在跑的训练；没有同任务会话的残留照旧清）；
 *   L-修2／L-修10 显卡排队——窗口命中后的再确认（无人值守档不出卡、有人值守再确认一次、等待被中止不启动）；
 *   L-修11／L-基4／L-基7 训练准备的装配：倍率与随机种子、装配前检查、传了倍率没装配时不生效；
 *          两条端到端（多类带倍率／一类）各走「训练准备带装配 → 启动训练」；
 *   L-基3／L-拓1／L-拓3 检索断言（两个工具名、执行底座、登记命令的调用点各只有该有的那些）。
 *
 * 夹具：启动脚本用替身（DRY_RUN 遍打印 ADMISSION=pass 即退；真跑遍先查放行账本、把结果写进
 * 标记文件，再按探活口径输出进料行、短暂存活后退出）；登记命令用替身内核（tests/fixtures/
 * trainingLaunchStub.ts）；段命令用替身（tests/fixtures/mock_pipeline_assemble.mjs——记录收到的
 * 参数并按内核装配的落点形态产件）；另有一条走真内核的端到端用例，内核仓根取 ATF_KERNEL_SOURCE。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executeTrainingStart, extractMasterPort, probePortOccupant } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { buildPipelineTool, OVERSAMPLE_NOTE_FILENAME } from "../../packages/extensions/atf-tools/src/pipelineFace.js";
import { readLaunchKpi, releaseSubjectShaOf, resolveLaunchSessionName, trainingSessionBase } from "@atf/dsh-atf-core";
import type { awaitGpuWindow } from "../../packages/extensions/atf-tools/src/gpuQueueFace.js";
import { launchConfirmCtx, readReleaseLedger, withAssemblableRun, writeStubKernel, type StubAskQuestion } from "../fixtures/trainingLaunchStub.js";
import { guardTrainingLock } from "../fixtures/trainingLock.js";
import { tmuxTest, tmuxTestOk } from "../fixtures/tmuxTestSocket.js";

// 批㊶-K：GPU 排队编排直启旁路（测试不等待真实 GPU 窗口——与 trainingFace.test.ts 同款）；
// 显卡排队那组用例自己临时打开（窗口经配置注入，不依赖真机显卡）。
process.env["ATF_GPU_POLL_MS"] = "0";

const MOCK_ASSEMBLE = join(import.meta.dirname, "..", "fixtures", "mock_pipeline_assemble.mjs");

const tempRoots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "tl-single-entry-"));
  tempRoots.push(root);
  return root;
};
const launchName = (): string => resolveLaunchSessionName(trainingSessionBase(RUN_ID));
const tmuxAbsent = (): boolean => !tmuxTestOk(`has-session -t ${launchName()}`);
/** 等本文件的训练会话消失（替身脚本真跑遍约 4 秒自退）。训练锁夹具把在场的训练域会话当真训练——
 *  不等它退干净，下一条用例的 beforeEach 就会被判「训练在跑」而跳过。 */
const awaitSessionGone = async (): Promise<void> => {
  const deadline = Date.now() + 15_000;
  while (!tmuxAbsent() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  tmuxTestOk(`kill-session -t ${launchName()} 2>/dev/null`);
};
afterEach(async () => {
  await awaitSessionGone();
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Tool = { execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>> };
type Receipt = Record<string, unknown>;
const RUN_ID = "r1";
/** 无会话身份的 exec（档位两轴读不到＝guarded 档）。 */
const plainExec = { callId: "tl" };
/** 有人值守的两个档（L-修9）：guarded＝未开完全权限；full-access＝完全权限但预设不是全自动。 */
const MANNED_TIERS = [
  { name: "guarded 档", preset: "standard", sandbox: "workspace-write" },
  { name: "full-access 档", preset: "standard", sandbox: "danger-full-access" },
] as const;
/** 无人值守＝全自动预设 atf-unattended ＋ 沙箱 danger-full-access。 */
const UNATTENDED_AXES = { preset: "atf-unattended", sandbox: "danger-full-access" } as const;
const sessionExec = { callId: "tl", agent: { session: { id: "sess-tl-single-entry" } } };
const noteOf = (receipt: Receipt): string => String(receipt["note"] ?? "");

/** 档位两轴＋两条通道都可观测的 ctx（tierCtxOutcome／AUTOPILOT_AXES 同款注入）。
 *  approvals 记每一次审批请求（本步有人值守应当零次）；asks 记每一次提问的原样问题。
 *  relaunchAnswer 是对重复启动请示（表单卡，proceed 填 yes 才算同意清理重启）的填空内容，
 *  缺省留空；onAsk 在每次提问被问到时调用（在那一刻观察现场）。 */
const tierCtx = (
  axes: { preset: string | null; sandbox: string },
  opts: {
    answer?: string;
    questions?: "ok" | "absent" | "throws";
    approval?: string;
    relaunchAnswer?: string;
    onAsk?: (questions: ReadonlyArray<StubAskQuestion>) => void;
  } = {},
): { ctx: { get(service: string): unknown }; approvals: string[]; asks: ReadonlyArray<StubAskQuestion>[] } => {
  const approvals: string[] = [];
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
        return { request: async (req: { reason: string }) => { approvals.push(req.reason); return opts.approval ?? "allowed-once"; } };
      }
      if (service === "userQuestions" && opts.questions !== "absent") {
        return {
          ask: async ({ questions }: { questions: ReadonlyArray<StubAskQuestion> }) => {
            if (opts.questions === "throws") throw new Error("card bridge down");
            asks.push(questions.map((question) => ({ ...question })));
            opts.onAsk?.(questions);
            return {
              answers: questions.map((question) => ({
                id: question.id,
                selected: [question.id.startsWith("double-launch-") ? (opts.relaunchAnswer ?? "") : (opts.answer ?? "确认启动")],
                custom: "",
              })),
            };
          },
        };
      }
      return undefined;
    },
  };
  return { ctx, approvals, asks };
};

interface LaunchFixture {
  root: string;
  runDir: string;
  launchDir: string;
  trainSh: string;
  /** 替身脚本真跑遍写的放行记录核查结果（recorded＝账本里有本配置的记录）。 */
  marker: string;
  /** 替身脚本每被 bash 执行一遍追加一行（内容＝当时的 DRY_RUN 值；校验遍记 "1"，真跑遍记 "0"）。 */
  execLog: string;
  /** 启动清单声明的放行账本（替身内核按 --approval-ledger 写到这里）。 */
  ledger: string;
  configPath: string;
  manifestPath: string;
  kernel: { kernelDir: string; ledger: string; script: string };
}

let nextPort = 39_621;

/** 一个可启动的任务目录：假模型目录＋config/iteration-config/iteration-config.json＋launch/ 下
 *  替身 train.sh（头里声明 TRAIN_DIR）、launch_manifest.json（声明指纹与账本）、prelaunch 报告。
 *  TRAIN_CMD 与训练配置同值——方案确认值对账通过后才到确认卡。 */
const seedLaunch = (root: string): LaunchFixture => {
  const runDir = join(root, RUN_ID);
  const launchDir = join(runDir, "launch");
  const configDir = join(runDir, "config", "iteration-config");
  const modelDir = join(root, "models", "fake-model");
  mkdirSync(launchDir, { recursive: true });
  mkdirSync(configDir, { recursive: true });
  mkdirSync(modelDir, { recursive: true });
  writeFileSync(join(modelDir, "config.json"), "{}\n");
  const configDoc = {
    schema_version: "IterationConfig/v1",
    base_model: { path: modelDir },
    output: { run_name: RUN_ID },
    training: { learning_rate: "1e-4", num_train_epochs: 3, per_device_train_batch_size: 2, nproc_per_node: 1 },
  };
  const configPath = join(configDir, "iteration-config.json");
  writeFileSync(configPath, `${JSON.stringify(configDoc, null, 1)}\n`);
  const ledger = join(root, "approval-ledger", "training-release.jsonl");
  return {
    root, runDir, launchDir, configPath, ledger,
    trainSh: join(launchDir, "train.sh"),
    marker: join(launchDir, "release-marker.txt"),
    execLog: join(launchDir, "exec-log.txt"),
    manifestPath: join(launchDir, "launch_manifest.json"),
    kernel: writeStubKernel(root),
  };
};

/** 写替身启动脚本与启动清单（指纹由导出的 releaseSubjectShaOf 算——与登记时的对拍同口径）。 */
const seedTrainSh = async (f: LaunchFixture, opts: { manifestSha?: string } = {}): Promise<string> => {
  const subject = await releaseSubjectShaOf(readFileSync(f.configPath));
  const port = nextPort;
  nextPort += 1;
  writeFileSync(f.trainSh, [
    "#!/bin/bash",
    `export MASTER_PORT=\${MASTER_PORT:-${port}}`,
    "export NPROC_PER_NODE=1",
    `TRAIN_DIR='${f.launchDir}'`,
    `RELEASE_SUBJECT='${subject}'`,
    `export ATF_APPROVAL_LEDGER='${f.ledger}'`,
    `echo "\${DRY_RUN:-0}" >> '${f.execLog}'`,
    `if [ "\${DRY_RUN:-0}" = "1" ]; then echo 'ADMISSION=pass keys=1'; exit 0; fi`,
    // 放行闸口径同真 train.sh：账本里有本配置 subject 的记录才算放行；结果落标记文件供断言
    `if grep -q '"subject_sha256": *"'"\${RELEASE_SUBJECT}"'"' "\${ATF_APPROVAL_LEDGER}" 2>/dev/null; then echo recorded > '${f.marker}'; else echo missing > '${f.marker}'; fi`,
    "TRAIN_CMD=( '--learning_rate' '1e-4' '--num_train_epochs' '3' '--per_device_train_batch_size' '2' )",
    "echo 'SHA=pass entries=1'",
    "echo 'ADMISSION=pass keys=1'",
    "sleep 4",
    "exit 0",
  ].join("\n") + "\n");
  writeFileSync(join(f.launchDir, "prelaunch-report.md"), "# 训练前报告\n");
  writeFileSync(f.manifestPath, `${JSON.stringify({
    iteration_config_sha256: opts.manifestSha ?? subject,
    approval_ledger: f.ledger,
  }, null, 1)}\n`);
  return subject;
};

/** 入口并一（2026-12-04）：start 分支已抽成导出执行体 executeTrainingStart——helper 直调它
 *  （ctx/cfg 与原 builder 入参同两个；用例本体一律经本 helper，回执键不变），工具入口薄壳
 *  的 start 动作退役后本面照绿。 */
const start = async (
  ctx: { get(service: string): unknown },
  f: LaunchFixture,
  kernelDir: string,
  exec: { agent?: unknown; callId?: string; signal?: unknown } = plainExec,
  awaitWindow?: typeof awaitGpuWindow,
): Promise<Receipt> => {
  const cfg = { runsRoot: f.root, logDir: join(f.root, "logs"), kernelDir, ctx, canonicalRoots: [], ...(awaitWindow !== undefined ? { awaitGpuWindow: awaitWindow } : {}) };
  return (await executeTrainingStart(ctx, cfg, { train_sh: f.trainSh, run_id: RUN_ID }, exec)).receipt;
};
const execLogOf = (f: LaunchFixture): string[] =>
  existsSync(f.execLog) ? readFileSync(f.execLog, "utf8").split("\n").filter((line) => line !== "") : [];

describe("L-基1／L-基2——启动训练先写放行记录；找不到训练配置不启动", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it("L-基1 有人值守：用户在确认卡上选确认启动 → 替身脚本读到放行记录、账本新增一行、决定方 user", async () => {
    const f = seedLaunch(tempRoot());
    const subject = await seedTrainSh(f);
    const result = await start(launchConfirmCtx(), f, f.kernel.kernelDir);
    expect(result["started"]).toBe(true);
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded"); // 启动时账本里已有本配置的记录
    const rows = readReleaseLedger(f.ledger);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ gate: "training_release", decision: "approved", decided_by: "user", subject_sha256: subject });
    expect(String(rows[0]?.["note"])).toBe("用户在启动训练的确认卡上确认"); // 备注是 harness 写死的那句
    expect(execLogOf(f)).toEqual(["1", "0"]); // 确认之后的校验遍＋登记之后的真跑遍，各恰一次
    expect((result["release"] as Record<string, unknown>).result).toBe("recorded");
    // 首次放行时间进了 KPI（launch-kpi.json）——登记放行记录成功之后写
    expect(typeof readLaunchKpi(f.runDir)?.first_launch_at).toBe("string");
  });

  it("L-基2 任务目录里没有训练配置 → 不执行启动脚本、不写放行记录，回执带两条改法", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    rmSync(f.configPath);
    let asks = 0;
    const ctx = launchConfirmCtx({ onAsk: () => { asks += 1; } });
    const result = await start(ctx, f, f.kernel.kernelDir);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("iteration_config_missing");
    expect(noteOf(result)).toContain("没找到训练配置");
    const fixes = result["how_to_fix"];
    expect(Array.isArray(fixes) && (fixes as string[]).length).toBeGreaterThanOrEqual(2);
    expect(execLogOf(f)).toEqual([]); // 脚本一次都没被执行
    expect(existsSync(f.ledger)).toBe(false); // 放行记录没写
    expect(asks).toBe(0); // 在确认卡之前就拒——不让用户白确认一遍
    expect(tmuxAbsent()).toBe(true);
  });

  it("L-基2 无人值守档下同样不启动：没有训练配置就不执行脚本、不写记录", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    rmSync(f.configPath);
    const tier = tierCtx(UNATTENDED_AXES);
    const result = await start(tier.ctx, f, f.kernel.kernelDir, sessionExec);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("iteration_config_missing");
    expect(execLogOf(f)).toEqual([]);
    expect(existsSync(f.ledger)).toBe(false);
  });
});

describe("L-修1——写放行记录：登记在所有启动前检查之后，写不成功就不启动", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it("L-修1 登记命令失败 → 不启动：回执带退出码与 stderr 尾部、至少两条改法；脚本只被执行过校验遍", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    // 登记命令以非零退出（账本被锁等现场）
    writeFileSync(f.kernel.script, "import sys\nsys.stderr.write('training-release ledger is locked\\n')\nsys.exit(3)\n");
    const result = await start(launchConfirmCtx(), f, f.kernel.kernelDir);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("release_record_failed");
    expect(result["exit_code"]).toBe(3);
    expect(String(result["stderr_tail"])).toContain("ledger is locked");
    expect(noteOf(result)).toContain("训练未启动");
    const fixes = result["how_to_fix"];
    expect(Array.isArray(fixes) && (fixes as string[]).length).toBeGreaterThanOrEqual(2);
    expect(execLogOf(f)).toEqual(["1"]); // 只有确认后的校验遍——没进 tmux
    expect(tmuxAbsent()).toBe(true);
    expect(readLaunchKpi(f.runDir)).toBeNull(); // 放行记录没写成——首次放行时间也不写
  });

  it("L-修1 训练配置与启动清单里的指纹不一致 → 不启动、不写记录", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f, { manifestSha: "0".repeat(64) });
    const result = await start(launchConfirmCtx(), f, f.kernel.kernelDir);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("launch_config_mismatch");
    expect(result["config_sha256"]).not.toBe("0".repeat(64));
    expect(existsSync(f.ledger)).toBe(false);
    expect(execLogOf(f)).toEqual(["1"]);
    expect(tmuxAbsent()).toBe(true);
  });

  it("L-修1 确认通过但预演校验不过 → 不写放行记录、不启动（登记在预演校验之后）", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    // 校验遍不过：DRY_RUN=1 时不给 ADMISSION=pass
    writeFileSync(f.trainSh, readFileSync(f.trainSh, "utf8").replace("echo 'ADMISSION=pass keys=1'; exit 0", "echo 'admission broken'; exit 9"));
    const result = await start(launchConfirmCtx(), f, f.kernel.kernelDir);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("dry_run_check_failed");
    expect(existsSync(f.ledger)).toBe(false);
    expect(execLogOf(f)).toEqual(["1"]);
  });

  it("L-修1 同一配置重复启动 → 识别出已有记录，照常启动、账本不新增行；回执带放行记录结果", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const first = await start(launchConfirmCtx(), f, f.kernel.kernelDir);
    expect(first["release"]).toMatchObject({ result: "recorded", decided_by: "user", ledger: f.ledger });
    expect(noteOf(first)).toContain("已新登记");
    expect(noteOf(first)).toContain("用户在确认卡上确认");
    expect(readReleaseLedger(f.ledger)).toHaveLength(1);
    const firstLaunchAt = readLaunchKpi(f.runDir)?.first_launch_at;
    expect(typeof firstLaunchAt).toBe("string");
    // 首轮替身脚本约 4 秒后自退——等会话消失再重推（否则落进双启闸）
    await awaitSessionGone();
    expect(tmuxAbsent()).toBe(true);
    rmSync(f.execLog);
    const second = await start(launchConfirmCtx(), f, f.kernel.kernelDir);
    expect(second["started"]).toBe(true);
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded");
    expect(readReleaseLedger(f.ledger)).toHaveLength(1); // 不新增行
    expect(second["release"]).toMatchObject({ result: "already_recorded", decided_by: "user" });
    expect(noteOf(second)).toContain("沿用既有");
    expect(execLogOf(f)).toEqual(["1", "0"]);
    expect(readLaunchKpi(f.runDir)?.first_launch_at).toBe(firstLaunchAt); // 首写固定——重复启动不覆盖
  });
});

describe("L-修9——有人值守只留一张确认卡", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  /** 给任务目录落一份倍率账（装配之后 harness 写的那份，确认卡读它）：pl、swb 两类。 */
  const writeOversampleNote = (f: LaunchFixture, seed: number): void => {
    const variantsRoot = join(f.runDir, "data", "variants");
    mkdirSync(variantsRoot, { recursive: true });
    writeFileSync(join(variantsRoot, OVERSAMPLE_NOTE_FILENAME), JSON.stringify({
      schema_version: "JointOversampleNote/v1", seed, ratios: { pl: 1, swb: 2 },
      classes: [
        { doc_type: "pl", source_rows: 3, ratio: 1, final_rows: 3 },
        { doc_type: "swb", source_rows: 2, ratio: 2, final_rows: 4 },
      ],
      merged: { row_count: 7, sha256: "0".repeat(64), builder_sha256: "0".repeat(64), passthrough: false },
    }));
  };

  /** 往训练配置里补几个键（top 进顶层、training 进 training 段）。要在写启动脚本之前调——
   *  启动清单里的指纹取自配置。 */
  const addConfigKeys = (f: LaunchFixture, top: Record<string, unknown>, training: Record<string, unknown>): void => {
    const doc = JSON.parse(readFileSync(f.configPath, "utf8")) as Record<string, unknown>;
    const trainingDoc = (doc["training"] ?? {}) as Record<string, unknown>;
    writeFileSync(f.configPath, `${JSON.stringify({ ...doc, ...top, training: { ...trainingDoc, ...training } }, null, 1)}\n`);
  };

  it.each(MANNED_TIERS)("L-修9 $name：只出一张确认卡（三块内容＋三句话在卡上），没有任何审批请求", async (tier) => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx({ preset: tier.preset, sandbox: tier.sandbox });
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    expect(result["started"]).toBe(true);
    expect(observed.approvals).toHaveLength(0); // 原宿主审批卡不再出
    expect(observed.asks).toHaveLength(1); // 恰一张卡
    const card = observed.asks[0]?.[0];
    expect(card?.id).toBe(`launch-confirm-${RUN_ID}`);
    expect(card?.options?.map((option) => option.label)).toEqual(["确认启动", "暂停，我要改参数"]);
    const detail = String(card?.detail);
    // 三块内容：数据构造状态、训练参数表、启动脚本链接
    expect(detail).toContain("### 数据构造状态");
    expect(detail).toContain("### 训练参数");
    expect(detail).toContain("| nproc_per_node(卡数) | 1 |");
    expect(detail).toContain("| learning_rate | 1e-4 |");
    expect(detail).not.toContain("deepspeed"); // 训练配置里没有的项不出行
    expect(detail).not.toContain("quantization_");
    expect(detail).toContain(`[查看训练脚本 train.sh](${f.trainSh})`);
    expect(detail).toContain("[完整启动前报告]");
    // 原审批卡的三句话
    expect(detail).toContain(`将要执行：启动真实 GPU 训练（train.sh=${f.trainSh}）`);
    expect(detail).toContain("影响范围：占用 GPU 与写训练产物");
    expect(detail).toContain("可逆性：不可自动回滚");
    expect((result["release"] as Record<string, unknown>).decided_by).toBe("user");
    expect(readReleaseLedger(f.ledger)).toHaveLength(1);
  });

  it("L-修9 在确认卡上选暂停 → 不写放行记录、不启动", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx(MANNED_TIERS[1], { answer: "暂停，我要改参数" });
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("launch_not_confirmed");
    expect(result["outcome"]).toBe("paused");
    expect(noteOf(result)).toContain("未登记放行记录");
    expect(observed.asks).toHaveLength(1);
    expect(existsSync(f.ledger)).toBe(false);
    expect(execLogOf(f)).toEqual([]); // 暂停之后连校验遍都不执行
    expect(tmuxAbsent()).toBe(true);
  });

  it("L-修9 确认卡通道缺席 → 不写放行记录、不启动，回执带两条改法", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx(MANNED_TIERS[1], { questions: "absent" });
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    expect(result["started"]).toBe(false);
    expect(result["outcome"]).toBe("unavailable");
    expect(noteOf(result)).toContain("确认卡通道不可用");
    expect(noteOf(result)).toContain("①");
    expect(noteOf(result)).toContain("②");
    expect(noteOf(result)).toContain("由用户在界面上"); // 换档是用户的界面动作，不是给模型的绕行路
    expect(noteOf(result)).not.toContain("改用 atf-unattended 预设"); // 旧措辞易被读成绕过确认的路径
    expect(observed.approvals).toHaveLength(0);
    expect(existsSync(f.ledger)).toBe(false);
    expect(execLogOf(f)).toEqual([]);
    expect(tmuxAbsent()).toBe(true);
  });

  it("L-修9 确认卡通道出错（ask 抛错）→ 不写放行记录、不启动，回执带两条改法", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx(MANNED_TIERS[1], { questions: "throws" });
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    expect(result["started"]).toBe(false);
    expect(result["outcome"]).toBe("failed");
    expect(noteOf(result)).toContain("①");
    expect(noteOf(result)).toContain("②");
    expect(existsSync(f.ledger)).toBe(false);
    expect(execLogOf(f)).toEqual([]);
    expect(tmuxAbsent()).toBe(true);
  });

  it("L-修9 数据构造有增强缺口 → 确认卡上有缺口警示", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    mkdirSync(join(f.runDir, "data", "variants", "pl"), { recursive: true });
    writeFileSync(join(f.runDir, "data", "variants", "pl", "variants_report.json"), JSON.stringify({
      mode5: { status: "completed_with_shortfall", requested_rows_total: 200, effective_rows_total: 120, shortfall_rows: 80, support_note: "字段池不足" },
    }));
    const observed = tierCtx(MANNED_TIERS[1]);
    await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    const detail = String(observed.asks[0]?.[0]?.detail);
    expect(detail).toContain("增强缺口");
    expect(detail).toContain("请求 200 条、实产 120 条");
    expect(detail).toContain("字段池不足");
  });

  it("L-修9 任务目录里没有倍率账 → 卡上不出训练数据那一段", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx(MANNED_TIERS[1]);
    await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    const detail = String(observed.asks[0]?.[0]?.detail);
    expect(detail).not.toContain("训练数据（装配）");
    expect(detail).not.toContain("随机种子");
  });

  it("L-修9 任务目录里有倍率账 → 卡上有单据清单、各类行数×倍率、数据装配随机种子；启动脚本不带 --seed 就不出训练随机种子", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    writeOversampleNote(f, 42);
    const observed = tierCtx(MANNED_TIERS[1]);
    await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    const detail = String(observed.asks[0]?.[0]?.detail);
    expect(detail).toContain("训练数据（装配）");
    expect(detail).toContain("单据清单：pl、swb");
    expect(detail).toContain("各类行数×倍率：pl 3 行×1 ＋ swb 2 行×2（合并后 7 行）");
    expect(detail).toContain("数据装配随机种子：42");
    expect(detail).not.toContain("训练随机种子");
  });

  // 真机上装配用的是 0、训练用的是 42——卡上原先只报了装配那个，读卡的人以为训练也是 0
  it.each([
    ["写在同一行", "TRAIN_CMD=( '--seed' '42' '--data_seed' '42' '--learning_rate' '1e-4' '--num_train_epochs' '3' '--per_device_train_batch_size' '2' )"],
    ["逐项一行、行尾续行（真机生成器的写法）", [
      "TRAIN_CMD=( \\",
      "  '--seed' \\",
      "  '42' \\",
      "  '--data_seed' \\",
      "  '42' \\",
      "  '--learning_rate' \\",
      "  '1e-4' \\",
      "  '--num_train_epochs' \\",
      "  '3' \\",
      "  '--per_device_train_batch_size' \\",
      "  '2' \\",
      ")",
    ].join("\n")],
  ])("L-修9 随机种子分两行：启动脚本的 --seed %s 时，卡上数据装配随机种子报倍率账里的、训练随机种子报脚本里的", async (_form, trainCmd) => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    writeFileSync(f.trainSh, readFileSync(f.trainSh, "utf8").replace(/^TRAIN_CMD=\( .*$/m, trainCmd));
    writeOversampleNote(f, 0);
    const observed = tierCtx(MANNED_TIERS[1]);
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    expect(result["started"]).toBe(true); // 改写的启动脚本仍能过对账、照常启动
    const detail = String(observed.asks[0]?.[0]?.detail);
    expect(detail).toContain("- 数据装配随机种子：0");
    expect(detail).toContain("- 训练随机种子：42");
    expect(detail).not.toMatch(/^- 随机种子：/m); // 不再有不说明是哪一个的那一行
  });

  it("L-修9 训练配置里有 DeepSpeed 档位与量化方式 → 参数表里各有一行（training 段与顶层都认）", async () => {
    const f = seedLaunch(tempRoot());
    addConfigKeys(f, { quantization_method: "bnb" }, { deepspeed: "ds_z3_offload", quantization_bit: 4 });
    await seedTrainSh(f);
    const observed = tierCtx(MANNED_TIERS[1]);
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    expect(result["started"]).toBe(true);
    const detail = String(observed.asks[0]?.[0]?.detail);
    expect(detail).toContain("| deepspeed(DeepSpeed 档位) | ds_z3_offload |");
    expect(detail).toContain("| quantization_bit(量化位数) | 4 |");
    expect(detail).toContain("| quantization_method(量化方式) | bnb |");
  });

  // 真机的配置里只有 DeepSpeed 档位：4 比特 bnb 是生成器直接写进启动脚本命令行的缺省值，不进配置
  it("L-修9 量化方式：训练配置里没有时取启动脚本命令行里的 --quantization_bit／--quantization_method；脚本里也没有就不出", async () => {
    /** 配置同真机（只有 DeepSpeed 档位）的任务目录；scriptQuant 给了才把两个量化参数写进启动脚本的命令行。 */
    const seeded = async (scriptQuant: boolean): Promise<LaunchFixture> => {
      const f = seedLaunch(tempRoot());
      addConfigKeys(f, {}, { deepspeed: "ds_z3_offload" });
      await seedTrainSh(f);
      if (scriptQuant) {
        writeFileSync(f.trainSh, readFileSync(f.trainSh, "utf8").replace(/^TRAIN_CMD=\( .*$/m, [
          "TRAIN_CMD=( \\",
          "  '--quantization_bit' \\",
          "  '4' \\",
          "  '--quantization_method' \\",
          "  'bnb' \\",
          "  '--learning_rate' \\",
          "  '1e-4' \\",
          "  '--num_train_epochs' \\",
          "  '3' \\",
          "  '--per_device_train_batch_size' \\",
          "  '2' \\",
          ")",
        ].join("\n")));
      }
      return f;
    };
    const withQuant = await seeded(true);
    const seenWithQuant = tierCtx(MANNED_TIERS[1]);
    expect((await start(seenWithQuant.ctx, withQuant, withQuant.kernel.kernelDir, sessionExec))["started"]).toBe(true);
    const detailWithQuant = String(seenWithQuant.asks[0]?.[0]?.detail);
    expect(detailWithQuant).toContain("| deepspeed(DeepSpeed 档位) | ds_z3_offload |");
    expect(detailWithQuant).toContain("| quantization_bit(量化位数) | 4 |");
    expect(detailWithQuant).toContain("| quantization_method(量化方式) | bnb |");
    // 脚本里也没有：这两行不出
    tmuxTestOk(`kill-session -t ${launchName()} 2>/dev/null`); // 上一段启动的替身占着同一个会话名
    const withoutQuant = await seeded(false);
    const seenWithoutQuant = tierCtx(MANNED_TIERS[1]);
    await start(seenWithoutQuant.ctx, withoutQuant, withoutQuant.kernel.kernelDir, sessionExec);
    const detailWithoutQuant = String(seenWithoutQuant.asks[0]?.[0]?.detail);
    expect(detailWithoutQuant).not.toContain("quantization_");
    expect(detailWithoutQuant).toContain("| deepspeed(DeepSpeed 档位) | ds_z3_offload |");
  });

  it("L-修9 训练自动驾驶档（atf-training 预设＋完全权限）：确认卡通道缺席同样不启动——放行只发生在无人值守档", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx({ preset: "atf-training", sandbox: "danger-full-access" }, { questions: "absent" });
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    expect(result["started"]).toBe(false);
    expect(result["outcome"]).toBe("unavailable");
    expect(existsSync(f.ledger)).toBe(false);
    expect(execLogOf(f)).toEqual([]);
  });
});

describe("L-修10——无人值守档下训练启动的确认点", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it("L-修10 不出确认卡、不请求审批，照常启动；放行记录的决定方是 agent、备注是固定文字", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx(UNATTENDED_AXES);
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    expect(result["started"]).toBe(true);
    expect(observed.asks).toHaveLength(0);
    expect(observed.approvals).toHaveLength(0);
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded");
    expect(readReleaseLedger(f.ledger)).toMatchObject([{ decided_by: "agent", note: "无人值守档：agent 自决", decision: "approved" }]);
    expect(result["release"]).toMatchObject({ result: "recorded", decided_by: "agent" });
    expect(noteOf(result)).toContain("无人值守档：由 agent 决定启动");
  });

  it("L-修10 确认卡通道缺席也照常启动（没有人可问——不出卡）", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx(UNATTENDED_AXES, { questions: "absent" });
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
    expect(result["started"]).toBe(true);
    expect((result["release"] as Record<string, unknown>).decided_by).toBe("agent");
  });

  it("L-修10 同一任务已有训练在跑 → 不启动、旧会话仍在、不写放行记录，回执带两条改法", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    tmuxTestOk(`new-session -d -s ${launchName()} "sleep 120"`);
    try {
      const observed = tierCtx(UNATTENDED_AXES);
      const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
      expect(result["started"]).toBe(false);
      expect(result["error"]).toBe("double_launch_not_confirmed");
      expect(noteOf(result)).toContain("同一任务的训练会话已在场，未启动");
      expect(noteOf(result)).toContain("①");
      expect(noteOf(result)).toContain("②");
      expect(noteOf(result)).toContain("另起一个任务");
      expect(noteOf(result)).toContain("等当前训练结束");
      expect(observed.asks).toHaveLength(0); // 不问人
      expect(tmuxAbsent()).toBe(false); // 旧会话原样保留——没有被终止
      expect(existsSync(f.ledger)).toBe(false); // 确认之后、启动之前被拦下——账本里不留放行记录
      expect(execLogOf(f)).toEqual(["1"]);
    } finally {
      tmuxTestOk(`kill-session -t ${launchName()}`);
    }
  });
});

// ── 同一任务的训练在跑、占着主端口时再启动：先问后清（占用者是真占端口的活进程）──

/** 占住主端口的一个活进程。 */
interface PortHolder {
  pid: number;
  /** 该进程此刻是否还在。 */
  alive: () => boolean;
  /** 收尾：进程还在就强杀。 */
  stop: () => void;
}

/** 替身启动脚本声明的主端口。 */
const masterPortOf = (f: LaunchFixture): number => extractMasterPort(readFileSync(f.trainSh, "utf8"));

/** 文本文件的行数（不计空行）。 */
const lineCountOf = (path: string): number => readFileSync(path, "utf8").split("\n").filter((line) => line !== "").length;

/** 等主端口真的被占住，返回占用者 pid。 */
const awaitPortHeld = async (port: number): Promise<number> => {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const occupant = await probePortOccupant(port);
    if (occupant !== null) {
      expect(occupant.residueLike).toBe(true); // 端口预检把它判成训练进程，才谈得上「残留还是在跑的训练」
      if (occupant.pid <= 0) throw new Error(`端口 ${port} 被占了，但认不出占用者 pid`);
      return occupant.pid;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`端口 ${port} 没被占住——占端口的进程没起来`);
};

/** 起一个占住主端口的活进程：脚本文件名含 torchrun（造法同 trainingFace.test.ts「端口被疑似残留
 *  占用」那条）。inSession＝放进同任务的训练会话里（正在跑的训练占着端口的样子）；否则是
 *  脱离会话的进程（残留的样子）。appendTo 给了时，它像 tee 那样一直往这个日志文件追加
 *  （句柄只打开一次——文件被改名也接着写改名后的那个）。 */
const holdPort = async (root: string, port: number, inSession: boolean, opts: { appendTo?: string } = {}): Promise<PortHolder> => {
  const stubPath = join(root, "torchrun-stub.js");
  const keepRunning = opts.appendTo !== undefined
    ? `const fd=require('fs').openSync('${opts.appendTo}','a');\nsetInterval(()=>{require('fs').writeSync(fd,new Date().toISOString()+' loss 0.5\\n');},200);\n`
    : "setInterval(()=>{},1000);\n";
  writeFileSync(stubPath, `require('net').createServer().listen(${port},'0.0.0.0',()=>{});\n${keepRunning}`);
  if (!inSession) {
    const child: ChildProcess = spawn(process.execPath, [stubPath], { stdio: "ignore" });
    const pid = await awaitPortHeld(port);
    return { pid, alive: () => child.exitCode === null && child.signalCode === null, stop: () => { child.kill("SIGKILL"); } };
  }
  if (!tmuxTestOk(`new-session -d -s ${launchName()} "${process.execPath} '${stubPath}'"`)) throw new Error("没能起占端口的训练会话");
  const pid = await awaitPortHeld(port);
  return {
    pid,
    alive: () => { try { process.kill(pid, 0); return true; } catch { return false; } },
    stop: () => { try { process.kill(pid, "SIGKILL"); } catch { /* 已退 */ } },
  };
};

/** 训练会话的 pane 进程 pid（不在场＝null）。 */
const panePidOf = (): string | null => {
  try {
    return tmuxTest(`display-message -p -t ${launchName()} "#{pane_pid}"`).trim();
  } catch {
    return null;
  }
};

describe("L-修10——同一任务的训练在跑、占着主端口时再启动：先问后清", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  /** 记下「重复启动请示被问到的那一刻」占端口的进程是否还在（没问到请示＝null）。 */
  const relaunchAskProbe = (holder: PortHolder): { onAsk: (questions: ReadonlyArray<StubAskQuestion>) => void; seen: () => boolean | null } => {
    let aliveAtAsk: boolean | null = null;
    return {
      onAsk: (questions) => {
        if (questions[0]?.id.startsWith("double-launch-")) aliveAtAsk = holder.alive();
      },
      seen: () => aliveAtAsk,
    };
  };

  /** 收尾：先清会话（会话里的占端口进程随之退出），再兜底强杀占端口进程。 */
  const cleanUp = (holder: PortHolder): void => {
    tmuxTestOk(`kill-session -t ${launchName()} 2>/dev/null`);
    holder.stop();
  };

  /** 让替身内核的登记命令在登记那一刻记下「pid 这个进程还在不在」（落在启动目录的
   *  holder-at-release.txt，内容 alive 或 gone）——用来证明登记放行发生在清残留之后。 */
  const recordHolderAtRelease = (f: LaunchFixture, pid: number): string => {
    const marker = join(f.launchDir, "holder-at-release.txt");
    const probeLines = [
      "import os",
      "try:",
      `    os.kill(${pid}, 0)`,
      "    _holder = 'alive'",
      "except OSError:",
      "    _holder = 'gone'",
      `open(${JSON.stringify(marker)}, 'w').write(_holder)`,
    ].join("\n");
    const [shebang, ...rest] = readFileSync(f.kernel.script, "utf8").split("\n");
    writeFileSync(f.kernel.script, [shebang, probeLines, ...rest].join("\n"));
    return marker;
  };

  it("L-修10 有人值守：重复启动请示不确认 → 在跑训练的日志不被轮转（文件名不变、内容还在长、没有带时间戳的副本）", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const logDir = join(f.root, "logs");
    const logPath = join(logDir, "train-stdout.log");
    mkdirSync(logDir, { recursive: true });
    // 在跑的训练：占着主端口，一直往自己的日志里写
    const holder = await holdPort(f.root, masterPortOf(f), true, { appendTo: logPath });
    try {
      let logPresentAtAsk: boolean | null = null;
      let logLinesAtAsk = 0;
      const observed = tierCtx(MANNED_TIERS[1], {
        relaunchAnswer: "",
        onAsk: (questions) => {
          if (!questions[0]?.id.startsWith("double-launch-")) return;
          logPresentAtAsk = existsSync(logPath);
          if (logPresentAtAsk) logLinesAtAsk = lineCountOf(logPath);
        },
      });
      const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
      expect(result["outcome"]).toBe("declined");
      expect(logPresentAtAsk).toBe(true); // 问到请示时，在跑训练的日志还在原处
      expect(readdirSync(logDir)).toEqual(["train-stdout.log"]); // 没有带时间戳的轮转副本
      await new Promise((r) => setTimeout(r, 600));
      expect(lineCountOf(logPath)).toBeGreaterThan(logLinesAtAsk); // 同一个文件还在长
    } finally {
      cleanUp(holder);
    }
  });

  it("L-修10 有人值守：确认卡通过后先出重复启动请示，此时在跑的训练没被动过；用户不确认 → 不启动、训练与会话原样保留、不写放行记录", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const port = masterPortOf(f);
    const holder = await holdPort(f.root, port, true);
    try {
      const probe = relaunchAskProbe(holder);
      const observed = tierCtx(MANNED_TIERS[1], { relaunchAnswer: "", onAsk: probe.onAsk });
      const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
      // 确认卡如实：说的是同任务正在跑的训练、不是残留
      const confirmDetail = String(observed.asks[0]?.[0]?.detail);
      expect(confirmDetail).toContain("这是同任务正在跑的训练");
      expect(confirmDetail).toContain("会再问一次是否清理旧会话并重启");
      expect(confirmDetail).not.toContain("疑似上轮残留");
      // 确认卡之后才是重复启动请示；问到它的那一刻，在跑的训练还活着
      expect(observed.asks.map((questions) => questions[0]?.id)).toEqual([`launch-confirm-${RUN_ID}`, `double-launch-${RUN_ID}`]);
      expect(probe.seen()).toBe(true);
      expect(result["started"]).toBe(false);
      expect(result["error"]).toBe("double_launch_not_confirmed");
      expect(result["outcome"]).toBe("declined");
      expect(holder.alive()).toBe(true); // 在跑的训练没有被终止
      expect(await probePortOccupant(port)).not.toBeNull(); // 仍占着主端口
      expect(tmuxAbsent()).toBe(false); // 旧会话原样保留
      expect(existsSync(f.ledger)).toBe(false); // 不写放行记录
      expect(execLogOf(f)).toEqual(["1"]); // 脚本只被执行过确认之后的校验遍——没有启动
    } finally {
      cleanUp(holder);
    }
  });

  it("L-修10 有人值守：用户在重复启动请示里答 yes → 旧会话连同占端口的训练被清，然后登记放行并启动", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const port = masterPortOf(f);
    const holder = await holdPort(f.root, port, true);
    const oldPanePid = panePidOf();
    try {
      expect(oldPanePid).not.toBeNull(); // 旧会话在场，记下它的 pane 进程号
      const probe = relaunchAskProbe(holder);
      const observed = tierCtx(MANNED_TIERS[1], { relaunchAnswer: "proceed=yes", onAsk: probe.onAsk });
      const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
      expect(probe.seen()).toBe(true); // 问到之前没动在跑的训练
      expect(result["started"]).toBe(true);
      expect(result["tmux"]).toBe(launchName());
      expect(holder.alive()).toBe(false); // 占端口的旧训练已被清
      expect(await probePortOccupant(port)).toBeNull(); // 主端口让出来了
      expect(panePidOf()).not.toBe(oldPanePid); // 场上是另起的另一个会话，不是旧会话
      expect(result["release"]).toMatchObject({ result: "recorded", decided_by: "user" });
      expect(readReleaseLedger(f.ledger)).toHaveLength(1);
      expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded"); // 启动时账本里已有本配置的记录
    } finally {
      cleanUp(holder);
    }
  });

  it("L-修10 有人值守：旧会话清掉后主端口仍被占（占端口的进程不在会话里）→ 当残留清掉，然后才登记放行并启动", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const port = masterPortOf(f);
    tmuxTestOk(`new-session -d -s ${launchName()} "sleep 120"`);
    const holder = await holdPort(f.root, port, false);
    const atRelease = recordHolderAtRelease(f, holder.pid);
    try {
      const probe = relaunchAskProbe(holder);
      const observed = tierCtx(MANNED_TIERS[1], { relaunchAnswer: "proceed=yes", onAsk: probe.onAsk });
      const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
      expect(probe.seen()).toBe(true); // 请示同意之前，它没被当成残留先清掉
      expect(result["started"]).toBe(true);
      expect(holder.alive()).toBe(false); // 请示同意、旧会话清掉后，还占着端口＝残留，被清
      expect(await probePortOccupant(port)).toBeNull();
      expect(readFileSync(atRelease, "utf8")).toBe("gone"); // 登记放行的那一刻残留已经被清——登记在清残留之后
      expect(result["release"]).toMatchObject({ result: "recorded", decided_by: "user" });
      expect(readReleaseLedger(f.ledger)).toHaveLength(1);
    } finally {
      cleanUp(holder);
    }
  });

  it("L-修10 无人值守档：同一任务的训练在跑、占着主端口时再启动 → 不问人也不终止在跑的训练，不启动、不写放行记录，回执带两条改法", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const port = masterPortOf(f);
    const holder = await holdPort(f.root, port, true);
    try {
      const observed = tierCtx(UNATTENDED_AXES);
      const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
      expect(result["started"]).toBe(false);
      expect(result["error"]).toBe("double_launch_not_confirmed");
      expect(result["outcome"]).toBe("unattended_session_present");
      expect(noteOf(result)).toContain("①");
      expect(noteOf(result)).toContain("②");
      expect(observed.asks).toHaveLength(0); // 不问人
      expect(holder.alive()).toBe(true); // 在跑的训练没有被终止
      expect(await probePortOccupant(port)).not.toBeNull(); // 仍占着主端口
      expect(tmuxAbsent()).toBe(false); // 旧会话原样保留
      expect(existsSync(f.ledger)).toBe(false); // 不写放行记录
      expect(execLogOf(f)).toEqual(["1"]);
    } finally {
      cleanUp(holder);
    }
  });

  it("L-修10 没有同任务的训练会话、主端口被疑似残留占用 → 确认卡照旧说残留，确认后清掉残留再启动，不出重复启动请示", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const port = masterPortOf(f);
    const holder = await holdPort(f.root, port, false);
    try {
      const observed = tierCtx(MANNED_TIERS[1]);
      const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
      const confirmDetail = String(observed.asks[0]?.[0]?.detail);
      expect(confirmDetail).toContain("疑似上轮残留");
      expect(confirmDetail).not.toContain("同任务正在跑的训练");
      expect(observed.asks).toHaveLength(1); // 没有重复启动请示
      expect(result["started"]).toBe(true);
      expect(holder.alive()).toBe(false); // 残留被清
      expect(await probePortOccupant(port)).toBeNull();
      expect(readReleaseLedger(f.ledger)).toHaveLength(1);
    } finally {
      cleanUp(holder);
    }
  });
});

// ── 真内核的端到端用例：登记命令用真内核（内核仓根取 ATF_KERNEL_SOURCE）──

const REAL_KERNEL_DIR = process.env["ATF_KERNEL_SOURCE"];
const realKernelScript = REAL_KERNEL_DIR === undefined
  ? null
  : join(REAL_KERNEL_DIR, "skills", "atf-prepare-training", "scripts", "generate_train_launch.py");
const realKernelHasDecidedBy = realKernelScript !== null && existsSync(realKernelScript)
  && /--decided-by/.test(readFileSync(realKernelScript, "utf8"));
const realKernelSkipNote = REAL_KERNEL_DIR === undefined
  ? "【跳过：未设 ATF_KERNEL_SOURCE】"
  : realKernelScript === null || !existsSync(realKernelScript)
    ? "【跳过：该内核目录下没有登记命令脚本】"
    : !realKernelHasDecidedBy
      ? "【跳过：内核登记命令还没有 --decided-by 参数——内核分支的子任务尚未合入】"
      : "";

describe("L-修1／L-修10——真内核登记命令的端到端", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it.skipIf(!realKernelHasDecidedBy)(`L-修1 有人值守：真内核登记的账本行 decided_by 是 user、备注是固定文字${realKernelSkipNote}`, async () => {
    const f = seedLaunch(tempRoot());
    const subject = await seedTrainSh(f);
    const result = await start(launchConfirmCtx(), f, REAL_KERNEL_DIR as string);
    expect(result["started"]).toBe(true);
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded"); // 替身脚本按同一指纹查到真内核写的记录
    expect(readReleaseLedger(f.ledger)).toMatchObject([{ gate: "training_release", decided_by: "user", note: "用户在启动训练的确认卡上确认", subject_sha256: subject }]);
  });

  it.skipIf(!realKernelHasDecidedBy)(`L-修10 无人值守档：真内核登记的账本行 decided_by 是 agent、备注是固定文字${realKernelSkipNote}`, async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx(UNATTENDED_AXES);
    const result = await start(observed.ctx, f, REAL_KERNEL_DIR as string, sessionExec);
    expect(result["started"]).toBe(true);
    expect(observed.asks).toHaveLength(0);
    expect(readReleaseLedger(f.ledger)).toMatchObject([{ gate: "training_release", decided_by: "agent", note: "无人值守档：agent 自决" }]);
  });
});

// ── 显卡排队：窗口命中后的再确认（排队窗口经配置注入——不依赖真机显卡空闲）──

describe("L-修2／L-修10——显卡排队：窗口命中后的再确认", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));
  beforeEach(() => { process.env["ATF_GPU_POLL_MS"] = "30000"; });
  afterEach(() => { process.env["ATF_GPU_POLL_MS"] = "0"; });

  /** 窗口桩：首探忙、下一次整组空闲，随后命中（等了 30 秒）。 */
  const hitWindow: typeof awaitGpuWindow = async (options) => {
    options?.onQueueStatus?.({ required: 1, idle: 0, waitedText: "0 秒", table: [] });
    options?.onQueueStatus?.({ required: 1, idle: 1, waitedText: "30 秒", table: [] });
    return { kind: "hit", snapshot: { waitedText: "30 秒", gpuIndexes: [0], table: [] } };
  };
  /** 窗口桩：等待被中止（会话取消等）。 */
  const abortedWindow: typeof awaitGpuWindow = async () => ({ kind: "aborted" });

  it("L-修10 无人值守档：窗口命中后不请求审批、不出卡，照常启动；放行记录的决定方是 agent", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx(UNATTENDED_AXES);
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec, hitWindow);
    expect(result["started"]).toBe(true);
    expect(observed.approvals).toHaveLength(0); // 窗口命中后的再确认不出
    expect(observed.asks).toHaveLength(0); // 启动确认卡也不出
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded");
    expect(result["release"]).toMatchObject({ result: "recorded", decided_by: "agent" });
    expect(noteOf(result)).toContain("无人值守档：由 agent 决定启动");
  });

  it.each(MANNED_TIERS)("L-修2 $name：窗口命中后再确认一次——同意才启动", async (tier) => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx({ preset: tier.preset, sandbox: tier.sandbox });
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec, hitWindow);
    expect(result["started"]).toBe(true);
    expect(observed.asks).toHaveLength(1); // 启动确认卡一张
    expect(observed.approvals).toHaveLength(1); // 窗口命中后的再确认卡一次
    expect(observed.approvals[0]).toContain("GPU 窗口命中，启动训练");
    expect(observed.approvals[0]).toContain("已等待 30 秒");
    expect((result["release"] as Record<string, unknown>).decided_by).toBe("user");
  });

  it("L-修2 有人值守档：窗口命中后的再确认被拒 → 不启动、不写放行记录", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx(MANNED_TIERS[0], { approval: "denied" });
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec, hitWindow);
    expect(result["error"]).toBe("approval_denied");
    expect(result["outcome"]).toBe("denied");
    expect(existsSync(f.ledger)).toBe(false); // 排队在登记放行之前——再确认不过，账本里不留记录
    expect(execLogOf(f)).toEqual(["1"]); // 只有确认之后的校验遍——没进 tmux
    expect(tmuxAbsent()).toBe(true);
  });

  it("L-修2 等待被中止 → 不启动、不写放行记录", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    const observed = tierCtx(MANNED_TIERS[0]);
    const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec, abortedWindow);
    expect(result["error"]).toBe("approval_denied");
    expect(result["outcome"]).toBe("cancelled");
    expect(observed.approvals).toHaveLength(0); // 没等到窗口——不出再确认卡
    expect(existsSync(f.ledger)).toBe(false);
    expect(execLogOf(f)).toEqual(["1"]);
    expect(tmuxAbsent()).toBe(true);
  });

  it("排队期间首探与空闲数变化各通报一次（聊天可见：等，或显式降档）", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    await start(launchConfirmCtx(), f, f.kernel.kernelDir, plainExec, hitWindow);
    const alerts = JSON.parse(readFileSync(join(f.runDir, "webui", "alerts.json"), "utf8")) as Array<{ kind: string; level: string; reason: string }>;
    const queue = alerts.filter((alert) => alert.kind === "gpu_queue");
    expect(queue.map((alert) => alert.level)).toEqual(["warn", "info"]);
    expect(queue[0]?.reason).toContain("需 1 卡、现空闲 0");
    expect(queue[0]?.reason).toContain("等待释放");
    expect(queue[1]?.reason).toContain("现空闲 1");
  });
});

describe("显卡排队的开关", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  it("ATF_GPU_POLL_MS=0（直启旁路）：不进排队、不调窗口（测试与无需排队的部署用）", async () => {
    const f = seedLaunch(tempRoot());
    await seedTrainSh(f);
    let windowCalls = 0;
    const never: typeof awaitGpuWindow = async () => {
      windowCalls += 1;
      return { kind: "hit", snapshot: { waitedText: "0 秒", gpuIndexes: [0], table: [] } };
    };
    const result = await start(launchConfirmCtx(), f, f.kernel.kernelDir, plainExec, never);
    expect(result["started"]).toBe(true);
    expect(windowCalls).toBe(0);
  });
});

// ── 端到端：训练准备带装配 → 启动训练（一类与多类走同一条路）──

/** 一个可装配的任务目录：工作区根 ws，其下 runs/<run_id> 里每类一个已登记的单据槽位，另有假模型目录。 */
const seedAssembleTarget = (classes: Readonly<Record<string, number>>): { ws: string; runDir: string; modelDir: string } => {
  const ws = tempRoot();
  const modelDir = join(ws, "models", "fake-model");
  mkdirSync(modelDir, { recursive: true });
  writeFileSync(join(modelDir, "config.json"), "{}\n");
  withAssemblableRun(ws, RUN_ID, classes, "v3");
  return { ws, runDir: join(ws, "runs", RUN_ID), modelDir };
};

/** 跑一次训练准备（不带单据类型＝装配；替身段命令产出合并数据、合并账与训练配置）。 */
const assemble = async (target: { ws: string; modelDir: string }, extra: Record<string, unknown>): Promise<Receipt> => {
  const tool = buildPipelineTool({ get: () => undefined }, `node ${MOCK_ASSEMBLE}`, 30_000) as unknown as Tool;
  return await tool.execute({ stage: "training_prep", run_id: RUN_ID, workspace_path: target.ws, base_model_path: target.modelDir, ...extra }, plainExec);
};

/** 装配之后给任务目录写启动件（指纹取自装配产出的训练配置——与登记时的对拍同口径），再用「启动训练」启动。 */
const launchAfterAssemble = async (target: { ws: string; runDir: string }): Promise<{ f: LaunchFixture; result: Receipt; confirmDetail: string }> => {
  const launchDir = join(target.runDir, "launch");
  mkdirSync(launchDir, { recursive: true }); // 真实流程里由内核装配产出；段命令替身不产启动件
  const f: LaunchFixture = {
    root: join(target.ws, "runs"), runDir: target.runDir, launchDir,
    trainSh: join(launchDir, "train.sh"),
    marker: join(launchDir, "release-marker.txt"),
    execLog: join(launchDir, "exec-log.txt"),
    ledger: join(target.ws, "approval-ledger", "training-release.jsonl"),
    configPath: join(target.runDir, "config", "iteration-config", "iteration-config.json"),
    manifestPath: join(launchDir, "launch_manifest.json"),
    kernel: writeStubKernel(target.ws),
  };
  await seedTrainSh(f);
  const observed = tierCtx(MANNED_TIERS[0]);
  const result = await start(observed.ctx, f, f.kernel.kernelDir, sessionExec);
  return { f, result, confirmDetail: String(observed.asks[0]?.[0]?.detail) };
};

describe("L-修11／L-基4／L-基7——端到端：训练准备带装配 → 启动训练（一类与多类走同一条路）", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

  /** 启动训练成功回执的顶层键——一类与多类相同（结构不随单据数量分叉）。入口并一（2026-12-04）：
   *  start 直调执行体后回执＝执行体回执原文；user_summary 是工具入口装饰层（instrumentTrainOutcome）
   *  经 decorateOutcome 追加的键，不经执行体——按等价事实从键闭集收敛（工具入口对该键的消费
   *  仍在，不属本回执）。 */
  const LAUNCH_RECEIPT_KEYS = ["log", "note", "probe", "reconcile", "release", "run_id", "started", "tmux"];

  it("L-基4 多类单据（两个槽位，带一个不为 1 的倍率）：装配把倍率落到合并数据 → 确认卡上见到 → 启动训练先写放行记录再启动", async () => {
    const target = seedAssembleTarget({ pl: 3, swb: 2 });
    const prep = await assemble(target, { oversample: { pl: 1, swb: 2 }, seed: 42 });
    expect(prep["ok"]).toBe(true);
    expect(prep["assemble_effective"]).toBe(true);
    // 合并数据：pl 三行原序，swb 两行各重复两次
    const merged = readFileSync(join(target.runDir, "data", "variants", "train.jsonl"), "utf8").trim().split("\n")
      .map((line) => (JSON.parse(line) as { row: string }).row);
    expect(merged).toEqual(["pl-0", "pl-1", "pl-2", "swb-0", "swb-0", "swb-1", "swb-1"]);
    const note = JSON.parse(readFileSync(join(target.runDir, "data", "variants", OVERSAMPLE_NOTE_FILENAME), "utf8")) as Record<string, unknown>;
    expect(note["seed"]).toBe(42);
    expect(note["ratios"]).toEqual({ pl: 1, swb: 2 });
    expect(note["classes"]).toEqual([
      { doc_type: "pl", source_rows: 3, ratio: 1, final_rows: 3 },
      { doc_type: "swb", source_rows: 2, ratio: 2, final_rows: 4 },
    ]);
    const { f, result, confirmDetail } = await launchAfterAssemble(target);
    expect(Object.keys(result).sort()).toEqual(LAUNCH_RECEIPT_KEYS);
    expect(result["started"]).toBe(true);
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded"); // 启动时账本里已有本配置的记录
    expect(readReleaseLedger(f.ledger)).toHaveLength(1);
    expect(result["release"]).toMatchObject({ result: "recorded", decided_by: "user" });
    // 用户在确认卡上看到这一轮的真实数据：单据清单、各类行数×倍率、数据装配随机种子
    expect(confirmDetail).toContain("单据清单：pl、swb");
    expect(confirmDetail).toContain("pl 3 行×1 ＋ swb 2 行×2（合并后 7 行）");
    expect(confirmDetail).toContain("数据装配随机种子：42");
    expect(confirmDetail).toContain("| learning_rate | 1e-4 |"); // 训练参数表读的是装配产出的训练配置
  });

  it("L-基7 一类单据（一个槽位）：同一条路——装配（倍率缺省全 1，不碰合并件）→ 启动训练；回执结构与多类相同", async () => {
    const target = seedAssembleTarget({ pl: 3 });
    const prep = await assemble(target, {});
    expect(prep["ok"]).toBe(true);
    expect(prep["assemble_effective"]).toBe(true);
    expect(prep["oversample_applied"]).toBe(false);
    expect(prep["oversample"]).toEqual({ pl: 1 });
    expect(prep["seed"]).toBe(0);
    expect(readFileSync(join(target.runDir, "data", "variants", "train.jsonl"), "utf8").trim().split("\n")).toHaveLength(3);
    const { f, result, confirmDetail } = await launchAfterAssemble(target);
    expect(Object.keys(result).sort()).toEqual(LAUNCH_RECEIPT_KEYS);
    expect(result["started"]).toBe(true);
    expect(readFileSync(f.marker, "utf8").trim()).toBe("recorded");
    expect(readReleaseLedger(f.ledger)).toHaveLength(1);
    expect(result["release"]).toMatchObject({ result: "recorded", decided_by: "user" });
    expect(confirmDetail).toContain("单据清单：pl");
    expect(confirmDetail).toContain("pl 3 行×1（合并后 3 行）");
  });
});

// ── 检索断言（L-基3／L-拓1／L-拓3）：产品代码里与训练启动有关的几样东西，各只有该有的那些 ──

const REPO_ROOT = join(import.meta.dirname, "..", "..");
const SKIP_DIRS: ReadonlySet<string> = new Set(["node_modules", "dist"]);

/** 产品代码里去掉注释后的文本（只看代码与字符串字面量）。 */
const codeOf = (path: string): string => readFileSync(path, "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/(^|[^:])\/\/.*$/gm, "$1");

const sourceFilesUnder = (root: string): string[] => {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(entry.name)) out.push(full);
    }
  };
  walk(root);
  return out;
};

/** 产品代码的范围：packages/extensions 下各包的 src，与 src/core、src/agent、src/mcp。旧界面壳
 *  src/ui 不在其中（它还会合成已退役工具的调用，随旧壳处置）；src/core/generated 是生成物
 *  （随内核段表与源码扫描重生成），也不在其中。 */
const PRODUCT_ROOTS = [
  ...readdirSync(join(REPO_ROOT, "packages", "extensions"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `packages/extensions/${entry.name}/src`),
  "src/core",
  "src/agent",
  "src/mcp",
].filter((rel) => existsSync(join(REPO_ROOT, rel)));

/** 网页包的 client.js 在包根而不在 src 下——各包 src 的通配扫不到它，单独列入。 */
const PRODUCT_FILES = ["packages/extensions/atf-ui/client.js"].filter((rel) => existsSync(join(REPO_ROOT, rel)));

const productSources = (): Array<{ file: string; code: string }> => [
  ...PRODUCT_ROOTS.flatMap((rel) => sourceFilesUnder(join(REPO_ROOT, rel))),
  ...PRODUCT_FILES.map((rel) => join(REPO_ROOT, rel)),
]
  .filter((file) => !relative(REPO_ROOT, file).startsWith("src/core/generated/"))
  .map((file) => ({ file, code: codeOf(file) }));

describe("L-基3／L-拓1／L-拓3——检索断言：产品代码里与训练启动有关的几样东西，各只有该有的那些", () => {
  it("L-基3 产品代码里不再出现两个已退役的工具名与两个已删的网页对话框", () => {
    const retired = ["atf_launch_execute", "atf_joint_train", "TrainDialog", "JointTrainDialog"];
    const hits = productSources()
      .filter(({ code }) => retired.some((symbol) => code.includes(symbol)))
      .map(({ file }) => relative(REPO_ROOT, file)).sort();
    expect(hits, "产品代码里仍出现已退役的工具名或已删的对话框").toEqual([]);
  });

  it("L-基3 产品代码里的工具定义名有「启动训练」、没有两个已退役的工具", () => {
    const names = new Set(productSources()
      .flatMap(({ code }) => [...code.matchAll(/\bname:\s*"(atf_[a-z0-9_]+)"/g)].map((match) => match[1] ?? "")));
    expect(names.has("atf_run_training")).toBe(true);
    expect(names.has("atf_launch_execute")).toBe(false);
    expect(names.has("atf_joint_train")).toBe(false);
  });

  it("L-拓1 「启动执行」的执行底座 runLaunchScript 在产品代码里零引用", () => {
    const hits = productSources().filter(({ code }) => code.includes("runLaunchScript")).map(({ file }) => relative(REPO_ROOT, file));
    expect(hits, "产品代码里仍引用 runLaunchScript").toEqual([]);
  });

  it("L-拓3 产品代码里调内核登记命令的地方只有一处", () => {
    // 作为独立字符串字面量（命令行参数）出现才算调用——说明文字里的提及不算
    const hits = productSources()
      .filter(({ code }) => /["']--record-training-release["']/.test(code))
      .map(({ file }) => relative(REPO_ROOT, file));
    expect(hits, "调内核登记命令（--record-training-release）的地方").toEqual(["packages/extensions/atf-core/src/trainingRelease.ts"]);
  });
});

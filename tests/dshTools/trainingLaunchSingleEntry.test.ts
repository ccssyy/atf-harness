/**
 * 训练启动并成一个执行体（work/20261129-training-launch-single-entry）对抗用例——本步只动
 * 「启动训练」（atf_run_training）自己：确认 → 登记放行记录 → 启动。
 *
 * 覆盖面（用例名以任务书条款号起头）：
 *   L-基1  启动训练先写放行记录（有人值守：用户在确认卡上确认 → 替身脚本读到记录、账本新增一行）；
 *   L-基2  找不到训练配置不启动（不执行脚本、不写记录、回执带两条改法）；
 *   L-修1  登记的位置与失败处置（登记失败不启动／指纹不一致不启动／重复启动不新增行／回执带结果）；
 *   L-修9  有人值守只留一张确认卡（两个档各一张；三块内容＋三句话；零审批请求；暂停与通道故障不启动）；
 *   L-修10 无人值守档（不出卡、agent 决定并记账；同一任务已有训练在跑时不启动、不清场）。
 *
 * 夹具：启动脚本用替身（DRY_RUN 遍打印 ADMISSION=pass 即退；真跑遍先查放行账本、把结果写进
 * 标记文件，再按探活口径输出进料行、短暂存活后退出）；登记命令用替身内核（tests/fixtures/
 * trainingLaunchStub.ts）；另有一条走真内核的端到端用例，内核仓根取 ATF_KERNEL_SOURCE。
 *
 * 没做的：显卡窗口命中后的再确认（无人值守档不出卡）——atf_run_training 内部直接调
 * awaitGpuWindow、没有注入面，既有用例里也没有可复用的显卡排队夹具；不 mock 就得依赖真机
 * 显卡空闲，本文件不测，行为由 autoTraining.test.ts 的源码锚守住。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildRunTrainingTool } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { releaseSubjectShaOf, resolveLaunchSessionName, trainingSessionBase } from "@atf/dsh-atf-core";
import { launchConfirmCtx, readReleaseLedger, writeStubKernel, type StubAskQuestion } from "../fixtures/trainingLaunchStub.js";
import { guardTrainingLock } from "../fixtures/trainingLock.js";
import { tmuxTestOk } from "../fixtures/tmuxTestSocket.js";

// 批㊶-K：GPU 排队编排直启旁路（测试不等待真实 GPU 窗口——与 trainingFace.test.ts 同款）
process.env["ATF_GPU_POLL_MS"] = "0";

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
 *  approvals 记每一次审批请求（本步有人值守应当零次）；asks 记每一次提问的原样问题。 */
const tierCtx = (
  axes: { preset: string | null; sandbox: string },
  opts: { answer?: string; questions?: "ok" | "absent" | "throws" } = {},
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
        return { request: async (req: { reason: string }) => { approvals.push(req.reason); return "allowed-once"; } };
      }
      if (service === "userQuestions" && opts.questions !== "absent") {
        return {
          ask: async ({ questions }: { questions: ReadonlyArray<StubAskQuestion> }) => {
            if (opts.questions === "throws") throw new Error("card bridge down");
            asks.push(questions.map((question) => ({ ...question })));
            const answer = opts.answer ?? "确认启动";
            return { answers: questions.map((question) => ({ id: question.id, selected: [answer], custom: "" })) };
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

const start = async (ctx: { get(service: string): unknown }, f: LaunchFixture, kernelDir: string, exec: unknown = plainExec): Promise<Receipt> => {
  const tool = buildRunTrainingTool(ctx, { runsRoot: f.root, logDir: join(f.root, "logs"), kernelDir, ctx, canonicalRoots: [] }) as unknown as Tool;
  return await tool.execute({ action: "start", train_sh: f.trainSh, run_id: RUN_ID }, exec);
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
  });
});

describe("L-修9——有人值守只留一张确认卡", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));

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

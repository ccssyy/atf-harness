import { stubEvalRound } from "./evalRoundStub.js";
/**
 * 批⑱M2.75 测试锚——训练执行段三工具投影（atf_run_training/atf_evaluate/atf_analyze_badcases）：
 * 协议适配＋danger_confirm 联动＋mock 执行（DRY_RUN mock train.sh／status 枚举）。
 * 批㊶-ISO D2①：本文件全部 tmux 操作（启动链真启停／探活断言／收尾 kill）走 vitest 全局
 * fixture 建立的独立测试 socket（atf-test-<runid>，见 tests/fixtures/tmuxTestSocket.ts）——
 * 默认 socket 零触碰；批㊶-W 时代的逐用例真训练 guard 由此退役（结构性规则取代补丁）。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildRunTrainingTool,
  buildEvalTools,
  deriveDeclaredModelName,
  findPrelaunchReport,
  validateFixedCheckpoint,
  extractMasterPort,
  formatPortConflictNote,
  modelLabelLooksDefault,
  parseTrainerLine,
  probePortOccupant,
  renderTaskCardText,
  rotateTrainLog,
  startLossIngest,
  terminateOccupant,
} from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { evalOrchSessionBase, resolveLaunchSessionName, trainingSessionBase } from "@atf/dsh-atf-core";
import { tmuxTestOk } from "../fixtures/tmuxTestSocket.js";
// D112 训练互斥守卫：真训练在跑时本文件杀伤面 describe 逐用例 skip（探测式训练锁，
// 语义见 tests/fixtures/trainingLock.ts 头注——B7 缺陷⑪收口）
import { guardTrainingLock } from "../fixtures/trainingLock.js";
import { launchConfirmCtx, writeStubKernel } from "../fixtures/trainingLaunchStub.js";

const repoRoot = "/data/sam/ATF-Harness";
// 批㊶-K：GPU 排队编排直启旁路（测试不等待真实 GPU 窗口）
process.env["ATF_GPU_POLL_MS"] = "0";
// 批㊶Q增补三 段2：start 探活窗口 3s（长驻夹具 feed→settle 2s 全程 ≤3s；秒退夹具首轮即判 dead）
process.env["ATF_TRAIN_STARTUP_PROBE_MS"] = "3000";
const tempRoots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "m2dot75-test-"));
  tempRoots.push(root);
  return root;
};
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const noApproval = { get: () => undefined };
const fakeExec = { callId: "t" };
type Tool = { name: string; execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>> };

// 批㊶-ISO D2①：本文件命名域解析值（fixture 注入前缀 env——生产面同源解析；断言/清理共用）
// 批㊶-P1 S1：基名作用域化——启动链 run_id 统一 r1，解析名随 run 取（并发 run 各占各的会话）
const launchName = (runId = "r1"): string => resolveLaunchSessionName(trainingSessionBase(runId));
const evalOrchName = (runId = "r1"): string => resolveLaunchSessionName(evalOrchSessionBase(runId));

/** 批㊶R前置 防线③ 夹具：run r1 的 iteration-config 指向本地假模型目录（含 config.json）。 */
const seedRunModelFixture = (root: string, runId = "r1", basePath?: string): string => {
  const modelDir = basePath ?? join(root, "models", "fake-model");
  mkdirSync(join(modelDir), { recursive: true });
  writeFileSync(join(modelDir, "config.json"), "{}\n");
  mkdirSync(join(root, runId, "prep"), { recursive: true });
  writeFileSync(
    join(root, runId, "prep", "iteration-config.json"),
    `${JSON.stringify({ base_model: { path: modelDir }, training: { learning_rate: "1e-4", num_train_epochs: 3 } }, null, 1)}\n`,
  );
  return modelDir;
};

/** mock train.sh：DRY_RUN 打印 ADMISSION=pass 后正常退出（校验面 mock）；masterPort>0 时声明端口。
 *  批㊶-W F7：TRAIN_CMD 带 iteration-config 夹具同值键（learning_rate/num_train_epochs）——
 *  透传对账通过后才达后续链路（对账是 start 门禁之一）。 */
const writeMockTrainSh = (root: string, admissionPass = true, masterPort = 39_001): string => {
  const path = join(root, "train.sh");
  const portLine = masterPort > 0 ? `export MASTER_PORT=\${MASTER_PORT:-${masterPort}}\n` : "";
  writeFileSync(path, admissionPass
    ? `#!/bin/bash\n${portLine}echo 'SHA=pass entries=1'\necho 'ADMISSION=pass keys=1'\nTRAIN_CMD=( '--learning_rate' '1e-4' '--num_train_epochs' '3' )\nexit 0\n`
    : "#!/bin/bash\necho 'admission broken'\nexit 1\n");
  // 段4 起 start 链带 prelaunch 在场检查——缺省夹具默认在场（缺失场景由用例显式删除）
  writeFileSync(join(root, "prelaunch-report.md"), "# 训练前报告\n");
  seedRunModelFixture(root);
  return path;
};

/** 长驻 mock train.sh（批㊶Q增补三 段2）：进料行（SHA/ADMISSION pass）后 sleep 保活——
 *  探活 feed_ok 路径夹具；tmux 会话由测试尾声 kill（见各用例 finally）。F7 对账键同上。 */
const writeLongRunningTrainSh = (root: string, masterPort = 39_001): string => {
  const path = join(root, "train.sh");
  // DRY_RUN=1 校验步即退（runCapture 60s 超时面）；真跑形态进料行＋sleep 20 保活供探活
  writeFileSync(path, `#!/bin/bash\nexport MASTER_PORT=\${MASTER_PORT:-${masterPort}}\necho 'SHA=pass entries=1'\necho 'ADMISSION=pass keys=1'\nTRAIN_CMD=( '--learning_rate' '1e-4' '--num_train_epochs' '3' )\nif [ "\${DRY_RUN:-0}" = "1" ]; then exit 0; fi\nsleep 20\n`);
  writeFileSync(join(root, "prelaunch-report.md"), "# 训练前报告\n");
  seedRunModelFixture(root);
  return path;
};

/** 在本进程内占住一个端口（测试结束由调用方关闭）。 */
const holdPort = (port: number): Promise<net.Server> =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(port, "0.0.0.0", () => resolve(srv));
  });

describe("atf_run_training（danger 必确认＋DRY_RUN 校验门＋status 枚举）", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));
  it("start：无提问服务（确认卡通道缺席）→ 结构化拒绝（fail-closed，不启动）", async () => {
    const root = tempRoot();
    const trainSh = writeMockTrainSh(root);
    const tool = buildRunTrainingTool(noApproval, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx: noApproval }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
    expect(result).toMatchObject({ started: false, error: "launch_not_confirmed", outcome: "unavailable" });
    expect(tmuxAbsent(launchName())).toBe(true);
  });

  it("start：确认启动 + DRY_RUN 失败 → 如实拒启动（校验门；P0 起校验在确认之后——确认卡先出），不进 tmux", async () => {
    const root = tempRoot();
    const trainSh = writeMockTrainSh(root, false);
    let approvals = 0;
    const countingCtx = launchConfirmCtx({ onAsk: () => { approvals += 1; } });
    const tool = buildRunTrainingTool(countingCtx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx: countingCtx }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
    expect(approvals).toBe(1); // 校验发生在确认之后（owner 2026-11-24：确认前不执行模型指定脚本）
    expect(result.started).toBe(false);
    expect(String(result.dry_stdout_head)).toContain("admission broken");
  });

  it("start：prelaunch 报告缺失 → prelaunch_report_missing 拒绝（prepare SKILL.md:84 确认制；不进确认不进 tmux）", async () => {
    const root = tempRoot();
    const trainSh = writeMockTrainSh(root, true);
    rmSync(join(root, "prelaunch-report.md"));
    let calls = 0;
    const ctx = launchConfirmCtx({ onAsk: () => { calls += 1; } });
    const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
    expect(result.started).toBe(false);
    expect(result.error).toBe("prelaunch_report_missing");
    expect(calls).toBe(0);
    expect(tmuxAbsent(launchName())).toBe(true);
  });

  it("start：prelaunch 报告在场（显式路径或 train.sh 同目录 prelaunch*）→ 通过在场检查继续后续链", async () => {
    const root = tempRoot();
    const trainSh = writeLongRunningTrainSh(root); // 夹具自带 prelaunch-report.md（在场）；长驻供探活 feed_ok
    const tool = buildRunTrainingTool(launchConfirmCtx(), { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx: launchConfirmCtx() }) as unknown as Tool;
    try {
      const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
      expect(result.started).toBe(true); // 在场检查过后走完端口预检＋确认卡确认＋登记放行＋探活
      expect(String(result.note)).toContain("探活");
    } finally {
      tmuxTestOk(`kill-session -t ${launchName()}`);
    }
  });

  it("findPrelaunchReport：prelaunch*.md/json 命中，其他文件不命中", () => {
    const root = tempRoot();
    expect(findPrelaunchReport(root)).toBeNull();
    writeFileSync(join(root, "prelaunch-report.md"), "x");
    writeFileSync(join(root, "train.sh"), "x");
    expect(findPrelaunchReport(root)).toContain("prelaunch-report.md");
  });

  it("start：确认启动 + DRY_RUN 过 → tmux 常驻启动＋返回启动凭据（mock 秒退脚本）", async () => {
    const root = tempRoot();
    const trainSh = writeLongRunningTrainSh(root);
    const tool = buildRunTrainingTool(launchConfirmCtx(), { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx: launchConfirmCtx() }) as unknown as Tool;
    try {
      const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
      expect(result.started).toBe(true);
      expect(result.tmux).toBe(launchName()); // 批㊶-ISO E1：凭据会话名＝命名域解析值
      // 批㊶Q增补三 段2：note 与实况一致——feed_ok 注明探活已确认进料
      expect(String(result.note)).toContain("探活已确认进料");
      expect((result.probe as Record<string, unknown>).outcome).toBe("feed_ok");
    } finally {
      tmuxTestOk(`kill-session -t ${launchName()}`);
    }
  });

  it("start：秒退脚本 → 探活判 dead → started:false＋startup_failed（段2 终结 started:true 假成功——VERIFY 3 构造）", async () => {
    const root = tempRoot();
    const trainSh = writeMockTrainSh(root, true); // 秒退（exit 0 但进程退出）
    const tool = buildRunTrainingTool(launchConfirmCtx(), { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx: launchConfirmCtx() }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
    expect(result.started).toBe(false);
    expect(result.error).toBe("startup_failed");
    expect(String(result.note)).toContain("训练未启动成功");
  });

  // —— 批㊶-P1 S3：同 run_id 双启串行闸（防御纵深——请示是一等工具，不静默双启不静默清场）——

  /** userQuestions 假件（form 卡应答——selected 逐条 key=value，与 confirmFace 同回传面）。
   *  启动确认卡（问题 id 以 launch-confirm- 起头）固定应答「确认启动」；其余问题（双启请示）按 answer() 应答。 */
  const askCtx = (answer: () => string | { code: string }, withApproval = true) => ({
    get: (s: string) => {
      if (s === "userQuestions") {
        return { ask: async ({ questions }: { questions: ReadonlyArray<{ id: string }> }) => {
          if (questions[0]?.id.startsWith("launch-confirm-")) return { answers: [{ id: questions[0].id, selected: ["确认启动"] }] };
          const a = answer();
          if (typeof a !== "string") throw Object.assign(new Error("ask cancelled"), { code: a.code });
          return { answers: [{ id: questions[0]?.id ?? "", selected: [a] }] };
        } };
      }
      return withApproval && s === "approval" ? { request: async () => "allowed-once" } : undefined;
    },
  });
  const seedLiveSession = (): void => { tmuxTestOk(`new-session -d -s ${launchName()} "sleep 120"`); };

  it("start：同 run_id 会话已在场＋请示卡应答失败 → double_launch_not_confirmed fail-closed（不清场不双启）", async () => {
    const root = tempRoot();
    const trainSh = writeLongRunningTrainSh(root);
    seedLiveSession();
    try {
      // 确认卡与双启请示走同一条提问通道——通道缺席在确认卡处就被拦；这里让请示卡应答失败
      const tool = buildRunTrainingTool(askCtx(() => ({ code: "ASK_BROKEN" })), { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx: askCtx(() => ({ code: "ASK_BROKEN" })) }) as unknown as Tool;
      const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
      expect(result.started).toBe(false);
      expect(result.error).toBe("double_launch_not_confirmed");
      expect(result.outcome).toBe("ask_failed");
      expect(result.tmux).toBe(launchName());
      // 旧会话原样在场（未 kill——不静默清场）
      expect(tmuxAbsent(launchName())).toBe(false);
    } finally {
      tmuxTestOk(`kill-session -t ${launchName()}`);
    }
  });

  it("start：同 run_id 双启请示应答 no → declined 拒绝，旧会话保留", async () => {
    const root = tempRoot();
    const trainSh = writeLongRunningTrainSh(root);
    seedLiveSession();
    try {
      const ctx = askCtx(() => "proceed=no");
      const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
      const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
      expect(result.started).toBe(false);
      expect(result.error).toBe("double_launch_not_confirmed");
      expect(result.outcome).toBe("declined");
      expect(tmuxAbsent(launchName())).toBe(false);
    } finally {
      tmuxTestOk(`kill-session -t ${launchName()}`);
    }
  });

  it("start：同 run_id 双启请示卡被关闭（ASK_CANCELLED）→ cancelled 拒绝，旧会话保留", async () => {
    const root = tempRoot();
    const trainSh = writeLongRunningTrainSh(root);
    seedLiveSession();
    try {
      const ctx = askCtx(() => ({ code: "ASK_CANCELLED" }));
      const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
      const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
      expect(result.started).toBe(false);
      expect(result.outcome).toBe("cancelled");
      expect(tmuxAbsent(launchName())).toBe(false);
    } finally {
      tmuxTestOk(`kill-session -t ${launchName()}`);
    }
  });

  it("start：同 run_id 双启请示应答 yes → 清旧重启成功（旧会话被替换为本次会话）", async () => {
    const root = tempRoot();
    const trainSh = writeLongRunningTrainSh(root);
    seedLiveSession();
    try {
      const ctx = askCtx(() => "proceed=yes");
      const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
      const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
      expect(result.started).toBe(true); // 请示放行→kill 旧→新会话探活 feed_ok
      expect(result.tmux).toBe(launchName());
      expect((result.probe as Record<string, unknown>).outcome).toBe("feed_ok");
    } finally {
      tmuxTestOk(`kill-session -t ${launchName()}`);
    }
  });

  it("start：不同 run_id 不触发闸——r1/r2 并发启动，两会话并存互不踩（工具级并发最小链）", async () => {
    const root = tempRoot();
    const trainSh = writeLongRunningTrainSh(root);
    // r2 自有 run 夹具（start 面模型复核按 run 取 iteration-config——批㊶R前置 防线③同链）
    seedRunModelFixture(root, "r2");
    // 两工具实例各自 logDir（tee 目标/轮转互不干扰）；start 链前置跑一遍非 DRY_RUN 夹具
    // （≈20s/次）——两会话寿命各≈20s，串行二连发会等首会话自然消亡，故并发起停。
    const ctx = launchConfirmCtx();
    const tool1 = buildRunTrainingTool(ctx, { runsRoot: root, logDir: join(root, "logs-r1"), kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
    const tool2 = buildRunTrainingTool(ctx, { runsRoot: root, logDir: join(root, "logs-r2"), kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
    try {
      const [r1, r2] = await Promise.all([
        tool1.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec),
        tool2.execute({ action: "start", train_sh: trainSh, run_id: "r2" }, fakeExec),
      ]);
      expect(r1.started).toBe(true);
      expect(r2.started).toBe(true);
      expect(r2.tmux).toBe(launchName("r2"));
      expect(r2.tmux).not.toBe(r1.tmux); // 作用域名互异
      // liveness 按作用域名判定：两会话各自在场、status 各归各（互不踩）
      expect(tmuxAbsent(launchName("r1"))).toBe(false);
      expect(tmuxAbsent(launchName("r2"))).toBe(false);
      const [s1, s2] = await Promise.all([
        tool1.execute({ action: "status", train_sh: trainSh, run_id: "r1" }, fakeExec),
        tool2.execute({ action: "status", train_sh: trainSh, run_id: "r2" }, fakeExec),
      ]);
      expect(s1.running).toBe(true);
      expect(s2.running).toBe(true);
      expect(s1.tmux).not.toBe(s2.tmux);
      // 互不踩的 kill 面：收尾 kill r2 后 r1 仍在
      tmuxTestOk(`kill-session -t ${launchName("r2")}`);
      expect(tmuxAbsent(launchName("r1"))).toBe(false);
    } finally {
      tmuxTestOk(`kill-session -t ${launchName("r1")}`);
      tmuxTestOk(`kill-session -t ${launchName("r2")}`);
    }
  }, 120_000);

  it("status：ckpt 枚举＋loss 点数（runs/<id>/training 布局）", async () => {
    const root = tempRoot();
    const ckpt = join(root, "r1", "training", "checkpoint-30");
    mkdirSync(ckpt, { recursive: true });
    writeFileSync(join(ckpt, "adapter_model.safetensors"), "x");
    const tool = buildRunTrainingTool(noApproval, { runsRoot: root, logDir: root, kernelDir: "/tmp/x", ctx: noApproval }) as unknown as Tool;
    const result = await tool.execute({ action: "status", train_sh: join(root, "x.sh"), run_id: "r1" }, fakeExec);
    expect(result.ckpts as string[]).toEqual(["checkpoint-30"]);
    expect(String(result.latest_ckpt)).toContain("checkpoint-30");
  });

  it("status：九段任务卡段状态（目录标记推导与监控同步器同源）＋render 渲染 checklist", async () => {
    const root = tempRoot();
    const runDir = join(root, "r-task");
    mkdirSync(join(runDir, "training"), { recursive: true });
    writeFileSync(join(runDir, "registration.json"), "{}");
    writeFileSync(join(runDir, "training", "loss-series.json"), JSON.stringify([{ train_loss: 0.4 }]));
    // 批㊶-N N-1 段序守卫：前序段锚补齐（真实 run 形态——否则 training active 前移）
    writeFileSync(join(runDir, "label_qc"), "{}");
    mkdirSync(join(runDir, "webui"), { recursive: true });
    writeFileSync(join(runDir, "webui", "config-snapshot.json"), "{}");
    writeFileSync(join(runDir, "contract-candidate.json"), "{}");
    mkdirSync(join(runDir, "split"), { recursive: true });
    mkdirSync(join(runDir, "data", "style-split", "pl"), { recursive: true });
    mkdirSync(join(runDir, "stage"), { recursive: true });
    writeFileSync(join(runDir, "stage", "stage-style_split.pl.summary.json"),
      JSON.stringify({ mode: "stage", run_id: "r-task", stage: "style_split", stages: { "style_split:pl": "ok" }, exit_code: 0 }), "utf8");
    mkdirSync(join(runDir, "launch"), { recursive: true });
    writeFileSync(join(runDir, "launch", "train.sh"), "#!/bin/bash\n");
    const tool = buildRunTrainingTool(noApproval, { runsRoot: root, logDir: root, kernelDir: "/tmp/x", ctx: noApproval }) as unknown as Tool & { output: { render: (args: unknown, value: unknown) => Array<{ type: string; text: string }> } };
    const result = await tool.execute({ action: "status", train_sh: join(root, "x.sh"), run_id: "r-task" }, fakeExec);
    const segments = result.segments as Array<{ key: string; status: string }>;
    // D264/ADR-0021：段灯全生命周期＝管线 9 段+snapshot+训练后 4 段（training_run/
    // checkpoint_eval/badcase_analysis/iteration_proposal）；training 键仍不在灯面（独立卡承载不变）。
    expect(segments).toHaveLength(14);
    expect(segments.find((s) => s.key === "register")?.status).toBe("done");
    expect(segments.find((s) => s.key === "training")).toBeUndefined();
    expect(segments.find((s) => s.key === "training_prep")?.status).toBe("pending");
    // D264 锚：训练后段在灯面（pending 态——产物未落盘）
    for (const key of ["training_run", "checkpoint_eval", "badcase_analysis", "iteration_proposal"]) {
      expect(segments.find((s) => s.key === key)?.status).toBe("pending");
    }
    const blocks = tool.output.render({}, result);
    const text = blocks[0]?.text ?? "";
    expect(text).toContain("训练任务卡 — run r-task");
    expect(text).toContain("✓ 数据登记");
    expect(text).toContain("✓ 准入检查");
    expect(text).toContain("○ 训练准备");
    expect(text).toContain("进度 7/14"); // D264/ADR-0021 全生命周期 14 段口径（9 管线+snapshot+训练后 4）
    expect(text).toMatch(/运行中|未运行/); // tmux 在场与否二态均如实
    expect(text).toContain("loss 点数：1");
    // start 结果不走任务卡（保持 JSON 卡面）
    const startBlocks = tool.output.render({}, { started: true, tmux: launchName() });
    expect(startBlocks[0]?.text).toContain('"started"');
  });
});

describe("任务卡卡面（renderTaskCardText——liveness 覆盖语义）", () => {
  const base = { action: "status", run_id: "r1", loss_points: 3, tmux: launchName(), segments: [
    { key: "register", label: "数据登记", status: "done" as const },
    { key: "training", label: "训练执行", status: "done" as const },
    { key: "evaluate", label: "评估与可视化", status: "pending" as const },
  ] };
  it("running=true：训练段提升 active（tmux 探测为进程态权威）", () => {
    const text = renderTaskCardText({ ...base, running: true });
    expect(text).toContain("● 训练执行");
    expect(text).toContain(`运行中（tmux ${launchName()}）`); // 批㊶-ISO E1：随命名域解析名自然变化
    expect(text).toContain("进度 1/3");
  });
  it("running=false：训练段 done+loss 在场=已结束（B5 三态消歧——发现 14）", () => {
    const text = renderTaskCardText({ ...base, running: false });
    expect(text).toContain("✓ 训练执行");
    expect(text).toContain("已结束");
  });
  it("tmux 探测被命名域拒绝（tmux_probe）→ 未运行＋guidance 回流可见（批㊶-ISO E1 fail-closed）", () => {
    const text = renderTaskCardText({
      ...base, running: false,
      tmux_probe: { ok: false as const, reason: "session_prefix_unset:ATF_TMUX_SESSION_PREFIX", guidance: "该环境未配置 ATF_TMUX_SESSION_PREFIX，禁止触碰默认 socket 会话" },
    });
    expect(text).toContain("tmux 探测拒绝");
    expect(text).toContain("禁止触碰默认 socket 会话");
  });
  it("非 status/无段状态 → null（调用方保持 JSON 卡面）", () => {
    expect(renderTaskCardText({ action: "start" })).toBeNull();
    expect(renderTaskCardText({ action: "status" })).toBeNull();
  });
});

describe("atf_evaluate（批㉕B 段3 正道链——机器事实 fail-closed＋EVAL_RELEASE 确认卡）", () => {
  type Tool = { name: string; execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>> };
  const evalOf = (runsRoot: string, kernelDir: string, ctx: { get: (s: string) => unknown }): Tool =>
    (buildEvalTools(ctx, { resolveEvalRound: stubEvalRound, runsRoot, logDir: runsRoot, kernelDir }).find((t) => (t as Tool).name === "atf_evaluate") as Tool);

  /** mock pin：generate_eval_service 可控失败（exit 2＋block JSON）或成功（写 manifest）；prelaunch 写报告；其余写最小产物。 */
  const writeMockPin = (pin: string, opts: { machineFactsFail?: boolean; labelLeak?: boolean } = {}) => {
    const dir = join(pin, "skills", "atf-evaluate-checkpoints", "scripts");
    mkdirSync(dir, { recursive: true });
    mkdirSync(join(pin, "skills", "atf-admit-training-data", "scripts"), { recursive: true });
    writeFileSync(join(pin, "skills", "atf-admit-training-data", "scripts", "render_prompt.py"), "# renderer\n");
    const models = opts.labelLeak
      ? ["gpt-4o", "gpt-4o-lora"]
      : ["test-awq-base", "run-regress-formal-02_ckpt141"];
    const gen = join(dir, "generate_eval_service.py");
    writeFileSync(gen, `#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
if "--record-eval-release" in args:
    print(json.dumps({"recorded": True})); sys.exit(0)
out = args[args.index("--out") + 1]
${opts.machineFactsFail
      ? `os.makedirs(out, exist_ok=True)
open(os.path.join(out, "machine-facts-block.json"), "w").write(json.dumps({"schema_version": "MissingFactsBlock/v1", "block": "machine_facts_missing", "missing": ["paths.awq_base"], "how_to_provide": {}, "rule": "机器事实不设默认值"}))
sys.stderr.write("machine_fact_missing:paths.awq_base\\n"); sys.exit(2)`
      : `os.makedirs(out, exist_ok=True)
open(os.path.join(out, "service_manifest.json"), "w").write(json.dumps({"expected_model_names": ${JSON.stringify(models)}, "config_sha256": "a" * 64, "request_defaults": {"port": 5021, "temperature": 0}}))
print(json.dumps({"out": out}))`}`);
    writeFileSync(join(dir, "run_formal_eval.py"), "# runner mock（编排件引用存在性）\n");
    writeFileSync(join(dir, "generate_eval_orchestration.py"), `#!/usr/bin/env python3
import os, sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
open(os.path.join(out, "eval_orchestration.sh"), "w").write("#!/bin/bash\\necho '[mock] no-op orchestration'\\nexit 0\\n")
print("{}")`);
    writeFileSync(join(dir, "generate_checkpoint_plan.py"), `#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
open(os.path.join(out, "ckpt_plan.json"), "w").write("{}")
print("{}")`);
    writeFileSync(join(dir, "build_service_prelaunch_report.py"), `#!/usr/bin/env python3
import os, sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
open(out, "w").write("# 九必报项\\n- GPU 现状\\n- 端口(环境档案层)\\n")
print("{}")`);
    // ckpt-plan 与 orchestration 的 --out 语义：ckpt-plan 产 ckpt_plan.json＋stage_checkpoints.sh；orch 产 eval_orchestration.sh（零 effect 假件）
    writeFileSync(join(dir, "generate_checkpoint_plan.py"), `#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
open(os.path.join(out, "ckpt_plan.json"), "w").write("{}")
open(os.path.join(out, "stage_checkpoints.sh"), "w").write("#!/bin/bash\\nexit 0\\n")
print("{}")`);
    writeFileSync(join(dir, "generate_eval_orchestration.py"), `#!/usr/bin/env python3
import os, sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
open(os.path.join(out, "eval_orchestration.sh"), "w").write("#!/bin/bash\\necho '[dry-smoke] no-op orchestration'\\nexit 0\\n")
print("{}")`);
  };
  /** D114：编排生成 argv 记录版 pin（generate_eval_orchestration 把 args 落盘 orch-argv.json）。 */
  const writeMockPinRecordingOrch = (pin: string): void => {
    writeMockPin(pin);
    const dir = join(pin, "skills", "atf-evaluate-checkpoints", "scripts");
    writeFileSync(join(dir, "generate_eval_orchestration.py"), `#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
open(os.path.join(out, "eval_orchestration.sh"), "w").write("#!/bin/bash\\nexit 0\\n")
open(os.path.join(out, "orch-argv.json"), "w").write(json.dumps(args))
print("{}")`);
  };
  const writeFixtureInputs = (root: string) => {
    const assets = join(root, "assets");
    mkdirSync(assets, { recursive: true });
    writeFileSync(join(assets, "eval_labels.jsonl"), "{}\n");
    writeFileSync(join(assets, "test_images.json"), "{}");
    const serviceConfig = join(root, "EvalServiceConfig.v1.json");
    writeFileSync(serviceConfig, JSON.stringify({ schema_version: "EvalServiceConfig/v1", base_model_name: "awq-base-mock", run_id: "run-regress-formal-02", port: 5021 }));
    // D14：field_config 显式传入路径须真实存在（缺省解析 fail-closed 后显式缺失同样拒）
    writeFileSync(join(root, "field-config.json"), JSON.stringify({
      schema_version: "PromptFieldConfig/v1", document_type: "pl", document_zh: "装箱单",
      fields: [{ field_id: "doc_identifier", group: "doc_identifier", zh: "单据标识", definition: "d", locators: [] }],
      training_excluded_fields: [],
    }));
    // B1：run 目录须真实在位（显式 run_id 存在性前置——ckpt 入 run 目录即真实布局种子）
    const ckpt = join(root, "run-regress-formal-02", "training", "checkpoint-141");
    mkdirSync(ckpt, { recursive: true });
    writeFileSync(join(ckpt, "adapter_model.safetensors"), "x");
    // D91：评估 lane 任务事实在位（恰一 lane——不传 lane 走 task_fact 判定，不再缺省 goods）
    mkdirSync(join(root, "run-regress-formal-02", "l1"), { recursive: true });
    writeFileSync(join(root, "run-regress-formal-02", "l1", "training-data-manifest.json"), `${JSON.stringify({ schema_version: "TrainingDataArtifact/v1", lanes: { goods: {} } })}\n`);
    return { assets, serviceConfig, ckpt };
  };
  const startArgs = (root: string, f: { assets: string; serviceConfig: string; ckpt: string }, pin: string) => ({
    action: "start", run_id: "run-regress-formal-02", adapter_path: f.ckpt,
    eval_assets_dir: f.assets, field_config: join(root, "field-config.json"),
    service_config: f.serviceConfig, env_profile: "a800-local", deploy: join(root, "deploy.local.yaml"),
    // 批C2 E6：资产绑定通道在位（夹具资产＝run 外路径——owner 级确认走外部显式通道）
    assets_external_confirm: true,
  });

  it("批C2 E6：资产未绑定（无 split-manifest/外部确认）→ 卡前快败＋指路（不进审批不放行）", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeMockPin(pin);
    let calls = 0;
    const ctx = { get: (s: string) => (s === "approval" ? { request: async () => { calls += 1; return "allowed-once"; } } : undefined) };
    const args = { ...startArgs(root, writeFixtureInputs(root), pin) } as Record<string, unknown>;
    delete args["assets_external_confirm"];
    const result = await evalOf(root, pin, ctx).execute(args, fakeExec) as Record<string, unknown>;
    expect(result["error"]).toBe("eval_assets_binding_missing");
    expect(String(result["note"])).toContain("assets_split_manifest");
    expect(String(result["note"])).toContain("assets_external_confirm");
    expect(calls).toBe(0); // 卡前快败——审批面板未被触达（放行不再被浪费）
  });

  it("D114：run 树 publish-*/split-manifest.json 自动发现绑定——不传不确认也走正道；编排计划带 --prompt-renderer＋--split-manifest（B7 缺口⑬收口）", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeMockPinRecordingOrch(pin);
    const f = writeFixtureInputs(root);
    // walkthrough 发布区布局：publish-<ws>/split-manifest.json（B7 实锚形态）
    const publishDir = join(root, "run-regress-formal-02", "publish-ws-7a34020b");
    mkdirSync(publishDir, { recursive: true });
    writeFileSync(join(publishDir, "split-manifest.json"), JSON.stringify({ assignments: [] }));
    let approvalReason = "";
    const ctx = { get: (s: string) => (s === "approval" ? { request: async (req: { reason: string }) => { approvalReason = req.reason; return "allowed-once"; } } : undefined) };
    const args = { ...startArgs(root, f, pin) } as Record<string, unknown>;
    delete args["assets_external_confirm"]; // 既不显式绑定也不 owner 确认——自动发现承接
    const result = await evalOf(root, pin, ctx).execute(args, fakeExec) as Record<string, unknown>;
    expect(result["started"]).toBe(true);
    // 卡面分区清单来源行（自动发现不静默）
    expect(approvalReason).toContain("run 树自动发现");
    // 编排生成 argv：--prompt-renderer（生成期必填——此前漏传即 B7 缺口⑬）＋--split-manifest（发现值）
    const roundDir = result["eval_round"] as string;
    const orchArgv = JSON.parse(readFileSync(join(roundDir, "orch", "orch-argv.json"), "utf8")) as string[];
    const rendererIdx = orchArgv.indexOf("--prompt-renderer");
    expect(rendererIdx).toBeGreaterThan(-1);
    expect(orchArgv[rendererIdx + 1]).toBe(join(pin, "skills", "atf-admit-training-data", "scripts", "render_prompt.py"));
    const splitIdx = orchArgv.indexOf("--split-manifest");
    expect(splitIdx).toBeGreaterThan(-1);
    expect(orchArgv[splitIdx + 1]).toBe(join(publishDir, "split-manifest.json"));
  });

  it("D114：显式 owner 外部确认优先于自动发现（外部通道不被发现覆盖）", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeMockPinRecordingOrch(pin);
    const f = writeFixtureInputs(root);
    const publishDir = join(root, "run-regress-formal-02", "publish-ws-x");
    mkdirSync(publishDir, { recursive: true });
    writeFileSync(join(publishDir, "split-manifest.json"), JSON.stringify({ assignments: [] }));
    let approvalReason = "";
    const ctx = { get: (s: string) => (s === "approval" ? { request: async (req: { reason: string }) => { approvalReason = req.reason; return "allowed-once"; } } : undefined) };
    const result = await evalOf(root, pin, ctx).execute(startArgs(root, f, pin), fakeExec) as Record<string, unknown>; // 夹具默认 assets_external_confirm:true
    expect(result["started"]).toBe(true);
    expect(approvalReason).toContain("owner 级外部确认通道");
    const roundDir = result["eval_round"] as string;
    const orchArgv = JSON.parse(readFileSync(join(roundDir, "orch", "orch-argv.json"), "utf8")) as string[];
    expect(orchArgv.indexOf("--split-manifest")).toBe(-1); // 外部通道：不传 split-manifest
    expect(orchArgv.indexOf("--assets-external-confirm")).toBeGreaterThan(-1);
  });

  it("start：pin 脚本缺失 → skill_script_missing（不进审批）", async () => {
    const root = tempRoot();
    let calls = 0;
    const ctx = { get: (s: string) => (s === "approval" ? { request: async () => { calls += 1; return "allowed-once"; } } : undefined) };
    const result = await evalOf(root, tempRoot(), ctx).execute(startArgs(root, writeFixtureInputs(root), root), fakeExec);
    expect(result.started).toBe(false);
    expect(result.error).toBe("skill_script_missing");
    expect(calls).toBe(0);
  });

  it("adapter 固定编号校验：latest/无编号/符号链接/缺目录各拒；checkpoint-<数字> 过", async () => {
    expect(validateFixedCheckpoint("/x/latest")).toMatchObject({ ok: false });
    expect(validateFixedCheckpoint("/x/checkpoint-abc")).toMatchObject({ ok: false });
    expect(validateFixedCheckpoint("/x/does-not-exist/checkpoint-9")).toMatchObject({ ok: false });
    const root = tempRoot();
    const real = join(root, "checkpoint-141");
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, "adapter_model.safetensors"), "x");
    expect(validateFixedCheckpoint(real)).toEqual({ ok: true });
    const link = join(root, "checkpoint-7");
    symlinkSync(real, link);
    expect(validateFixedCheckpoint(link)).toMatchObject({ ok: false, reason: "checkpoint_symlink_forbidden" });
  });

  it("start：机器事实缺失（脚本 exit 2＋MissingFactsBlock）→ 结构化报缺＋指路，不进审批不启动", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeMockPin(pin, { machineFactsFail: true });
    const f = writeFixtureInputs(root);
    let calls = 0;
    const ctx = { get: (s: string) => (s === "approval" ? { request: async () => { calls += 1; return "allowed-once"; } } : undefined) };
    const result = await evalOf(root, pin, ctx).execute(startArgs(root, f, pin), fakeExec);
    expect(result.started).toBe(false);
    expect(result.error).toBe("machine_facts_missing");
    const block = result.missing_facts_block as Record<string, unknown>;
    expect(block.missing).toEqual(["paths.awq_base"]);
    expect(String(block.rule)).toContain("不设默认值");
    expect(calls).toBe(0);
  });

  it("start：manifest 期望模型名含 gpt-*/claude-* → serving_model_label_default_leak 拒收", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeMockPin(pin, { labelLeak: true });
    const f = writeFixtureInputs(root);
    const result = await evalOf(root, pin, noApproval).execute(startArgs(root, f, pin), fakeExec);
    expect(result.started).toBe(false);
    expect(result.error).toBe("serving_model_label_default_leak");
  });

  it("start 全链（mock pin）：确认报告上卡→放行→账本登记→ckpt 计划→编排件→tmux 后台（runner/坐标经 $@ 透传）", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeMockPin(pin);
    const f = writeFixtureInputs(root);
    const seen: string[] = [];
    const ctx = { get: (s: string) => (s === "approval" ? { request: async (req: { reason: string }) => { seen.push(req.reason); return "allowed-once"; } } : undefined) };
    const result = await evalOf(root, pin, ctx).execute(startArgs(root, f, pin), fakeExec);
    expect(result.started).toBe(true);
    // 批㊶-P1 S1：编排会话名随 run 取（本用例 run_id=run-regress-formal-02）
    expect(result.tmux).toBe(evalOrchName("run-regress-formal-02")); // 批㊶-ISO E1：编排会话同入命名域
    expect(String(result.eval_round)).toMatch(/1-\d{8}$/); // 首轮
    expect(String(result.release)).toContain("eval-release");
    // D14 翻新：确认卡 headline＝评估放行（报告 H1 不再上卡）；卡面无参数名/绝对路径
    expect(seen[0]).toContain("评估放行 — run-regress-formal-02");
    expect(seen[0]).not.toContain("完整报告：");
    expect(seen[0]).not.toContain("adapter_path");
    tmuxTestOk(`kill-session -t ${evalOrchName("run-regress-formal-02")}`);
  });

  it("status：轮目录布局下 receipt/state/四件套/model 与 manifest 对拍", async () => {
    const root = tempRoot();
    const round = join(root, "run-e2e", "eval", "1-20261003");
    const orchEval = join(round, "orch", "eval");
    mkdirSync(orchEval, { recursive: true });
    mkdirSync(join(round, "service", "service"), { recursive: true });
    writeFileSync(join(round, "service", "service", "service_receipt.json"), JSON.stringify({ status: "ready", models: ["m1"] }));
    writeFileSync(join(round, "service", "service_manifest.json"), JSON.stringify({ expected_model_names: ["base", "run-e2e_ckpt141"] }));
    writeFileSync(join(orchEval, "state.json"), JSON.stringify({ state: "eval_complete" }));
    for (const f of ["raw_predictions.jsonl", "metrics_summary.json", "badcases.jsonl", "indexes.csv"]) writeFileSync(join(orchEval, f), "{}\n");
    writeFileSync(join(orchEval, "metrics_summary.json"), JSON.stringify({ model: "run-e2e_ckpt141", micro: { f1: 0.26 } }));
    const tools = buildEvalTools(noApproval, { resolveEvalRound: stubEvalRound, runsRoot: root, logDir: root, kernelDir: root });
    const evaluate = (tools as Tool[]).find((t) => t.name === "atf_evaluate") as Tool;
    const result = await evaluate.execute({ action: "status", run_id: "run-e2e", adapter_path: "x", eval_assets_dir: root, field_config: "x", service_config: "x", env_profile: "x" }, fakeExec);
    expect(result.eval_round).toBe(join(round));
    expect(result.files as string[]).toHaveLength(4);
    expect(result.model_matches_manifest).toBe(true);
    const orchestration = result.orchestration as Record<string, unknown>;
    expect(orchestration.state).toBe("eval_complete");
    const service = result.service as Record<string, unknown>;
    expect(service.status).toBe("ready");
  });
});

describe("atf_analyze_badcases（批㉕B 段1 两步链——冻结账本→一键链，pin 单源）", () => {
  /** 造 mock pin 脚本；recordArgv 给出时两脚本把各自 argv 追加进该文件（调用面断言用）。 */
  const writeMockPinScripts = (pinRoot: string, opts: { freezeFail?: boolean; chainFail?: boolean; recordArgv?: string } = {}) => {
    const record = opts.recordArgv
      ? `import json as _json, sys as _sys\nopen(${JSON.stringify(opts.recordArgv)}, "a").write(_json.dumps(_sys.argv[1:]) + "\\n")\n`
      : "";
    const freezeScript = join(pinRoot, "skills", "atf-evaluate-checkpoints", "scripts", "build_raw_badcase_input.py");
    const chainScript = join(pinRoot, "skills", "atf-analyze-badcases", "scripts", "run_analysis_chain.py");
    mkdirSync(join(pinRoot, "skills", "atf-evaluate-checkpoints", "scripts"), { recursive: true });
    mkdirSync(join(pinRoot, "skills", "atf-analyze-badcases", "scripts"), { recursive: true });
    writeFileSync(freezeScript, `#!/usr/bin/env python3
${record}import json, os, sys
args = sys.argv[1:]
out_dir = args[args.index("--out-dir") + 1]
${opts.freezeFail
      ? `sys.stderr.write('freeze broken\\n'); sys.exit(2)`
      : `os.makedirs(out_dir, exist_ok=True)
open(os.path.join(out_dir, "raw-badcase-analysis.v1.json"), "w").write("{}")
print(json.dumps({"argv": args}))`}`);
    writeFileSync(chainScript, `#!/usr/bin/env python3
${record}import json, os, sys
args = sys.argv[1:]
${opts.chainFail
      ? `sys.stderr.write('chain broken\\n'); sys.exit(3)`
      : `out_dir = args[args.index("--output-dir") + 1]
os.makedirs(os.path.join(out_dir, "viewer"), exist_ok=True)
os.makedirs(os.path.join(out_dir, "report"), exist_ok=True)
open(os.path.join(out_dir, "viewer", "viewer.html"), "w").write("<html></html>")
open(os.path.join(out_dir, "report", "report.md"), "w").write("# report")
print(json.dumps({"argv": args}))`}`);
    return { freezeScript, chainScript };
  };
  /** 造评估四件套＋L1 eval 资产（images 布局＝assets 上级 images/，m12 同款）。 */
  const writeEvalFixtures = (root: string): { evalDir: string; assets: string } => {
    const evalDir = join(root, "r1", "eval");
    mkdirSync(evalDir, { recursive: true });
    writeFileSync(join(evalDir, "badcases.jsonl"), "{}\n");
    writeFileSync(join(evalDir, "raw_predictions.jsonl"), "{}\n");
    const assets = join(root, "l1", "eval");
    mkdirSync(join(root, "l1", "images"), { recursive: true });
    mkdirSync(assets, { recursive: true });
    writeFileSync(join(root, "l1", "images", "p1.png"), "png");
    writeFileSync(join(assets, "eval_labels.jsonl"), JSON.stringify({ page_id: "p1", image: "images/p1.png" }) + "\n");
    // D91：lane 任务事实在位（恰一 lane——manifest 按 runDir 布局落 r1/l1/；
    // 不传 lane 走 task_fact 判定，不再缺省 goods）
    mkdirSync(join(root, "r1", "l1"), { recursive: true });
    writeFileSync(join(root, "r1", "l1", "training-data-manifest.json"), `${JSON.stringify({ schema_version: "TrainingDataArtifact/v1", lanes: { goods: {} } })}\n`);
    return { evalDir, assets };
  };
  const analyzeOf = (runsRoot: string, kernelDir: string): Tool =>
    (buildEvalTools(noApproval, { resolveEvalRound: stubEvalRound, runsRoot, logDir: runsRoot, kernelDir }).find((t) => (t as Tool).name === "atf_analyze_badcases") as Tool);

  it("D35 引用值逐字一致指引：description 要求引用字段值原样拷贝源串（禁止千分位/小数点重排转写）", () => {
    const root = tempRoot();
    const pin = tempRoot();
    const tool = analyzeOf(root, pin) as unknown as { description: string };
    expect(tool.description).toContain("必须与源记录逐字一致");
    expect(tool.description).toContain("禁止重排版");
    expect(tool.description).toContain("千分位逗号");
    expect(tool.description).toContain("不要凭记忆转写数值");
  });

  it("两步链：冻结账本落 analysis/ledger/，一键链收 --raw-mainline，产物路径对齐 <out>/viewer＋<out>/report", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    writeMockPinScripts(pin);
    const { assets } = writeEvalFixtures(root);
    const result = await analyzeOf(root, pin).execute({ run_id: "r1", eval_assets_dir: assets }, fakeExec);
    expect(result.ok).toBe(true);
    expect(String(result.ledger)).toContain(join("analysis", "ledger", "raw-badcase-analysis.v1.json"));
    expect(result.viewer_ready).toBe(true);
    expect(String(result.viewer_html)).toContain(join("analysis", "viewer", "viewer.html"));
    expect(result.report_ready).toBe(true);
    expect(String(result.report_md)).toContain(join("analysis", "report", "report.md"));
  });

  it("链调用参数：--raw-mainline 指向冻结产物＋--labels/--images-dir 显式传（无 l1/ 的 run 可跑）", async () => {
    const root = tempRoot();
    const pin = tempRoot();
    const argvLog = join(pin, "chain-argv.jsonl");
    writeMockPinScripts(pin, { recordArgv: argvLog });
    const { assets } = writeEvalFixtures(root);
    await analyzeOf(root, pin).execute({ run_id: "r1", eval_assets_dir: assets, coordinate_space: "qwen_axis_1000", gt_coordinate_space: "qwen_axis_1000" }, fakeExec);
    const calls = (readFileSync(argvLog, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]));
    expect(calls).toHaveLength(2); // freeze＋chain 各一次
    const chainArgs = calls[1] as string[];
    const rawIdx = chainArgs.indexOf("--raw-mainline");
    expect(rawIdx).toBeGreaterThan(-1);
    expect(chainArgs[rawIdx + 1]).toContain(join("analysis", "ledger", "raw-badcase-analysis.v1.json"));
    const labelsIdx = chainArgs.indexOf("--labels");
    expect(chainArgs[labelsIdx + 1]).toBe(join(assets, "eval_labels.jsonl"));
    // 坐标声明透传（不设缺省——声明了才传，链侧条款 fail-closed 兜底）
    const coordIdx = chainArgs.indexOf("--coordinate-space");
    expect(coordIdx).toBeGreaterThan(-1);
    expect(chainArgs[coordIdx + 1]).toBe("qwen_axis_1000");
    expect(chainArgs[chainArgs.indexOf("--gt-coordinate-space") + 1]).toBe("qwen_axis_1000");
  });

  it("freeze 失败 → 结构化报错不进链；chain 失败 → 报 step=chain 且账本可续查", async () => {
    const root = tempRoot();
    const pinFailFreeze = tempRoot();
    writeMockPinScripts(pinFailFreeze, { freezeFail: true });
    const { assets } = writeEvalFixtures(root);
    const freezeFail = await analyzeOf(root, pinFailFreeze).execute({ run_id: "r1", eval_assets_dir: assets }, fakeExec);
    expect(freezeFail).toMatchObject({ ok: false, step: "freeze" });
    expect(String(freezeFail.stderr_tail)).toContain("freeze broken");
    const pinFailChain = tempRoot();
    writeMockPinScripts(pinFailChain, { chainFail: true });
    const chainFail = await analyzeOf(root, pinFailChain).execute({ run_id: "r1", eval_assets_dir: assets }, fakeExec);
    expect(chainFail).toMatchObject({ ok: false, step: "chain" });
    expect(String(chainFail.ledger)).toContain("raw-badcase-analysis.v1.json");
  });

  it("pin 脚本缺失／四件套不齐／资产缺失 → 各自结构化报缺（不猜测）", async () => {
    const root = tempRoot();
    const emptyPin = tempRoot();
    // B1：显式 run_id 存在性前置——run 目录在位（无产物态）才是本用例本意
    mkdirSync(join(root, "r1"), { recursive: true });
    const noScript = await analyzeOf(root, emptyPin).execute({ run_id: "r1" }, fakeExec);
    expect(noScript.error).toBe("skill_script_missing");
    const pin = tempRoot();
    writeMockPinScripts(pin);
    // B1：run 在位而评估产物缺——eval_products_missing 语义（r-missing 目录在位）
    mkdirSync(join(root, "r-missing"), { recursive: true });
    const noEval = await analyzeOf(root, pin).execute({ run_id: "r-missing" }, fakeExec);
    expect(noEval.error).toBe("eval_products_missing");
    const { assets } = writeEvalFixtures(root);
    rmSync(join(assets, "eval_labels.jsonl"));
    const noAssets = await analyzeOf(root, pin).execute({ run_id: "r1", eval_assets_dir: assets }, fakeExec);
    expect(noAssets.error).toBe("eval_assets_missing");
  });
});

describe("parseTrainerLine 与 loss 进料（监控管道协议）", () => {
  it("HF dict 行解析：loss/grad_norm/lr/epoch 提取；非 dict 行 null", () => {
    const p = parseTrainerLine("{'loss': 0.6885, 'grad_norm': 0.371, 'learning_rate': 7.09e-07, 'epoch': 0.04}");
    expect(p).toMatchObject({ train_loss: 0.6885, grad_norm: 0.371 });
    expect(parseTrainerLine("WARNING something")).toBeNull();
  });

  it("startLossIngest：新行追加写 loss-series.json（批⑯协议口径）", async () => {
    const root = tempRoot();
    const log = join(root, "train.log");
    writeFileSync(log, "{'loss': 0.5, 'grad_norm': 1.0, 'learning_rate': 1e-4, 'epoch': 0.1}\n");
    const series = join(root, "loss-series.json");
    const stop = startLossIngest(log, series, 200);
    await new Promise((r) => setTimeout(r, 700));
    stop();
    const parsed = JSON.parse(readFileSync(series, "utf8")) as Array<{ train_loss: number }>;
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.train_loss).toBe(0.5);
  });
});

describe("批⑳dot3 修复 3——训练启动端口预检（撞前知道）", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));
  it("extractMasterPort：两形态解析＋缺省回退", () => {
    expect(extractMasterPort("export MASTER_PORT=${MASTER_PORT:-29517}")).toBe(29517);
    expect(extractMasterPort("export MASTER_PORT=29765")).toBe(29765);
    expect(extractMasterPort("无端口声明")).toBe(29517);
  });

  it("probePortOccupant：空闲→null；占用→占用者身份（pid＋residueLike=false）", async () => {
    // 空闲端口（避让常用段）
    const free = 39311;
    expect(await probePortOccupant(free)).toBeNull();
    const srv = await holdPort(39312);
    try {
      const occupant = await probePortOccupant(39312);
      expect(occupant).not.toBeNull();
      expect(occupant?.pid).toBeGreaterThan(0);
      expect(occupant?.residueLike).toBe(false); // 本测试进程 cmdline 无训练特征
    } finally {
      srv.close();
    }
  });

  it("formatPortConflictNote：残留态带[确认清理并重试]，非残留态 fail-closed 文案", () => {
    const residue = formatPortConflictNote(29517, { pid: 71790, name: "pt_elastic", cmdline: "/usr/local/bin/torchrun --master_port 29517", residueLike: true });
    expect(residue).toContain("端口 29517 已被进程 71790(");
    expect(residue).toContain("疑似上轮残留");
    expect(residue).toContain("[确认清理并重试] [手动处理]");
    const foreign = formatPortConflictNote(29517, { pid: 42, name: "nginx", cmdline: "nginx: worker", residueLike: false });
    expect(foreign).toContain("非训练进程，不自动清理");
  });

  it("start：端口被非训练进程占用 → fail-closed 结构化拒绝（不进确认、不进 tmux）", async () => {
    const root = tempRoot();
    const trainSh = writeMockTrainSh(root, true, 39313);
    const srv = await holdPort(39313);
    try {
      let approvalCalls = 0;
      const countingCtx = launchConfirmCtx({ onAsk: () => { approvalCalls += 1; } });
      const tool = buildRunTrainingTool(countingCtx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx: countingCtx }) as unknown as Tool;
      const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
      expect(result.error).toBe("port_occupied_non_residue");
      expect(result.port).toBe(39313);
      expect(approvalCalls).toBe(0); // 根因上卡面前不消耗确认
      expect(tmuxAbsent(launchName())).toBe(true);
    } finally {
      srv.close();
    }
  });

  it("start：端口被疑似残留占用 → 确认卡上呈现根因 → [确认清理并重试] → 清理后成功启动（全链）", async () => {
    const root = tempRoot();
    const trainSh = writeLongRunningTrainSh(root, 39314);
    // 残留态占用者：脚本文件名含 torchrun（cmdline 特征命中 TRAINING_RESIDUE_PATTERN）
    const stubPath = join(root, "torchrun-stub.js");
    writeFileSync(stubPath, "require('net').createServer().listen(39314,'0.0.0.0',()=>console.log('hold'));\nsetInterval(()=>{},1000);\n");
    const { spawn } = await import("node:child_process");
    const stub = spawn(process.execPath, [stubPath], { stdio: "ignore" });
    const stubExited = new Promise((r) => stub.once("exit", r));
    await new Promise((r) => setTimeout(r, 600)); // 等 stub 绑定
    try {
      expect((await probePortOccupant(39314))?.residueLike).toBe(true);
      let cardDetail = "";
      const ctx = launchConfirmCtx({ onAsk: (questions) => { cardDetail = String(questions[0]?.detail ?? ""); } });
      const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
      const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
      expect(cardDetail).toContain("[确认清理并重试]"); // 端口冲突附注续在确认卡正文后面
      expect(result.started).toBe(true); // 清理后长驻夹具过探活（批㊶Q增补三 段2）
      await Promise.race([stubExited, new Promise((r) => setTimeout(r, 2000))]);
      expect(stub.exitCode !== null || stub.signalCode !== null).toBe(true); // 占用者已被清理
    } finally {
      try { stub.kill("SIGKILL"); } catch { /* 已退 */ }
      tmuxTestOk(`kill-session -t ${launchName()}`);
    }
  });

  it("terminateOccupant：SIGTERM 宽限后真实退出", async () => {
    const { spawn } = await import("node:child_process");
    const sleeper = spawn("sleep", ["30"]);
    const exited = new Promise((r) => sleeper.once("exit", r));
    const killed = await terminateOccupant(sleeper.pid!);
    expect(killed).toBe(true);
    await exited; // 等内核回收（子进程 zombie 窗口内 kill(pid,0) 仍成功）
  });
});

describe("批⑳dot3 修复 2——评估声明名与标签泄漏防线（harness 侧）", () => {
  it("deriveDeclaredModelName：basename＋adapter 后缀（禁 OpenAI 缺省名的源头）", () => {
    expect(deriveDeclaredModelName("/data/LLM_model/Qwen3-VL-32B-Instruct", true)).toBe("Qwen3-VL-32B-Instruct-lora");
    expect(deriveDeclaredModelName("Qwen3-VL-32B-Instruct/", false)).toBe("Qwen3-VL-32B-Instruct");
  });

  it("modelLabelLooksDefault：gpt-/claude- 前缀＝缺省泄漏；声明名放行", () => {
    expect(modelLabelLooksDefault("gpt-3.5-turbo")).toBe(true);
    expect(modelLabelLooksDefault("claude-3-sonnet")).toBe(true);
    expect(modelLabelLooksDefault("Qwen3-VL-32B-Instruct-lora")).toBe(false);
    expect(modelLabelLooksDefault(42)).toBe(false);
  });

  it("atf_evaluate status：轮内 metrics 含缺省标签 → model_label_warning 如实带出（正道链不应出现该形态）", async () => {
    const root = tempRoot();
    const orchEval = join(root, "r1", "eval", "1-20261003", "orch", "eval");
    mkdirSync(orchEval, { recursive: true });
    writeFileSync(join(orchEval, "metrics_summary.json"), JSON.stringify({ model: "gpt-3.5-turbo", pages: 10 }));
    const serviceDir2 = join(root, "r1", "eval", "1-20261003", "service");
    mkdirSync(serviceDir2, { recursive: true });
    writeFileSync(join(serviceDir2, "service_manifest.json"), JSON.stringify({ expected_model_names: ["b", "r1_x"] }));
    const tool = buildEvalTools(noApproval, { resolveEvalRound: stubEvalRound, runsRoot: root, logDir: root, kernelDir: root }).find((t) => (t as Tool).name === "atf_evaluate") as Tool;
    const result = await tool.execute({ action: "status", run_id: "r1", adapter_path: "x", eval_assets_dir: root, field_config: "x", service_config: "x", env_profile: "x" }, fakeExec);
    expect(String(result["model_label_warning"])).toContain("标签泄漏");
    expect(result["metrics_summary"]).toBeTruthy();
    expect(result["model_matches_manifest"]).toBe(false);
  });
});

function tmuxAbsent(session: string): boolean {
  // 批㊶-ISO D2①：探测经独立测试 socket（tmuxTestOk——has-session 命中＝在场）
  return !tmuxTestOk(`has-session -t ${session}`);
}

describe("批㊶-E 项 7a（P28）训练日志启动轮转（rotateTrainLog）", () => {
  it("旧 log 在场 → 原地更名 train-stdout.<启动时间戳>.log，原路径清空待新写入", () => {
    const root = tempRoot();
    const logPath = join(root, "train-stdout.log");
    writeFileSync(logPath, "上一次尝试的 traceback\n");
    const rotated = rotateTrainLog(logPath, new Date(2026, 9, 8, 12, 30, 45));
    expect(rotated).toBe(join(root, "train-stdout.20261008-123045.log"));
    expect(existsSync(logPath)).toBe(false);
    expect(readFileSync(rotated!, "utf8")).toContain("上一次尝试的 traceback");
  });

  it("log 缺席 → no-op（null，不创建任何文件）", () => {
    const root = tempRoot();
    expect(rotateTrainLog(join(root, "train-stdout.log"), new Date())).toBeNull();
    expect(readdirSync(root)).toEqual([]);
  });

  it("同秒已存在同名归档 → 追加毫秒序防覆盖（历史一个不丢）", () => {
    const root = tempRoot();
    const now = new Date(2026, 9, 8, 12, 30, 45, 120);
    const logPath = join(root, "train-stdout.log");
    writeFileSync(join(root, "train-stdout.20261008-123045.log"), "更早的归档\n");
    writeFileSync(logPath, "本次要归档的\n");
    const rotated = rotateTrainLog(logPath, now);
    expect(rotated).toBe(join(root, "train-stdout.20261008-123045.120.log"));
    expect(readFileSync(rotated!, "utf8")).toContain("本次要归档的");
    expect(readFileSync(join(root, "train-stdout.20261008-123045.log"), "utf8")).toContain("更早的归档");
  });
});

// ── 批㊶Q增补三 段2：start 探活（终结 started:true 假成功）──
import { probeTrainingStartup, resolveStartupProbeMs, STARTUP_FEED_RE, STARTUP_TERMINAL_RE } from "../../packages/extensions/atf-tools/src/trainingFace.js";

describe("批㊶Q增补三 段2——启动探活 probeTrainingStartup（注入面直测）", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));
  // 可注入时钟：sleep 步进假时钟（窗口/settle 全走 now()——真实零等待）
  const clock = (start = 1_000) => {
    let t = start;
    return {
      now: (): number => t,
      sleep: async (ms: number): Promise<void> => { t += ms; },
    };
  };
  it("进料确认（SHA=pass＋ADMISSION=pass）＋稳定后进程存活 → feed_ok", async () => {
    const c = clock();
    const result = await probeTrainingStartup({
      logPath: "/nonexistent",
      windowMs: 100,
      readTail: () => "SHA=pass entries=1\nADMISSION=pass keys=1\n",
      sessionAlive: () => true,
      sleep: c.sleep,
      now: c.now,
    });
    expect(result.outcome).toBe("feed_ok");
    expect(result.feedSeen).toBe(true);
  });
  it("放行闸失败（缺少放行记录）→ dead＋exit 78＋原因可见", async () => {
    const c = clock();
    const result = await probeTrainingStartup({
      logPath: "/nonexistent",
      windowMs: 100,
      readTail: () => "真实训练缺少用户放行记录(subject=abc)\n",
      sessionAlive: () => true,
      sleep: c.sleep,
      now: c.now,
    });
    expect(result.outcome).toBe("dead");
    expect(result.exitCode).toBe(78);
    expect(result.reason).toContain("放行记录"); // 真实闸门文案「缺少用户放行记录」——截取含之
  });
  it("脚本崩溃（Traceback）→ dead；tmux 会话消失 → dead（进程退出）", async () => {
    const c = clock();
    const crash = await probeTrainingStartup({
      logPath: "/nonexistent",
      windowMs: 100,
      readTail: () => "Traceback (most recent call last):\nAssertionError\n",
      sessionAlive: () => true,
      sleep: c.sleep,
      now: c.now,
    });
    expect(crash.outcome).toBe("dead");
    expect(crash.exitCode).toBeNull();
    const died = await probeTrainingStartup({
      logPath: "/nonexistent",
      windowMs: 100,
      readTail: () => "",
      sessionAlive: () => false,
      sleep: async () => undefined,
      now: c.now,
    });
    expect(died.outcome).toBe("dead");
    expect(died.reason).toContain("退出");
  });
  it("窗口耗尽仍存活无进料 → alive_no_feed（如实，不假报进料）", async () => {
    const c = clock();
    const result = await probeTrainingStartup({
      logPath: "/nonexistent",
      windowMs: 0,
      readTail: () => "",
      sessionAlive: () => true,
      sleep: c.sleep,
      now: c.now,
    });
    expect(result.outcome).toBe("alive_no_feed");
    expect(result.feedSeen).toBe(false);
  });
  it("特征正则闭集：ADMISSION=fail 命中终止；ADMISSION=pass 不命中", () => {
    expect(STARTUP_TERMINAL_RE.test("ADMISSION=fail")).toBe(true);
    expect(STARTUP_TERMINAL_RE.test("ADMISSION=pass keys=1")).toBe(false);
    expect(STARTUP_FEED_RE.test("SHA=pass entries=1\nADMISSION=pass keys=1")).toBe(true);
    expect(STARTUP_FEED_RE.test("SHA=pass entries=1")).toBe(false);
  });
  it("探活窗口 env 解析（非法/≤0 回落缺省 10s）", () => {
    expect(resolveStartupProbeMs({})).toBe(10_000);
    expect(resolveStartupProbeMs({ ATF_TRAIN_STARTUP_PROBE_MS: "15000" })).toBe(15_000);
    expect(resolveStartupProbeMs({ ATF_TRAIN_STARTUP_PROBE_MS: "bad" })).toBe(10_000);
    expect(resolveStartupProbeMs({ ATF_TRAIN_STARTUP_PROBE_MS: "0" })).toBe(10_000);
  });
});

describe("批㊶R前置——防线③ start 面复核接线（审批前秒拒＋清单回流）", () => {
  beforeEach((ctx) => guardTrainingLock(ctx));
  it("qwen3_vl 家族名误填 → started:false＋model_path_missing＋models 清单（不进确认不进 tmux）", async () => {
    const root = tempRoot();
    const trainSh = writeMockTrainSh(root, true);
    // 覆写夹具：base_model.path 改为家族名（防线③靶形）
    writeFileSync(join(root, "r1", "prep", "iteration-config.json"), `${JSON.stringify({ base_model: { path: "qwen3_vl" }, training: {} }, null, 1)}\n`);
    let approvalCalls = 0;
    const countingCtx = launchConfirmCtx({ onAsk: () => { approvalCalls += 1; } });
    const tool = buildRunTrainingTool(countingCtx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx: countingCtx }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
    expect(result.started).toBe(false);
    expect(result.error).toBe("model_path_missing");
    expect(result.model_path).toBe("qwen3_vl");
    expect(Array.isArray(result.models)).toBe(true);
    expect(String(result.note)).toContain("不进训练进程");
    expect(approvalCalls).toBe(0); // 拦截先于确认——不消耗确认卡
  });
  it("iteration-config 缺席 → started:false＋iteration_config_missing（不猜测缺省模型；确认之前就拒）", async () => {
    const root = tempRoot();
    const trainSh = writeMockTrainSh(root, true);
    rmSync(join(root, "r1", "prep"), { recursive: true, force: true });
    let asks = 0;
    const ctx = launchConfirmCtx({ onAsk: () => { asks += 1; } });
    const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
    expect(result.started).toBe(false);
    expect(result.error).toBe("iteration_config_missing");
    expect(String(result.note)).toContain("没找到训练配置");
    expect(asks).toBe(0);
  });
});

describe("批㊶-EVALCARD——评估授权卡摘要化（微批 31cf79ff）", () => {
  const REPORT = [
    "# 推理服务接入确认报告",
    "",
    "- 环境档案:`b25-eval-a800` | 接入形态:**编排自起新服务**",
    "- base_url:`(自起,端口环境层确定)` | 停掉既有服务:**false**",
    "- GPU 现状:0% · 7123MiB(来源:nvidia-smi 实测)",
    "",
    "## 生效服务参数(反生成自 service_manifest.json,来源列即产物字段,无人工叙述)",
    "",
    "| 参数 | 值 | 来源 |",
    "|---|---|---|",
    "| manifest | `service_manifest.json` | sha256 `abc123…` |",
    "| 环境来源 | env-profile:b25-eval-a800 | deploy_effective.source |",
    "| eval_env | `/data/venv/torch291_vllm016_bnb_qwen3vl` | deploy_effective.eval_env |",
    "| 绑卡 | `7`(可见 1 卡) | deploy_effective.visible_devices |",
    "| 端口/TP/gpu_mem_util | 8123 / 1(实用 1 卡) / 0.85 | argv |",
    "| adapters | ['evalcard-smoke_smoke'] | manifest.adapters(serving 名 run 域隔离) |",
    "| request_defaults | {'temperature': 0} | manifest |",
    "",
    "## 参数对账",
    "",
    "| 参数 | 评估要求 | 生效/实测 | 判定 |",
    "|---|---|---|---|",
    "| temperature | 0(确定性) | 请求侧 request-defaults | ✓ |",
  ].join("\n");

  it("结构化投影：headline＝H1 行；metrics＝生效服务参数表关键行（值原样不截断）", async () => {
    const { summarizeEvalPrelaunchReport } = await import("../../packages/extensions/atf-tools/src/trainingFace.js");
    const s = summarizeEvalPrelaunchReport(REPORT);
    expect(s.headline).toBe("推理服务接入确认报告");
    expect(s.metrics.some((m) => m.startsWith("eval_env＝"))).toBe(true);
    expect(s.metrics.some((m) => m.startsWith("绑卡＝"))).toBe(true);
    expect(s.metrics.some((m) => m.startsWith("端口/TP/gpu_mem_util＝"))).toBe(true);
    expect(s.metrics.some((m) => m.startsWith("adapters＝"))).toBe(true);
    // 不二次截断：长值原样保留
    const env = s.metrics.find((m) => m.startsWith("eval_env＝")) ?? "";
    expect(env).toContain("/data/venv/torch291_vllm016_bnb_qwen3vl");
  });

  it("非参数节不进 metrics（参数对账表不混入）；键闭集外行丢弃（不造档）", async () => {
    const { summarizeEvalPrelaunchReport } = await import("../../packages/extensions/atf-tools/src/trainingFace.js");
    const s = summarizeEvalPrelaunchReport(REPORT);
    // request_defaults 值合法含 temperature 字样——按键前缀断言（键闭集外不进 metrics）
    expect(s.metrics.some((m) => m.startsWith("temperature"))).toBe(false);
    expect(s.metrics.some((m) => m.startsWith("manifest＝"))).toBe(false);
    expect(s.metrics.some((m) => m.startsWith("参数＝"))).toBe(false);
  });
});

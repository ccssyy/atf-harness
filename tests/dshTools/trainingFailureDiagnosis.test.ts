/**
 * 训练失败诊断对抗用例（D-基1～D-基9 / D-建1～D-建8）。
 *
 * 测真实实现：断言只落回执字段、文件内容与进程事实；日志夹具取自
 * tests/fixtures/training-logs/ 三份真机日志，启动类用例沿
 * tests/fixtures/trainingLaunchStub.ts 替身内核与替身脚本做法。
 */
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  readTrainingLaunchFacts,
  resolveLaunchSessionName,
  trainingSessionBase,
  writeTrainingCompletion,
  writeTrainingLaunchFacts,
  writeTrainingStartedAt,
} from "@atf/dsh-atf-core";
import {
  buildRunTrainingTool,
  executeTrainingStart,
  registerCompletionWake,
  renderTaskCardText,
  type TrainingStatusValue,
} from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { launchConfirmCtx, writeStubKernel } from "../fixtures/trainingLaunchStub.js";
import { tmuxTestOk } from "../fixtures/tmuxTestSocket.js";

// 直启旁路（不等待真实 GPU 窗口）
process.env["ATF_GPU_POLL_MS"] = "0";

const LOGS_FIXTURE_DIR = join(import.meta.dirname, "..", "fixtures", "training-logs");

type Tool = { execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>> };

const tempRoots: string[] = [];
const sessionsToClean: string[] = [];

const makeTempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "atf-diag-test-"));
  tempRoots.push(root);
  return root;
};

const cleanupSession = async (runId: string): Promise<void> => {
  const name = resolveLaunchSessionName(trainingSessionBase(runId));
  tmuxTestOk(`kill-session -t ${name} 2>/dev/null`);
  const deadline = Date.now() + 5_000;
  while (tmuxTestOk(`has-session -t ${name}`) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
};

afterEach(async () => {
  for (const runId of sessionsToClean.splice(0)) {
    await cleanupSession(runId);
  }
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

/** 递归收集目录下所有文件的相对路径、大小、mtimeMs，用于只读性比对。 */
const snapshotDirMeta = (dir: string): Array<{ rel: string; size: number; mtimeMs: number }> => {
  const out: Array<{ rel: string; size: number; mtimeMs: number }> = [];
  const walk = (cur: string): void => {
    if (!existsSync(cur)) return;
    for (const entry of readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const st = statSync(full);
        out.push({ rel: relative(dir, full), size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  };
  walk(dir);
  return out;
};

/** 格式化本地时间为 rotateTrainLog 相同的 YYYYMMDD-HHMMSS。 */
const formatLocalLogStamp = (d: Date): string => {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
};

interface SeededDiagFixture {
  root: string;
  runsRoot: string;
  runDir: string;
  logDir: string;
  venvDir: string;
  trainSh: string;
  configPath: string;
  tool: Tool;
  /** 入口并一：start 用例直调执行体用的两参（与 builder 收到的同两个）。 */
  ctx: { get(service: string): unknown };
  trainCfg: { runsRoot: string; logDir: string; kernelDir: string; ctx: { get(service: string): unknown }; canonicalRoots: readonly string[] };
}

const seedDiagnoseFixture = (
  runId: string,
  opts: {
    startedAt?: string | null;
    exitCode?: number | null;
    completionStatus?: "ok" | "failed" | null;
    writeLaunchFacts?: boolean;
    launchedAt?: string;
    logContent?: string | null;
    includeVenv?: boolean;
  } = {},
): SeededDiagFixture => {
  const root = makeTempRoot();
  const runsRoot = join(root, "runs");
  const runDir = join(runsRoot, runId);
  const logDir = join(root, "logs");
  const venvDir = join(root, "fake-venv");
  const stub = writeStubKernel(root);
  mkdirSync(join(runDir, "training"), { recursive: true });
  mkdirSync(join(runDir, "launch"), { recursive: true });
  mkdirSync(join(runDir, "config", "iteration-config"), { recursive: true });
  mkdirSync(logDir, { recursive: true });

  if (opts.includeVenv !== false) {
    const distInfo = join(venvDir, "lib", "python3.10", "site-packages", "torch-2.1.0.dist-info");
    mkdirSync(distInfo, { recursive: true });
    writeFileSync(join(distInfo, "METADATA"), "Metadata-Version: 2.1\nName: torch\nVersion: 2.1.0\n", "utf8");
  }

  const modelsDir = join(root, "models", "fake-qwen");
  mkdirSync(modelsDir, { recursive: true });
  writeFileSync(join(modelsDir, "config.json"), "{}\n", "utf8");

  const configPath = join(runDir, "config", "iteration-config", "iteration-config.json");
  writeFileSync(
    configPath,
    JSON.stringify(
      {
        schema_version: "IterationConfig/v1",
        base_model: { path: modelsDir },
        output: { run_name: runId },
        training: {
          nproc_per_node: 2,
          learning_rate: "1e-4",
          num_train_epochs: 3,
          per_device_train_batch_size: 2,
          gradient_accumulation_steps: 64,
          cutoff_len: 9000,
        },
      },
      null,
      1,
    ),
    "utf8",
  );

  const trainSh = join(runDir, "launch", "train.sh");
  const trainShBody = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    ...(opts.includeVenv !== false ? [`source ${venvDir}/bin/activate`] : []),
    'export CUDA_VISIBLE_DEVICES="3,4"',
    "export NPROC_PER_NODE=2",
    "export MASTER_PORT=${MASTER_PORT:-29517}",
    "TRAIN_CMD=(",
    "  'torchrun' '--nproc_per_node' '2'",
    "  '--learning_rate' '1e-4'",
    "  '--num_train_epochs' '3'",
    "  '--per_device_train_batch_size' '2'",
    "  '--gradient_accumulation_steps' '64'",
    "  '--cutoff_len' '9000'",
    "  --deepspeed '/x/ds_z3_offload.json'",
    "  --quantization_bit 4",
    "  --quantization_method bnb",
    ")",
    'exec "${TRAIN_CMD[@]}"',
    "",
  ].join("\n");
  writeFileSync(trainSh, trainShBody, "utf8");
  writeFileSync(join(runDir, "launch", "prelaunch-report.md"), "# prelaunch ok\n", "utf8");
  writeFileSync(join(runDir, "launch", "launch_manifest.json"), JSON.stringify({ run_id: runId }), "utf8");

  const launchedAt = opts.launchedAt ?? "2026-12-01T02:00:00.000Z";
  if (opts.startedAt !== null) {
    writeTrainingStartedAt(runDir, opts.startedAt ?? launchedAt);
  }
  if (opts.exitCode !== undefined && opts.exitCode !== null) {
    writeFileSync(join(runDir, "training", "exit.code"), `${String(opts.exitCode)}\n`, "utf8");
  }
  if (opts.completionStatus !== undefined && opts.completionStatus !== null) {
    writeTrainingCompletion(runDir, {
      status: opts.completionStatus,
      exit_code: opts.exitCode ?? (opts.completionStatus === "ok" ? 0 : 1),
      checkpoint: null,
      started: opts.startedAt ?? launchedAt,
      finished: "2026-12-01T02:01:30.000Z",
    });
  }
  if (opts.writeLaunchFacts !== false && opts.startedAt !== null) {
    writeTrainingLaunchFacts(runDir, {
      schema_version: "TrainingLaunchFacts/v1",
      run_id: runId,
      launched_at: launchedAt,
      session_name: resolveLaunchSessionName(trainingSessionBase(runId)),
      session_id: "sess-diag-01",
      log_dir: logDir,
      train_sh: trainSh,
      visible_devices: ["3", "4"],
      master_port: 29517,
    });
  }
  if (opts.logContent !== undefined && opts.logContent !== null) {
    writeFileSync(join(logDir, "train-stdout.log"), opts.logContent, "utf8");
  }

  const ctx = launchConfirmCtx();
  const trainCfg = {
    runsRoot,
    logDir,
    kernelDir: stub.kernelDir,
    ctx,
    canonicalRoots: [] as readonly string[],
  };
  const tool = buildRunTrainingTool(ctx, trainCfg) as unknown as Tool;

  return { root, runsRoot, runDir, logDir, venvDir, trainSh, configPath, tool, ctx, trainCfg };
};

/** 启动类用例夹具：准备好放行清单、本地模型、确认卡与替身脚本。 */
const seedExecutableLaunch = (
  runId: string,
  trainShScript: string,
  port: number,
): { root: string; runsRoot: string; runDir: string; logDir: string; trainSh: string; tool: Tool; ctx: { get(service: string): unknown }; trainCfg: { runsRoot: string; logDir: string; kernelDir: string; ctx: { get(service: string): unknown }; canonicalRoots: readonly string[] } } => {
  const root = makeTempRoot();
  const runsRoot = join(root, "runs");
  const runDir = join(runsRoot, runId);
  const logDir = join(root, "logs");
  const stub = writeStubKernel(root);
  const modelsDir = join(root, "models", "fake-qwen");
  mkdirSync(modelsDir, { recursive: true });
  writeFileSync(join(modelsDir, "config.json"), "{}\n", "utf8");
  mkdirSync(join(runDir, "config", "iteration-config"), { recursive: true });
  mkdirSync(join(runDir, "launch"), { recursive: true });
  mkdirSync(logDir, { recursive: true });

  const configPath = join(runDir, "config", "iteration-config", "iteration-config.json");
  const configObj = {
    schema_version: "IterationConfig/v1",
    base_model: { path: modelsDir },
    output: { run_name: runId },
    training: {
      nproc_per_node: 2,
      learning_rate: "1e-4",
      num_train_epochs: 1,
      per_device_train_batch_size: 2,
      gradient_accumulation_steps: 4,
    },
  };
  const configText = `${JSON.stringify(configObj, null, 1)}\n`;
  writeFileSync(configPath, configText, "utf8");
  const sha = createHash("sha256").update(configText, "utf8").digest("hex");
  const ledger = join(root, "approval-ledger", "training-release.jsonl");
  writeFileSync(
    join(runDir, "launch", "launch_manifest.json"),
    JSON.stringify({ iteration_config_sha256: sha, approval_ledger: ledger }, null, 1),
    "utf8",
  );
  writeFileSync(join(runDir, "launch", "prelaunch-report.md"), "# prelaunch ok\n", "utf8");

  const trainSh = join(runDir, "launch", "train.sh");
  const fullScript = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    'export CUDA_VISIBLE_DEVICES="3,4"',
    "export NPROC_PER_NODE=2",
    `export MASTER_PORT=\${MASTER_PORT:-${String(port)}}`,
    'if [ "${DRY_RUN:-0}" = "1" ]; then',
    "  echo 'SHA=pass ADMISSION=pass'",
    "  exit 0",
    "fi",
    "# TRAIN_CMD=( '--learning_rate' '1e-4' '--num_train_epochs' '1' '--per_device_train_batch_size' '2' '--gradient_accumulation_steps' '4' )",
    trainShScript,
    "",
  ].join("\n");
  writeFileSync(trainSh, fullScript, "utf8");
  chmodSync(trainSh, 0o755);

  const ctx = launchConfirmCtx();
  const trainCfg = {
    runsRoot,
    logDir,
    kernelDir: stub.kernelDir,
    ctx,
    canonicalRoots: [] as readonly string[],
  };
  const tool = buildRunTrainingTool(ctx, trainCfg) as unknown as Tool;
  sessionsToClean.push(runId);
  return { root, runsRoot, runDir, logDir, trainSh, tool, ctx, trainCfg };
};

describe("训练失败诊断（D-基1～D-基9 / D-建1～D-建8）", () => {
  it("D-基1／D-建1：起过又崩 → status 带 started_at/exit_code/completion_status/diagnose_hint，任务卡不再说未启动；从未起过仍说未启动", async () => {
    const crashed = seedDiagnoseFixture("diag-crashed-01", {
      exitCode: 1,
      completionStatus: "failed",
      logContent: "boom\n",
    });
    const res = await crashed.tool.execute({ action: "status", run_id: "diag-crashed-01" }, { callId: "s1" });
    expect(res["started_at"]).toBe("2026-12-01T02:00:00.000Z");
    expect(res["exit_code"]).toBe(1);
    expect(res["completion_status"]).toBe("failed");
    expect(String(res["diagnose_hint"] ?? "")).toContain("退出码 1");
    expect(String(res["diagnose_hint"] ?? "")).toContain("action=diagnose");

    const card = renderTaskCardText(res as unknown as TrainingStatusValue);
    expect(card).not.toBeNull();
    expect(card!).toContain("起过、已退出（退出码 1");
    expect(card!).toContain("完成记录：failed");
    expect(card!).not.toContain("未启动");

    // 对照：从没起过
    const neverStarted = seedDiagnoseFixture("diag-never-01", { startedAt: null });
    const res2 = await neverStarted.tool.execute({ action: "status", run_id: "diag-never-01" }, { callId: "s2" });
    expect(res2["started_at"]).toBeNull();
    expect(res2["diagnose_hint"]).toBeUndefined();
    const card2 = renderTaskCardText(res2 as unknown as TrainingStatusValue);
    expect(card2).not.toBeNull();
    expect(card2!).toContain("未启动");
  });

  it("D-基2／D-建2：1 卡崩溃日志走 excerpt（515 行、含 470 行报错与上下文）、小日志 whole、log_range/log_grep/空文件/无报错/越界颠倒/缺日志", async () => {
    const crash1Log = readFileSync(join(LOGS_FIXTURE_DIR, "crash-1card-default-deepspeed.train-stdout.log"), "utf8");
    const fx = seedDiagnoseFixture("diag-log-01", { exitCode: 1, completionStatus: "failed", logContent: crash1Log });

    const r1 = await fx.tool.execute({ action: "diagnose", run_id: "diag-log-01" }, { callId: "d1" });
    expect(r1["action"]).toBe("diagnose");
    expect(r1["started"]).toBe(true);
    const log1 = r1["log"] as Record<string, unknown>;
    expect(log1["mode"]).toBe("excerpt");
    expect(log1["total_lines"]).toBe(515);
    const errSec = log1["error_section"] as { from_line: number; to_line: number; lines: Array<{ line: number; text: string }> };
    expect(errSec).toBeDefined();
    expect(errSec.from_line).toBeLessThan(421);
    expect(errSec.lines.some((l) => l.line === 470 && l.text.includes("CUDA error: invalid argument"))).toBe(true);
    expect(log1["tail"]).toBeDefined();
    expect(Array.isArray(log1["keyword_lines"])).toBe(true);
    expect(typeof log1["note"]).toBe("string");
    expect((log1["note"] as string).length).toBeGreaterThan(0);

    // log_range: "10-20" → 11 行
    const rRange = await fx.tool.execute({ action: "diagnose", run_id: "diag-log-01", log_range: "10-20" }, { callId: "d2" });
    const logRange = rRange["log"] as { mode: string; lines: Array<{ line: number; text: string }> };
    expect(logRange.mode).toBe("range");
    expect(logRange.lines).toHaveLength(11);
    expect(logRange.lines[0]?.line).toBe(10);
    expect(logRange.lines[10]?.line).toBe(20);

    // log_range 越界与颠倒
    const rWeird = await fx.tool.execute({ action: "diagnose", run_id: "diag-log-01", log_range: "9999-510" }, { callId: "d3" });
    const logWeird = rWeird["log"] as { mode: string; lines: Array<{ line: number }>; note: string };
    expect(logWeird.mode).toBe("range");
    expect(logWeird.lines[0]?.line).toBe(510);
    expect(logWeird.lines[logWeird.lines.length - 1]?.line).toBe(515);
    expect(logWeird.note).toContain("交换");
    expect(logWeird.note).toContain("越界");

    // log_grep: "NCCL"（字面匹配）
    const fxGrep = seedDiagnoseFixture("diag-log-grep", {
      exitCode: 1,
      logContent: "alpha\nNCCL version 2.20\nnccl lower\nNCCL timeout\n",
    });
    const rGrep = await fxGrep.tool.execute({ action: "diagnose", run_id: "diag-log-grep", log_grep: "NCCL" }, { callId: "d4" });
    const logGrep = rGrep["log"] as { mode: string; lines: Array<{ line: number; text: string }> };
    expect(logGrep.mode).toBe("grep");
    expect(logGrep.lines.map((l) => l.line)).toEqual([2, 4]);

    // 小日志（< 32 KB）→ whole
    const rSmall = await fxGrep.tool.execute({ action: "diagnose", run_id: "diag-log-grep" }, { callId: "d5" });
    expect((rSmall["log"] as Record<string, unknown>)["mode"]).toBe("whole");

    // 空文件
    const fxEmpty = seedDiagnoseFixture("diag-log-empty", { exitCode: 1, logContent: "" });
    const rEmpty = await fxEmpty.tool.execute({ action: "diagnose", run_id: "diag-log-empty" }, { callId: "d6" });
    const logEmpty = rEmpty["log"] as Record<string, unknown>;
    expect(logEmpty["total_lines"]).toBe(0);
    expect(logEmpty["total_bytes"]).toBe(0);
    expect(String(logEmpty["note"] ?? "")).toContain("空");

    // 无报错行的大日志
    const noErrText = Array.from({ length: 600 }, (_, i) => `step ${String(i + 1)} normal ` + "a".repeat(60)).join("\n") + "\n";
    const fxNoErr = seedDiagnoseFixture("diag-log-noerr", { exitCode: 1, logContent: noErrText });
    const rNoErr = await fxNoErr.tool.execute({ action: "diagnose", run_id: "diag-log-noerr" }, { callId: "d7" });
    const logNoErr = rNoErr["log"] as Record<string, unknown>;
    expect(logNoErr["error_section"]).toBeUndefined();
    expect(String(logNoErr["note"] ?? "")).toContain("日志里没有找到报错行");

    // 日志文件不存在
    const fxMissing = seedDiagnoseFixture("diag-log-missing", { exitCode: 1, logContent: null });
    writeFileSync(join(fxMissing.logDir, "other-note.txt"), "hi", "utf8");
    const rMissing = await fxMissing.tool.execute({ action: "diagnose", run_id: "diag-log-missing" }, { callId: "d8" });
    const logMissing = rMissing["log"] as Record<string, unknown>;
    expect(logMissing["path"]).toBeNull();
    expect(String(logMissing["note"] ?? "")).toContain("没有找到日志");
    expect(String(logMissing["note"] ?? "")).toContain("other-note.txt");
  });

  it("D-基3／D-建2／D-基5：启动命令、参数与对账、虚拟环境框架版本与显卡字段全齐", async () => {
    const fx = seedDiagnoseFixture("diag-cmd-env-01", { exitCode: 1, completionStatus: "failed", logContent: "err\n" });
    const r = await fx.tool.execute({ action: "diagnose", run_id: "diag-cmd-env-01" }, { callId: "d-cmd" });

    const lc = r["launch_command"] as Record<string, unknown>;
    expect(lc["train_sh"]).toBe(fx.trainSh);
    expect(lc["nproc_per_node"]).toBe(2);
    expect(lc["visible_devices"]).toEqual(["3", "4"]);
    expect(lc["master_port"]).toBe(29517);
    expect(lc["deepspeed"]).toBe("ds_z3_offload");
    expect(lc["quantization_bit"]).toBe(4);
    expect(lc["quantization_method"]).toBe("bnb");
    expect(lc["train_env"]).toBe(fx.venvDir);
    expect(String(lc["command_block"] ?? "")).toContain("TRAIN_CMD=(");
    expect(String(lc["command_block"] ?? "")).toContain("--deepspeed");

    const params = r["params"] as {
      config_path: string;
      top_level_keys: string[];
      training: Record<string, unknown>;
      reconcile: { status: string };
    };
    expect(params.config_path).toBe(fx.configPath);
    expect(params.top_level_keys).toContain("training");
    expect(params.top_level_keys).toContain("base_model");
    expect(params.training["cutoff_len"]).toBe(9000);
    expect(params.reconcile.status).toBe("ok");

    const envBlock = r["environment"] as {
      gpu_cards: unknown;
      gpu_apps: unknown;
      bound_devices: string[] | null;
      versions: Record<string, string | null>;
      versions_note: string;
    };
    expect(envBlock.versions["torch"]).toBe("2.1.0");
    expect(envBlock.versions["deepspeed"]).toBeNull();
    expect(envBlock.versions["transformers"]).toBeNull();
    expect(envBlock.versions["peft"]).toBeNull();
    expect(envBlock.versions["llamafactory"]).toBeNull();
    expect(envBlock.versions["bitsandbytes"]).toBeNull();
    expect(envBlock.versions_note).toContain(fx.venvDir);
    expect(envBlock.gpu_cards === null || Array.isArray(envBlock.gpu_cards)).toBe(true);
    expect(envBlock.bound_devices).toEqual(["3", "4"]);
  });

  it("D-基5（系统环境）：启动脚本不激活虚拟环境 → 框架版本从 PATH 上的 python3 读，不再写「未取版本」", async () => {
    const fx = seedDiagnoseFixture("diag-sysenv-01", { includeVenv: false, startedAt: "2026-12-01T10:00:00.000Z", exitCode: 1, completionStatus: "failed" });
    const r = await fx.tool.execute({ action: "diagnose", run_id: "diag-sysenv-01" }, { callId: "d-sys", agent: undefined });
    expect(r["launch_command"]).toMatchObject({ train_env: null });
    const envBlock = r["environment"] as { versions: Record<string, string | null>; versions_note: string };
    expect(Object.keys(envBlock.versions).sort()).toEqual(["bitsandbytes", "deepspeed", "llamafactory", "peft", "torch", "transformers"]);
    expect(envBlock.versions_note).toContain("取自 PATH 上 python3");
  });

  it("D-基9：diagnose 完全只读——调用前后任务目录与日志目录的文件清单、大小、mtime 逐项不变", async () => {
    const fx = seedDiagnoseFixture("diag-readonly-01", { exitCode: 1, completionStatus: "failed", logContent: "Traceback: x\n" });
    const runBefore = snapshotDirMeta(fx.runDir);
    const logBefore = snapshotDirMeta(fx.logDir);

    const r = await fx.tool.execute(
      { action: "diagnose", run_id: "diag-readonly-01" },
      { callId: "d-ro", agent: { session: { id: "sess-ro-check" } } },
    );
    expect(r["started"]).toBe(true);

    expect(snapshotDirMeta(fx.runDir)).toEqual(runBefore);
    expect(snapshotDirMeta(fx.logDir)).toEqual(logBefore);
  });

  it("从未起过的任务调用 diagnose → started: false 与指路", async () => {
    const fx = seedDiagnoseFixture("diag-unstarted-01", { startedAt: null });
    const r = await fx.tool.execute({ action: "diagnose", run_id: "diag-unstarted-01" }, { callId: "d-no" });
    expect(r["action"]).toBe("diagnose");
    expect(r["started"]).toBe(false);
    expect(String(r["note"] ?? "")).toContain("还没起过训练");
    expect(String(r["note"] ?? "")).toContain("改法");
  });

  it("日志查找、时区与防张冠李戴：本地时间副本匹配、旧任务 started.at 兜底、过期 mtime 提示", async () => {
    // 1) 本地时间副本匹配 + 日志张冠李戴防护
    const launched = new Date("2026-12-01T02:00:00.000Z"); // 东八区本地时间 10:00:00
    const beforeLaunch = new Date(launched.getTime() - 60_000); // 本地 09:59:00（早于本次启动）
    const afterLaunch = new Date(launched.getTime() + 60_000); // 本地 10:01:00（晚于本次启动，是本任务被轮转的副本）
    const laterOther = new Date(launched.getTime() + 180_000); // 本地 10:03:00（更晚的副本）

    const fx = seedDiagnoseFixture("diag-tz-01", {
      launchedAt: launched.toISOString(),
      startedAt: launched.toISOString(),
      exitCode: 1,
      logContent: "OTHER_TASK_CURRENT_LOG\n",
    });
    const earlyCopy = join(fx.logDir, `train-stdout.${formatLocalLogStamp(beforeLaunch)}.log`);
    const myCopy = join(fx.logDir, `train-stdout.${formatLocalLogStamp(afterLaunch)}.log`);
    const laterCopy = join(fx.logDir, `train-stdout.${formatLocalLogStamp(laterOther)}.log`);
    writeFileSync(earlyCopy, "EARLY_OLD_LOG\n", "utf8");
    writeFileSync(myCopy, "MY_TASK_OWN_LOG_EVIDENCE\n", "utf8");
    writeFileSync(laterCopy, "LATER_OTHER_LOG\n", "utf8");

    const r1 = await fx.tool.execute({ action: "diagnose", run_id: "diag-tz-01" }, { callId: "d-tz1" });
    const log1 = r1["log"] as Record<string, unknown>;
    expect(log1["path"]).toBe(myCopy);
    expect(log1["how_found"]).toBe("launch 时刻匹配到副本");
    expect(String(log1["whole"] ?? "")).toContain("MY_TASK_OWN_LOG_EVIDENCE");
    expect(String(log1["whole"] ?? "")).not.toContain("OTHER_TASK_CURRENT_LOG");

    // 2) 旧任务没有 launch.json、只有 started.at → 同样匹配副本
    const fxLegacy = seedDiagnoseFixture("diag-legacy-01", {
      launchedAt: launched.toISOString(),
      startedAt: launched.toISOString(),
      writeLaunchFacts: false,
      exitCode: 1,
      logContent: null,
    });
    const legacyCopy = join(fxLegacy.logDir, `train-stdout.${formatLocalLogStamp(afterLaunch)}.log`);
    writeFileSync(legacyCopy, "LEGACY_RUN_LOG\n", "utf8");
    const rLegacy = await fxLegacy.tool.execute({ action: "diagnose", run_id: "diag-legacy-01" }, { callId: "d-tz2" });
    const logLegacy = rLegacy["log"] as Record<string, unknown>;
    expect(logLegacy["path"]).toBe(legacyCopy);
    expect(logLegacy["how_found"]).toBe("started.at 时刻匹配到副本");

    // 3) 没有副本、当前文件 mtime 早于启动时刻 → 给出可能不是本次的提示
    const fxStale = seedDiagnoseFixture("diag-stale-01", {
      launchedAt: launched.toISOString(),
      startedAt: launched.toISOString(),
      exitCode: 1,
      logContent: "STALE_LOG\n",
    });
    const curLog = join(fxStale.logDir, "train-stdout.log");
    const oldTime = new Date(launched.getTime() - 300_000);
    utimesSync(curLog, oldTime, oldTime);
    const rStale = await fxStale.tool.execute({ action: "diagnose", run_id: "diag-stale-01" }, { callId: "d-tz3" });
    const logStale = rStale["log"] as Record<string, unknown>;
    expect(logStale["path"]).toBe(curLog);
    expect(logStale["how_found"]).toBe("当前日志文件");
    expect(String(logStale["note"] ?? "")).toContain("可能不是本次的日志");
  });

  it("D-建7：start 缺 train_sh 返回 train_sh_missing 且不抛异常；diagnose 不传 train_sh 照常返回", async () => {
    const fx = seedDiagnoseFixture("diag-missing-arg-01", { exitCode: 1, logContent: "hello\n" });
    // 入口并一（2026-12-04）：start 直调执行体 executeTrainingStart（ctx/cfg 同夹具给 builder 的两参）
    const { receipt: rStart } = await executeTrainingStart(fx.ctx, fx.trainCfg, { run_id: "diag-missing-arg-01" }, { callId: "d-m1" });
    expect(rStart["started"]).toBe(false);
    expect(rStart["error"]).toBe("train_sh_missing");
    expect(String(rStart["note"] ?? "")).toContain("改法");

    const rDiag = await fx.tool.execute({ action: "diagnose", run_id: "diag-missing-arg-01" }, { callId: "d-m2" });
    expect(rDiag["action"]).toBe("diagnose");
    expect(rDiag["started"]).toBe(true);
  });

  it("D-基4／D-建3：启动探活判死回执含 log_error_section 与 diagnose_hint，保留原有 exit_code 与 log_tail", async () => {
    const prevProbeMs = process.env["ATF_TRAIN_STARTUP_PROBE_MS"];
    process.env["ATF_TRAIN_STARTUP_PROBE_MS"] = "3000";
    try {
      const fx = seedExecutableLaunch(
        "diag-probe-dead-01",
        [
          "echo 'starting model init'",
          "echo 'Traceback (most recent call last):'",
          "echo '  File \"train.py\", line 42, in main'",
          "echo 'RuntimeError: CUDA out of memory'",
          "exit 1",
        ].join("\n"),
        39611,
      );
      const { receipt: r } = await executeTrainingStart(
        fx.ctx, fx.trainCfg,
        { run_id: "diag-probe-dead-01", train_sh: fx.trainSh },
        { callId: "d-dead", agent: { session: { id: "sess-dead" } } },
      );
      expect(r["started"]).toBe(false);
      expect(r["error"]).toBe("startup_failed");
      expect("exit_code" in r).toBe(true);
      expect(typeof r["log_tail"]).toBe("string");
      expect(String(r["diagnose_hint"] ?? "")).toContain("action=diagnose");
      const errSec = r["log_error_section"] as { lines: Array<{ text: string }> } | null;
      expect(errSec).not.toBeNull();
      expect(errSec!.lines.some((l) => l.text.includes("Traceback"))).toBe(true);
      expect(errSec!.lines.some((l) => l.text.includes("RuntimeError: CUDA out of memory"))).toBe(true);
    } finally {
      if (prevProbeMs === undefined) delete process.env["ATF_TRAIN_STARTUP_PROBE_MS"];
      else process.env["ATF_TRAIN_STARTUP_PROBE_MS"] = prevProbeMs;
    }
  });

  it("D-建8：成功启动后落盘 training/launch.json 且清理上一次尝试残留的 training/exit.code", async () => {
    const prevProbeMs = process.env["ATF_TRAIN_STARTUP_PROBE_MS"];
    process.env["ATF_TRAIN_STARTUP_PROBE_MS"] = "4000";
    try {
      const fx = seedExecutableLaunch(
        "diag-launch-facts-01",
        [
          "echo 'SHA=pass ADMISSION=pass'",
          "sleep 8",
        ].join("\n"),
        39612,
      );
      // 启动前放一份上一次失败残留的 exit.code
      mkdirSync(join(fx.runDir, "training"), { recursive: true });
      writeFileSync(join(fx.runDir, "training", "exit.code"), "1\n", "utf8");
      expect(existsSync(join(fx.runDir, "training", "exit.code"))).toBe(true);

      const { receipt: r } = await executeTrainingStart(
        fx.ctx, fx.trainCfg,
        { run_id: "diag-launch-facts-01", train_sh: fx.trainSh },
        { callId: "d-ok", agent: { session: { id: "sess-launch-ok" } } },
      );
      expect(r["started"]).toBe(true);

      // 探活通过时训练进程仍在睡眠，旧 exit.code 必须在启动时已被清掉
      expect(existsSync(join(fx.runDir, "training", "exit.code"))).toBe(false);

      const facts = readTrainingLaunchFacts(fx.runDir);
      expect(facts).not.toBeNull();
      expect(facts!.schema_version).toBe("TrainingLaunchFacts/v1");
      expect(facts!.run_id).toBe("diag-launch-facts-01");
      expect(facts!.session_name).toBe(resolveLaunchSessionName(trainingSessionBase("diag-launch-facts-01")));
      expect(facts!.session_id).toBe("sess-launch-ok");
      expect(facts!.log_dir).toBe(fx.logDir);
      expect(facts!.train_sh).toBe(fx.trainSh);
      expect(facts!.visible_devices).toEqual(["3", "4"]);
      expect(facts!.master_port).toBe(39612);
      expect(Number.isFinite(Date.parse(facts!.launched_at))).toBe(true);
    } finally {
      if (prevProbeMs === undefined) delete process.env["ATF_TRAIN_STARTUP_PROBE_MS"];
      else process.env["ATF_TRAIN_STARTUP_PROBE_MS"] = prevProbeMs;
    }
  });

  describe("D-基8／D-建6 看门表（失败分支、旧记录防误叫、followup 抛错兜底）", () => {
    const seedWatcherDir = (launchedAt: string): string => {
      const dir = makeTempRoot();
      mkdirSync(join(dir, "training"), { recursive: true });
      writeTrainingLaunchFacts(dir, {
        schema_version: "TrainingLaunchFacts/v1",
        run_id: "w-run",
        launched_at: launchedAt,
        session_name: "atf-train-w-run",
        session_id: "s-w",
        log_dir: join(dir, "logs"),
        train_sh: join(dir, "launch", "train.sh"),
        visible_devices: ["0"],
        master_port: 29517,
      });
      return dir;
    };

    it("完成记录 failed（finished 晚于启动时刻）且会话不在 → followup 恰好 1 次含退出码与 diagnose", async () => {
      const dir = seedWatcherDir("2026-12-01T02:00:00.000Z");
      const calls: unknown[] = [];
      const stop = registerCompletionWake(dir, { agent: { followup: (m: unknown) => { calls.push(m); } } }, 10, 1, () => false);
      writeTrainingCompletion(dir, {
        status: "failed",
        exit_code: 1,
        checkpoint: null,
        started: "2026-12-01T02:00:00.000Z",
        finished: "2026-12-01T02:01:00.000Z",
      });
      await new Promise((r) => setTimeout(r, 80));
      stop();
      expect(calls).toHaveLength(1);
      const serialized = JSON.stringify(calls[0]);
      expect(serialized).toContain("退出码 1");
      expect(serialized).toContain("diagnose");
      expect(serialized).toContain("atf-training-failed-watcher");
    });

    it("完成记录 ok（finished 晚于启动时刻）→ 沿用原有「训练已完成」文案", async () => {
      const dir = seedWatcherDir("2026-12-01T02:00:00.000Z");
      const calls: unknown[] = [];
      const stop = registerCompletionWake(dir, { agent: { followup: (m: unknown) => { calls.push(m); } } }, 10, 1, () => false);
      writeTrainingCompletion(dir, {
        status: "ok",
        exit_code: 0,
        checkpoint: "checkpoint-10",
        started: "2026-12-01T02:00:00.000Z",
        finished: "2026-12-01T02:05:00.000Z",
      });
      await new Promise((r) => setTimeout(r, 80));
      stop();
      expect(calls).toHaveLength(1);
      expect(JSON.stringify(calls[0])).toContain("训练已完成");
    });

    it("没有完成记录且退出码 0 → 不调用 followup", async () => {
      const dir = seedWatcherDir("2026-12-01T02:00:00.000Z");
      writeFileSync(join(dir, "training", "exit.code"), "0\n", "utf8");
      const calls: unknown[] = [];
      const stop = registerCompletionWake(dir, { agent: { followup: (m: unknown) => { calls.push(m); } } }, 10, 1, () => false);
      await new Promise((r) => setTimeout(r, 60));
      stop();
      expect(calls).toHaveLength(0);
    });

    it("退出码 137 → 触发失败叫醒（凭终态事实，探测为 false／true 都叫——不再看探测）", async () => {
      const dirDead = seedWatcherDir("2026-12-01T02:00:00.000Z");
      writeFileSync(join(dirDead, "training", "exit.code"), "137\n", "utf8");
      const callsDead: unknown[] = [];
      const stop1 = registerCompletionWake(dirDead, { agent: { followup: (m: unknown) => { callsDead.push(m); } } }, 10, 1, () => false);
      await new Promise((r) => setTimeout(r, 70));
      stop1();
      expect(callsDead).toHaveLength(1);
      expect(JSON.stringify(callsDead[0])).toContain("退出码 137");
      expect(JSON.stringify(callsDead[0])).toContain("diagnose");

      const dirAlive = seedWatcherDir("2026-12-01T02:00:00.000Z");
      writeFileSync(join(dirAlive, "training", "exit.code"), "137\n", "utf8");
      const callsAlive: unknown[] = [];
      const stop2 = registerCompletionWake(dirAlive, { agent: { followup: (m: unknown) => { callsAlive.push(m); } } }, 10, 1, () => true);
      await new Promise((r) => setTimeout(r, 70));
      stop2();
      expect(callsAlive).toHaveLength(1);
      expect(JSON.stringify(callsAlive[0])).toContain("退出码 137");
    });

    it("上一次尝试的失败完成记录（finished 早于本次启动时刻）在场、这次还在跑或探测被拒 → 不叫醒", async () => {
      const dir = seedWatcherDir("2026-12-01T02:10:00.000Z");
      writeTrainingCompletion(dir, {
        status: "failed",
        exit_code: 1,
        checkpoint: null,
        started: "2026-12-01T01:50:00.000Z",
        finished: "2026-12-01T02:00:00.000Z",
      });
      // 会话在场（及探测被拒 isSessionAlive 返回 true）
      const callsAlive: unknown[] = [];
      const stop1 = registerCompletionWake(dir, { agent: { followup: (m: unknown) => { callsAlive.push(m); } } }, 10, 1, () => true);
      await new Promise((r) => setTimeout(r, 70));
      stop1();
      expect(callsAlive).toHaveLength(0);

      // 即便会话已不在，finished 早于本次启动的旧失败记录也不应误触发
      const callsOld: unknown[] = [];
      const stop2 = registerCompletionWake(dir, { agent: { followup: (m: unknown) => { callsOld.push(m); } } }, 10, 1, () => false);
      await new Promise((r) => setTimeout(r, 70));
      stop2();
      expect(callsOld).toHaveLength(0);
    });

    it("followup 抛错 → 定时器回调不抛出未捕获异常，并停表不再重复调用", async () => {
      const dir = seedWatcherDir("2026-12-01T02:00:00.000Z");
      writeFileSync(join(dir, "training", "exit.code"), "1\n", "utf8");
      let attempts = 0;
      const uncaught: unknown[] = [];
      const onUncaught = (err: unknown): void => { uncaught.push(err); };
      process.on("uncaughtException", onUncaught);
      try {
        const stop = registerCompletionWake(
          dir,
          {
            agent: {
              followup: () => {
                attempts += 1;
                throw new Error("session closed");
              },
            },
          },
          10,
          1,
          () => false,
        );
        await new Promise((r) => setTimeout(r, 90));
        stop();
      } finally {
        process.off("uncaughtException", onUncaught);
      }
      expect(uncaught).toHaveLength(0);
      expect(attempts).toBe(1);
    });
  });
});

describe("D-基10／D-建10、D-基11／D-建11——退出码落盘与终态判定（2026-12-02 真机样本带出的两处旧缺陷）", () => {
  const waitForFile = async (path: string, ms: number): Promise<boolean> => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (existsSync(path)) return true;
      await new Promise((r) => setTimeout(r, 300));
    }
    return existsSync(path);
  };
  const withProbeWindow = async <T>(ms: string, body: () => Promise<T>): Promise<T> => {
    const prev = process.env["ATF_TRAIN_STARTUP_PROBE_MS"];
    process.env["ATF_TRAIN_STARTUP_PROBE_MS"] = ms;
    try {
      return await body();
    } finally {
      if (prev === undefined) delete process.env["ATF_TRAIN_STARTUP_PROBE_MS"];
      else process.env["ATF_TRAIN_STARTUP_PROBE_MS"] = prev;
    }
  };

  it("D-基10／D-建10：启动的脚本以 3 退出 → training/exit.code 的内容是 3（真 tmux，与启动命令同一个命令串）", async () => {
    await withProbeWindow("3000", async () => {
      const fx = seedExecutableLaunch("diag-exit-code-01", "echo 'SHA=pass ADMISSION=pass'\nsleep 5\nexit 3", 39672);
      const { receipt: r } = await executeTrainingStart(
        fx.ctx, fx.trainCfg,
        { run_id: "diag-exit-code-01", train_sh: fx.trainSh },
        { callId: "d-exit", agent: { session: { id: "sess-exit" }, followup: () => {} } },
      );
      expect(r["started"]).toBe(true);
      const exitFile = join(fx.runDir, "training", "exit.code");
      expect(await waitForFile(exitFile, 30_000)).toBe(true);
      expect(readFileSync(exitFile, "utf8").trim()).toBe("3");
    });
  });

  it("D-基11／D-建11：训练崩了之后查状态 → 回执说起过、已退出（退出码 3）并指向诊断；不叫醒去走评估", async () => {
    await withProbeWindow("3000", async () => {
      const fx = seedExecutableLaunch("diag-terminal-01", "echo 'SHA=pass ADMISSION=pass'\nsleep 5\nexit 3", 39682);
      await executeTrainingStart(
        fx.ctx, fx.trainCfg,
        { run_id: "diag-terminal-01", train_sh: fx.trainSh },
        { callId: "d-term-start", agent: { session: { id: "sess-term" }, followup: () => {} } },
      );
      expect(await waitForFile(join(fx.runDir, "training", "exit.code"), 30_000)).toBe(true);
      await new Promise((r) => setTimeout(r, 1500));
      const wakes: string[] = [];
      const exec = {
        callId: "d-term-status",
        agent: { session: { id: "sess-term" }, followup: (m: { content?: Array<{ text?: string }> }) => { wakes.push(String(m?.content?.[0]?.text ?? "")); } },
      };
      const st = await fx.tool.execute({ action: "status", run_id: "diag-terminal-01" }, exec);
      expect(st["exit_code"]).toBe(3);
      expect(String(st["diagnose_hint"])).toContain("起过、进程已退出");
      // 旧规则的前提在场：有段已是 done 或 failed，且训练进程不在
      expect((st["segments"] as Array<{ status: string }>).some((seg) => seg.status === "done" || seg.status === "failed")).toBe(true);
      expect(st["running"]).toBe(false);
      expect(wakes.filter((text) => text.includes("训练已完成"))).toHaveLength(0);
    });
  });
});

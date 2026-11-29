/**
 * 训练启动的放行记录（训练启动并成一个执行体·L-修1）。
 *
 * 内核训练脚本的放行闸不动：查不到本配置的放行记录以 78 退出。记录由本模块在
 * 「确认之后、启动紧前面」写入——对账、显卡排队、双启闸任何一道拒绝都不该在账本里
 * 留下放行记录。「谁决定的」与备注由调用方按档位给死（有人值守＝用户在确认卡上确认；
 * 无人值守档＝agent 自决），不取模型传入的任何值。
 *
 * 登记命令是内核单源（generate_train_launch.py --record-training-release）。本模块直接
 * 经 node:child_process 调它——atf-core 不反向依赖 src/（受控执行面 runScratchCommand 在那边）。
 */
import { execFile } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { canonicalDigestHex } from "./canonicalDigest.js";
import { runFileCandidates } from "./runSubdirs.js";

/** iteration-config 双形态候选（目录与平铺两形态；RunLayout/v3：每形态各自
 *  config/iteration-config 优先、v2 prep/iteration-config 只读兜底）。 */
export const iterationConfigCandidates = (runDir: string): string[] => [
  ...runFileCandidates(runDir, "prep/iteration-config/iteration-config.json"),
  ...runFileCandidates(runDir, "prep/iteration-config.json"),
];

/** A10 放行凭据稳定语义键（内核 generate_train_launch._release_subject_sha 同构单源）。
 *  ＝sha256(canonicalJson({action, run_id, config_core}))：config_core 剥 generated.at
 *  时钟面——字节 sha 对重生成 config 必漂移（发现 13 三弹卡根因）。 */
export const releaseSubjectShaOf = async (configBytes: Buffer): Promise<string> => {
  const config = JSON.parse(configBytes.toString("utf8")) as Record<string, unknown>;
  const core = JSON.parse(JSON.stringify(config)) as Record<string, unknown>;
  if (core["generated"] !== null && typeof core["generated"] === "object") {
    delete (core["generated"] as Record<string, unknown>)["at"];
  }
  const output = (core["output"] ?? {}) as Record<string, unknown>;
  return canonicalDigestHex({
    action: "training_release",
    run_id: typeof output["run_name"] === "string" ? output["run_name"] : "",
    config_core: core,
  });
};

/** 谁决定的（落账字段 decided_by 的取值闭集——由 harness 按档位判定，模型改不了）。 */
export type TrainingReleaseDecider = "user" | "agent";

/** 放行记录备注按决定方写死（不取模型传入的值）。 */
const RELEASE_NOTE_BY_DECIDER: Readonly<Record<TrainingReleaseDecider, string>> = {
  user: "用户在启动训练的确认卡上确认",
  agent: "无人值守档：agent 自决",
};

/** 登记没写成的失败闭集（调用方按 reason 给改法；任一失败都不得启动）。 */
export type TrainingReleaseFailure =
  | { ok: false; reason: "iteration_config_missing"; message: string; candidates: readonly string[] }
  | { ok: false; reason: "launch_config_outside_run"; message: string }
  | { ok: false; reason: "launch_config_missing"; message: string }
  | { ok: false; reason: "launch_sh_missing"; message: string }
  | { ok: false; reason: "launch_config_mismatch"; message: string; manifest_sha256: string; config_sha256: string }
  | { ok: false; reason: "release_record_failed"; message: string; exit_code: number | null; stderr_tail: string };

export type TrainingReleaseOutcome =
  | { ok: true; result: "recorded" | "already_recorded"; ledger: string }
  | TrainingReleaseFailure;

/** 登记命令 stdout 尾行是内核回执 JSON（{"ledger","result","subject_sha256"}）——取其中的
 *  账本路径；解析不出＝undefined（调用方回落启动清单声明的账本）。 */
const ledgerOfStdout = (stdout: string): string | undefined => {
  const last = stdout.trim().split(/\r?\n/).pop() ?? "";
  try {
    const parsed = JSON.parse(last) as { ledger?: unknown } | null;
    return typeof parsed?.ledger === "string" && parsed.ledger !== "" ? parsed.ledger : undefined;
  } catch {
    return undefined;
  }
};

/** 落盘前（或权限不可达）按字面路径判——realpath 抛错不代表越界。 */
const realIfPresent = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/**
 * 写训练放行记录（确认之后、启动紧前面调用；写不成功调用方不得启动）。
 *
 * 自己做四件事：找训练配置（新位置 config/iteration-config 优先、旧位置 prep/iteration-config
 * 兜底，真实路径须在任务目录内）→ 读配置算稳定指纹 → 与启动清单 launch_manifest.json 的
 * iteration_config_sha256 对拍 → 调内核登记命令并带上启动清单声明的账本路径。
 *
 * 账本以启动清单的 approval_ledger 为准（train.sh 头部 export 与放行闸的同一值）：让内核
 * 按自身进程 HOME 重新解析会与另外两处错位——真机曾出现两份账本，真训必须换两个 HOME 各写
 * 一遍账才起得来。清单未声明（旧产物）时才交回内核解析。
 */
export const recordTrainingRelease = async (input: {
  /** 任务目录（run 目录）——训练配置须在其真实路径内。 */
  runDir: string;
  /** 启动脚本绝对路径（从脚本文本解析 TRAIN_DIR → launch_manifest.json）。 */
  trainShAbs: string;
  /** 内核仓根（登记命令在 <kernelDir>/skills/atf-prepare-training/scripts/）。 */
  kernelDir: string;
  decidedBy: TrainingReleaseDecider;
  /** 进程环境（原样继承；PYTHONPATH 前置内核 src）。 */
  env: Readonly<Record<string, string | undefined>>;
}): Promise<TrainingReleaseOutcome> => {
  const { runDir, trainShAbs, kernelDir, decidedBy, env } = input;
  const candidates = iterationConfigCandidates(runDir);
  const configAbs = candidates.find((candidate) => existsSync(candidate));
  if (configAbs === undefined) {
    return {
      ok: false,
      reason: "iteration_config_missing",
      message: `任务目录内没找到训练配置（候选：${candidates.join("、")}）——不登记放行记录`,
      candidates,
    };
  }
  const configRel = relative(realIfPresent(runDir), realIfPresent(configAbs));
  if (configRel === "" || configRel.startsWith("..") || isAbsolute(configRel)) {
    return {
      ok: false,
      reason: "launch_config_outside_run",
      message: `训练配置须位于任务目录内（${runDir}），越界拒绝: ${configAbs}`,
    };
  }
  let configSha: string;
  try {
    // A10：对拍口径＝放行凭据稳定语义键（剥 generated.at 时钟面＋action/run_id 成分）
    configSha = await releaseSubjectShaOf(readFileSync(configAbs));
  } catch (cause) {
    return { ok: false, reason: "launch_config_missing", message: `训练配置不可读: ${String(cause)}` };
  }
  let trainShText: string;
  try {
    trainShText = readFileSync(trainShAbs, "utf8");
  } catch (cause) {
    return { ok: false, reason: "launch_sh_missing", message: `启动脚本不可读: ${String(cause)}` };
  }
  const trainDirMatch = /^TRAIN_DIR=['\"]?(.+?)['\"]?\s*$/m.exec(trainShText);
  let manifest: Record<string, unknown> | undefined;
  if (trainDirMatch !== null) {
    const trainDir = (trainDirMatch[1] as string).trim().replace(/^['\"]|['\"]$/g, "");
    try {
      manifest = JSON.parse(readFileSync(join(trainDir, "launch_manifest.json"), "utf8")) as Record<string, unknown>;
    } catch {
      // 清单不可读＝放行对拍不可做，下方按 config sha 直录（训练脚本的闸会如实裁决）
    }
  }
  const manifestSha = typeof manifest?.["iteration_config_sha256"] === "string" ? manifest["iteration_config_sha256"] : undefined;
  if (manifestSha !== undefined && manifestSha !== configSha) {
    return {
      ok: false,
      reason: "launch_config_mismatch",
      message: "训练配置与启动清单的 iteration_config_sha256 不一致（放行对拍 fail-closed）",
      manifest_sha256: manifestSha,
      config_sha256: configSha,
    };
  }
  const rawLedger = manifest?.["approval_ledger"];
  const manifestLedger = typeof rawLedger === "string" && rawLedger.trim() !== "" ? rawLedger.trim() : undefined;

  const kernelSrc = existsSync(join(kernelDir, "src", "agentic_training_flow")) ? join(kernelDir, "src") : kernelDir;
  const inheritedPythonPath = env["PYTHONPATH"]?.trim();
  const childEnv = {
    ...env,
    PYTHONPATH: inheritedPythonPath !== undefined && inheritedPythonPath !== "" ? `${kernelSrc}:${inheritedPythonPath}` : kernelSrc,
  } as NodeJS.ProcessEnv;
  const recorded = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    execFile("python3", [
      join(kernelDir, "skills", "atf-prepare-training", "scripts", "generate_train_launch.py"),
      "--record-training-release",
      "--config", configAbs,
      "--decided-by", decidedBy,
      "--note", RELEASE_NOTE_BY_DECIDER[decidedBy],
      ...(manifestLedger !== undefined ? ["--approval-ledger", manifestLedger] : []),
    ], { timeout: 60_000, env: childEnv, cwd: runDir }, (error, stdout, stderr) => {
      const raw = error === null ? 0 : (error as NodeJS.ErrnoException & { code?: number | string }).code;
      resolve({ code: typeof raw === "number" ? raw : null, stdout: String(stdout), stderr: String(stderr) });
    });
  });
  if (recorded.code !== 0) {
    return {
      ok: false,
      reason: "release_record_failed",
      message: `放行记录登记失败（exit ${recorded.code === null ? "未拿到退出码" : String(recorded.code)}）`,
      exit_code: recorded.code,
      stderr_tail: recorded.stderr.slice(-800),
    };
  }
  return {
    ok: true,
    result: /already_recorded/.test(recorded.stdout) ? "already_recorded" : "recorded",
    ledger: ledgerOfStdout(recorded.stdout) ?? manifestLedger ?? "",
  };
};

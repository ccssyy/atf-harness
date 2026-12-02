/**
 * 训练启动事实（training/launch.json）——每次启动训练落盘的机器事实。
 *
 * 刻意只记日志目录 log_dir、不记具体文件路径：train-stdout.log 是实例级单例，
 * 别的任务一启动就会把它轮转改名，记路径事后会读到别人的日志；诊断侧按 launched_at
 * 时刻在 log_dir 里匹配对应的轮转副本或当前文件。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const TRAINING_LAUNCH_FACTS_REL = join("training", "launch.json");

export interface TrainingLaunchFacts {
  schema_version: "TrainingLaunchFacts/v1";
  run_id: string;
  launched_at: string;
  session_name: string;
  session_id: string | null;
  log_dir: string;
  train_sh: string;
  visible_devices: string[] | null;
  master_port: number | null;
}

/** 原子写 training/launch.json（先写临时文件再改名）；写失败只告警，不阻塞启动主流程。 */
export const writeTrainingLaunchFacts = (runDir: string, facts: TrainingLaunchFacts): void => {
  const target = join(runDir, TRAINING_LAUNCH_FACTS_REL);
  const tmp = `${target}.tmp`;
  try {
    mkdirSync(join(runDir, "training"), { recursive: true });
    writeFileSync(tmp, `${JSON.stringify(facts, null, 1)}\n`, "utf8");
    renameSync(tmp, target);
  } catch (err) {
    console.warn(`[trainingLaunchFacts] 写入失败（${target}）: ${String(err)}`);
  }
};

/** 读 training/launch.json（缺失、坏 JSON 或版本不符返回 null）。 */
export const readTrainingLaunchFacts = (runDir: string): TrainingLaunchFacts | null => {
  const target = join(runDir, TRAINING_LAUNCH_FACTS_REL);
  if (!existsSync(target)) return null;
  try {
    const parsed = JSON.parse(readFileSync(target, "utf8")) as Partial<TrainingLaunchFacts>;
    if (parsed === null || typeof parsed !== "object") return null;
    if (parsed.schema_version !== "TrainingLaunchFacts/v1") return null;
    if (
      typeof parsed.run_id !== "string"
      || typeof parsed.launched_at !== "string"
      || typeof parsed.session_name !== "string"
      || typeof parsed.log_dir !== "string"
      || typeof parsed.train_sh !== "string"
    ) {
      return null;
    }
    const visibleDevices = Array.isArray(parsed.visible_devices)
      && parsed.visible_devices.every((item) => typeof item === "string")
      ? parsed.visible_devices
      : null;
    return {
      schema_version: "TrainingLaunchFacts/v1",
      run_id: parsed.run_id,
      launched_at: parsed.launched_at,
      session_name: parsed.session_name,
      session_id: typeof parsed.session_id === "string" ? parsed.session_id : null,
      log_dir: parsed.log_dir,
      train_sh: parsed.train_sh,
      visible_devices: visibleDevices,
      master_port: typeof parsed.master_port === "number" && Number.isFinite(parsed.master_port) ? parsed.master_port : null,
    };
  } catch {
    return null;
  }
};

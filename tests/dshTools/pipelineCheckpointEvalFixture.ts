/**
 * 入口并一·第 15 段（checkpoint_eval）判据用例夹具（任务书 20261204-pipeline-entry-merge）。
 *
 * 形态沿 evalSinglePathFixture（片 0）：替身内核 pin 供评估链五脚本。与片 0 的差别两处：
 * ①放行登记子步照真内核行为往实例根的 `.atf/approval-ledger/eval-release.jsonl` 追加一行
 *   账本（片 0 的 mock 只记 argv 不落账本——P-基6 要断言「评估放行账本多一行」），并回
 *   approval_id／subject_sha256（与 manifest 的 config_sha256 同值——放行后 SHA 对账用）；
 * ②编排脚本只带本片用到的三种行为（alive／complete／block；complete 即写回灌件即退，
 *   block 睡 2 秒再写失败块退出——睡的 2 秒盖住启动结算窗口，启动回执按「已启动」渲染、
 *   叫醒得以挂上，随后失败块在场→叫醒说评估没起来）。
 * 任务目录＝正式布局（experiments/<批次>/<任务>，run.json 布局声明闭集）＋片 0 的
 * seedRealKernelInputs（真内核评估启动链要的全部输入）＋训练完成产物（完成记录／步数／
 * loss／日志——照实施记录「两仓的约定」第 9 条与回放资产形态，供第 15 段前序检查）。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolveEvalInstanceRoot } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { MODEL } from "./evalSinglePathFixture.js";

export const ENTRY_EXP = "pem-entry";

/** RunLayout/v3 的目录声明闭集（与 evalSinglePathFixture 的 RUN_DIRS 同形）。 */
const RUN_DIRS = [
  "config", "config/iteration-config", "config/experiment-setup", "config/bootstrap", "data", "data/variants", "data/l1", "data/risk-signals",
  "stage", "launch", "training", "eval", "analysis", "analysis/decisions", "analysis/journal", "analysis/verification",
  "publish", "publish/models", "runtime", "runtime/webui", "runtime/loop",
] as const;

const write = (path: string, text: string): void => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};
const writeJson = (path: string, value: unknown): void => write(path, `${JSON.stringify(value)}\n`);

/** 造正式布局的任务目录（run.json 实验归属＝ENTRY_EXP），返回任务目录。 */
export const seedEntryRun = (root: string, runId: string): string => {
  const runDir = join(root, "experiments", ENTRY_EXP, runId);
  mkdirSync(runDir, { recursive: true });
  writeJson(join(runDir, "run.json"), {
    created_at: "2026-12-04T00:00:00Z", dirs: [...RUN_DIRS], docs: [],
    experiment_id: ENTRY_EXP, layout_version: "RunLayout/v3", run_id: runId, workspace_id: `${ENTRY_EXP}-ws`,
  });
  return runDir;
};

/** 造训练完成产物（第 15 段前序检查与完成判据的现场）。
 *  opts.trainSh=false 时不落 launch/train.sh——P-基24① 要训练确认值记录缺席：内核派生
 *  像素对读 config/iteration-config.json，缺席兜底读 launch/train.sh，两者都不在才报
 *  eval_iteration_config_missing（P-基24① 的现场同时删前者、不落后者）。 */
/** 训练完成检查的适配器 11 文件闭集（内核 build_train_completion_check.py ADAPTER_FILE_SET
 *  同单——check_run 判「最终适配器闭集在训练输出目录根」，只落在 checkpoint 子目录不算）。 */
const TRAINING_ROOT_ADAPTER_FILES = [
  "adapter_config.json", "adapter_model.safetensors", "added_tokens.json",
  "chat_template.jinja", "merges.txt", "special_tokens_map.json", "tokenizer.json",
  "tokenizer_config.json", "vocab.json", "preprocessor_config.json", "video_preprocessor_config.json",
] as const;

export const seedTrainingComplete = (runDir: string, opts: { trainSh?: boolean } = {}): void => {
  const steps = 12;
  writeJson(join(runDir, "training", "completion.json"), {
    status: "ok", exit_code: 0, finished_at: "2026-12-04T01:00:00Z",
    steps_done: steps, steps_expected: steps, final_loss: 0.431,
    checkpoint: join(runDir, "training", "checkpoint-141"),
  });
  writeJson(join(runDir, "training", "trainer_state.json"), { global_step: steps, max_steps: steps, epoch: 3.0 });
  writeJson(join(runDir, "training", "train_results.json"), { train_loss: 0.431 });
  writeJson(join(runDir, "launch", "launch_manifest.json"), { summary_card: { epochs: 3, train_samples: 4 }, global_batch: 1 });
  writeJson(join(runDir, "training", "launch.json"), { log_dir: join(runDir, "training", "logs") });
  write(join(runDir, "training", "logs", "train-stdout.log"), "Training completed\ntrain_loss=0.431\n");
  for (const name of TRAINING_ROOT_ADAPTER_FILES) write(join(runDir, "training", name), "{}\n");
  if (opts.trainSh !== false) write(join(runDir, "launch", "train.sh"), "#!/bin/bash\nexit 0\n");
};

export type OrchBehavior = "alive" | "complete" | "block";

const ORCH_BODY: Record<OrchBehavior, string> = {
  // 在跑：先落一件部分产物再保活（P-基6 用——启动回执按「已启动」渲染）
  alive: `echo '{}' > __ORCH_DIR__/../outputs/raw_predictions.jsonl\nsleep 60\n`,
  // 很快跑完：写完成回灌件即退（P-基11 完成现场——叫醒说评估完成）
  complete: `printf '%s' '{"state": "eval_complete", "artifact_files": ["metrics_summary.json"]}' > __ORCH_DIR__/../outputs/ingest.json\necho '{}' > __ORCH_DIR__/../outputs/metrics_summary.json\nexit 0\n`,
  // 起来后稍候在某一步失败：留失败块再以非 0 退出（睡 1s＝启动结算窗口 600ms 内会话还活着；
  // 叫醒轮询间隔可注入后不必再久等）
  block: `sleep 1\nprintf '%s' '{"schema_version": "OrchestrationBlock/v1", "block": "service_not_ready", "detail": "服务在 900s 内未就绪", "attempts": 1, "retry_forbidden": false, "next_action": "检查 service.log 的报错，处理后重跑本脚本"}' > __ORCH_DIR__/../outputs/orch-block.json\nexit 1\n`,
};

/**
 * 替身内核脚本目录（形态沿 evalSinglePathFixture 的 writeMockPin，差异见文件头）。
 */
export const writeEntryPin = (pin: string, behavior: OrchBehavior): void => {
  const dir = join(pin, "skills", "atf-evaluate-checkpoints", "scripts");
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(pin, "skills", "atf-admit-training-data", "scripts"), { recursive: true });
  write(join(pin, "skills", "atf-admit-training-data", "scripts", "render_prompt.py"), "# renderer\n");
  write(join(dir, "generate_eval_service.py"), `#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
if "--record-eval-release" in args:
    ledger = os.path.expanduser("~/.atf/approval-ledger/eval-release.jsonl")
    os.makedirs(os.path.dirname(ledger), exist_ok=True)
    with open(ledger, "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"gate": "eval_release", "result": "recorded", "ts": "2026-12-04T00:00:00Z"}) + "\\n")
    cap = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "record-argv.json")
    open(cap, "w").write(json.dumps(args))
    print(json.dumps({"recorded": True, "approval_id": "pem-approval-1", "subject_sha256": "${"a".repeat(64)}"}))
    sys.exit(0)
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
open(os.path.join(out, "service_manifest.json"), "w").write(json.dumps({
    "expected_model_names": ["${MODEL}"], "config_sha256": "${"a".repeat(64)}",
    "argv": ["vllm", "serve", "--tensor-parallel-size", "1"],
    "request_defaults": {"port": 5031, "temperature": 0}}))
print(json.dumps({"out": out}))`);
  write(join(dir, "run_formal_eval.py"), "# runner mock\n");
  write(join(dir, "generate_checkpoint_plan.py"), `#!/usr/bin/env python3
import os, sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
open(os.path.join(out, "ckpt_plan.json"), "w").write("{}")
open(os.path.join(out, "stage_checkpoints.sh"), "w").write("#!/bin/bash\\nexit 0\\n")
print("{}")`);
  write(join(dir, "orch-template.sh"), `#!/bin/bash
# 替身编排脚本——行为：${behavior}
printf '%s\\n' "$@" > __ORCH_DIR__/argv-capture.txt
mkdir -p __ORCH_DIR__/../outputs
${ORCH_BODY[behavior]}`);
  write(join(dir, "generate_eval_orchestration.py"), `#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
here = os.path.dirname(os.path.abspath(__file__))
open(os.path.join(here, "orch-argv.json"), "w").write(json.dumps(args))
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
template = open(os.path.join(here, "orch-template.sh"), encoding="utf-8").read()
open(os.path.join(out, "eval_orchestration.sh"), "w", encoding="utf-8").write(template.replace("__ORCH_DIR__", out))
print("{}")`);
  write(join(dir, "build_service_prelaunch_report.py"), `#!/usr/bin/env python3
import sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
open(out, "w", encoding="utf-8").write("""# 推理服务接入确认报告

- 环境档案:\`fixture-real-profile\` | 接入形态:**编排自起新服务**

## 生效服务参数(反生成自 service_manifest.json,来源列即产物字段,无人工叙述)

| 参数 | 值 | 来源 |
|---|---|---|
| manifest | \`service_manifest.json\` | sha256 \`abc123…\` |
| 端口/TP/gpu_mem_util | 5031 / 1 / 0.85 | argv |
""")
print("{}")`);
};

export interface EntryCard {
  ctx: { get(name: string): unknown };
  /** 确认卡被问到的次数。 */
  asked: () => number;
  /** 最近一次卡的问题 id（评估放行卡应为 eval-release-<run>）。 */
  lastId: () => string;
  /** 最近一次确认卡的全文。 */
  lastDetail: () => string;
}

/** 评估放行确认卡替身（形态沿片 0 的 confirmCardCtx，另记问题 id——P-基6 断言卡 id 前缀）。 */
export const recordCardCtx = (answer: "confirm" | "pause"): EntryCard => {
  let count = 0;
  let id = "";
  let detail = "";
  return {
    asked: () => count,
    lastId: () => id,
    lastDetail: () => detail,
    ctx: {
      get: (name: string) => (name === "userQuestions"
        ? {
            ask: async (payload: { questions: Array<{ id?: string; detail?: string }> }) => {
              count += 1;
              id = payload.questions[0]?.id ?? "";
              detail = payload.questions[0]?.detail ?? "";
              return { answers: [{ selected: [answer === "confirm" ? "确认启动" : "暂停，我要改参数"] }] };
            },
          }
        : undefined),
    },
  };
};

/** 最新的、带适配器权重的检查点（实现方案第二节第 2 条的界面侧解析规则）。 */
export const resolveLatestAdapter = (runDir: string): string => {
  const training = join(runDir, "training");
  const hits: Array<{ step: number; dir: string }> = [];
  try {
    for (const entry of readdirSync(training, { withFileTypes: true })) {
      const m = /^checkpoint-(\d+)$/.exec(entry.name);
      if (entry.isDirectory() && m !== null && existsSync(join(training, entry.name, "adapter_model.safetensors"))) {
        hits.push({ step: Number(m[1]), dir: join(training, entry.name) });
      }
    }
  } catch { /* 无 training 目录＝无检查点 */ }
  if (hits.length === 0) throw new Error(`夹具缺带适配器权重的检查点：${training}`);
  return (hits.sort((a, b) => a.step - b.step)[hits.length - 1] as { dir: string }).dir;
};

/** 评估放行账本（登记侧写的位置＝实例根；P-基6 断言行数增量）。 */
export const releaseLedgerPath = (): string => join(resolveEvalInstanceRoot().root, ".atf", "approval-ledger", "eval-release.jsonl");
export const releaseLedgerLines = (): string[] => {
  try {
    return readFileSync(releaseLedgerPath(), "utf8").split("\n").filter((line) => line.trim() !== "");
  } catch {
    return [];
  }
};

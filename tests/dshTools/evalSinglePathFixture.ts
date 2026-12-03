/**
 * 评估与坏例分析并成一套（任务书 20261129-eval-badcase-single-path）——用例夹具。
 *
 * 槽位布局＝内核正式布局（与真机工作区同形，2026-12-03 核）：
 *   data/variants/<类>/train.jsonl、config/experiment-setup/<类>/、
 *   publish/<类>/<attempt>/{eval/,images/,split-manifest.json,training-data-manifest.json}；
 *   任务级联合训练合并件 data/variants/train.jsonl（一类单据也生成）。
 * 评估轮产物按内核编排脚本的真实落点造：逐类四件套在 <轮>/metrics/<类>-<模式>/，
 * 池化四件套与状态件（state/orch-block/ingest/attempts）在 <轮>/outputs/。
 * 数据取内核联合分析测试夹具的最小形态（每类一页一字段）。
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const ATTEMPT = "1a2b3c4d";
export const ROUND = "1-20261203";
export const MODEL = "fixture-awq-base";

/** 最小合法 PNG（40×30，只带 IHDR）——与内核联合分析测试夹具同形。 */
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000280000001e0802000000", "hex");

export const FOUR_SET = ["raw_predictions.jsonl", "metrics_summary.json", "badcases.jsonl", "indexes.csv"] as const;

const write = (path: string, text: string): void => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};
const writeJson = (path: string, value: unknown): void => write(path, `${JSON.stringify(value)}\n`);

export interface SlotRunOptions {
  /** 这些类已登记但未发布（无 attempt 工作区——缺评估资产/图片/分区清单）。 */
  unpublished?: ReadonlySet<string>;
  /** 造评估轮：逐类目录下三件（坏例、原始预测、指标）。 */
  evalRound?: boolean;
}

/** RunLayout/v3 的目录声明闭集（与 harness atf-core runSubdirs 的 RUN_DIRS 同形）。 */
const RUN_DIRS = [
  "config", "config/iteration-config", "config/experiment-setup", "config/bootstrap", "data", "data/variants", "data/l1", "data/risk-signals",
  "stage", "launch", "training", "eval", "analysis", "analysis/decisions", "analysis/journal", "analysis/verification",
  "publish", "publish/models", "runtime", "runtime/webui", "runtime/loop",
] as const;

/** 造正式槽位布局的任务目录。 */
export const seedSlotRun = (runDir: string, docs: readonly string[], opts: SlotRunOptions = {}): string => {
  const unpublished = opts.unpublished ?? new Set<string>();
  // 布局声明（真机工作区同形的六键 run.json）：harness 与内核都凭它把 data/variants 认作槽位根
  const runId = runDir.split("/").filter(Boolean).pop() ?? "run";
  writeJson(join(runDir, "run.json"), {
    created_at: "2026-12-03T00:00:00Z", dirs: [...RUN_DIRS],
    docs: docs.map((doc) => ({ doc_type: doc, registered_at: "2026-12-03T00:00:00Z" })),
    experiment_id: "eval-single-path", layout_version: "RunLayout/v3", run_id: runId, workspace_id: "eval-single-path-ws",
  });
  for (const doc of docs) {
    const trainRow = JSON.stringify({
      instruction: "", input: "<image>demo", images: ["x.png"],
      output: JSON.stringify({ goods_name: [{ value: "COTTON", bbox_2d: [1, 2, 3, 4] }] }),
    });
    write(`${join(runDir, "data/variants", doc, "train.jsonl")}`, `${trainRow}\n`);
    writeJson(join(runDir, "config/experiment-setup", doc, "experiment-config.json"), {
      schema_version: "ExperimentConfig/v1",
      prompt: { template_id: "goods-groups", coordinate_policy: "qwen3_vl", output_shape: "flat" },
      document: { document_type: `type-${doc}`, lane: "goods", source_version: "src@pin0" },
      base_model: { family: "qwen3_vl" },
      confirmed: { by: "user", at: "2026-12-03" },
    });
    writeJson(join(runDir, "config/experiment-setup", doc, "field-config.json"), {
      schema_version: "PromptFieldConfig/v1", document_type: doc,
      fields: [{ field_id: "goods_name", group: "g1", zh: "品名", definition: "d", locators: [] }],
      training_excluded_fields: [],
    });
    if (!unpublished.has(doc)) {
      const ws = join(runDir, "publish", doc, ATTEMPT);
      const pageId = `${doc}_page001`;
      writeJson(join(ws, "training-data-manifest.json"), { schema_version: "TrainingDataArtifact/v1", lanes: { goods: {} } });
      writeJson(join(ws, "style-cluster-manifest.json"), {
        schema_version: "StyleClusterManifest/v1", feature_version: "embedding_similarity_v1",
        params: { selected_threshold: 0.86 }, page_count: 1, featurized_page_count: 1,
        assignments: [{ sample_id: `${pageId}.png`, cluster_id: "cluster_0001" }],
        clusters: [{ cluster_id: "cluster_0001", size: 1 }], integrity_digest: "sha256:stub",
      });
      mkdirSync(join(ws, "images"), { recursive: true });
      writeFileSync(join(ws, "images", `${doc}.png`), PNG);
      writeJson(join(ws, "eval/test_images.json"), {
        schema_version: "EvaluationAssets/v1", page_count: 1,
        images: [{ page_id: pageId, image: `images/${doc}.png`, image_sha256: "0".repeat(64), component_id: `c-${pageId}`, source_image: `src/${pageId}.png` }],
      });
      writeJson(join(ws, "eval/eval_labels.jsonl"), {
        page_id: pageId, image: `images/${doc}.png`,
        labels: { goods_name: [{ value: "COTTON", bbox_2d: [4, 6, 30, 12] }] },
      });
      writeJson(join(ws, "split-manifest.json"), {
        schema_version: "SplitManifest/v1", ratios_declared: { train: 0.8, test: 0.2 }, ratios_actual: { train: 1, test: 1 },
        assignments: [
          { sample_id: pageId, component_id: `c-${pageId}`, partition: "test" },
          { sample_id: `${doc}_train`, component_id: `c-${doc}-train`, partition: "train" },
        ],
      });
    }
    if (opts.evalRound === true && !unpublished.has(doc)) {
      const group = join(runDir, "eval", ROUND, "metrics", `${doc}-mode0`);
      const pageId = `${doc}_page001`;
      write(`${join(group, "badcases.jsonl")}`, `${JSON.stringify({ page_id: pageId, field: "goods_name", fp: 1, fn: 1 })}\n`);
      write(`${join(group, "raw_predictions.jsonl")}`, `${JSON.stringify({
        page_id: pageId, unit_id: `${pageId}|page_summary`,
        raw: JSON.stringify({ goods_name: [{ value: "C0TTON", bbox_2d: [500, 500, 750, 800] }] }),
      })}\n`);
      writeJson(join(group, "metrics_summary.json"), {
        model: MODEL, prompt_mode: "mode0", caliber: "exact", pages: 1, page_exact_rate: 0.5,
        micro: { precision: 0.5, recall: 1.0, f1: 0.61 }, document_level: { macro_f1: 0.5 },
        fields: { goods_name: { tp: 1, fp: 1, fn: 0 } },
      });
    }
  }
  // 任务级联合训练合并件：一类也生成（真机工作区实测与槽位级逐字节相同）
  const merged = docs.map((doc) => `${JSON.stringify({
    instruction: "", input: "<image>demo", images: ["x.png"],
    output: JSON.stringify({ goods_name: [{ value: "COTTON", bbox_2d: [1, 2, 3, 4] }] }),
  })}\n`).join("");
  write(join(runDir, "data/variants/train.jsonl"), merged);
  return runDir;
};

/** 造固定编号的检查点目录（评估启动的 adapter 校验只看目录名与 adapter_model.safetensors）。 */
export const seedCheckpoint = (runDir: string, step: number): string => {
  const ckpt = join(runDir, "training", `checkpoint-${String(step)}`);
  write(join(ckpt, "adapter_model.safetensors"), "x");
  return ckpt;
};

/** 造服务配置（评估启动前置校验只看 JSON 可读与 base_model_name）。 */
export const seedServiceConfig = (root: string): string => {
  const path = join(root, "EvalServiceConfig.v1.json");
  writeJson(path, { schema_version: "EvalServiceConfig/v1", base_model_name: MODEL, port: 5031, tensor_parallel_size: 1, max_num_seqs: 8 });
  return path;
};

export interface EvalOutputsOptions {
  /** false＝不造池化四件套（只有状态件）。 */
  fourSet?: boolean;
  /** 造「等待放行」状态件。 */
  waitingForStart?: boolean;
  /** 造编排失败块（原样写入）。 */
  block?: Record<string, unknown>;
  /** 造「评估完成」回灌件（缺省造）。 */
  ingest?: boolean;
}

/** 造评估轮的 outputs/（池化四件套＋状态件）与服务收据——内核编排脚本的真实落点。 */
export const seedEvalOutputs = (runDir: string, opts: EvalOutputsOptions = {}): string => {
  const roundDir = join(runDir, "eval", ROUND);
  const outputs = join(roundDir, "outputs");
  mkdirSync(outputs, { recursive: true });
  if (opts.fourSet !== false) {
    writeJson(join(outputs, "metrics_summary.json"), { model: MODEL, pages: 1, page_exact_rate: 0.5, micro: { precision: 0.5, recall: 1.0, f1: 0.61 } });
    for (const name of ["raw_predictions.jsonl", "badcases.jsonl", "indexes.csv"]) write(join(outputs, name), "{}\n");
  }
  if (opts.waitingForStart === true) {
    writeJson(join(outputs, "state.json"), { state: "waiting_for_start", gate: "EVAL_RELEASE", requests_sent: 0, effect_started: false });
  }
  if (opts.block !== undefined) writeJson(join(outputs, "orch-block.json"), opts.block);
  if (opts.ingest !== false) writeJson(join(outputs, "ingest.json"), { state: "eval_complete", artifact_files: [...FOUR_SET] });
  writeJson(join(roundDir, "service", "service", "service_receipt.json"), { status: "ready" });
  writeJson(join(roundDir, "service", "service_manifest.json"), { expected_model_names: [MODEL] });
  return outputs;
};

/** 造已经退役的旧位置（编排目录下那一层与 eval 根）——用来证明它们不再被读。 */
export const seedLegacyEvalLayout = (runDir: string): void => {
  const orchEval = join(runDir, "eval", ROUND, "orch", "eval");
  mkdirSync(orchEval, { recursive: true });
  for (const name of FOUR_SET) write(join(orchEval, name), "{}\n");
  writeJson(join(orchEval, "metrics_summary.json"), { model: "legacy-layout-model", micro: { f1: 0.99 } });
  writeJson(join(orchEval, "ingest.json"), { state: "eval_complete" });
  writeJson(join(runDir, "eval", "metrics_summary.json"), { model: "legacy-root-model", micro: { f1: 0.98 } });
  write(join(runDir, "eval", "badcases.jsonl"), "{}\n");
};

export type OrchBehavior = "alive" | "waiting" | "exit-early" | "block" | "complete";

const ORCH_BODY: Record<OrchBehavior, string> = {
  // 在跑：先落一件部分产物再保活
  alive: `echo '{}' > __ORCH_DIR__/../outputs/raw_predictions.jsonl\nsleep 60\n`,
  // 编排脚本查不到放行记录时的真实形态：写等待放行的状态件后以 0 退出
  waiting: `printf '%s' '{"state": "waiting_for_start", "gate": "EVAL_RELEASE", "requests_sent": 0, "effect_started": false}' > __ORCH_DIR__/../outputs/state.json\nexit 0\n`,
  // 起来即退：什么都不写
  "exit-early": `exit 1\n`,
  // 起来后在某一步失败：留下失败块
  block: `printf '%s' '{"schema_version": "OrchestrationBlock/v1", "block": "service_not_ready", "detail": "service not ready in 60s", "attempts": 1, "retry_forbidden": false, "next_action": "check service.log then rerun"}' > __ORCH_DIR__/../outputs/orch-block.json\nexit 1\n`,
  // 很快跑完：写完成回灌件
  complete: `printf '%s' '{"state": "eval_complete", "artifact_files": ["metrics_summary.json"]}' > __ORCH_DIR__/../outputs/ingest.json\necho '{}' > __ORCH_DIR__/../outputs/metrics_summary.json\nexit 0\n`,
};

export interface MockPinOptions {
  /** 替身编排脚本的行为（见 OrchBehavior）。 */
  behavior: OrchBehavior;
}

/**
 * 替身内核脚本目录（形态沿 evalInherit.test.ts 的 writeMockPin）：服务件/确认报告/检查点计划/
 * 编排计划四个子步都是几行 python，编排脚本按 behavior 行动。编排生成器把收到的 argv 记到
 * 同目录 orch-argv.json，供用例核对「交给内核的是任务目录、没有单值参数」。
 */
export const writeMockPin = (pin: string, opts: MockPinOptions): void => {
  const dir = join(pin, "skills", "atf-evaluate-checkpoints", "scripts");
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(pin, "skills", "atf-admit-training-data", "scripts"), { recursive: true });
  write(join(pin, "skills", "atf-admit-training-data", "scripts", "render_prompt.py"), "# renderer\n");
  write(join(dir, "generate_eval_service.py"), `#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
if "--record-eval-release" in args:
    cap = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "record-argv.json")
    open(cap, "w").write(json.dumps(args))
    print(json.dumps({"recorded": True})); sys.exit(0)
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
open(os.path.join(out, "service_manifest.json"), "w").write(json.dumps({
    "expected_model_names": ["${MODEL}"], "config_sha256": "a" * 64,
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
# 替身编排脚本——行为：${opts.behavior}
printf '%s\\n' "$@" > __ORCH_DIR__/argv-capture.txt
mkdir -p __ORCH_DIR__/../outputs
${ORCH_BODY[opts.behavior]}`);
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

- 环境档案:\`fixture-profile\` | 接入形态:**编排自起新服务**

## 生效服务参数(反生成自 service_manifest.json,来源列即产物字段,无人工叙述)

| 参数 | 值 | 来源 |
|---|---|---|
| manifest | \`service_manifest.json\` | sha256 \`abc123…\` |
| 端口/TP/gpu_mem_util | 5031 / 1 / 0.85 | argv |
""")
print("{}")`);
};

export interface ConfirmCard {
  ctx: { get(name: string): unknown };
  /** 确认卡被问到的次数。 */
  asked: () => number;
  /** 最近一次确认卡的全文。 */
  lastDetail: () => string;
}

/** 评估放行确认卡的替身：记录卡面全文，固定答「确认启动」或「暂停，我要改参数」。 */
export const confirmCardCtx = (answer: "confirm" | "pause"): ConfirmCard => {
  let count = 0;
  let detail = "";
  return {
    asked: () => count,
    lastDetail: () => detail,
    ctx: {
      get: (name: string) => (name === "userQuestions"
        ? {
            ask: async (payload: { questions: Array<{ detail?: string }> }) => {
              count += 1;
              detail = payload.questions[0]?.detail ?? "";
              return { answers: [{ selected: [answer === "confirm" ? "确认启动" : "暂停，我要改参数"] }] };
            },
          }
        : undefined),
    },
  };
};

/** A800 上的真实评估环境与量化基座（真内核的启动链要校验档案里评估环境的三件与基座在场；不在场的机器上用例跳过）。 */
export const REAL_EVAL_ENV = "/data/venv/torch291_vllm016_bnb_qwen3vl";
export const REAL_AWQ_BASE = "/data/LLM_model/Qwen2.5-VL-7B-Instruct-AWQ";
export const realEvalEnvPresent = (): boolean =>
  ["bin/python", "bin/activate", "bin/vllm"].every((rel) => existsSync(join(REAL_EVAL_ENV, rel))) && existsSync(join(REAL_AWQ_BASE, "config.json"));

/** 最小合法 safetensors（一个 F32 标量）——检查点计划要真打开权重文件、报 LoRA 张量。 */
const MINIMAL_SAFETENSORS: Buffer = (() => {
  const header = Buffer.from(JSON.stringify({
    "base_model.model.demo.lora_A.weight": { dtype: "F32", shape: [1], data_offsets: [0, 4] },
    "base_model.model.demo.lora_B.weight": { dtype: "F32", shape: [1], data_offsets: [4, 8] },
    __metadata__: { format: "pt" },
  }), "utf8");
  const pad = (8 - (header.length % 8)) % 8;
  const length = Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(header.length + pad));
  return Buffer.concat([length, header, Buffer.alloc(pad, 0x20), Buffer.alloc(8)]);
})();

/**
 * 真内核启动链要的输入：完整的服务配置（必取六键＋长度/并发三键＋显式 max_lora_rank）、环境档案
 * （落在子进程主目录的实例目录下——内核按家目录读档案）、能被真打开的检查点（最小 safetensors＋适配器配置）。
 * 返回启动动作要传的三个路径。
 */
export const seedRealKernelInputs = (root: string, runDir: string, childHome: string, step: number): { adapter: string; serviceConfig: string; envProfile: string } => {
  const adapter = join(runDir, "training", `checkpoint-${String(step)}`);
  mkdirSync(adapter, { recursive: true });
  writeFileSync(join(adapter, "adapter_model.safetensors"), MINIMAL_SAFETENSORS);
  writeJson(join(adapter, "adapter_config.json"), { peft_type: "LORA", r: 8, lora_alpha: 16, target_modules: ["demo"], base_model_name_or_path: MODEL });
  // 适配器 11 文件闭集（vLLM LoRA 服务所需的分词器与处理器件——检查点计划按闭集质检，缺一不算就绪）
  for (const name of ["added_tokens.json", "preprocessor_config.json", "special_tokens_map.json", "tokenizer_config.json", "tokenizer.json", "video_preprocessor_config.json", "vocab.json"]) {
    writeJson(join(adapter, name), {});
  }
  write(join(adapter, "merges.txt"), "");
  write(join(adapter, "chat_template.jinja"), "");
  // 训练确认值记录：内核靠它让评估的像素对与训练同一对值、取适配器秩上限
  const runId = runDir.split("/").filter(Boolean).pop() ?? "run";
  writeJson(join(runDir, "config", "iteration-config", "iteration-config.json"), {
    schema_version: "IterationConfig/v1", run_id: runId,
    training: { image_min_pixels: 65536, image_max_pixels: 802816, lora_rank: 8, cutoff_len: 9000 },
  });
  // 确认报告要读任务的 Token 预算（像素对与训练/评估同值）
  // 主键逐个带来源标注（与真机任务里的预算文件同形）
  const convention = { state: "convention", ref: "owner-2026-10-22" };
  writeJson(join(runDir, "config", "token_budget.json"), {
    schema_version: "TokenBudget/v1", max_total_tokens: 9000, cutoff_len: 9000, max_model_len: 12800,
    image_min_pixels: 65536, image_max_pixels: 802816,
    provenance: {
      max_total_tokens: convention, cutoff_len: convention, max_model_len: convention,
      image_min_pixels: convention, image_max_pixels: convention,
      image_pixels: { ...convention, note: "训练/评估同值" },
    },
    invariants: { "max_total_tokens<=cutoff_len": true, "max_total_tokens<=max_model_len": true },
  });
  const serviceConfig = join(root, "EvalServiceConfig.v1.json");
  writeJson(serviceConfig, {
    schema_version: "EvalServiceConfig/v1", run_id: runId,
    base_model_name: MODEL, port: 5031, tensor_parallel_size: 1, gpu_memory_utilization: 0.85,
    max_model_len: 12800, max_num_batched_tokens: 8192, max_num_seqs: 8, max_lora_rank: 8,
    mm_processor: { min_pixels: 65536, max_pixels: 802816 },
    adapters: [{ name: "fixture_eval", path: adapter }],
  });
  // 实例配置（工作区根）：内核记工作区日志、按任务号定位任务根都读它（真机上由部署面提供）
  writeJson(join(childHome, ".atf", "config.json"), { workspace_root: root });
  const envProfile = "fixture-real-profile";
  writeJson(join(childHome, ".atf", "env-profiles", `${envProfile}.json`), {
    schema_version: "EnvProfile/v1", connect: { mode: "local" },
    train: { eval_env: REAL_EVAL_ENV, visible_devices: "0", awq_base: REAL_AWQ_BASE },
  });
  return { adapter, serviceConfig, envProfile };
};

/**
 * 造没有数据准备槽位的旧式任务：布局声明在（工具能发现它），但数据在 data/train.jsonl、配置是平铺的一份，
 * 没有 data/variants/<类>/ 槽位。
 */
export const seedLegacyNoSlotRun = (runDir: string): string => {
  const runId = runDir.split("/").filter(Boolean).pop() ?? "run";
  writeJson(join(runDir, "run.json"), {
    created_at: "2026-12-03T00:00:00Z", dirs: [...RUN_DIRS], docs: [],
    experiment_id: "eval-single-path", layout_version: "RunLayout/v3", run_id: runId, workspace_id: "eval-single-path-ws",
  });
  const ws = join(runDir, "publish", "bl", ATTEMPT);
  const pageId = "bl_page001";
  write(`${join(runDir, "data", "train.jsonl")}`, `${JSON.stringify({
    instruction: "", input: "<image>demo", images: ["x.png"],
    output: JSON.stringify({ goods_name: [{ value: "COTTON", bbox_2d: [1, 2, 3, 4] }] }),
  })}\n`);
  writeJson(join(runDir, "config", "experiment-setup", "experiment-config.json"), {
    schema_version: "ExperimentConfig/v1",
    prompt: { template_id: "goods-groups", coordinate_policy: "qwen3_vl", output_shape: "flat" },
    document: { document_type: "type-bl", lane: "goods", source_version: "src@pin0" },
    base_model: { family: "qwen3_vl" },
    confirmed: { by: "user", at: "2026-12-03" },
  });
  mkdirSync(join(ws, "images"), { recursive: true });
  writeFileSync(join(ws, "images", "bl.png"), PNG);
  writeJson(join(ws, "eval", "test_images.json"), {
    schema_version: "EvaluationAssets/v1", page_count: 1,
    images: [{ page_id: pageId, image: "images/bl.png", image_sha256: "0".repeat(64), component_id: `c-${pageId}`, source_image: `src/${pageId}.png` }],
  });
  write(`${join(ws, "eval", "eval_labels.jsonl")}`, `${JSON.stringify({
    page_id: pageId, image: "images/bl.png",
    labels: { goods_name: [{ value: "COTTON", bbox_2d: [4, 6, 30, 12] }] },
  })}\n`);
  writeJson(join(ws, "split-manifest.json"), {
    schema_version: "SplitManifest/v1", ratios_declared: { train: 0.8, test: 0.2 }, ratios_actual: { train: 1, test: 1 },
    assignments: [
      { sample_id: pageId, component_id: `c-${pageId}`, partition: "test" },
      { sample_id: "bl_train", component_id: "c-bl-train", partition: "train" },
    ],
  });
  return runDir;
};

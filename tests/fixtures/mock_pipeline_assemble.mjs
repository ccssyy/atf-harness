#!/usr/bin/env node
/**
 * walkthrough_pipeline 训练准备段（装配）的替身（测试基建，非内核代码）：
 *  - 记录收到的参数——与 mock_pipeline_params.mjs 同「stdout JSON 摘要＋argv 回显」，恒 exit 0；
 *  - 带 --assemble 时按内核装配的落点形态产出三件（任务目录取 --round-dir；落点按候选链找槽位根）：
 *      data/variants/train.jsonl                    合并数据（槽位按类型名字典序逐类原序拼接）
 *      data/variants/merge_manifest.json            合并账（行级账 rows[].row_index↔doc_type）
 *      config/iteration-config/iteration-config.json 训练配置（--base-model 给的路径写进 base_model.path）
 *    启动件（launch/）不在这里产——它的指纹要与训练配置对拍，由用例按需自己写。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const argv = process.argv.slice(2);
const argOf = (flag) => {
  const at = argv.indexOf(flag);
  return at >= 0 ? argv[at + 1] : undefined;
};
const stage = argOf("--stage");
const runId = argOf("--run-id");
if (stage !== "training_prep") {
  console.error(`mock_pipeline_assemble 只替身 training_prep 段（得 ${String(stage)}）`);
  process.exit(2);
}
if (argv.includes("--assemble")) {
  const runDir = argOf("--round-dir");
  // 装配落点按候选链找（与 harness 读侧同口径）：v3 名 data/variants 在前、v2 存量名 prep/variants 在后
  const variantsRoot = [join(runDir, "data", "variants"), join(runDir, "prep", "variants")].find((dir) => existsSync(dir));
  if (variantsRoot === undefined) {
    console.error(`mock_pipeline_assemble: 任务目录下没有单据槽位根（${runDir}）`);
    process.exit(3);
  }
  const docs = readdirSync(variantsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const lines = [];
  const rows = [];
  for (const doc of docs) {
    for (const line of readFileSync(join(variantsRoot, doc, "train.jsonl"), "utf8").split("\n")) {
      if (line.trim() === "") continue;
      rows.push({ row_index: lines.length, doc_type: doc });
      lines.push(line);
    }
  }
  const text = lines.length > 0 ? `${lines.join("\n")}\n` : "";
  writeFileSync(join(variantsRoot, "train.jsonl"), text);
  writeFileSync(join(variantsRoot, "merge_manifest.json"), `${JSON.stringify({
    schema_version: "JointDatasetMergeManifest/v1",
    merged: { path: "train.jsonl", row_count: lines.length, sha256: createHash("sha256").update(text).digest("hex") },
    rows,
  }, null, 1)}\n`);
  const configDir = join(runDir, "config", "iteration-config");
  mkdirSync(configDir, { recursive: true });
  writeFileSync(join(configDir, "iteration-config.json"), `${JSON.stringify({
    schema_version: "IterationConfig/v1",
    ...(argOf("--base-model") !== undefined ? { base_model: { path: argOf("--base-model") } } : {}),
    output: { run_name: runId },
    training: { learning_rate: "1e-4", num_train_epochs: 3, per_device_train_batch_size: 2, nproc_per_node: 1 },
  }, null, 1)}\n`);
}
process.stdout.write(`${JSON.stringify({
  schema_version: "WalkthroughPipelineReport/v1",
  mode: "stage",
  stage,
  run_id: runId,
  exit_code: 0,
  ok: true,
  note: "mock 训练准备段（装配落点替身＋argv 回显面）",
  argv,
})}\n`);

#!/usr/bin/env node
/**
 * walkthrough_pipeline 段触发 mock 对端（M1 测试/验收基建，非内核代码）：
 * `node mock_pipeline.mjs --stage <段名>` → stdout 输出该段结构化摘要 JSON（成功路径）。
 * 未知段 → 非零退出＋stderr（fail-closed 反例面）。
 * 例外：training_run 段回「训练待启动」现场（退出码 2＋带断点码的摘要条目）——入口并一后
 * 按段推进据此调启动执行体、走到训练启动确认卡；通道冒烟靠它把训练轮走到卡。
 * 退出码只设 exitCode 不调 process.exit——管道上 stdout 是异步写的，立刻 exit 会丢摘要。
 */
const argv = process.argv.slice(2);
const stageIndex = argv.indexOf("--stage");
const stage = stageIndex >= 0 ? argv[stageIndex + 1] : undefined;
const runIdIndex = argv.indexOf("--run-id");
const runId = runIdIndex >= 0 ? argv[runIdIndex + 1] : undefined;
const KNOWN = ["register", "split", "label_qc", "candidate", "publish", "training_prep", "training_run"];
if (typeof stage !== "string" || !KNOWN.includes(stage)) {
  console.error(`unknown or missing --stage: ${String(stage)}`);
  process.exit(2);
}
if (stage === "training_run") {
  process.stdout.write(
    `${JSON.stringify({
      run_id: runId,
      stage,
      ok: false,
      results: [{ reason_codes: ["walkthrough_training_pending"], raw_response: { training_completion: null } }],
    })}\n`,
  );
  process.exitCode = 2;
} else {
  process.stdout.write(
    `${JSON.stringify({
      stage,
      started: true,
      ok: true,
      note: "mock 单段触发（M1 验收；真内核经 ATF_DSH_PIPELINE_COMMAND 注入）",
      segment_card: { stage, state: "done", interactive_point: null },
    })}\n`,
  );
}

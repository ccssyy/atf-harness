/**
 * P-修13（任务书 20261204-pipeline-entry-merge）——段灯对后四段不再自判（判据先行）。
 *
 * 现状（未改码）：server.ts 的 scanRunDir 对后四段各有启发锚——training_run 读
 * training/completion.json、checkpoint_eval 读评估四件套、badcase_analysis 读
 * analysis/<doc>/report+viewer、iteration_proposal 只看 analysis/iteration-recommendations.md
 * 在场。P-修13 落地后，后四段的灯只认「按段推进」写的事实轨与段摘要
 * （runtime/webui/segments.json 事实 ∥ stage-<段>.summary.json（run_id/stage 对上且
 * exit_code=0）），启发锚从段灯判据里去掉。所以：
 *   - 「有产物没记录 → 不亮」四条现状红（启发锚把它们点亮）；
 *   - 「有段摘要 → 亮」三条与「前十三段行为不变」一条现状绿（回归锚）。
 *
 * 取证面：走公共入口 scanRunDirAt（server.ts 导出的 run 扫描单源，界面快照与状态面
 * 同源），不断言内部函数；夹具只造产物文件与事实件。写法照 tests/dshUi/atfUi.test.ts
 * 的 D50 describe。
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appendSegmentFact } from "@atf/dsh-atf-core";
import { scanRunDirAt } from "../../packages/extensions/atf-ui/src/server.js";

const tempRoots: string[] = [];
const tempRun = (): { root: string; runDir: string } => {
  const root = mkdtempSync(join(tmpdir(), "seg-lights-entry-merge-"));
  tempRoots.push(root);
  const runDir = join(root, "r1");
  mkdirSync(runDir, { recursive: true });
  return { root, runDir };
};
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const writeCompletion = (runDir: string): void => {
  mkdirSync(join(runDir, "training"), { recursive: true });
  writeFileSync(join(runDir, "training", "completion.json"), JSON.stringify({
    status: "ok", exit_code: 0, checkpoint: "checkpoint-6",
    started: "2026-12-04T01:08:57.000Z", finished: "2026-12-04T01:24:00.000Z",
  }), "utf8");
};

/** 段摘要（内核直跑 CLI 的完成事实落点；采纳判据＝run_id/stage 对上且 exit_code=0）。 */
const writeStageSummary = (runDir: string, stage: string): void => {
  writeFileSync(join(runDir, `stage-${stage}.summary.json`), JSON.stringify({ run_id: "r1", stage, exit_code: 0 }), "utf8");
};

const seedEvalFourSet = (runDir: string): void => {
  const outputs = join(runDir, "eval", "1-20261204", "outputs");
  mkdirSync(outputs, { recursive: true });
  for (const name of ["raw_predictions.jsonl", "metrics_summary.json", "badcases.jsonl", "indexes.csv"]) {
    writeFileSync(join(outputs, name), "{}\n", "utf8");
  }
};

const seedBadcaseProducts = (runDir: string): void => {
  const report = join(runDir, "analysis", "awb", "report");
  const viewer = join(runDir, "analysis", "awb", "viewer");
  mkdirSync(report, { recursive: true });
  mkdirSync(viewer, { recursive: true });
  writeFileSync(join(report, "report.md"), "# 联合分析报告\n", "utf8");
  writeFileSync(join(viewer, "viewer.html"), "<html></html>\n", "utf8");
};

/** 编排 5-β 写的占位骨架（三条写死方向）——不是模型给的建议，不该点亮第 17 段。 */
const seedProposalSkeleton = (runDir: string): void => {
  const analysis = join(runDir, "analysis");
  mkdirSync(analysis, { recursive: true });
  writeFileSync(join(analysis, "iteration-recommendations.md"), [
    "# 迭代建议（编排占位骨架）",
    "方向一：扩充训练数据规模。",
    "方向二：调整训练超参。",
    "方向三：扩大多模态覆盖。",
    "",
  ].join("\n"), "utf8");
};

describe("P-修13 段灯对后四段不再自判（只认事实轨与段摘要）", () => {
  it("P-修13① 训练完成（completion ok）在场但没有第 14 段记录 → training_run 灯不亮（现状启发锚点亮——红）", () => {
    const { runDir } = tempRun();
    writeCompletion(runDir);
    const run = scanRunDirAt(runDir, "r1");
    expect(run.segments.training_run, "训练完成件在场、按段推进还没跑第 14 段——灯不该亮").toBe(false);
  });

  it("P-修13② stage-training_run.summary.json（exit 0）在场 → training_run 灯亮（回归锚，现状绿）", () => {
    const { runDir } = tempRun();
    writeStageSummary(runDir, "training_run");
    const run = scanRunDirAt(runDir, "r1");
    expect(run.segments.training_run).toBe(true);
  });

  it("P-修13③ 第 15 段有产物（四件套）没记录 → checkpoint_eval 灯不亮（现状启发锚点亮——红）", () => {
    const { runDir } = tempRun();
    seedEvalFourSet(runDir);
    const run = scanRunDirAt(runDir, "r1");
    expect(run.segments.checkpoint_eval, "评估产物在场、按段推进还没跑第 15 段——灯不该亮").toBe(false);
  });

  it("P-修13④ 第 15 段有记录（stage 摘要 exit 0）→ checkpoint_eval 灯亮（回归锚，现状绿）", () => {
    const { runDir } = tempRun();
    writeStageSummary(runDir, "checkpoint_eval");
    const run = scanRunDirAt(runDir, "r1");
    expect(run.segments.checkpoint_eval).toBe(true);
  });

  it("P-修13⑤ 第 16 段有产物（report+viewer）没记录 → badcase_analysis 灯不亮（现状启发锚点亮——红）", () => {
    const { runDir } = tempRun();
    seedBadcaseProducts(runDir);
    const run = scanRunDirAt(runDir, "r1");
    expect(run.segments.badcase_analysis, "分析产物在场、按段推进还没跑第 16 段——灯不该亮").toBe(false);
  });

  it("P-修13⑥ 第 16 段有记录（stage 摘要 exit 0）→ badcase_analysis 灯亮（回归锚，现状绿）", () => {
    const { runDir } = tempRun();
    writeStageSummary(runDir, "badcase_analysis");
    const run = scanRunDirAt(runDir, "r1");
    expect(run.segments.badcase_analysis).toBe(true);
  });

  it("P-基18／P-修13⑦ 第 17 段只有编排写的占位骨架、没有记录 → iteration_proposal 灯不亮（现状骨架在场就亮——红）", () => {
    const { runDir } = tempRun();
    seedProposalSkeleton(runDir);
    const run = scanRunDirAt(runDir, "r1");
    expect(run.segments.iteration_proposal, "占位骨架不该点亮第 17 段").toBe(false);
  });

  it("回归锚：前十三段段灯行为不变——事实轨登记 register → 灯亮（现状绿）", () => {
    const { runDir } = tempRun();
    appendSegmentFact(runDir, "register", "atf_admit_data");
    const run = scanRunDirAt(runDir, "r1");
    expect(run.segments.register).toBe(true);
  });
});

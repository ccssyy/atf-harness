// @Time   : 2026/11/15
// @Author : SamChen
// @File   : configConfirmAutoRetrigger.test.ts
// 编排硬化三期批 1a 组件锚(verdict 偏差清偿):确认落账自动重触发 training_prep 的行为合同。
// 锚面:未装配 skipped(两条改法,真调)+映射函数 trainingPrepAutoOf 三态(成功/失败带因/纯测)
// +真调两条(2026-11-29):不带基模型也照常装配;任务目录里有倍率账时把倍率与种子原样带回。
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { autoRetriggerTrainingPrep, trainingPrepAutoOf } from "../../packages/extensions/atf-tools/src/confirmFace.js";
import { OVERSAMPLE_NOTE_FILENAME } from "../../packages/extensions/atf-tools/src/pipelineFace.js";
import { withAssemblableRun } from "../fixtures/trainingLaunchStub.js";

const ctx = { get: (_service: string) => undefined };
const exec = { callId: "auto-retrigger" };
const MOCK_ASSEMBLE = join(import.meta.dirname, "..", "fixtures", "mock_pipeline_assemble.mjs");
const pipeline = { command: `node ${MOCK_ASSEMBLE}`, timeoutMs: 30_000 };

const tempRoots: string[] = [];
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});
/** 一个已装配过的任务目录(RunLayout/v3):工作区根 ws 下 runs/<run_id>,每类一个已登记的单据槽位。 */
const seedTarget = (runId: string, rows: Record<string, number>): { ws: string; runDir: string } => {
  const ws = mkdtempSync(join(tmpdir(), "auto-retrigger-"));
  tempRoots.push(ws);
  withAssemblableRun(ws, runId, rows, "v3");
  return { ws, runDir: join(ws, "runs", runId) };
};
/** 读任务目录里的倍率账(没有＝null)。 */
const oversampleNoteOf = (runDir: string): Record<string, unknown> | null => {
  const path = join(runDir, "data", "variants", OVERSAMPLE_NOTE_FILENAME);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown> : null;
};
const mergedRowsOf = (runDir: string): string[] =>
  readFileSync(join(runDir, "data", "variants", "train.jsonl"), "utf8").trim().split("\n").map((line) => (JSON.parse(line) as { row: string }).row);

describe("批1-1a 确认落账自动重触发 training_prep(组件锚)", () => {
  it("pipeline 未装配:skipped 且两条改法(报错即修复指令)", async () => {
    const result = await autoRetriggerTrainingPrep(
      { runsRoot: "/tmp", ctx }, undefined as never, {} as never, "run-x", undefined, "/tmp/run-x",
    );
    expect("skipped" in result && result.skipped).toBeTruthy();
    const note = (result as { skipped: string }).skipped;
    expect(note).toContain("改法一");
    expect(note).toContain("改法二");
    expect(note).toContain("快照已落盘");
  });

  it("映射:段成功 ok=true 确认值进启动件", () => {
    const r = trainingPrepAutoOf({ ok: true });
    expect(r.ok).toBe(true);
    expect(r.note).toContain("iteration-config");
  });

  it("映射:段失败 ok=false 不遮蔽确认+显式重调指引+失败原因透传", () => {
    const r = trainingPrepAutoOf({ ok: false, note: "upstream_missing:label_qc" });
    expect(r.ok).toBe(false);
    expect(r.note).toContain("快照已落盘");
    expect(r.note).toContain("atf_pipeline_stage");
    expect(r.note).toContain("upstream_missing");
  });

  it("映射:无 note 的失败体以 JSON 快照呈现原因(不静默)", () => {
    const r = trainingPrepAutoOf({ ok: false, error: "stage_blocked" });
    expect(r.ok).toBe(false);
    expect(r.note).toContain("stage_blocked");
  });

  it("真调·自动重触发不带基模型也照常装配:本次装配豁免 base_model_path 必填(此前恒被 base_model_path_missing 拒)", async () => {
    const { ws, runDir } = seedTarget("auto-no-base", { pl: 2 });
    const result = await autoRetriggerTrainingPrep({ runsRoot: ws, ctx, pipeline }, ctx, exec, "auto-no-base", ws, runDir);
    expect(result, JSON.stringify(result)).toEqual({ ok: true, note: expect.stringContaining("已自动重触发") });
    // 段命令真被调到并完成了装配:合并数据与训练配置落盘
    expect(mergedRowsOf(runDir)).toEqual(["pl-0", "pl-1"]);
    expect(existsSync(join(runDir, "config", "iteration-config", "iteration-config.json"))).toBe(true);
  });

  it("真调·任务目录里已有倍率账:自动重触发带上账里的倍率与种子,重跑装配后倍率与种子不变;没有倍率账就不带", async () => {
    const withNote = seedTarget("auto-with-ratios", { pl: 3, swb: 2 });
    mkdirSync(join(withNote.runDir, "data", "variants"), { recursive: true });
    writeFileSync(join(withNote.runDir, "data", "variants", OVERSAMPLE_NOTE_FILENAME), JSON.stringify({
      schema_version: "JointOversampleNote/v1", seed: 42, ratios: { pl: 1, swb: 2 },
      classes: [{ doc_type: "pl", source_rows: 3, ratio: 1, final_rows: 3 }, { doc_type: "swb", source_rows: 2, ratio: 2, final_rows: 4 }],
      merged: { row_count: 7, sha256: "0".repeat(64), builder_sha256: "0".repeat(64), passthrough: false },
    }));
    const withRatios = await autoRetriggerTrainingPrep({ runsRoot: withNote.ws, ctx, pipeline }, ctx, exec, "auto-with-ratios", withNote.ws, withNote.runDir);
    expect(withRatios, JSON.stringify(withRatios)).toMatchObject({ ok: true });
    // 重跑后的合并数据仍带倍率(swb 两行各重复两次),倍率账里的倍率与种子原样保留——没被自动重跑重置
    expect(mergedRowsOf(withNote.runDir)).toEqual(["pl-0", "pl-1", "pl-2", "swb-0", "swb-0", "swb-1", "swb-1"]);
    expect(oversampleNoteOf(withNote.runDir)).toMatchObject({ seed: 42, ratios: { pl: 1, swb: 2 }, merged: { row_count: 7, passthrough: false } });

    // 对照:没有倍率账就不带——重跑后是全 1 的账
    const bare = seedTarget("auto-bare", { pl: 3, swb: 2 });
    const bareResult = await autoRetriggerTrainingPrep({ runsRoot: bare.ws, ctx, pipeline }, ctx, exec, "auto-bare", bare.ws, bare.runDir);
    expect(bareResult).toMatchObject({ ok: true });
    expect(mergedRowsOf(bare.runDir)).toHaveLength(5);
    expect(oversampleNoteOf(bare.runDir)).toMatchObject({ seed: 0, ratios: { pl: 1, swb: 1 }, merged: { row_count: 5, passthrough: true } });
  });
});

/** 批0测试锚:e2e 轮 harness 侧热修正式化(D198/D199)——无机检不立规补锚。
 *
 * 三组锚:
 * 1. D199 兜底:canonicalRunDirOf 同名多根命中时优先「带数据槽位」的活 run
 *    (data/variants/<doc>/train.jsonl);空壳(仅 run.json)不抢先——真机曾发生
 *    default-workspace 空壳挡住工作区真 run 致 multiDoc 判 false。
 * 2.（已退役，2026-12-03 评估与坏例分析并成一套）D198①:eval_assets_dir 的「多类豁免、单类必填」——
 *    该参数连同字段配置、分区清单一起退役，评估输入一律由内核按槽位派生；传了即拒由
 *    tests/dshTools/evalSinglePath.test.ts 的 E-基3 覆盖。
 * 3.（已退役，同上）D198②:field-config 空串不传给内核 prelaunch 的源码锚——确认报告不再收字段配置。
 */
import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalRunDirOf } from "@atf/dsh-atf-core";

const tempRoot = (): string => mkdtempSync(join(tmpdir(), "b0-evalhard-"));

const writeRunJson = (runDir: string): void => {
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, "run.json"), JSON.stringify({ run_id: "run-x", schema_version: "RunRecord/v1" }));
};

const writeSlot = (runDir: string, doc: string): void => {
  const slot = join(runDir, "data", "variants", doc);
  mkdirSync(slot, { recursive: true });
  writeFileSync(join(slot, "train.jsonl"), "{}\n");
};

describe("批0 D199——canonicalRunDirOf 活 run 优先(同名多根)", () => {
  it("空壳在前、活 run 在后 → 返回活 run(带 train.jsonl 槽位)", () => {
    const root = tempRoot();
    try {
      const shellDir = join(root, "wsA", "experiments", "adhoc", "run-x");
      const liveDir = join(root, "wsB", "experiments", "exp", "run-x");
      writeRunJson(shellDir);
      writeRunJson(liveDir);
      writeSlot(liveDir, "bl");
      const hit = canonicalRunDirOf([join(root, "wsA"), join(root, "wsB")], "run-x");
      expect(hit).toBe(liveDir);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("只有空壳 → 回落返回壳(不 null,保持旧行为可用)", () => {
    const root = tempRoot();
    try {
      const shellDir = join(root, "wsA", "experiments", "adhoc", "run-x");
      writeRunJson(shellDir);
      expect(canonicalRunDirOf([join(root, "wsA")], "run-x")).toBe(shellDir);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("全缺 → null(不变)", () => {
    const root = tempRoot();
    try {
      expect(canonicalRunDirOf([root], "run-none")).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});


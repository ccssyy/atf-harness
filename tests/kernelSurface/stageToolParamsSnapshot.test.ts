// C3 迁移对账（定义单源片 2）：atf_pipeline_stage 合成参数表 ↔ 改造前基线快照
// 逐键 deep-equal ＋ JSON.stringify 逐字节相等（字节锁把键序/枚举序漂移的发现点
// 前移到合并前——deep-equal 不锁对象键序，字节锁兜 C16 之前的全部时点）。
// 快照＝tests/fixtures/stage-tool-params-snapshot.json（改造前 defineTool 编译产物
// 即模型面 schema；重新采集探针在 .evidence-stage-params/probe-dump-tools.ts，
// 一次性工具不入测试套）。
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPipelineTool } from "../../packages/extensions/atf-tools/src/pipelineFace.js";

interface DshToolLike {
  name: string;
  parameters: unknown;
}

const ctx = {
  get: (service: string) =>
    service === "approval" ? { request: async () => "allowed-once" } : undefined,
};

const toolOf = (): DshToolLike =>
  buildPipelineTool(ctx, "node tests/fixtures/mock_pipeline_params.mjs", 30_000) as unknown as DshToolLike;

const snapshotOf = (): Record<string, unknown> =>
  JSON.parse(
    readFileSync(resolve(process.cwd(), "tests/fixtures/stage-tool-params-snapshot.json"), "utf-8"),
  ) as Record<string, unknown>;

describe("C3 atf_pipeline_stage 参数表合成↔改造前快照对账", () => {
  it("编译后参数表与快照逐键 deep-equal（类型/必填/枚举/描述）", () => {
    const actual = toolOf().parameters;
    expect(actual).toEqual(snapshotOf());
  });

  it("字节锁：JSON.stringify 逐字节相等（键序/枚举序不变量）", () => {
    const actual = toolOf().parameters;
    expect(JSON.stringify(actual)).toBe(JSON.stringify(snapshotOf()));
  });

  it("52 键闭集在场（快照键集＝合成键集，无增无漏）", () => {
    const actual = toolOf().parameters as { properties: Record<string, unknown> };
    const snapshot = snapshotOf() as { properties: Record<string, unknown> };
    expect(Object.keys(actual.properties)).toEqual(Object.keys(snapshot.properties));
    expect(Object.keys(actual.properties)).toHaveLength(52);
  });
});

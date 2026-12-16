// A6 装接对账锚:codegen 生成物(STAGE_CLI_PARAMS)↔pipelineFace 合成参数表
// (定义单源片 2·C2 起手写面=「生成结构∪手写 description」合成,本锚改对合成产物
// 的运行时 properties——C4-② 换装,旧「正则抽 args 类型声明行」形态退役)。
// 结构对账——透传键⊆生成物 CLI dest 集;harness 本地键白名单与生成物
// STAGE_TOOL_LOCAL_KEYS 闭集合一(登记收敛一处,生成器源=唯一登记点)。
// A5 --unit-bindings 已入 pipelineFace 参数区(生成物对账的真实消费面);A2 lane 退役反向锚。
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPipelineTool } from "../../packages/extensions/atf-tools/src/pipelineFace.js";
import { STAGE_CLI_PARAMS, STAGE_TOOL_LOCAL_KEYS } from "../../src/core/generated/stageParams.js";

interface StageCliParam {
  option: string;
  dest: string;
  required: boolean;
}

interface DshToolLike {
  parameters: { properties?: Record<string, unknown> };
}

const ctx = {
  get: (service: string) =>
    service === "approval" ? { request: async () => "allowed-once" } : undefined,
};

const generated = (): readonly StageCliParam[] => STAGE_CLI_PARAMS.params;

const faceParamKeys = (): string[] => {
  const tool = buildPipelineTool(ctx, "node tests/fixtures/mock_pipeline_params.mjs", 30_000) as unknown as DshToolLike;
  return Object.keys(tool.parameters.properties ?? {});
};

describe("A6 codegen 生成物↔合成参数表装接对账", () => {
  it("合成表透传键 ⊆ 生成物 CLI dest 集（内核 argv 面已声明）；本地键与生成物闭集合一", () => {
    const genDests = new Set(generated().map((p) => p.dest));
    const faceSet = new Set(faceParamKeys());
    for (const key of faceSet) {
      if (STAGE_TOOL_LOCAL_KEYS.includes(key)) continue;
      expect(
        genDests.has(key),
        `透传键 ${key} 不在生成物——内核 argv 未声明该旗标,真传必报 unrecognized（1109 跨仓断裂同族）`,
      ).toBe(true);
    }
    // 合一断言（C4-②）:合成表里非 CLI 透传键恰=生成物本地键闭集——
    // 旧测试文件里的手写 HARNESS_LOCAL_KEYS 副本退役,登记只剩生成器一处。
    const faceNonCli = [...faceSet].filter((key) => !genDests.has(key)).sort();
    expect(faceNonCli).toEqual([...STAGE_TOOL_LOCAL_KEYS].sort());
  });

  it("A5 unit_bindings 装接锚：生成物与合成表均在案", () => {
    expect(generated().some((p) => p.dest === "unit_bindings"), "生成物含 --unit-bindings").toBe(true);
    expect(faceParamKeys()).toContain("unit_bindings");
    const face = readFileSync(
      resolve(process.cwd(), "packages/extensions/atf-tools/src/pipelineFace.ts"),
      "utf-8",
    );
    expect(face).toContain('--unit-bindings"');
  });

  it("A2 lane 退役锚：生成物与合成表均无 lane_suffix", () => {
    expect(generated().some((p) => p.dest === "lane_suffix")).toBe(false);
    expect(faceParamKeys()).not.toContain("lane_suffix");
  });
});

// R2.5(D237 防回潮锚):atf_pipeline_stage 工具面的段级参数三件套在场。
// 事故:内核加 --visual-check(1de9f10d)而 Face 工具面未跟,真机 agent 被迫
// 源码考古 2.2M token(黑盒验收 #20/21)。
// C2/C4-④(定义单源片 2)换装:参数键面不再手抄字面量——①改对合成参数表运行时
// properties;内核参数面在场断言改对 codegen 生成物(STAGE_CLI_PARAMS 单源,
// 旧 fixture 手摘快照随 C5 退役);透传/两段式指路两锚仍对 execute 源码字面量。
// (端到端由真机复验承载:label_qc 带 visual_check 直通。)
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPipelineTool } from "../../packages/extensions/atf-tools/src/pipelineFace.js";
import { STAGE_CLI_PARAMS } from "../../src/core/generated/stageParams.js";

const SOURCE = readFileSync(
  resolve(process.cwd(), "packages/extensions/atf-tools/src/pipelineFace.ts"),
  "utf-8",
);

interface DshToolLike {
  parameters: { properties?: Record<string, unknown> };
}

const ctx = {
  get: (service: string) =>
    service === "approval" ? { request: async () => "allowed-once" } : undefined,
};

const faceParamKeys = (): string[] => {
  const tool = buildPipelineTool(ctx, "node tests/fixtures/mock_pipeline_params.mjs", 30_000) as unknown as DshToolLike;
  return Object.keys(tool.parameters.properties ?? {});
};

describe("R2.5 段级参数 Face 面在场(D237 防回潮)", () => {
  it("visual_check 参数键在工具 parameters（合成表运行时面）", () => {
    expect(faceParamKeys()).toContain("visual_check");
  });

  it("visual_check 透传内核 --visual-check(写盘转发形态)", () => {
    expect(SOURCE).toContain('argv.push("--visual-check", checkPath)');
    expect(SOURCE).toContain('args.stage === "label_qc" && args.visual_check !== undefined');
  });

  it("工具描述含两段式指路(裸跑导清单→核查件→带参重跑)", () => {
    expect(SOURCE).toContain("双通道完整体检");
    expect(SOURCE).toContain("LabelQcVisualCheck/v1");
  });

  it("内核参数面的段级参数未被裁撤(生成物单源对账)", () => {
    for (const opt of ["--visual-check", "--visual-readings", "--visual-sample-plan"]) {
      expect(
        STAGE_CLI_PARAMS.params.map((p) => p.option),
        `生成物缺 ${opt}——内核参数面已变,先重跑 codegen 并随批提交`,
      ).toContain(opt);
    }
  });
});

/**
 * B-基3／B-基4（任务书 20261201-bridge-tool-schema-parity）：桥接类工具两份参数表对账的守卫。
 * 判据与方向见 ./bridgeToolSchemaParity.ts。
 *
 * 两段绿断言：①内核 tools/list 的 inputSchema 对 harness 定义文件；②装配产物（buildMcpTools
 * 之后工具对象对外的 parameters——模型实际拿到的那份）对 harness 定义文件——第二段覆盖
 * 「装配时把发给模型的表换掉」那一步胶水。反方向的差异（不红）钉成固定的几行，多出来
 * 的要处置。
 * 内核仓根用 resolveKernelDir（环境变量链 > 兄弟目录）；找不到内核副本时整组跳过并在
 * 用例名里写明。用例名同时带上解析到的内核仓根：在工作区里跑时一眼看得出读的是不是
 * 这次要测的那份内核（.worktrees/AgenticTrainingFlow 软链会落到内核主检出）。
 *
 * 这是开发层的组件测试：证明比对逻辑拦得住、当下两份表对得上；不替代试跑通道的
 * 真模型验证。
 */
import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rpcMethodFor, TOOL_DEFINITIONS } from "@atf/dsh-atf-core";
import { type McpToolDescriptor } from "../../src/mcp/connection.js";
import { resolveKernelDir } from "../../src/core/workspace/instancePin.js";
import { BridgeManager, buildMcpTools, MCP_FACTORY_NAMES } from "../../packages/extensions/atf-tools/src/mcpToolFace.js";
import { bridgeToolSchemaViolations } from "./bridgeToolSchemaParity.js";

const toolNames = [...MCP_FACTORY_NAMES];
const harnessParameters: Record<string, unknown> = Object.fromEntries(TOOL_DEFINITIONS.map((definition) => [definition.name, definition.parameters]));
type SchemaMap = Record<string, Record<string, unknown>>;
const RESOLVE_TOOL = "atf_label_qc_resolve";
const RESOLVE_METHOD = "atf_label_qc.resolve";
const clone = <T extends Record<string, unknown>>(value: T): T => structuredClone(value) as T;
const cloneHarness = (): SchemaMap => clone(harnessParameters) as SchemaMap;

const kernelDir = resolveKernelDir(process.env, process.cwd());
const kernelPresent = kernelDir !== "" && existsSync(join(kernelDir, "src", "agentic_training_flow"));
const describeIfKernel = kernelPresent ? describe : describe.skip;
const where = kernelPresent ? `【内核仓 ${kernelDir}】` : "【跳过：找不到内核仓】";

let listed: McpToolDescriptor[] = [];
let assembled: SchemaMap = {};
let collected = false;
const tempRoots: string[] = [];
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const kernelSchemasOf = (): SchemaMap => Object.fromEntries(listed.map((tool) => [tool.name, tool.inputSchema ?? {}]));

/** 输出方向（P-基8）的比对：内核 outputSchema 声明的每个键，harness canonical_output 都得
 *  声明——harness 的输出校验是白名单（canonical.ts：对象没写 strict:false 时出现未声明键
 *  即拒）。单方向：harness 多声明的键不红（回执里可能缺席的键写成非必填）；strict:false 的
 *  节点整段放行（深形态校验归内核）。纯内存零 IO；数组只跟 items 递归（元素结构不是键）。 */
const asSchemaRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const outputSchemaGaps = (harnessOutput: unknown, kernelOutput: unknown, path: string, gaps: string[]): void => {
  const harnessNode = asSchemaRecord(harnessOutput);
  const kernelNode = asSchemaRecord(kernelOutput);
  if (harnessNode === null || kernelNode === null) return;
  if (harnessNode["strict"] === false) return;
  const harnessProps = asSchemaRecord(harnessNode["properties"]) ?? {};
  const kernelProps = asSchemaRecord(kernelNode["properties"]) ?? {};
  for (const key of Object.keys(kernelProps)) {
    if (!(key in harnessProps)) {
      gaps.push(`${path}：内核 outputSchema 有 "${key}"，harness canonical_output 未声明（白名单会拒）`);
      continue;
    }
    outputSchemaGaps(harnessProps[key], kernelProps[key], `${path}.${key}`, gaps);
  }
  const harnessItems = harnessNode["items"];
  const kernelItems = kernelNode["items"];
  if (harnessItems !== undefined && kernelItems !== undefined) outputSchemaGaps(harnessItems, kernelItems, `${path}[]`, gaps);
};

/** 起真内核 MCP：拉 tools/list，再经 buildMcpTools 装配一遍（两段绿断言共用）。 */
const collect = async (): Promise<void> => {
  if (collected) return;
  const root = mkdtempSync(join(tmpdir(), "bridge-schema-parity-"));
  tempRoots.push(root);
  const manager = new BridgeManager(["python3", "-m", "agentic_training_flow.mcp"], kernelDir, {
    PYTHONPATH: join(kernelDir, "src"),
    PYTHONDONTWRITEBYTECODE: "1",
  });
  listed = await manager.mcpTools();
  const tools = (await buildMcpTools({ get: () => undefined } as never, manager, {
    runsRoot: join(root, "runs"),
    kernelDir,
    execHome: join(root, "exec-home"),
  })) as Array<{ name: string; parameters?: unknown }>;
  assembled = Object.fromEntries(tools.filter((tool) => toolNames.includes(tool.name)).map((tool) => [rpcMethodFor(tool.name), (tool.parameters ?? {}) as Record<string, unknown>]));
  await manager.close();
  collected = true;
};

describeIfKernel(`B-基3／B-基4 桥接类工具两份参数表对账 ${where}`, () => {
  it("B-基3 直接比：九个工具逐节点，模型照内核表填的任何输入 harness 不得拒", async () => {
    await collect();
    expect(toolNames).toHaveLength(9);
    const report = bridgeToolSchemaViolations(harnessParameters, kernelSchemasOf(), toolNames);
    expect(report.violations, `\n${report.violations.join("\n")}`).toEqual([]);
  });

  it("B-基3／B-拓1 反方向的差异只有版式聚类六个参数的单值枚举（登记不动，多出来的要处置）", async () => {
    await collect();
    const report = bridgeToolSchemaViolations(harnessParameters, kernelSchemasOf(), toolNames);
    const prefix = "atf_style_cluster_execute.cluster_params.";
    expect(report.notes).toEqual([
      `${prefix}algorithm_version：内核表枚举 "bbox_layout_v1"，harness 未限制`,
      `${prefix}granularity：内核表枚举 "page"，harness 未限制`,
      `${prefix}metric：内核表枚举 "cosine"，harness 未限制`,
      `${prefix}linkage：内核表枚举 "average"，harness 未限制`,
      `${prefix}threshold：内核表枚举 "auto_candidates"，harness 未限制`,
      `${prefix}min_cluster_size：内核表枚举 "1"，harness 未限制`,
    ]);
  });

  it("B-基3／B-修3 经装配后再比：工具对象对外的 parameters（模型实际拿到的那份）同样对得上", async () => {
    await collect();
    expect(Object.keys(assembled).sort()).toEqual(toolNames.map(rpcMethodFor).sort());
    const report = bridgeToolSchemaViolations(harnessParameters, assembled, toolNames);
    expect(report.violations, `\n${report.violations.join("\n")}`).toEqual([]);
  });

  it("B-基4 阴性对照①：内核表把裁决工具的 run_id 改回可选 → 红并指名", async () => {
    await collect();
    const kernel = clone(kernelSchemasOf());
    const resolve = kernel[RESOLVE_METHOD]!;
    resolve["required"] = (resolve["required"] as string[]).filter((key) => key !== "run_id");
    const { violations } = bridgeToolSchemaViolations(harnessParameters, kernel, toolNames);
    expect(violations.some((line) => line.includes(`${RESOLVE_TOOL}：harness 必填 "run_id"`))).toBe(true);
  });

  it("B-基4 阴性对照②：harness 表给闸门工具多要一个内核表没有的键 → 红并写明 harness 必填", async () => {
    await collect();
    const harness = cloneHarness();
    const gate = harness["atf_gate"]!;
    gate["required"] = [...(gate["required"] as string[]), "extra_key"];
    (gate["properties"] as Record<string, unknown>)["extra_key"] = { type: "string" };
    const { violations } = bridgeToolSchemaViolations(harness, kernelSchemasOf(), toolNames);
    expect(violations.some((line) => line.includes('atf_gate：harness 必填 "extra_key"'))).toBe(true);
  });

  it("B-基4 阴性对照③：内核表给闸门工具新增一个 harness 表没有的键 → 红并写明内核多出", async () => {
    await collect();
    const kernel = clone(kernelSchemasOf());
    const gate = kernel["atf_gate"]!;
    (gate["properties"] as Record<string, unknown>)["extra_kernel_key"] = { type: "string" };
    const { violations } = bridgeToolSchemaViolations(harnessParameters, kernel, toolNames);
    expect(violations.some((line) => line.includes('atf_gate：内核表有 "extra_kernel_key"'))).toBe(true);
  });

  it("B-基4 阴性对照④：内核 tools/list 缺一个桥接方法 → 红（fail-closed，不静默跳过）", async () => {
    await collect();
    const kernel = clone(kernelSchemasOf());
    delete kernel[RESOLVE_METHOD];
    const { violations } = bridgeToolSchemaViolations(harnessParameters, kernel, toolNames);
    expect(violations.some((line) => line.includes(`${RESOLVE_TOOL}：内核 tools/list 没有对应方法 ${RESOLVE_METHOD}`))).toBe(true);
  });

  it("B-基4 阴性对照⑤：两个工具名映射到同一个内核方法 → 红", async () => {
    await collect();
    const { violations } = bridgeToolSchemaViolations(harnessParameters, kernelSchemasOf(), [...toolNames, RESOLVE_METHOD]);
    expect(violations.some((line) => line.includes(`映射到同一个内核方法 ${RESOLVE_METHOD}`))).toBe(true);
  });

  it("B-基4 阴性对照⑥：嵌套里内核标可多传而 harness 白名单拒 → 红并带节点路径", async () => {
    await collect();
    const kernel = clone(kernelSchemasOf());
    const items = (kernel[RESOLVE_METHOD]!["properties"] as Record<string, Record<string, unknown>>)["decisions"]!["items"] as Record<string, unknown>;
    items["additionalProperties"] = true;
    const { violations } = bridgeToolSchemaViolations(harnessParameters, kernel, toolNames);
    expect(violations.some((line) => line.includes("atf_label_qc_resolve.decisions[]：内核表可多传键"))).toBe(true);
  });

  it("B-基4 阴性对照⑦：嵌套里 harness 有枚举而内核没有 → 红并带节点路径", async () => {
    await collect();
    const kernel = clone(kernelSchemasOf());
    const items = (kernel[RESOLVE_METHOD]!["properties"] as Record<string, Record<string, unknown>>)["decisions"]!["items"] as Record<string, unknown>;
    const disposition = (items["properties"] as Record<string, Record<string, unknown>>)["disposition"]!;
    delete disposition["enum"];
    const { violations } = bridgeToolSchemaViolations(harnessParameters, kernel, toolNames);
    expect(violations.some((line) => line.includes("atf_label_qc_resolve.decisions[].disposition：harness 有枚举"))).toBe(true);
  });
  it("P-基8 输出方向：内核 outputSchema 声明的每个键 harness canonical_output 都声明了（harness 输出校验是白名单——回归锚）", async () => {
    await collect();
    const harnessOutputs: Record<string, unknown> = Object.fromEntries(TOOL_DEFINITIONS.map((definition) => [definition.name, definition.canonical_output]));
    const kernelOutputs: SchemaMap = Object.fromEntries(listed.map((tool) => [tool.name, (tool.outputSchema ?? {}) as Record<string, Record<string, unknown>>]));
    const gaps: string[] = [];
    for (const toolName of toolNames) {
      const harness = harnessOutputs[toolName];
      const kernel = kernelOutputs[rpcMethodFor(toolName)];
      if (harness === undefined || kernel === undefined) {
        gaps.push(`${toolName}：声明缺席（harness canonical_output${harness === undefined ? "缺" : "在"}／内核 outputSchema${kernel === undefined ? "缺" : "在"}）`);
        continue;
      }
      outputSchemaGaps(harness, kernel, toolName, gaps);
    }
    expect(gaps, `\n${gaps.join("\n")}`).toEqual([]);
  });

});

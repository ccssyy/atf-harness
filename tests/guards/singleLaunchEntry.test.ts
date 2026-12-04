/**
 * P-基19／P-基20／P-修9／P-拓3（任务书 20261204-pipeline-entry-merge）——单一启动入口守卫。
 *
 * 判据先行：本文件在未改动的代码上应红——三个专用工具（atf_run_training／atf_evaluate／
 * atf_analyze_badcases）的启动动作仍暴露给模型。实现（P-修9）落地后前四条转绿；阴性对照
 * 三条（加回 start／注册回坏例分析工具／给无启动面工具加指路词）任何时候都必须红，证明
 * 守卫拦得住。
 *
 * 取证面：不 import 产品内部函数、不断言内部符号——走装配面，用假上下文调 atf-tools 的
 * apply()，把 ctx.tools.register 收到的每一个工具原样收集（＝模型实际拿到的工具集合）。
 * 写法参照 bridgeToolSchemaParity.test.ts 的装配取证与 runLayout.test.ts 的 apply 调用
 * （env 注入保存/恢复同款）。内核目录用 tests/helpers/fakeKernelPin 的受控假树（apply 的
 * boot 预检只核目录形态，不消费内核行为，与部署面窗口态解耦）；describe 名带
 * ATF_KERNEL_SOURCE 解析出的内核仓路径——工作区里一眼看得出读的是哪份内核。
 *
 * env 注入（runLayout 同款）：boot 预检在 ATF_DSH_BRIDGE_COMMAND 缺席时会按 kernelDir
 * 派生真内核 MCP 命令（python3 -m agentic_training_flow.mcp）——假内核树派生出的对端起
 * 不来。显式注入 mock 桥命令串后，预检不再派生，装配走 mock 对端（与既有 atfTools 用例
 * 同一夹具；工具在 build 期不执行，mock 与真内核对装配面收集等价）。
 *
 * 第四条断言（可见面无指向启动动作的说法）的判据是封闭词表，四条规则：
 *   ①词面：「启动训练」「启动评估」「跑坏例分析」（P-修9 点名的例词）与
 *     「坏例分析（atf_analyze_badcases）」（状态查询 next_steps 指向坏例分析工具的既有形态）；
 *   ②动作面：「action=start」或「start=放行后启动」——把 start 当用法写进说明；
 *   ③枚举面：任一参数的 enum 里仍带 "start" 值；
 *   ④名字面：描述／参数说明里点名三个专用工具名。
 * 排除（保留语义的合理表述，不属于本判据）：
 *   - 指向 diagnose 动作与 action=status 状态查询的说法——诊断与查询保留（P-修11）；
 *     本判据只扫 description 与 parameters（模型可见面），execute 回执里的 diagnose 指路
 *     不在扫描范围，天然不冲突；
 *   - atf_pipeline_stage 豁免——它就是唯一入口（名字面与词面对它都无意义）；
 *   - 模型发布（atf_publish_model）仍是独立治理点，发布词面不在词表。
 * 现状（2026-12-04，未改码）预期命中：atf_run_training（①②③）、atf_evaluate（②③）、
 * atf_prelaunch_report（④——描述点名 atf_run_training 指路启动）。实现后应清零。
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { resolveKernelDir } from "../../src/core/workspace/instancePin.js";
import { buildFakeKernelTree } from "../helpers/fakeKernelPin.js";

const kernelDir = resolveKernelDir(process.env, process.cwd());
const where = `【内核仓 ${kernelDir !== "" && existsSync(kernelDir) ? kernelDir : "未解析（设 ATF_KERNEL_SOURCE）"}】`;

interface GuardTool {
  name?: unknown;
  description?: unknown;
  parameters?: unknown;
}

/** 唯一入口（豁免面）。 */
const SINGLE_ENTRY_TOOL = "atf_pipeline_stage";
/** P-基19 的目标枚举（条款原文逐字）。 */
const RUN_TRAINING_ACTIONS = ["status", "diagnose"];
const EVALUATE_ACTIONS = ["status"];

const asName = (tool: GuardTool): string => (typeof tool.name === "string" ? tool.name : "(无名工具)");

const actionEnumOf = (tool: GuardTool): unknown[] | null => {
  // vendor defineTool 把参数表归一成 JSON Schema 形态（properties 包一层）；直挂形态兜底。
  const params = tool.parameters as { action?: { enum?: unknown }; properties?: Record<string, { enum?: unknown }> } | undefined;
  const action = params?.properties?.action ?? params?.action;
  const enumValue = action?.enum;
  return Array.isArray(enumValue) ? enumValue : null;
};

/** 模型可见面文本＝描述＋参数表 JSON（不含 output 声明——那是回执面不是用法面）。 */
const visibleTextOf = (tool: GuardTool): string =>
  `${typeof tool.description === "string" ? tool.description : ""}\n${JSON.stringify(tool.parameters ?? null)}`;

const WORDING_RULES: ReadonlyArray<{ id: string; why: string; pattern: RegExp }> = [
  { id: "词面", why: "直指启动动作的说法（P-修9 例词＋坏例分析指针形态）", pattern: /启动训练|启动评估|跑坏例分析|坏例分析（atf_analyze_badcases）/ },
  { id: "动作面", why: "把 action=start 当用法写进说明", pattern: /action\s*[=:]\s*["'`]?start\b|start=放行后启动/ },
  { id: "枚举面", why: "参数枚举里仍带 start 值", pattern: /"enum":\[[^\]]*"start"/ },
  { id: "名字面", why: "描述／参数说明里点名启动类专用工具", pattern: /atf_run_training|atf_evaluate|atf_analyze_badcases/ },
];

/** 守卫本体：对装配面收集到的工具集合算违例清单（空＝绿）。阴性对照喂改动的集合。 */
const singleLaunchEntryViolations = (tools: readonly GuardTool[]): string[] => {
  const violations: string[] = [];
  const names = new Set(tools.map(asName));
  for (const required of ["atf_run_training", "atf_evaluate", SINGLE_ENTRY_TOOL]) {
    if (!names.has(required)) violations.push(`${required} 未出现在装配面（收集不完整——其余断言不可信）`);
  }
  const enumMustBe = (toolName: string, want: readonly string[]): void => {
    const tool = tools.find((candidate) => asName(candidate) === toolName);
    if (tool === undefined) return; // 缺席已由上一条报
    const enumValue = actionEnumOf(tool);
    if (enumValue === null) {
      violations.push(`${toolName} 的 action 参数没有枚举`);
    } else if (JSON.stringify(enumValue) !== JSON.stringify(want)) {
      violations.push(`${toolName} 的 action 枚举是 ${JSON.stringify(enumValue)}，应为 ${JSON.stringify(want)}（start 对模型退役——P-修9）`);
    }
  };
  enumMustBe("atf_run_training", RUN_TRAINING_ACTIONS);
  enumMustBe("atf_evaluate", EVALUATE_ACTIONS);
  if (names.has("atf_analyze_badcases")) {
    violations.push("atf_analyze_badcases 注册给了模型（P-修9——整工具退役；builder 与导出保留，装配不再注册）");
  }
  for (const tool of tools) {
    const name = asName(tool);
    if (name === SINGLE_ENTRY_TOOL) continue;
    const text = visibleTextOf(tool);
    for (const rule of WORDING_RULES) {
      const hit = rule.pattern.exec(text);
      if (hit !== null) {
        const at = Math.max(0, (hit.index ?? 0) - 10);
        violations.push(`${name}：可见面命中${rule.id}（${rule.why}）——「…${text.slice(at, at + 56).replace(/\n/g, " ")}…」`);
      }
    }
  }
  return violations;
};

// ─────────────────────────────────────────────── 装配面收集（一次，全文件共用）

const tempRoots: string[] = [];
const kernelTrees: string[] = [];
let collected: GuardTool[] | null = null;

afterAll(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
  for (const root of kernelTrees.splice(0)) rmSync(root, { recursive: true, force: true });
});

const collectTools = async (): Promise<GuardTool[]> => {
  if (collected !== null) return collected;
  const { apply } = await import("../../packages/extensions/atf-tools/src/index.js");
  const root = mkdtempSync(join(tmpdir(), "single-launch-entry-"));
  tempRoots.push(root);
  const kernelTree = buildFakeKernelTree();
  kernelTrees.push(kernelTree);
  const seen: GuardTool[] = [];
  const ctx = {
    tools: { register: (tool: unknown): void => { seen.push(tool as GuardTool); } },
    get: (): undefined => undefined,
    effect: (): void => {},
  };
  // mock 桥命令串：显式 env 注入挡住预检的「真内核 MCP 命令派生」（见文件头 env 注入说明）。
  const mockBridge = `node ${join(process.cwd(), "tests", "fixtures", "mock_atf.mjs")}`;
  const savedBridge = process.env["ATF_DSH_BRIDGE_COMMAND"];
  process.env["ATF_DSH_BRIDGE_COMMAND"] = mockBridge;
  try {
    await apply(ctx, {
      runsRoot: join(root, "runs"),
      kernelDir: kernelTree,
      execHome: join(root, "exec-home"),
      logDir: join(root, "logs"),
      bridgeCommand: mockBridge,
      pipelineCommand: `node ${join(process.cwd(), "tests", "fixtures", "mock_pipeline.mjs")}`,
      pipelineTimeoutMs: 120_000,
      quantizeTimeoutMs: 120_000,
      preflightTimeoutMs: 120_000,
      approvalPolicy: { preset: "", chainTools: [] },
    });
  } finally {
    if (savedBridge === undefined) delete process.env["ATF_DSH_BRIDGE_COMMAND"];
    else process.env["ATF_DSH_BRIDGE_COMMAND"] = savedBridge;
  }
  collected = seen;
  return seen;
};

/** 阴性对照用的可变副本：只取守卫读的三个字段（工具对象带函数，structuredClone 不可用）。 */
const detach = (tools: readonly GuardTool[]): GuardTool[] =>
  tools.map((tool) => ({
    name: tool.name,
    description: typeof tool.description === "string" ? tool.description : "",
    parameters: JSON.parse(JSON.stringify(tool.parameters ?? null)) as unknown,
  }));

describe(`P-基19／P-基20／P-修9／P-拓3 单一启动入口守卫 ${where}`, () => {
  it("P-拓3 装配面确实含按段推进（守卫针对的集合非空且含唯一入口——回归锚，现状绿）", async () => {
    const tools = await collectTools();
    expect(tools.length, "装配面一件工具都没收到——apply 未完成或收集上下文失配").toBeGreaterThan(0);
    expect(tools.map(asName)).toContain(SINGLE_ENTRY_TOOL);
  });

  it("P-基19／P-修9 ①：atf_run_training 的 action 枚举是 [\"status\",\"diagnose\"]（现状含 start——红）", async () => {
    const tools = await collectTools();
    const runTraining = tools.find((tool) => asName(tool) === "atf_run_training");
    expect(runTraining, "装配面里没有 atf_run_training").toBeDefined();
    expect(actionEnumOf(runTraining!), "action 参数缺枚举").toEqual(RUN_TRAINING_ACTIONS);
  });

  it("P-基19／P-修9 ②：atf_evaluate 的 action 枚举是 [\"status\"]（现状含 start——红）", async () => {
    const tools = await collectTools();
    const evaluate = tools.find((tool) => asName(tool) === "atf_evaluate");
    expect(evaluate, "装配面里没有 atf_evaluate").toBeDefined();
    expect(actionEnumOf(evaluate!), "action 参数缺枚举").toEqual(EVALUATE_ACTIONS);
  });

  it("P-基19／P-修9 ③：atf_analyze_badcases 不在注册给模型的工具集合里（现状在——红）", async () => {
    const tools = await collectTools();
    const names = tools.map(asName);
    expect(names, "坏例分析工具仍注册给模型（builder 保留，装配面不得注册——P-修9）").not.toContain("atf_analyze_badcases");
  });

  it("P-基20／P-修9 ④：atf_pipeline_stage 之外的工具可见面无指向启动动作的说法（现状三个专用工具与 atf_prelaunch_report 命中——红）", async () => {
    const tools = await collectTools();
    const violations = singleLaunchEntryViolations(tools);
    expect(violations, `\n${violations.join("\n")}`).toEqual([]);
  });

  it("P-修9 阴性对照①：把 start 加回 atf_run_training 的 action 枚举 → 守卫红", async () => {
    const tools = detach(await collectTools());
    const runTraining = tools.find((tool) => asName(tool) === "atf_run_training");
    const params = runTraining!.parameters as { action?: { enum: string[] }; properties?: Record<string, { enum: string[] }> };
    (params.properties?.action ?? params.action)!.enum = ["start", ...RUN_TRAINING_ACTIONS];
    const violations = singleLaunchEntryViolations(tools);
    expect(violations.some((line) => line.includes("atf_run_training 的 action 枚举")), `\n${violations.join("\n")}`).toBe(true);
  });

  it("P-修9 阴性对照②：把 atf_analyze_badcases 注册回模型面 → 守卫红", async () => {
    const tools = detach(await collectTools());
    tools.push({ name: "atf_analyze_badcases", description: "badcase 分析（内核联合入口）", parameters: {} });
    const violations = singleLaunchEntryViolations(tools);
    expect(violations.some((line) => line.includes("atf_analyze_badcases 注册给了模型")), `\n${violations.join("\n")}`).toBe(true);
  });

  it("P-修9 阴性对照③：给无启动面工具的描述加「可调 atf_analyze_badcases」→ 守卫红（词表判据可打红）", async () => {
    const tools = detach(await collectTools());
    const benign = tools.find((tool) => asName(tool) === "atf_records_query") ?? tools.find((tool) => !["atf_run_training", "atf_evaluate", "atf_analyze_badcases", SINGLE_ENTRY_TOOL].includes(asName(tool)));
    (benign as { description: string }).description += "；评估完成后也可调 atf_analyze_badcases。";
    const violations = singleLaunchEntryViolations(tools);
    expect(violations.some((line) => line.startsWith(`${asName(benign!)}：`)), `\n${violations.join("\n")}`).toBe(true);
  });
});

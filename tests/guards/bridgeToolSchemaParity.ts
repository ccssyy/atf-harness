/**
 * 桥接类工具两份参数表对账（纯函数，零 IO 零 env）。
 *
 * 事实：桥接类工具发给模型的参数表是内核 tools/list 的 inputSchema（装配时覆写，
 * mcpToolFace.ts），校验用的两道（宿主 defineTool 与 harness checkSchema）都是 harness
 * 定义文件那份。两份对不上，模型照它看得到的表填就会被拒——D244（11-08）→ D251（11-09）
 * → MCP 切换（11-22）同一事故三次，最近一次真模型 30 次调用全败。
 *
 * 不变量（有方向）：模型照内核表填的任何输入，harness 不得拒。逐节点查——
 *  ① 内核表声明了的键，harness 表必须声明（harness 一侧 properties 即白名单）；
 *  ② harness 表要求必填的键，内核表必须标必填；
 *  ③ 内核表没有限制的地方，harness 表不得限制：枚举（内核表允许的取值 harness 的枚举
 *     都要允许；harness 有枚举而内核表没有同样红）、类型（harness 要求的类型内核表
 *     必须声明且相同）、能否多传键（内核可多传而 harness 白名单拒）、数组元素
 *     （harness 校验元素而内核表没说元素结构）。
 * 反方向的差异（内核有限制、harness 更宽）不红，记进 notes——模型不会被 harness 误拒，
 * 越界值由内核处理器拒并说明。harness 表里内核表表达不了的约束（pattern／const／oneOf）
 * 出现即红：模型从表里看不到它，口径须人工写进内核表的说明。
 *
 * 两侧的「能否多传键」：harness 以 strict 显式 false 为开放，否则白名单；内核表与装配
 * 产物按 JSON Schema 缺省（additionalProperties 不是 false 即开放）。
 */
import { rpcMethodFor } from "@atf/dsh-atf-core";

type Node = Record<string, unknown>;

export interface BridgeSchemaReport {
  /** 会让模型照内核表填却被 harness 拒的差异——守卫红的依据。 */
  readonly violations: readonly string[];
  /** 反方向的差异（内核有限制、harness 更宽）——不红，给人看。 */
  readonly notes: readonly string[];
}

const asNode = (value: unknown): Node | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Node) : null;
const stringsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const isObjectSchema = (node: Node): boolean =>
  node["type"] === "object" || node["properties"] !== undefined || node["required"] !== undefined;
const harnessOpen = (node: Node): boolean => node["strict"] === false;
const kernelOpen = (node: Node): boolean => node["additionalProperties"] !== false;
const quoted = (keys: readonly string[]): string => keys.map((key) => `"${key}"`).join("、");

const walk = (harness: Node, kernel: Node, path: string, violations: string[], notes: string[]): void => {
  if (isObjectSchema(harness) || isObjectSchema(kernel)) {
    const harnessProps = asNode(harness["properties"]) ?? {};
    const kernelProps = asNode(kernel["properties"]) ?? {};
    const kernelOnlyKeys = Object.keys(kernelProps).filter((key) => !(key in harnessProps));
    if (kernelOnlyKeys.length > 0) violations.push(`${path}：内核表有 ${quoted(kernelOnlyKeys)}，harness 表没有（harness 白名单会拒）`);
    const harnessOnlyKeys = Object.keys(harnessProps).filter((key) => !(key in kernelProps));
    if (harnessOnlyKeys.length > 0) notes.push(`${path}：harness 表有 ${quoted(harnessOnlyKeys)}，内核表没有（模型看不到）`);
    const harnessRequired = stringsOf(harness["required"]);
    const kernelRequired = stringsOf(kernel["required"]);
    const requiredGap = harnessRequired.filter((key) => !kernelRequired.includes(key));
    if (requiredGap.length > 0) violations.push(`${path}：harness 必填 ${quoted(requiredGap)}，内核表未标必填`);
    const kernelRequiredOnly = kernelRequired.filter((key) => !harnessRequired.includes(key));
    if (kernelRequiredOnly.length > 0) notes.push(`${path}：内核表必填 ${quoted(kernelRequiredOnly)}，harness 未要求`);
    if (kernelOpen(kernel) && !harnessOpen(harness)) violations.push(`${path}：内核表可多传键，harness 白名单拒未声明键`);
    for (const key of Object.keys(harnessProps).filter((item) => item in kernelProps)) {
      walk(asNode(harnessProps[key]) ?? {}, asNode(kernelProps[key]) ?? {}, `${path}.${key}`, violations, notes);
    }
  }
  const harnessEnum = stringsOf(harness["enum"]);
  const kernelEnum = stringsOf(kernel["enum"]);
  if (harnessEnum.length > 0 && kernel["enum"] === undefined) {
    violations.push(`${path}：harness 有枚举，内核表没有——模型不知道取值范围`);
  } else if (harnessEnum.length > 0) {
    const kernelOnlyValues = kernelEnum.filter((value) => !harnessEnum.includes(value));
    if (kernelOnlyValues.length > 0) violations.push(`${path}：内核表允许 ${quoted(kernelOnlyValues)}，harness 枚举不含——照说明填会被拒`);
    const harnessOnlyValues = harnessEnum.filter((value) => !kernelEnum.includes(value));
    if (harnessOnlyValues.length > 0) notes.push(`${path}：harness 枚举多出 ${quoted(harnessOnlyValues)}，内核表未列`);
  } else if (kernelEnum.length > 0) {
    notes.push(`${path}：内核表枚举 ${quoted(kernelEnum)}，harness 未限制`);
  }
  const harnessType = harness["type"];
  const kernelType = kernel["type"];
  if (typeof harnessType === "string") {
    if (typeof kernelType !== "string" && kernel["enum"] === undefined) {
      violations.push(`${path}：harness 要求类型 ${harnessType}，内核表未声明类型`);
    } else if (typeof kernelType === "string" && kernelType !== harnessType) {
      violations.push(`${path}：类型不等（harness ${harnessType}，内核表 ${kernelType}）`);
    }
  }
  for (const key of ["pattern", "const", "oneOf"]) {
    if (harness[key] !== undefined) violations.push(`${path}：harness 声明了 ${key} 约束，内核表表达不了——口径须写进内核表的说明`);
  }
  const harnessItems = asNode(harness["items"]);
  const kernelItems = asNode(kernel["items"]);
  if (harnessItems !== null) {
    if (kernelItems === null) violations.push(`${path}：harness 校验数组元素，内核表没说元素结构`);
    else walk(harnessItems, kernelItems, `${path}[]`, violations, notes);
  }
};

/**
 * 两份表逐节点对账。
 * @param harnessParameters 工具名 → harness 定义文件的 parameters。
 * @param kernelSchemas 内核方法名 → tools/list 的 inputSchema（或装配产物对外的 parameters，两者同形）。
 * @param toolNames 桥接类工具名（内核方法名经 rpcMethodFor 映射）。
 */
export const bridgeToolSchemaViolations = (
  harnessParameters: Readonly<Record<string, unknown>>,
  kernelSchemas: Readonly<Record<string, unknown>>,
  toolNames: readonly string[],
): BridgeSchemaReport => {
  const violations: string[] = [];
  const notes: string[] = [];
  const toolsByMethod = new Map<string, string[]>();
  for (const toolName of toolNames) {
    const method = rpcMethodFor(toolName);
    toolsByMethod.set(method, [...(toolsByMethod.get(method) ?? []), toolName]);
  }
  for (const [method, tools] of toolsByMethod) {
    if (tools.length > 1) violations.push(`${tools.join("、")} 映射到同一个内核方法 ${method}`);
  }
  for (const toolName of toolNames) {
    const harness = asNode(harnessParameters[toolName]);
    if (harness === null) {
      violations.push(`${toolName}：harness 定义文件里没有这个工具的参数表`);
      continue;
    }
    const method = rpcMethodFor(toolName);
    const kernel = asNode(kernelSchemas[method]);
    if (kernel === null) {
      violations.push(`${toolName}：内核 tools/list 没有对应方法 ${method}`);
      continue;
    }
    walk(harness, kernel, toolName, violations, notes);
  }
  return { violations, notes };
};

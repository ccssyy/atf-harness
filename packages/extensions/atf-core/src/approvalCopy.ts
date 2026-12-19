/**
 * 审批请求人读文案映射（R1 接线批 D-4，2026-09-20；R3 产品语言联动）。
 *
 * 按工具名取产品语言文案，替代机制态的原始参数 JSON 展示（机制词 gates/summary_sha256 等
 * 不向用户暴露）；未登记映射的工具返回 null——呈现层维持既有渲染（零行为变化）。
 * 本映射只影响**呈现**，不触碰 B8/CAS 判定流（问答轨编排、账本轨、verdict 语义零改动）。
 */

type ApprovalCopyBuilder = (params: unknown) => string;

const paramString = (params: unknown, key: string): string => {
  if (typeof params === "object" && params !== null && key in params) {
    const value = (params as Record<string, unknown>)[key];
    if (typeof value === "string" && value !== "") return value;
  }
  return "（未提供）";
};

/** D-4 文案映射（存量工具的产品语言改造归 L1c/R3，不在本批）。
 *  2026-12-19 旧流程工具退役：准入申请、聚类执行、标签体检三分支随工具退出装配面。 */
const APPROVAL_COPY: Readonly<Record<string, ApprovalCopyBuilder>> = {
  // 批 3「创作执行面」（2026-09-22）：工作区工具审批人读文案。
  // 批㊶-F2 注（2026-10-08 转派裁定）：atf_scratch_exec requires_approval 已改 false——
  // 本分支成为死分支（免审后不再进卡面）。保留不删：标注面回退或文案面复用时即接回。
  atf_scratch_exec: (params) => {
    const argv = (params as { argv?: unknown } | null)?.argv;
    const commandText = Array.isArray(argv) && argv.every((part) => typeof part === "string")
      ? (argv as string[]).join(" ")
      : "（argv 非法）";
    return `受控执行：在本次运行的工作区 scratch 内执行命令「${commandText}」（工作目录限 scratch、环境白名单、输出上限与超时保护；产物只落 scratch）`;
  },
  // R-3 接线批（2026-09-23）：标签体检裁决审批人读文案。
  atf_label_qc_resolve: (params) => {
    const dataset = paramString(params, "dataset_id");
    const decisions = (params as { decisions?: unknown } | null)?.decisions;
    const count = Array.isArray(decisions) ? decisions.length : 0;
    return `标签体检裁决提交：对数据集 ${dataset} 的 ${String(count)} 项待确认项提交你逐项确认的处置（逐项留痕、原始标注不改写；未决项保持待确认，全部确认前准入仍阻断）`;
  },
  // F5 改动四 4.1（2026-09-26）：confirm 型请示审批行文案（卡面全文由 TUI 渲染
  // renderConfirmRequestLines；本行＝机制态一行摘要）。
  ask_user_for_input: (params) => {
    const title = paramString(params, "title");
    const candidate = paramString(params, "candidate_ref");
    return `用户确认请示（${title !== "（未提供）" ? title : "抽取契约发布确认"}）：确认候选 ${candidate} 后才可发布——请对照卡面核对 Prompt 实文、字段序与坐标策略；确认凭据将以你的应答落账（含审批会话号）`;
  },
};

export const approvalCopyFor = (input: { tool: string; params: unknown }): string | null => {
  const builder = APPROVAL_COPY[input.tool];
  if (builder === undefined) return null;
  return builder(input.params);
};

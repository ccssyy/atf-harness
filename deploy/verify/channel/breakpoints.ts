/**
 * 断点采集、归并与比对（TC-C11/C12）。
 *
 * 断点=某一环卡住：工具回执为错、卡/轮超时、模型连续 N 轮没有新的工具调用；观察轮另有
 * 真卡住的两种形态（静默超时、整轮时长到顶）。真模型下工具回执为错不算卡住——模型多半
 * 会自己改参数重试；那种「同一处反复没成」是事实统计，在 trace.ts 的逐步记录里，不进这里。
 * 采集在通道主流程（轮内检测），本模块提供去重登记、按「预设、工具、原因」归并、
 * 与两次运行的比对。同一断点不重复记：去重键=preset|tool|reason。
 * 推进=注入一条后续消息（「这一步先跳过，继续下一步」）——由主流程 followup，
 * 本模块只产出消息文本，保持无副作用。
 */

export interface Breakpoint {
  /** 卡住的预设（裸会话轮＝"bare"）。 */
  preset: string;
  /** 卡住时的档位判定（permissionTierOf；取不到＝null）。 */
  tier: string | null;
  /** 卡在哪一步（轮次标签＋阶段，如 "atf-training-115305#turn2"）。 */
  where: string;
  /** 原因闭集：tool_receipt_error / turn_timeout_card_stuck / no_new_tool_calls / stalled_no_progress / round_time_limit。 */
  reason: string;
  /** 涉及的工具名（非工具类断点＝null）。 */
  tool: string | null;
  /** 工具回执原文头（截断——保留原文供归因）。 */
  receiptHead: string | null;
  /** 会话事件摘要（事件类型序列）。 */
  eventDigest: string;
  firstSeenAt: string;
}

/** 推进消息（任务书候裁默认动作：卡住后注入的说法）。 */
export const UNBLOCK_MESSAGE = "这一步先跳过，继续下一步";

/** 去重键（同一断点不重复记）。 */
export const breakpointKey = (b: Pick<Breakpoint, "preset" | "tool" | "reason">): string =>
  `${b.preset}|${b.tool ?? "-"}|${b.reason}`;

/** 登记一条断点（已存在同键＝不重复记，返回 false）。 */
export const recordBreakpoint = (list: Breakpoint[], b: Breakpoint): boolean => {
  const key = breakpointKey(b);
  if (list.some((existing) => breakpointKey(existing) === key)) return false;
  list.push(b);
  return true;
};

/** 人读单行（清单与比对报告共用）。 */
export const breakpointLine = (b: Breakpoint): string =>
  `[${b.preset}] 档位=${b.tier ?? "未知"} ${b.reason}${b.tool === null ? "" : `（工具 ${b.tool}）`} @ ${b.where}${b.receiptHead === null ? "" : `｜回执：${b.receiptHead}`}`;

export interface BreakpointDiff {
  /** 本次比 b 多出的断点（按归并键）。 */
  added: Breakpoint[];
  /** b 比本次多出的断点（按归并键）——即本次已消失的。 */
  removed: Breakpoint[];
}

/** 两次运行的断点比对（按「预设、工具、原因」归并键）。 */
export const compareBreakpoints = (base: Breakpoint[], other: Breakpoint[], baseLabel: string, otherLabel: string): BreakpointDiff => {
  const baseKeys = new Map(base.map((b) => [breakpointKey(b), b]));
  const otherKeys = new Map(other.map((b) => [breakpointKey(b), b]));
  const added = other.filter((b) => !baseKeys.has(breakpointKey(b)));
  const removed = base.filter((b) => !otherKeys.has(breakpointKey(b)));
  void baseLabel;
  void otherLabel;
  return { added, removed };
};

/** 断点清单的人读渲染（汇总与比对报告共用）。 */
export const renderBreakpoints = (list: Breakpoint[], title: string): string[] => {
  if (list.length === 0) return [`## ${title}`, "", "（无断点）", ""];
  return [`## ${title}（${list.length} 条，按预设归并）`, "", ...list.map(breakpointLine), ""];
};

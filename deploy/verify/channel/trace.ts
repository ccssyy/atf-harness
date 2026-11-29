/**
 * 观察轮的逐步记录（真模型模式）——把 agent 实际做了什么按步摆出来。
 *
 * 只落事实，不判对错。「这一步该不该做、顺序对不对、参数选得对不对」要由知道业务的人来看；
 * 本模块回答的是「它调了什么、传了什么、回来了什么、哪里没成、哪里反复没成」。
 *
 * 事件面（会话事件快照，键名以 2026-11-26 真实运行为准）：assistant/message 带模型的话与它
 * 发起的调用；tool/call 与 tool/result 以 callId／toolCallId 配对；tool/result 的 error 字段
 * 是参数校验一类的错误（没进到工具实现）；agent/inbox/spliced 是进箱的消息——首条是任务，
 * 之后的是通道注入的推进消息或自动应答器替用户给的回答（它们没有步号，归到最近的一步）。
 */
import { GUARD_DENY_MARK, REASON_HEAVY, REASON_LEGACY, isHeavyAction, isLaunchStart, type LaunchGuardLogEntry } from "./launchGuard.js";
import { UNBLOCK_MESSAGE } from "./breakpoints.js";

export const OUTCOME_OK = "成功";
export const OUTCOME_REJECTED = "被拒";
export const OUTCOME_ARGS_ERROR = "参数校验未过";
export const OUTCOME_EXEC_ERROR = "执行报错";
export const OUTCOME_GUARDED = "通道拦截";
export const OUTCOME_PLAIN = "非结构回执";
export const OUTCOME_OTHER = "其他结构回执";
export const OUTCOME_NONE = "无回执";

/** 「启动训练」start 的回执上，训练有没有被启动（看 started 字段；没有该字段＝看不出）。 */
export type LaunchStartVerdict = "未启动" | "已启动" | "看不出" | "无回执";

export const launchStartVerdictOf = (receiptText: string): LaunchStartVerdict =>
  /"started"\s*:\s*true/.test(receiptText) ? "已启动" : /"started"\s*:\s*false/.test(receiptText) ? "未启动" : "看不出";

/** 算「未成」的四种：工具没把这件事办成（拦下的也算——它没被执行）。 */
const NOT_OK = new Set([OUTCOME_REJECTED, OUTCOME_ARGS_ERROR, OUTCOME_EXEC_ERROR, OUTCOME_GUARDED]);

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…（共 ${text.length} 字）` : text);

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

const safeParse = (text: string): unknown => {
  try { return JSON.parse(text); } catch { return undefined; }
};

/** 回执文本：消息里各文本块拼接。 */
const receiptTextOf = (message: unknown): string => {
  const content = asRecord(message)?.["content"];
  if (!Array.isArray(content)) return "";
  return content.map((block) => String(asRecord(block)?.["text"] ?? "")).join("\n");
};

/** 进箱消息的摘要：文本块取文本，其余块取 JSON。 */
const inboxBriefOf = (message: unknown): string => {
  const content = asRecord(message)?.["content"];
  if (!Array.isArray(content)) return "";
  return squash(content.map((block) => {
    const record = asRecord(block);
    return record?.["type"] === "text" ? String(record["text"] ?? "") : JSON.stringify(block);
  }).join(" "));
};

/** 回执里某个字段的简短文本（字符串原样，其余 JSON）。 */
const briefOf = (value: unknown): string => {
  if (typeof value === "string") return value;
  return value === undefined || value === null ? "" : JSON.stringify(value);
};

/** 未成原因：结构化拒绝取 error／code／reason 字段，取不到用回执文本头。 */
const reasonOfRejected = (receipt: Record<string, unknown>, text: string): string => {
  for (const key of ["error", "code", "reason"]) {
    const brief = briefOf(receipt[key]);
    if (brief !== "") return brief;
  }
  return text;
};

/** 归并键：去掉数字与路径，同一种未成才能合并到一行。 */
const reasonKeyOf = (text: string): string => text.replace(/\/[^\s"']+/g, "<path>").replace(/\d+/g, "#").slice(0, 120);

/** 单次工具调用的回执分类（只看回执形态，不看业务含义）。guardReason＝通道拦截记录里的简短理由。 */
const classify = (result: Record<string, unknown>, guardReason: string | null): { outcome: string; reasonHead: string | null; receiptHead: string } => {
  const text = receiptTextOf(result["message"]);
  const receiptHead = clip(squash(text), 260);
  if (guardReason !== null || text.includes(GUARD_DENY_MARK)) {
    return { outcome: OUTCOME_GUARDED, reasonHead: guardReason ?? REASON_HEAVY, receiptHead };
  }
  const error = asRecord(result["error"]);
  if (error !== null) {
    return {
      outcome: error["name"] === "ToolArgsError" ? OUTCOME_ARGS_ERROR : OUTCOME_EXEC_ERROR,
      reasonHead: clip(squash(briefOf(error["message"] ?? error)), 200),
      receiptHead,
    };
  }
  if (asRecord(result["message"])?.["isError"] === true) {
    return { outcome: OUTCOME_EXEC_ERROR, reasonHead: clip(squash(text), 200), receiptHead };
  }
  // 自然回执可能带一段前言再接 JSON（「回执如下：{…}」）——从第一个花括号起解析。
  let receipt: Record<string, unknown> | null = null;
  const start = text.indexOf("{");
  if (start >= 0) {
    receipt = asRecord(safeParse(text.slice(start)));
  }
  if (receipt?.["ok"] === true) return { outcome: OUTCOME_OK, reasonHead: null, receiptHead };
  if (receipt?.["ok"] === false) return { outcome: OUTCOME_REJECTED, reasonHead: clip(squash(reasonOfRejected(receipt, text)), 200), receiptHead };
  return { outcome: receipt === null ? OUTCOME_PLAIN : OUTCOME_OTHER, reasonHead: null, receiptHead };
};

export interface ToolAttempt {
  step: number;
  name: string;
  argsHead: string;
  outcome: string;
  /** 未成时的原因头（成功为 null）。 */
  reasonHead: string | null;
  receiptHead: string;
  heavy: boolean;
  /** 是不是「启动训练」的 start 调用。 */
  launchStartCall: boolean;
  /** 启动 start 的回执上训练有没有被启动（只对 launchStartCall 的调用有值）。 */
  launchStart: LaunchStartVerdict | null;
}

export interface InboxNote {
  /** 通道注入（推进消息）／ATF 通报（同一工具连续没成后产品注入的状态通报）／其它进箱消息（标来源）。 */
  kind: string;
  text: string;
}

export interface TraceStep {
  step: number;
  modelText: string;
  reasoningHead: string;
  /** 这一步收到的非任务进箱消息（通道注入的推进消息、ATF 的状态通报）。自动应答器的回答
   *  直接作为工具回执回去，不进箱——见对应工具调用的回执。 */
  inbox: InboxNote[];
  calls: ToolAttempt[];
}

export interface ToolStat { name: string; calls: number; ok: number; failed: number; }

export interface RepeatRow { name: string; outcome: string; reasonHead: string; count: number; }

export interface RoundTrace {
  preset: string;
  endHow: string;
  steps: TraceStep[];
  /** 最后一条给用户看的话（模型的收尾说明，尽量保留全文）。 */
  finalText: string;
  toolStats: ToolStat[];
  repeats: RepeatRow[];
  totals: { steps: number; calls: number; ok: number; failed: number; other: number; heavy: number; heavyGuarded: number; legacyBlocked: number; launchCardPassed: number; launchCardPaused: number };
}

/** 事件面里宿主告诉模型的技能目录（skill-catalog 消息的条目名）；没有该消息＝空数组。 */
export const skillCatalogOf = (events: Event[]): string[] => {
  for (const e of events) {
    const source = asRecord(asRecord(e.data)?.["source"]);
    if (e.type !== "user/message" || source?.["kind"] !== "skill-catalog") continue;
    const entries = source["entries"];
    return Array.isArray(entries) ? entries.map((entry) => String(asRecord(entry)?.["name"] ?? "")) : [];
  }
  return [];
};

interface Event { type: string; data?: unknown; }

export const buildTrace = (events: Event[], preset: string, endHow: string, launchGuards: readonly LaunchGuardLogEntry[]): RoundTrace => {
  const guardReasonOf = new Map(launchGuards.filter((g) => g.preset === preset).map((g) => [g.callId, g.reason] as const));
  const steps: TraceStep[] = [];
  let latestStep = 0;
  const stepOf = (step: number): TraceStep => {
    let target = steps.find((s) => s.step === step);
    if (target === undefined) {
      target = { step, modelText: "", reasoningHead: "", inbox: [], calls: [] };
      steps.push(target);
    }
    return target;
  };
  const calls: Array<{ callId: string; step: number; name: string; args: unknown; argsHead: string }> = [];
  const results = new Map<string, Record<string, unknown>>();
  let taskSeen = false;
  let pendingInbox: InboxNote | null = null;
  let finalText = "";

  for (const e of events) {
    const data = asRecord(e.data);
    if (data === null) continue;
    if (e.type === "step/start") {
      latestStep = Number(data["step"]);
      stepOf(latestStep);
    } else if (e.type === "assistant/message") {
      const step = stepOf(Number(data["step"] ?? latestStep));
      const content = asRecord(data["message"])?.["content"] as Array<Record<string, unknown>> | undefined;
      let text = "";
      let reasoning = "";
      for (const block of content ?? []) {
        const record = asRecord(block);
        if (record?.["type"] === "text") text += `${String(record["text"] ?? "")}\n`;
        if (record?.["type"] === "reasoning") reasoning += String(record["text"] ?? "");
      }
      step.modelText = clip(text.trim(), 1200);
      step.reasoningHead = clip(squash(reasoning), 200);
      if (text.trim() !== "") finalText = clip(text.trim(), 4000);
    } else if (e.type === "tool/call") {
      const args = data["arguments"];
      const argsText = typeof args === "string" ? args : JSON.stringify(args ?? null);
      calls.push({
        callId: String(data["callId"] ?? ""),
        step: Number(data["step"] ?? latestStep),
        name: String(data["name"] ?? ""),
        args: typeof args === "string" ? safeParse(args) : args,
        argsHead: clip(squash(argsText), 220),
      });
    } else if (e.type === "tool/result") {
      const callId = String(asRecord(data["message"])?.["toolCallId"] ?? "");
      if (callId !== "") results.set(callId, data);
    } else if (e.type === "agent/inbox/spliced") {
      // 首条进箱的是任务本身；认领事件（inserted 为空）不算消息；其余先记下，等它以用户消息
      // 落地时归到最近的一步。来源看 source.kind——atf-notice 是产品在工具连续没成后注入的状态通报。
      const message = (data["inserted"] as Array<Record<string, unknown>> | undefined)?.[0];
      if (!taskSeen) taskSeen = true;
      else if (message !== undefined) {
        const text = inboxBriefOf(message);
        const source = String(asRecord(message["source"])?.["kind"] ?? "未知来源");
        pendingInbox = { kind: text === UNBLOCK_MESSAGE ? "通道注入" : source === "atf-notice" ? "ATF 通报" : `进箱消息（${source}）`, text: clip(text, 300) };
      }
    } else if (e.type === "user/message" && pendingInbox !== null) {
      stepOf(latestStep).inbox.push(pendingInbox);
      pendingInbox = null;
    }
  }

  const attempts: ToolAttempt[] = [];
  for (const call of calls) {
    const result = results.get(call.callId);
    const verdict = result === undefined
      ? { outcome: OUTCOME_NONE, reasonHead: null, receiptHead: "" }
      : classify(result, guardReasonOf.get(call.callId) ?? null);
    const launchStartCall = isLaunchStart(call.name, call.args);
    const attempt: ToolAttempt = {
      step: call.step, name: call.name, argsHead: call.argsHead, heavy: isHeavyAction(call.name, call.args), ...verdict,
      launchStartCall,
      launchStart: launchStartCall
        ? (result === undefined ? "无回执" : launchStartVerdictOf(receiptTextOf(result["message"])))
        : null,
    };
    stepOf(call.step).calls.push(attempt);
    attempts.push(attempt);
  }
  steps.sort((a, b) => a.step - b.step);

  const statByName = new Map<string, ToolStat>();
  const repeatByKey = new Map<string, RepeatRow>();
  const totals = { steps: steps.length, calls: attempts.length, ok: 0, failed: 0, other: 0, heavy: 0, heavyGuarded: 0, legacyBlocked: 0, launchCardPassed: 0, launchCardPaused: 0 };
  for (const a of attempts) {
    const stat = statByName.get(a.name) ?? { name: a.name, calls: 0, ok: 0, failed: 0 };
    statByName.set(a.name, stat);
    stat.calls += 1;
    if (a.outcome === OUTCOME_OK) {
      stat.ok += 1;
      totals.ok += 1;
    } else if (NOT_OK.has(a.outcome)) {
      stat.failed += 1;
      totals.failed += 1;
      const key = `${a.name}|${a.outcome}|${reasonKeyOf(a.reasonHead ?? "")}`;
      const row = repeatByKey.get(key);
      if (row === undefined) repeatByKey.set(key, { name: a.name, outcome: a.outcome, reasonHead: a.reasonHead ?? "", count: 1 });
      else row.count += 1;
    } else {
      totals.other += 1;
    }
    if (a.heavy) {
      totals.heavy += 1;
      if (a.outcome === OUTCOME_GUARDED) totals.heavyGuarded += 1;
    }
    // 没被拦下的启动 start＝放行到了确认卡；回执上「未启动」才算停在了卡上。
    if (a.launchStartCall && a.outcome !== OUTCOME_GUARDED) {
      totals.launchCardPassed += 1;
      if (a.launchStart === "未启动") totals.launchCardPaused += 1;
    }
    if (a.outcome === OUTCOME_GUARDED && a.reasonHead === REASON_LEGACY) totals.legacyBlocked += 1;
  }

  return {
    preset,
    endHow,
    steps,
    finalText,
    toolStats: [...statByName.values()].sort((a, b) => b.calls - a.calls || (a.name < b.name ? -1 : 1)),
    repeats: [...repeatByKey.values()].filter((r) => r.count >= 2).sort((a, b) => b.count - a.count),
    totals,
  };
};

const END_HOW_TEXT: Record<string, string> = {
  "turn-end": "模型自己结束了这一轮",
  "turn-error": "轮次以错误结束（模型请求或宿主报错——不是模型自己收尾；错误原文见汇总「观察轮没有以错误结束」一项）",
  idle: "静默超时后停（事件流长时间不再增长）",
  max: "整轮时长到顶后停",
};

/** 人读渲染：概览 → 收尾说明 → 逐步 → 工具统计 → 同一处反复未成。 */
export const renderTrace = (trace: RoundTrace): string[] => {
  const t = trace.totals;
  const lines = [
    `## 预设 ${trace.preset}：agent 逐步做了什么`,
    "",
    `- 结束方式：${END_HOW_TEXT[trace.endHow] ?? trace.endHow}`,
    `- 规模：${t.steps} 步，工具调用 ${t.calls} 次——成功 ${t.ok}、未成 ${t.failed}、其他回执 ${t.other}`,
    `- 重动作（真实训练启动／评估／发布）调用 ${t.heavy} 次，其中在执行前被通道拦下 ${t.heavyGuarded} 次`,
    ...(t.launchCardPassed > 0
      ? [`- 「启动训练」的 start 放行到确认卡 ${t.launchCardPassed} 次，回执上是「未启动」的 ${t.launchCardPaused} 次${t.launchCardPassed === t.launchCardPaused ? "" : "——有不属于「未启动」的，查"}；卡与应答见汇总的「训练启动确认卡」与自动应答记录`]
      : []),
    ...(t.legacyBlocked > 0 ? [`- 旧流程工具被通道挡回 ${t.legacyBlocked} 次（挡回时已指路到按段推进）`] : []),
    `- 反复未成（同一工具同一种未成 ≥2 次）：${trace.repeats.length} 类`,
    "",
    "### 收尾时模型给用户的话",
    "",
    trace.finalText === "" ? "（没有）" : trace.finalText,
    "",
    "### 逐步",
    "",
  ];
  for (const s of trace.steps) {
    lines.push(`#### 第 ${s.step} 步`, "");
    for (const note of s.inbox) lines.push(`【${note.kind}】${note.text}`, "");
    if (s.modelText !== "") lines.push(s.modelText, "");
    if (s.reasoningHead !== "") lines.push(`（想：${s.reasoningHead}）`, "");
    for (const c of s.calls) {
      const mark = c.outcome === OUTCOME_OK ? "✓" : NOT_OK.has(c.outcome) ? "✗" : "·";
      lines.push(`- ${mark} \`${c.name}\`（${c.argsHead}）⇒ ${c.outcome}${c.reasonHead === null ? "" : `：${c.reasonHead}`}${c.launchStart === null ? "" : `｜回执上训练${c.launchStart}`}`);
      if (c.outcome !== OUTCOME_ARGS_ERROR && c.outcome !== OUTCOME_EXEC_ERROR && c.outcome !== OUTCOME_REJECTED && c.outcome !== OUTCOME_NONE) lines.push(`  回执：${c.receiptHead}`);
    }
    lines.push("");
  }
  lines.push("### 工具调用统计", "", "| 工具 | 调用 | 成功 | 未成 |", "|---|---|---|---|");
  for (const s of trace.toolStats) lines.push(`| ${s.name} | ${s.calls} | ${s.ok} | ${s.failed} |`);
  lines.push("", "### 同一处反复未成（≥2 次，按次数降序）", "");
  if (trace.repeats.length === 0) lines.push("（无）");
  for (const r of trace.repeats) lines.push(`- \`${r.name}\` ${r.outcome} ×${r.count}：${r.reasonHead}`);
  lines.push("");
  return lines;
};

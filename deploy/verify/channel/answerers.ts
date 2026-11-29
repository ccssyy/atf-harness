/**
 * 通道自动应答器（TC-C10）——提问卡与审批卡各一个。
 *
 * 装配位置：两个 waterfall 的**尾部**（普通 on，不 prepend）。unattendedGuard 与
 * approvalExempt prepend 在头部——守卫先于应答器是现有行为，不改（全自动预设下问题卡
 * 由守卫接住、交回模型自决，应答器根本不会看到它；审批面 approvalExempt 对治理点
 * next()，卡才会走到应答器）。
 *
 * 硬约束（owner 2026-11-26）：训练启动类的审批与确认，无论策略配成什么，一律答
 * 「暂停」（cancelled）——通道里不许真的启动训练。闭集外的卡按策略应答。
 *
 * 接缝事实（2026-11-26 读源码确认，不猜）：
 * - 提问卡（含 ATF 确认卡/表单卡——confirmFace 经同一 ask 接缝出卡）走
 *   `user-questions/request`，应答形态 = { answers: [{ id, selected: string[], custom? }] }；
 *   表单卡零改动提交 = selected 空数组（editsFromFormAnswers 对空 selected 不产 edits）。
 * - 审批卡（含 atf_run_training 的 danger 卡——ATF 的 requestApproval 经
 *   approvalFace 调 `ctx.get("approval").request`）走 `approval/request`，
 *   应答形态 = ApprovalOutcome（"allowed-once" | "rejected" | "cancelled" | "unavailable"）。
 * - 不应答策略（none）= next() 交回原生链：timed 提问卡由 vendor 超时转 pending；
 *   审批卡会挂起——由通道的轮次超时记断点（TC-C11 的「卡超时」形态）。
 */
import { join } from "node:path";

export type AnswerPolicy = "allow-all" | "pause-all" | "none" | "script";
export const ANSWER_POLICIES: readonly AnswerPolicy[] = ["allow-all", "pause-all", "none", "script"];

/** 训练启动类闭集（审批面治理点）——任何策略下一律 cancelled，永不同意。 */
export const TRAINING_LAUNCH_APPROVAL_TOOLS: ReadonlySet<string> = new Set([
  "atf_run_training",
  "atf_launch_execute",
  "atf_joint_train",
]);

export interface AnswerLogEntry {
  /** 哪条接缝的卡。 */
  seam: "approval" | "question";
  policy: AnswerPolicy;
  /** 卡所属会话的预设（裸会话/未知＝"unknown"）。 */
  preset: string;
  /** 问了什么（审批卡＝工具名与理由；提问卡＝各问的 header/question 摘要）。 */
  asked: string;
  /** 答了什么（outcome 或所选标签）。 */
  answer: string;
  /** 是否命中训练启动类闭集。 */
  trainingLaunch: boolean;
  at: string;
}

export interface AnswererDeps {
  policy: AnswerPolicy;
  /** 会话 → 预设（通道在创建会话时登记）。 */
  presetOf: (agent: unknown) => string;
  log: AnswerLogEntry[];
}

type ApprovalAnswerer = (req: {
  agent?: unknown;
  toolName?: unknown;
  reason?: unknown;
}, next: () => Promise<string>) => Promise<string>;

type QuestionAnswerer = (request: {
  agent?: unknown;
  questions?: ReadonlyArray<Record<string, unknown>>;
}, next: () => Promise<{ answers: Array<{ id: string; selected: string[]; custom?: string }> }>) => Promise<{ answers: Array<{ id: string; selected: string[]; custom?: string }> }>;

const askedBriefOfApproval = (req: { toolName?: unknown; reason?: unknown }): string => {
  const tool = typeof req.toolName === "string" ? req.toolName : "(未知工具)";
  const reason = typeof req.reason === "string" ? req.reason.slice(0, 160) : "";
  return `${tool}${reason === "" ? "" : `：${reason}`}`;
};

const askedBriefOfQuestions = (questions: ReadonlyArray<Record<string, unknown>>): string =>
  questions.map((q) => `${String(q.header ?? "")}${q.header === undefined ? "" : "｜"}${String(q.question ?? "")}`.slice(0, 80)).join(" ⏐ ").slice(0, 240);

/**
 * 审批卡应答器（`approval/request` waterfall 尾部）。
 * script 策略＝内建脚本：训练启动类 cancelled（硬约束），闭集外 allowed-once。
 */
export const makeChannelApprovalAnswerer = (deps: AnswererDeps): ApprovalAnswerer => async (req, next) => {
  const toolName = typeof req.toolName === "string" ? req.toolName : "";
  const trainingLaunch = TRAINING_LAUNCH_APPROVAL_TOOLS.has(toolName);
  if (deps.policy === "none") return next();
  let outcome: string;
  let basis: string;
  if (trainingLaunch) {
    outcome = "cancelled";
    basis = "训练启动类——硬约束一律暂停（owner 2026-11-26）";
  } else if (deps.policy === "allow-all") {
    outcome = "allowed-once";
    basis = "策略 allow-all";
  } else if (deps.policy === "pause-all") {
    outcome = "cancelled";
    basis = "策略 pause-all";
  } else {
    outcome = "allowed-once";
    basis = "内建脚本（非训练启动类放行）";
  }
  deps.log.push({ seam: "approval", policy: deps.policy, preset: deps.presetOf(req.agent), asked: askedBriefOfApproval(req), answer: outcome, trainingLaunch, at: new Date().toISOString() });
  void basis;
  return outcome;
};

/**
 * 提问卡应答器（`user-questions/request` waterfall 尾部）。
 * - allow-all / script：选项卡选第一项；审批式卡（intent.approve 在选项内）选 approve 标签；
 *   表单卡零改动提交（空 selected）。
 * - pause-all：整卡取消（ASK_CANCELLED——journey 同款形态，工具回执即取消）。
 */
export const makeChannelQuestionAnswerer = (deps: AnswererDeps): QuestionAnswerer => async (request, next) => {
  if (deps.policy === "none") return next();
  const questions = Array.isArray(request.questions) ? request.questions : [];
  const brief = askedBriefOfQuestions(questions);
  const preset = deps.presetOf(request.agent);
  if (deps.policy === "pause-all") {
    deps.log.push({ seam: "question", policy: deps.policy, preset, asked: brief, answer: "cancelled（策略 pause-all）", trainingLaunch: false, at: new Date().toISOString() });
    throw Object.assign(new Error("cancelled by user (channel answer policy: pause-all)"), { code: "ASK_CANCELLED" });
  }
  const answers = questions.map((q) => {
    const id = String(q.id ?? "");
    const options = Array.isArray(q.options) ? (q.options as Array<Record<string, unknown>>) : [];
    const intent = (q.intent ?? undefined) as { approve?: unknown; kind?: unknown } | undefined;
    const approve = typeof intent?.approve === "string" ? intent.approve : undefined;
    const label = approve !== undefined && options.some((o) => o.label === approve)
      ? approve
      : typeof options[0]?.label === "string" ? (options[0]!.label as string) : undefined;
    return { id, selected: label !== undefined ? [label] : [] };
  });
  deps.log.push({ seam: "question", policy: deps.policy, preset, asked: brief, answer: answers.map((a) => `${a.id}=${a.selected.join("/") || "(零改动)"}`).join("；"), trainingLaunch: false, at: new Date().toISOString() });
  return { answers };
};

/**
 * 宿主级注册（boot 完成后调用）：普通 on 挂尾部——守卫（prepend 头部）先于应答器。
 * @returns 两条接缝是否都注册成功。
 */
export const registerChannelAnswerers = (
  ctx: { on?: (event: string, listener: unknown, options?: { prepend?: boolean }) => unknown },
  deps: AnswererDeps,
): boolean => {
  if (typeof ctx.on !== "function") return false;
  ctx.on("approval/request", makeChannelApprovalAnswerer(deps));
  ctx.on("user-questions/request", makeChannelQuestionAnswerer(deps));
  return true;
};

/** journal 侧的应答面摘要（键名面，无值敏感面）。 */
export const answerPolicySummary = (policy: AnswerPolicy): string => `${policy}（审批与提问两接缝；训练启动类恒暂停）`;

/** 供 journal 记录的常量（防 journal 引用不到包内闭集）。 */
export const TRAINING_LAUNCH_TOOL_NAMES: readonly string[] = [...TRAINING_LAUNCH_APPROVAL_TOOLS];
export const answerLogDirAnchor = (runRoot: string): string => join(runRoot, "answers");

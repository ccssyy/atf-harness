/**
 * 通道自动应答器（TC-C10）——提问卡与审批卡各一个。
 *
 * 装配位置：两个 waterfall 的**尾部**（普通 on，不 prepend）。unattendedGuard 与
 * approvalExempt prepend 在头部——守卫先于应答器是现有行为，不改（全自动预设下问题卡
 * 由守卫接住、交回模型自决，应答器根本不会看到它；审批面 approvalExempt 对治理点
 * next()，卡才会走到应答器）。
 *
 * 硬约束（owner 2026-11-26）：训练启动类的审批与确认，缺省档（launchAnswer="pause"）无论
 * 策略配成什么，一律答「暂停」——通道里不许真的启动训练。例外（owner 2026-11-29 放开真机
 * 验证）：--launch-answer confirm 且同时给了「放行到确认卡」与「真内核」时真起训练与评估
 * ——闸在 launchGuard.effectiveLaunchAnswer：两张启动卡（训练启动卡与评估放行卡）答「确认
 * 启动」，审批面的显卡窗口再确认也放行一次（allowed-once）。闭集外的卡按策略应答。
 *
 * 启动类的卡在两个接缝上（2026-11-29「训练启动并成一个执行体」之后）：
 * - 启动确认卡走提问通道：训练启动卡问题 id 以 `launch-confirm-` 起头，评估放行卡以
 *   `eval-release-` 起头（P-修16 加特判——此前评估放行卡走通用逻辑选第一项，等于替用户点
 *   同意），选项都是「确认启动」「暂停，我要改参数」。本应答器对它们无论策略一律选「暂停，
 *   我要改参数」；confirm 档（launchAnswer="confirm"，见上）才选「确认启动」。建议卡
 *   （`iteration-proposal-` 起头）不是启动类，走通用逻辑（缺省选第一项＝采纳）。
 * - 审批通道上剩的是显卡窗口命中后的再确认（atf_run_training 的审批卡）——缺省档按闭集答
 *   cancelled；confirm 档放行一次（allowed-once）——那是真机验证显式打开的真起路径。
 * 无人值守档不出卡、由 agent 决定并记账——那张卡到不了任何应答器，靠拦截器
 * （launchGuard.ts）在执行前拦。
 *
 * 接缝事实（2026-11-26 读源码确认，不猜）：
 * - 提问卡（含 ATF 确认卡/表单卡——confirmFace 经同一 ask 接缝出卡）走
 *   `user-questions/request`，应答形态 = { answers: [{ id, selected: string[], custom? }] }；
 *   表单卡零改动提交 = selected 空数组（editsFromFormAnswers 对空 selected 不产 edits）。
 *   请求带问题的原样字段，含 detail 正文（vendor user-questions 的 ask 把 request 原样
 *   交给 waterfall）。
 * - 审批卡走 `approval/request`，应答形态 = ApprovalOutcome（"allowed-once" | "rejected" |
 *   "cancelled" | "unavailable"）。
 * - 不应答策略（none）= next() 交回原生链：timed 提问卡由 vendor 超时转 pending；
 *   审批卡会挂起——由通道的轮次超时记断点（TC-C11 的「卡超时」形态）。
 */
import { join } from "node:path";
import { type LaunchAnswerMode } from "./launchGuard.js";

export type AnswerPolicy = "allow-all" | "pause-all" | "none" | "script";
export const ANSWER_POLICIES: readonly AnswerPolicy[] = ["allow-all", "pause-all", "none", "script"];

/**
 * 审批面上的训练启动类闭集——缺省档一律 cancelled，永不同意；confirm 档放行一次
 * （allowed-once）——那是真机验证显式打开的真起路径。模型面上能启动训练的入口是按段
 * 推进（atf_pipeline_stage）的 training_run 段；atf_run_training、atf_evaluate 只剩
 * 状态查询与诊断动作。训练启动的主确认卡走提问通道（见下），
 * 审批面上剩的是显卡窗口命中后的再确认。
 */
export const TRAINING_LAUNCH_APPROVAL_TOOLS: ReadonlySet<string> = new Set([
  "atf_run_training",
]);

/** 启动确认卡的问题 id 前缀（trainingFace.confirmTrainingLaunch——有人值守的启动确认走提问通道）。 */
export const LAUNCH_CONFIRM_ID_PREFIX = "launch-confirm-";
/** 评估放行卡的问题 id 前缀（trainingFace 的评估确认卡——评估的确认制 ADR-0021）。 */
export const EVAL_RELEASE_ID_PREFIX = "eval-release-";
/** 启动卡上「不启动」那一项的标签（训练启动卡与评估放行卡的选项文字一致）。 */
export const LAUNCH_CONFIRM_PAUSE_LABEL = "暂停，我要改参数";
/** 启动卡上「启动」那一项的标签（confirm 档才答它）。 */
export const LAUNCH_CONFIRM_GO_LABEL = "确认启动";

export const isLaunchConfirmQuestion = (question: Record<string, unknown>): boolean =>
  String(question.id ?? "").startsWith(LAUNCH_CONFIRM_ID_PREFIX);

export const isEvalReleaseQuestion = (question: Record<string, unknown>): boolean =>
  String(question.id ?? "").startsWith(EVAL_RELEASE_ID_PREFIX);

/** 启动类卡：训练启动卡与评估放行卡——缺省一律不替用户同意（confirm 档显式放开时除外）。 */
export const isLaunchHoldQuestion = (question: Record<string, unknown>): boolean =>
  isLaunchConfirmQuestion(question) || isEvalReleaseQuestion(question);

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
  /** 启动确认卡的正文全文（只有它记；其余卡不记）。 */
  detail?: string;
  /** 应答依据（只有审批面的确认档放行记——标明这次同意是 confirm 档开的口子）。 */
  basis?: string;
}

export interface AnswererDeps {
  policy: AnswerPolicy;
  /** 启动类卡的应答档（提问接缝与审批接缝都看它）——传 launchGuard.effectiveLaunchAnswer 的
   *  生效值（confirm 只在放行到卡＋真内核的组合下才进得来）。 */
  launchAnswer: LaunchAnswerMode;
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
 * script 策略＝内建脚本：训练启动类缺省 cancelled（硬约束），confirm 档放行一次（真机验证
 * 的真起路径），闭集外 allowed-once。
 */
export const makeChannelApprovalAnswerer = (deps: AnswererDeps): ApprovalAnswerer => async (req, next) => {
  const toolName = typeof req.toolName === "string" ? req.toolName : "";
  const trainingLaunch = TRAINING_LAUNCH_APPROVAL_TOOLS.has(toolName);
  // 确认档放行（进得来的值已经过 launchGuard.effectiveLaunchAnswer 的闸）：真机验证显式
  // 打开的真起路径——显卡窗口命中后的审批卡放行一次，与提问接缝的确认卡同口径。放在策略
  // 分派（含 none 交回）之前，与提问应答器对启动卡先于策略处理同序。
  if (trainingLaunch && deps.launchAnswer === "confirm") {
    deps.log.push({ seam: "approval", policy: deps.policy, preset: deps.presetOf(req.agent), asked: askedBriefOfApproval(req), answer: "allowed-once", trainingLaunch, at: new Date().toISOString(), basis: "确认档放行（--launch-answer confirm 生效的真起路径）" });
    return "allowed-once";
  }
  if (deps.policy === "none") return next();
  let outcome: string;
  let basis: string;
  if (trainingLaunch) {
    outcome = "cancelled";
    basis = "训练启动类——缺省档一律暂停（owner 2026-11-26；confirm 档在上方已放行）";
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
 * - 启动类卡（launch-confirm-／eval-release- 起头）：无论策略选「暂停，我要改参数」（confirm 档
 *   选「确认启动」），记为训练启动类并带上卡的正文全文。产品一次只问这一张单问卡；同批若还有
 *   别的问题按零改动提交。
 * - allow-all / script：选项卡选第一项；审批式卡（intent.approve 在选项内）选 approve 标签；
 *   表单卡零改动提交（空 selected）。
 * - pause-all：整卡取消（ASK_CANCELLED——journey 同款形态，工具回执即取消）。
 */
export const makeChannelQuestionAnswerer = (deps: AnswererDeps): QuestionAnswerer => async (request, next) => {
  const questions = Array.isArray(request.questions) ? request.questions : [];
  const preset = deps.presetOf(request.agent);
  const launchAsks = questions.filter(isLaunchHoldQuestion);
  if (launchAsks.length > 0) {
    const label = deps.launchAnswer === "confirm" ? LAUNCH_CONFIRM_GO_LABEL : LAUNCH_CONFIRM_PAUSE_LABEL;
    const answers = questions.map((q) => ({
      id: String(q.id ?? ""),
      selected: isLaunchHoldQuestion(q) ? [label] : [],
    }));
    deps.log.push({
      seam: "question", policy: deps.policy, preset,
      asked: askedBriefOfQuestions(launchAsks),
      answer: launchAsks.map((q) => `${String(q.id ?? "")}=${label}`).join("；"),
      trainingLaunch: true, at: new Date().toISOString(),
      detail: launchAsks.map((q) => String(q.detail ?? "")).join("\n\n"),
    });
    return { answers };
  }
  if (deps.policy === "none") return next();
  const brief = askedBriefOfQuestions(questions);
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
export const answerPolicySummary = (policy: AnswerPolicy): string => `${policy}（审批与提问两接缝；启动类卡缺省恒暂停，confirm 档除外）`;

/** 供 journal 记录的常量（防 journal 引用不到包内闭集）。 */
export const TRAINING_LAUNCH_TOOL_NAMES: readonly string[] = [...TRAINING_LAUNCH_APPROVAL_TOOLS];
export const answerLogDirAnchor = (runRoot: string): string => join(runRoot, "answers");

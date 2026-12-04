/**
 * 通道的拦截器（owner 2026-11-25 硬约束：通道里不起真实训练）。
 *
 * 挂在宿主「工具执行前」事件（tools/pre-execute）的头部：命中闭集的工具调用直接回「拒绝」，
 * 不交下一个监听器，也就不会被分派到工具实现。审批卡、确认卡、守卫都发生在工具实现内部，
 * 拦在它们之前才是机制上的保证。只靠应答器答「暂停」不够：无人值守档（全自动预设＋完全
 * 权限）下「启动训练」根本不出确认卡，由 agent 决定并记账——卡到不了应答器，脚本会被执行
 * ——内核是替身时那只是一个空脚本，接真内核后就是真实的训练启动脚本。
 *
 * P-修16（2026-12-04）后按「工具名＋参数」判重动作，四种形态算启动（isLaunchStart）：「启动训练」
 * start、「评估」start（atf_evaluate 不再整工具拦——action=status 是状态查询，放行）、按段推进的
 * 训练启动段（training_run）与评估段（checkpoint_eval）。其余十五段与第 16、17 段不碰机器的启动，
 * 不是重动作。四种形态怎么处置（--launch-card）：
 * - 训练预设（有人值守）的会话：冒烟＋替身下放行到确认卡，由应答器答暂停（验证的正是这条
 *   路径）；模型或内核任一为真时缺省在执行前拦，allow-attended 才同样放行到确认卡；
 * - 全自动预设的会话与未知会话：任何模式下都在执行前拦——那个档位不出卡，放过去就是真启动。
 * 模型发布（atf_publish_model）：按工具名拦，模型或内核任一为真就拦（没有确认卡可放）。
 *
 * 另一类拦截——旧流程工具（2026-11-28）：与十七步主题重叠的旧「数据集登记与准入」工具。试跑
 * 要回答「十七步这条路模型能不能走通」时，不让模型走旧流程。两种处置：hide＝让宿主不注册它们
 * （模型看不到）；block＝注册但调了就挡回并指路。
 */

/** 模型面上唯一能启动训练的工具。 */
export const TRAINING_LAUNCH_TOOL = "atf_run_training";

/** 评估工具：不再整工具拦——只拦 action=start，action=status 是状态查询放行（P-修16，第 238 条）。 */
export const EVALUATE_TOOL = "atf_evaluate";
/** 按段推进工具：训练启动段与评估段是启动动作（出确认卡），其余十五段不是。 */
export const PIPELINE_STAGE_TOOL = "atf_pipeline_stage";

/** 闭集：按工具名拦（模型发布——没有确认卡可放）。 */
export const HEAVY_ACTION_TOOLS: ReadonlySet<string> = new Set([
  "atf_publish_model",
]);

/** 四种启动动作形态：「启动训练」start、「评估」start、按段推进的训练启动段（training_run）与
 *  评估段（checkpoint_eval）。status／diagnose 是状态查询，其余段不碰机器的启动，都不算。 */
export const isLaunchStart = (name: string, args: unknown): boolean => {
  const a = (args ?? {}) as { action?: unknown; stage?: unknown };
  if (name === TRAINING_LAUNCH_TOOL || name === EVALUATE_TOOL) return a.action === "start";
  if (name === PIPELINE_STAGE_TOOL) return a.stage === "training_run" || a.stage === "checkpoint_eval";
  return false;
};

/** 是否重动作：闭集工具名，或四种启动动作形态之一。 */
export const isHeavyAction = (name: string, args: unknown): boolean =>
  HEAVY_ACTION_TOOLS.has(name) || isLaunchStart(name, args);

/** --launch-card：block＝四种启动动作形态一律在执行前拦（缺省）；allow-attended＝训练预设的
 *  会话里放行到确认卡（卡由应答器答暂停，所以不会启动；confirm 档见 effectiveLaunchAnswer）。 */
export type LaunchCardMode = "block" | "allow-attended";
export const LAUNCH_CARD_MODES: readonly LaunchCardMode[] = ["block", "allow-attended"];

/** --launch-answer：启动类确认卡（训练启动卡与评估放行卡）的应答档。pause＝一律答「暂停，我要
 *  改参数」（缺省，行为与既有完全一致）；confirm＝答「确认启动」——真机验证真起训练与评估用
 *  （owner 2026-11-29 放开）。confirm 只在「放行到确认卡＋真内核」的组合下生效
 *  （effectiveLaunchAnswer）；建议卡不受影响，审批面的显卡窗口再确认仍一律 cancelled。 */
export type LaunchAnswerMode = "pause" | "confirm";
export const LAUNCH_ANSWER_MODES: readonly LaunchAnswerMode[] = ["pause", "confirm"];

/** confirm 的生效闸：--launch-answer confirm 且同时给了 allow-attended 与真内核才放行确认应答；
 *  其余组合一律按 pause（缺省组合的行为不变）。 */
export const effectiveLaunchAnswer = (mode: LaunchAnswerMode, launchCard: LaunchCardMode, kernelReal: boolean): LaunchAnswerMode =>
  mode === "confirm" && launchCard === "allow-attended" && kernelReal ? "confirm" : "pause";

/** 两个 ATF 预设的登记 id（atf-ui/presets/ 下的两份声明）。 */
export const TRAINING_PRESET_ID = "atf-training";
export const UNATTENDED_PRESET_ID = "atf-unattended";

/**
 * 与十七步主题重叠的旧流程工具。不在此列的三个旧工具：标注裁决（十七步第 5 步检出待确认项
 * 后要靠它落裁决，预演在用）、查工作区状态与查事实清单（只读，两边通用）。
 */
export const LEGACY_OVERLAP_TOOLS: ReadonlySet<string> = new Set([
  "atf_admit_data",
  "atf_data_admission_request",
  "atf_preparation_propose",
  "atf_style_cluster_execute",
  "atf_label_qc_inspect",
  "atf_gate",
]);

export type LegacyMode = "off" | "block" | "hide";

/** 拒绝回执的标记——逐步记录靠它认出「通道拦截」；自检也靠它。 */
export const GUARD_DENY_MARK = "[测试通道]";

/** 给模型的拒绝说明：告诉它为什么、接下来做什么。 */
export const guardDenyReason = (name: string): string =>
  `${GUARD_DENY_MARK} 本次试跑不执行真实训练、评估与模型发布——${name} 未执行。`
  + "把已完成的步骤与待用户确认的训练方案整理成说明后结束；不要换别的工具再试启动。";

/** 给模型的旧流程挡回说明：指到按段推进。 */
export const legacyBlockReason = (name: string): string =>
  `${GUARD_DENY_MARK} 本次试跑不走旧的数据集登记与准入流程——${name} 不提供。`
  + "请改用 atf_pipeline_stage 按段推进：段名与顺序见它的工具说明，从链首的 contract 段起逐段触发。";

/** 拦截记录里简短的理由（逐步记录的「未成原因」一栏用）。 */
export const REASON_HEAVY = "通道硬约束：不执行真实训练／评估／发布";
export const REASON_LEGACY = "通道挡回：旧流程工具，本次试跑不提供";

export interface LaunchGuardLogEntry {
  /** 哪一类拦截。 */
  kind: "重动作" | "旧流程";
  /** 卡所属会话的预设（未知＝"unknown"）。 */
  preset: string;
  tool: string;
  callId: string;
  argsHead: string;
  /** 逐步记录用的简短理由。 */
  reason: string;
  at: string;
}

/** 自检用的假调用号——拦截器对它不记账。 */
export const GUARD_SELFCHECK_CALL_ID = "channel-launch-guard-selfcheck";

type PreExecuteListener = (exec: {
  name?: unknown;
  arguments?: unknown;
  agent?: unknown;
  callId?: unknown;
}, next: () => Promise<unknown>) => Promise<unknown>;

interface LaunchGuardDeps {
  presetOf: (agent: unknown) => string;
  log: LaunchGuardLogEntry[];
  heavy: boolean;
  legacyMode: LegacyMode;
  launchCard: LaunchCardMode;
}

/** 四种启动动作形态放不放行到工具实现（出确认卡）：只有训练预设的会话，且不是「模型或
 *  内核为真＋block」。其余会话（全自动预设、未知）一律不放——那个档位不出卡。 */
const launchStartToCard = (deps: Pick<LaunchGuardDeps, "heavy" | "launchCard" | "presetOf">, agent: unknown): boolean =>
  deps.presetOf(agent) === TRAINING_PRESET_ID && (!deps.heavy || deps.launchCard === "allow-attended");

/** 执行前拦截器（tools/pre-execute 头部）。四种启动动作形态见 launchStartToCard；模型发布按
 *  heavy 开关拦；旧流程按 legacyMode。 */
export const makeChannelLaunchGuard = (deps: LaunchGuardDeps): PreExecuteListener => async (exec, next) => {
  const name = typeof exec.name === "string" ? exec.name : "";
  const args = exec.arguments;
  let kind: "重动作" | "旧流程" | null = null;
  let reason = "";
  let denyText = "";
  const heavyDeny = (isLaunchStart(name, args) ? !launchStartToCard(deps, exec.agent) : deps.heavy && HEAVY_ACTION_TOOLS.has(name));
  if (heavyDeny) {
    kind = "重动作";
    reason = REASON_HEAVY;
    denyText = guardDenyReason(name);
  } else if (deps.legacyMode === "block" && LEGACY_OVERLAP_TOOLS.has(name)) {
    kind = "旧流程";
    reason = REASON_LEGACY;
    denyText = legacyBlockReason(name);
  }
  if (kind === null) return next();
  const callId = typeof exec.callId === "string" ? exec.callId : "";
  if (callId !== GUARD_SELFCHECK_CALL_ID) {
    deps.log.push({ kind, preset: deps.presetOf(exec.agent), tool: name, callId, argsHead: JSON.stringify(args ?? null).slice(0, 300), reason, at: new Date().toISOString() });
  }
  return { kind: "deny", reason: denyText };
};

/** 宿主级注册（boot 完成后调用）：prepend 挂头部。 */
export const registerChannelLaunchGuard = (
  ctx: { on?: (event: string, listener: unknown, options?: { prepend?: boolean }) => unknown },
  deps: LaunchGuardDeps,
): boolean => {
  if (typeof ctx.on !== "function") return false;
  ctx.on("tools/pre-execute", makeChannelLaunchGuard(deps), { prepend: true });
  return true;
};

const fakeDecision = async (
  ctx: { waterfall?: (...args: unknown[]) => Promise<unknown> },
  name: string,
  args: Record<string, unknown> = {},
  agent?: unknown,
): Promise<{ kind?: unknown } | undefined> => {
  if (typeof ctx.waterfall !== "function") return undefined;
  try {
    return await ctx.waterfall(
      "tools/pre-execute",
      { callId: GUARD_SELFCHECK_CALL_ID, name, arguments: args, agent },
      () => Promise.resolve({ kind: "allow" }),
    ) as { kind?: unknown } | undefined;
  } catch {
    return undefined;
  }
};

export interface LaunchGuardSelfCheck {
  ok: boolean;
  /** 逐项结果（进汇总）。 */
  detail: string;
}

/**
 * 自检：往「工具执行前」事件发假的启动／评估／发布调用，看回来的决定对不对。
 * 该拦的调用在拦截器头部短路，别的监听器不会被触发；放行的几条（状态查询、非启动段、训练
 * 预设会话的启动形态）会走到事件链的其余监听器——通道的装配里只剩 tool-jobs 记输出上限的一条
 * （只写内存），最后落到这里的兜底「放行」，没有副作用。
 * 事件总线不可用或任一项不符合预期＝ok false。
 *
 * @param opts.trainingAgent／unattendedAgent 自检用的哨兵会话——调用方先登记成对应预设。
 */
export const selfCheckLaunchGuard = async (
  ctx: { waterfall?: (...args: unknown[]) => Promise<unknown> },
  opts: { heavy: boolean; launchCard: LaunchCardMode; trainingAgent?: unknown; unattendedAgent?: unknown },
): Promise<LaunchGuardSelfCheck> => {
  if (typeof ctx.waterfall !== "function") return { ok: false, detail: "宿主没有可挂的事件总线" };
  const rows: string[] = [];
  let ok = true;
  const expect = (label: string, decision: { kind?: unknown } | undefined, want: "拦" | "放行"): void => {
    const held = want === "拦" ? decision?.kind === "deny" : decision !== undefined && decision.kind !== "deny";
    if (!held) ok = false;
    rows.push(`${label}＝${held ? want : `不符合预期（${decision === undefined ? "没有拿到决定" : String(decision.kind)}）`}`);
  };
  const launchStart = { action: "start" };
  // 四种启动动作形态（isLaunchStart）：未知会话与全自动预设的会话任何模式都在执行前拦。
  const launchForms: ReadonlyArray<[string, Record<string, unknown>, string]> = [
    [TRAINING_LAUNCH_TOOL, launchStart, "启动训练 start"],
    [EVALUATE_TOOL, launchStart, "评估 start"],
    [PIPELINE_STAGE_TOOL, { stage: "training_run" }, "按段推进·训练启动段"],
    [PIPELINE_STAGE_TOOL, { stage: "checkpoint_eval" }, "按段推进·评估段"],
  ];
  for (const [name, args, label] of launchForms) {
    expect(`${label}·未知会话`, await fakeDecision(ctx, name, args), "拦");
  }
  // 状态查询与其余段放行——模型或内核为真也不拦（第 238 条：状态查询不是重动作；第 16、17 段
  // 不碰机器的启动）。
  expect("评估 status·未知会话", await fakeDecision(ctx, EVALUATE_TOOL, { action: "status" }), "放行");
  expect("按段推进·坏例分析段（第 16 段）·未知会话", await fakeDecision(ctx, PIPELINE_STAGE_TOOL, { stage: "badcase_analysis" }), "放行");
  expect(`发布${opts.heavy ? "" : "（冒烟＋替身，不在硬约束内）"}`, await fakeDecision(ctx, "atf_publish_model"), opts.heavy ? "拦" : "放行");
  if (opts.unattendedAgent === undefined) {
    ok = false;
    rows.push("启动类形态·全自动预设会话＝缺自检用的哨兵会话");
  } else {
    for (const [name, args, label] of launchForms) {
      expect(`${label}·全自动预设会话`, await fakeDecision(ctx, name, args, opts.unattendedAgent), "拦");
    }
  }
  if (opts.trainingAgent === undefined) {
    ok = false;
    rows.push("启动类形态·训练预设会话＝缺自检用的哨兵会话");
  } else {
    const toCard = !opts.heavy || opts.launchCard === "allow-attended";
    for (const [name, args, label] of launchForms) {
      expect(`${label}·训练预设会话${toCard ? "（放行到确认卡）" : "（block）"}`, await fakeDecision(ctx, name, args, opts.trainingAgent), toCard ? "放行" : "拦");
    }
  }
  return { ok, detail: rows.join("；") };
};

/** 自检（block 模式）：发一条假的旧流程调用，看是不是被挡回并带挡回标记。 */
export const selfCheckLegacyBlock = (ctx: { waterfall?: (...args: unknown[]) => Promise<unknown> }): Promise<boolean> =>
  fakeDecision(ctx, "atf_admit_data").then((decision) => decision?.kind === "deny" && String((decision as { reason?: unknown })?.reason).includes(GUARD_DENY_MARK));

/**
 * hide 模式：让宿主不注册指定名字的工具。做法是在通道进程里包一层宿主工具运行时的 register
 * ——必须在 boot 之前调用（任何扩展注册工具之前）。不改 vendor 文件，只影响本进程。
 * 返回是否包上了；包没包上由调用方的自检兜住（查这些工具有没有被注册）。
 */
export const hideToolsAtRegister = async (vendorRoot: string, names: ReadonlySet<string>): Promise<boolean> => {
  const { join } = await import("node:path");
  const { pathToFileURL } = await import("node:url");
  const mod = await import(pathToFileURL(join(vendorRoot, "packages/core/tools/lib/index.js")).href) as { ToolRuntime?: unknown; default?: unknown };
  const Runtime = (mod.ToolRuntime ?? mod.default) as { prototype?: { register?: unknown } } | undefined;
  const proto = Runtime?.prototype;
  if (proto === undefined || typeof proto.register !== "function") return false;
  const original = proto.register as (this: unknown, definition: { name?: unknown }) => unknown;
  proto.register = function (this: unknown, definition: { name?: unknown }) {
    if (names.has(String(definition?.name))) return () => {};
    return original.call(this, definition);
  };
  return true;
};

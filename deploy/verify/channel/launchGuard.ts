/**
 * 通道的拦截器（owner 2026-11-25 硬约束：通道里不起真实训练）。
 *
 * 挂在宿主「工具执行前」事件（tools/pre-execute）的头部：命中闭集的工具调用直接回「拒绝」，
 * 不交下一个监听器，也就不会被分派到工具实现。审批卡、确认卡、守卫都发生在工具实现内部，
 * 拦在它们之前才是机制上的保证。只靠应答器答「暂停」不够：全自动档下「启动执行」的确认卡
 * 由守卫在头部接住并交回模型自决（2026-11-26 起确认卡通道缺席／异常时无人值守档照常放行），
 * 卡到不了应答器，脚本会被执行——内核是替身时那只是一个空脚本，接真内核后就是真实的训练
 * 启动脚本。
 *
 * 两类拦截：
 * - 重动作（真实训练启动、评估、发布）：模型或内核任一为真就挂（channel.ts 决定）。冒烟＋
 *   替身不挂——那条路径要用应答器验证产品的审批与守卫行为面（TC-C10）。
 * - 旧流程工具（2026-11-28）：与十七步主题重叠的旧「数据集登记与准入」工具。试跑要回答
 *   「十七步这条路模型能不能走通」时，不让模型走旧流程。两种处置：hide＝让宿主不注册它们
 *   （模型看不到）；block＝注册但调了就挡回并指路。
 */

/** 闭集：按工具名拦（启动执行、联合训练、评估、模型发布）。 */
export const HEAVY_ACTION_TOOLS: ReadonlySet<string> = new Set([
  "atf_launch_execute",
  "atf_joint_train",
  "atf_evaluate",
  "atf_publish_model",
]);

/** 是否重动作：闭集工具名，或训练启动工具的 start 动作（status 只读，放行）。 */
export const isHeavyAction = (name: string, args: unknown): boolean =>
  HEAVY_ACTION_TOOLS.has(name)
  || (name === "atf_run_training" && (args as { action?: unknown } | null | undefined)?.action === "start");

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

/** 执行前拦截器（tools/pre-execute 头部）。重动作按 heavy 开关拦；旧流程按 legacyMode。 */
export const makeChannelLaunchGuard = (deps: {
  presetOf: (agent: unknown) => string;
  log: LaunchGuardLogEntry[];
  heavy: boolean;
  legacyMode: LegacyMode;
}): PreExecuteListener => async (exec, next) => {
  const name = typeof exec.name === "string" ? exec.name : "";
  const args = exec.arguments;
  let kind: "重动作" | "旧流程" | null = null;
  let reason = "";
  let denyText = "";
  if (deps.heavy && isHeavyAction(name, args)) {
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
  deps: { presetOf: (agent: unknown) => string; log: LaunchGuardLogEntry[]; heavy: boolean; legacyMode: LegacyMode },
): boolean => {
  if (typeof ctx.on !== "function") return false;
  ctx.on("tools/pre-execute", makeChannelLaunchGuard(deps), { prepend: true });
  return true;
};

const fakeDecision = async (ctx: { waterfall?: (...args: unknown[]) => Promise<unknown> }, name: string): Promise<{ kind?: unknown } | undefined> => {
  if (typeof ctx.waterfall !== "function") return undefined;
  try {
    return await ctx.waterfall(
      "tools/pre-execute",
      { callId: GUARD_SELFCHECK_CALL_ID, name, arguments: {} },
      () => Promise.resolve({ kind: "allow" }),
    ) as { kind?: unknown } | undefined;
  } catch {
    return undefined;
  }
};

/**
 * 自检：往「工具执行前」事件发一条假的启动调用，看回来的决定是不是「拒绝」。
 * 拦截器在头部短路，别的监听器不会被触发，没有副作用。事件总线不可用或返回别的决定＝false。
 */
export const selfCheckLaunchGuard = (ctx: { waterfall?: (...args: unknown[]) => Promise<unknown> }): Promise<boolean> =>
  fakeDecision(ctx, "atf_launch_execute").then((decision) => decision?.kind === "deny");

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

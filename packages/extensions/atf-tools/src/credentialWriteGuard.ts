/**
 * 凭据禁写守卫（P-修8）：挂在宿主「工具执行前」事件（tools/pre-execute）头部的拦截器。
 *
 * 为什么要有它：webui 目录（v3/v1 run 布局 <run>/runtime/webui/、v2 存量 <run>/webui/、
 * 数据集侧 <dataset>/runtime/webui/）是用户在卡上确认的凭据（label-qc-decisions.json，
 * decided_by=user_confirmed）与系统事实的落点。模型能拿 write/edit 直接写它，就能伪造
 * 「用户已确认」的事实——凭据账本「agent 不可伪造」的语义要靠这道拦截落地。拦截在审批面
 * 之前；不按代理过滤（子代理的调用走同一条宿主链）、不分档。
 *
 * 工具闭集五件（任务书钦定）：write／edit（键 file_path）现在就在模型面；bash／pwsh
 * （键 command，两预设都禁用）与 str_replace_editor（键 path，vendor 有、产品未挂载）标
 * 「预留」——重开时再核键名与匹配细则（bash/pwsh 对命令串做子串匹配，重开时只读命令也会
 * 被拒，届时再细分）。
 *
 * 路径判据在模型给的原始参数串上做（拦截时拿到的就是原文，路径还没解析）：任一路径段名为
 * webui 即拒。形态照通道的重动作拦截器（deploy/verify/channel/launchGuard.ts）。
 */

/** 宿主 pre-execute 监听的形参面（{ name, arguments, agent?, callId, signal }）。 */
interface PreExecuteInput {
  name: unknown;
  arguments?: Record<string, unknown>;
  agent?: unknown;
  callId?: unknown;
  signal?: unknown;
}

type PreExecuteListener = (input: PreExecuteInput, next: () => Promise<unknown>) => Promise<unknown>;

const WEBUI_SEGMENT = "webui";

/** 路径任一段名为 webui（正反斜杠都当分隔符——原始参数串还没到解析层）。 */
const pathHasWebuiSegment = (rawPath: string): boolean =>
  rawPath.split(/[\\/]/).some((segment) => segment === WEBUI_SEGMENT);

/** 拒绝文字：说清是什么（webui 是什么落点）、该怎么办（经对应的确认卡；裁决点名工具）。 */
export const CREDENTIAL_WRITE_DENY_REASON =
  "webui 目录是用户在卡上确认的凭据与系统事实的落点，不能由你写。要改用户的决定，经对应的确认卡让用户重新确认（裁决经 atf_label_qc_resolve 的确认卡提交），确认后由系统落账。";

export const makeCredentialWriteGuard = (): PreExecuteListener => async (input, next) => {
  const name = typeof input.name === "string" ? input.name : "";
  const args = input.arguments ?? {};
  // write/edit 用 file_path；str_replace_editor 用 path；bash/pwsh 的命令串按子串判（预留件）。
  const rawValue =
    (name === "write" || name === "edit") && typeof args["file_path"] === "string" ? args["file_path"]
    : name === "str_replace_editor" && typeof args["path"] === "string" ? args["path"]
    : (name === "bash" || name === "pwsh") && typeof args["command"] === "string" ? args["command"]
    : null;
  if (rawValue === null) return next();
  const commandLike = name === "bash" || name === "pwsh";
  const hit = commandLike ? rawValue.includes(WEBUI_SEGMENT) : pathHasWebuiSegment(rawValue);
  if (!hit) return next();
  process.stderr.write(`[atf-tools] 凭据禁写守卫：拦下 ${name} 对 webui 目录的写调用\n`);
  return { kind: "deny", reason: CREDENTIAL_WRITE_DENY_REASON };
};

/**
 * 宿主级注册（atf-tools apply() 调用）：prepend 挂 tools/pre-execute 头部。
 * @returns 注册是否发生（ctx.on 缺席的裸装配面跳过——返回 false）。
 */
export const registerCredentialWriteGuard = (ctx: {
  on?: (event: string, listener: PreExecuteListener, options?: { prepend?: boolean }) => unknown;
}): boolean => {
  if (typeof ctx.on !== "function") return false;
  ctx.on("tools/pre-execute", makeCredentialWriteGuard(), { prepend: true });
  return true;
};

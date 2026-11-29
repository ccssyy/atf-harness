


/**
 * 工作区工具面（批 3「创作执行面」§一/§二/§三，DDL 关键路径）——
 * 把既有工作区能力（T0 写 / 受控执行 / skills 读 / G5 后受控启动）包成模型面工具。
 *
 * 边界纪律（设计要点《ATF-Harness_批3创作执行面_设计要点_DDL合并门_20260922.md》）：
 * - INV-D：模型发 tool_call（LlmDecision 闭集零改动），工作区动作在 harness 侧本地 handler
 *   执行——脚本指令类型不进模型面；脚本专用步骤轨（scenario.ts）零改动，两轨并存；
 * - 审批策略：atf_scratch_write / atf_scratch_exec 已退役（B类-A，2026-11-23，改 vendor bash）；
 *   atf_skill_read 免审批（纯读）；
 * - 产物只经既有晋升闸 A 进 artifacts（本批无模型面 promote，登记 backlog）；
 * - 注册隔离：本文件工具**不进** TOOL_DEFINITIONS（bridge 方法面零 diff）——经
 *   ToolRegistry.createWithWorkspaceTools() 只在 TUI/resume 装配；MCP/ACP 仍 7 工具（零风险）。
 * - 本地 handler 终态只产出 executed / rejected：基础设施故障折算 rejected（结构化回填，
 *   模型可如实转述——failed 会终局 run，不用于可转述的环境缺口）。
 */
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { join } from "node:path";
/** 目标是否在根内（realpath 归一；原 fileRoots 的纯函数，B5 后内联）。 */
const withinRootOf = (
  path: string,
  root: string,
  realpath: (value: string) => string | null,
): boolean => {
  const normalize = (value: string): string => {
    const resolved = (realpath(value) ?? value).replace(/\/+$/, "");
    return resolved === "" ? "/" : resolved;
  };
  const target = normalize(path);
  const base = normalize(root);
  if (base === "/") return target.startsWith("/");
  return target === base || target.startsWith(base + "/");
};
import { safeScratchPath } from "@atf/dsh-atf-core";
import {
  KERNEL_ERROR_FACE_CODES,
  kernelErrorEnvelopeCode,
  replaceKernelErrorFace,
} from "@atf/dsh-atf-core";
import {
  createExperimentInWorkspace,
  resolveDshHome,
  type CreateExperimentOutcome,
} from "../../../../src/core/workspace/workspaceRegistry.js";
import { candidateDigestFromText, collectConfirmReport, unproducedFieldsFromCandidateText, type ConfirmRequestBody } from "@atf/dsh-atf-core";
import { type SchemaNode } from "./canonical.js";
import { type ToolDefinition } from "./toolDefinition.js";

const HEX64 = "^[0-9a-f]{64}$";

/** 本地工具宿主（TUI/resume 装配；测试注入临时目录）。 */
export interface LocalToolHost {
  /** 当前 run 的 scratch 绝对路径（T0 区；一切写与执行的落点） */
  scratchDir: string;
  /** D115：当前 run 目录绝对路径（run 树启动件解析与就绪检测的根；缺席＝仅 scratch 形态
   *  （TUI/resume 既有装配），run 树形态入口如实拒绝并指路） */
  runDir?: string;
  /** pin 内核 checkout 根（PYTHONPATH=<kernelDir>/src；skills 白名单根） */
  kernelDir: string;
  /** 执行 env HOME（对端隔离 home 同源——内核配置根/放行账本落点） */
  home: string;
  /** 对端同源基础 env（ATF_WORKSPACE_ROOT / ATF_SKILLS_AUTO_INSTALL 等） */
  baseEnv: Record<string, string>;
  /** python3 解释器覆盖（测试；缺省自动探测） */
  pythonPath?: string;
  /** A7 身份注入：会话 id（框架层每 execute 注入——消歧/绑定/状态三面共用；
   *  缺省缺席＝消歧回落既有解析，不猜身份） */
  sessionId?: string;
  /** launch.sh 执行等待上限覆盖（测试；缺省 120s，未退出不杀） */
  launchWaitMs?: number;
  /** DSH 家（目录结构 v1 工具链：注册表/会话桶定位根）。web 桥装配注入（DSH_HOME env
   *  同源）；缺席时 handler 回退 env→~/.dsh 解析链（与 vendor home-paths 缺省一致）。 */
  dshHome?: string;
  /** 实例根（ATF_INSTANCE_ROOT 同源）。准入/落点判定用；缺席＝非实例形态，定域校验不启用
   *  （fail-open——不做无据约束）。 */
  instanceRoot?: string;
}

/** 本地 handler 终态（无 failed——环境缺口一律结构化 rejected，模型可转述；见文件头）。 */
export type LocalToolResult =
  | { kind: "executed"; result: unknown }
  | { kind: "rejected"; reason: string; detail?: unknown };

export type LocalToolHandler = (params: unknown, host: LocalToolHost) => Promise<LocalToolResult>;

const rejected = (reason: string, detail?: unknown): LocalToolResult => ({ kind: "rejected", reason, detail });

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// ---------------------------------------------------------------- 工具定义


const SCRATCH_WRITE_CANONICAL: SchemaNode = {
  type: "object",
  required: ["ok", "path", "bytes", "sha256"],
  properties: {
    ok: { const: true },
    path: { type: "string" },
    bytes: { type: "integer" },
    sha256: { type: "string", pattern: HEX64 },
  },
};


const SCRATCH_EXEC_CANONICAL: SchemaNode = {
  type: "object",
  required: ["ok", "timed_out", "stdout", "stdout_truncated", "stderr_tail", "duration_ms"],
  properties: {
    ok: { const: true },
    exit_code: { type: "integer", optional: true },
    timed_out: { type: "boolean" },
    stdout: { type: "string" },
    stdout_truncated: { type: "boolean" },
    stderr_tail: { type: "string" },
    duration_ms: { type: "integer" },
    launch_ready: { type: "object", optional: true, strict: false },
    note: { type: "string", optional: true, description: "D71：命中码的人话文案（含业务描述与下一步；散文零内部码）。D77：完整码不再进返回体——对账面＝scratch 观测账（known_code 行），不是模型可见返回体" },
  },
};


const SKILL_READ_CANONICAL: SchemaNode = {
  type: "object",
  required: ["ok"],
  properties: {
    ok: { const: true },
    skills: {
      type: "array",
      optional: true,
      items: {
        type: "object",
        required: ["name", "description"],
        properties: { name: { type: "string" }, description: { type: "string" } },
      },
    },
    skill: { type: "string", optional: true },
    body: { type: "string", optional: true },
    references: { type: "array", optional: true, items: { type: "string" } },
    file: { type: "string", optional: true },
    truncated: { type: "boolean", optional: true },
  },
};

/** ask_user_for_input 参数（F5 4.1 confirm 型；本批唯一 kind=confirm，其余 fail-closed）。 */
const ASK_USER_PARAMS: SchemaNode = {
  type: "object",
  required: ["kind", "candidate_ref"],
  properties: {
    kind: { enum: ["confirm"], description: "请示类型：confirm＝抽取契约发布确认（渲染确认报告卡面，经问答轨落账后发确认凭据）" },
    title: { type: "string", optional: true, description: "卡面标题（缺省「抽取契约发布确认」）" },
    candidate_ref: {
      type: "string",
      description: "候选契约 JSON 文件（scratch 内相对路径；candidate_digest 由 harness 对该文件复算——模型自报摘要不采信，内核侧亦会复算 fail-closed）",
    },
    report_ref: { type: "string", optional: true, description: "确认报告文件（scratch 内相对路径；build_contract_confirmation_report.py 产物——inline 字段缺项时由此补齐）" },
    prompt_texts: { type: "array", optional: true, items: { type: "string" }, description: "inline 形态：Prompt 实文（与报告文件二选一并集；inline 优先）" },
    field_ids: { type: "array", optional: true, items: { type: "string" }, description: "inline 形态：字段序（顺序敏感；空心卡面拒绝渲染）" },
    field_groups: { type: "array", optional: true, items: { type: "string" }, description: "inline 形态：字段分组（可选）" },
    coordinate_policy: { type: "string", optional: true, description: "inline 形态：坐标策略声明（如 pixel）" },
  },
};

const ASK_USER_CANONICAL: SchemaNode = {
  type: "object",
  required: ["ok", "kind", "candidate_ref", "candidate_digest", "report"],
  properties: {
    ok: { const: true },
    kind: { const: "confirm" },
    candidate_ref: { type: "string" },
    candidate_digest: { type: "string", pattern: HEX64, description: "harness 对候选文件复算的规范化 sha256（确认对象绑定）" },
    report: { type: "object", strict: false, description: "确认报告投影（prompt_texts/field_ids/field_groups/coordinate_policy）" },
    // user_confirmation 由 runner 在问答轨 granted 后合成并入（by/at 取自应答事件、
    // approval_ref=approval_session_id）——handler 层不产凭据（无账面访问权）。
    user_confirmation: { type: "object", optional: true, strict: false },
    approval_session_id: { type: "string", optional: true },
  },
};

/** atf_create_experiment 参数（目录结构 v1：实验是工作区内一等实体）。 */
const CREATE_EXPERIMENT_PARAMS: SchemaNode = {
  type: "object",
  required: ["workspace_path", "experiment_name"],
  properties: {
    workspace_path: {
      type: "string",
      description: "工作区根目录绝对路径（用户任意位置；目录必须已存在——本工具不代建顶层目录）。身份文件 .atf/workspace.json 缺席时自动初始化",
    },
    experiment_name: {
      type: "string",
      description: "实验名 slug（[a-z0-9][a-z0-9-]*）：小写字母或数字开头，仅含小写字母/数字/连字符；实验目录为 experiments/<YYYYMMDD>-<名>/",
    },
  },
};

const CREATE_EXPERIMENT_CANONICAL: SchemaNode = {
  type: "object",
  required: ["ok", "workspace_path", "workspace_id", "experiment_dir", "experiment_id", "experiment_name", "registry_status", "experiments_count"],
  properties: {
    ok: { const: true },
    workspace_path: { type: "string" },
    workspace_id: { type: "string", description: "工作区身份 id（uuid，永不改变）" },
    experiment_dir: { type: "string", description: "实验根目录绝对路径（含 experiment.json 与 runs/）" },
    experiment_id: { type: "string" },
    experiment_name: { type: "string" },
    registry_status: { enum: ["already_registered", "pending_registration"] },
    registry_note: { type: "string", optional: true, description: "pending_registration 时的指路文案（在 WebUI 添加工作区后归属方能生效）" },
    experiments_count: { type: "integer" },
    identity_created: { type: "boolean", optional: true },
    created_at: { type: "string", optional: true },
  },
};


const REBIND_WORKSPACE_CANONICAL: SchemaNode = {
  type: "object",
  required: ["ok", "workspace_id", "old_path", "new_path", "registry_updated", "bucket_disposition", "old_anchor_removed"],
  properties: {
    ok: { const: true },
    workspace_id: { type: "string", description: "工作区身份 id（认领单源，永不改变）" },
    old_path: { type: "string" },
    new_path: { type: "string" },
    registry_updated: { type: "boolean", description: "注册表 path 字段是否发生写入（no-op 为 false）" },
    bucket_disposition: { enum: ["old_bucket_present_kept", "old_bucket_absent", "unchanged"] },
    bucket_old_name: { type: "string", optional: true },
    bucket_new_name: { type: "string", optional: true },
    old_anchor_removed: { type: "boolean" },
    old_anchor_note: { type: "string", optional: true },
    note: { type: "string", optional: true, description: "归属语义注记（会话桶零操作＋运行时生效路径）" },
  },
};

// ---------------------------------------------------------------------------
// F5 改动四 4.1（2026-09-26）：confirm 型请示 handler——卡面材料收集（候选摘要复算＋
// 确认报告收集）。凭据（user_confirmation）不在此层：handler 无账面访问权，runner 在
// 问答轨 granted 后按应答事件合成并入结果（见 runner.ts attachConfirmationCredential）。
// ---------------------------------------------------------------------------

const askUserHandler: LocalToolHandler = async (rawParams, host) => {
  if (!isPlainObject(rawParams)) return rejected("invalid_input", { message: "参数须为 JSON 对象" });
  const kind = stringParam(rawParams, "kind");
  if (kind !== "confirm") {
    return rejected("invalid_input", { message: `kind 仅支持 confirm（得 ${kind ?? "（缺失）"}）——其他请示类型未开通` });
  }
  const candidateRef = stringParam(rawParams, "candidate_ref");
  if (candidateRef === undefined) {
    return rejected("invalid_input", { message: "candidate_ref 必填（候选契约 JSON 文件，scratch 相对路径）——确认对象必须绑定实际文件，不收模型自报摘要" });
  }
  const guardCandidate = safeScratchPath(host.scratchDir, candidateRef);
  if (!guardCandidate.ok) return rejected(guardCandidate.error.code, { message: guardCandidate.error.message });
  let candidateText: string;
  try {
    candidateText = await readFile(guardCandidate.value.resolved, "utf8");
  } catch {
    return rejected("invalid_input", { message: `候选文件不可读: ${candidateRef}` });
  }
  const candidateDigest = candidateDigestFromText(candidateText);
  if (candidateDigest === null) {
    return rejected("invalid_input", { message: `候选文件不是合法 JSON（摘要复算失败）: ${candidateRef}` });
  }
  // E15b：无生产者字段呈现——候选文件单源（复用已读 candidateText，不新增 inline 参数）；
  // 缺省/空数组 → 不传（卡面零该节）；形态非法 → invalid_input 拒绝（不渲染半真卡面）。
  const unproduced = unproducedFieldsFromCandidateText(candidateText);
  if (!unproduced.ok) {
    return rejected("invalid_input", { message: unproduced.message });
  }
  const reportRef = stringParam(rawParams, "report_ref");
  let reportFile: unknown = undefined;
  if (reportRef !== undefined) {
    const guardReport = safeScratchPath(host.scratchDir, reportRef);
    if (!guardReport.ok) return rejected(guardReport.error.code, { message: guardReport.error.message });
    try {
      reportFile = JSON.parse(await readFile(guardReport.value.resolved, "utf8"));
    } catch {
      return rejected("invalid_input", { message: `确认报告文件不可读或非 JSON: ${reportRef}` });
    }
  }
  const report = collectConfirmReport(rawParams as unknown as ConfirmRequestBody, reportFile);
  if (report === null) {
    return rejected("invalid_input", {
      message:
        "确认报告三要素缺失（Prompt 实文／字段序／坐标策略）——以 inline 字段或 report_ref（build_contract_confirmation_report.py 产物）补齐后再请示；不渲染空心卡面",
    });
  }
  // E15b：声明随 report 下发（仅非空——handler 单源回填，params 面零新增）
  if (unproduced.fields !== undefined) report.unproduced_fields = unproduced.fields;
  return {
    kind: "executed",
    result: {
      ok: true,
      kind: "confirm",
      candidate_ref: candidateRef,
      candidate_digest: candidateDigest,
      report: report as unknown as Record<string, unknown>,
    },
  };
};

/** 工作区工具面（7 个；与 TOOL_DEFINITIONS 分册——不进桥接方法面，注册走 createWithWorkspaceTools）。ask_user_for_input 为 F5 改动四 4.1 增补（2026-09-26，工具面 4→5）；atf_create_experiment／atf_rebind_workspace 为目录结构 v1 工具链增补（2026-10-16，工具面 5→7——TUI/resume 与 WebUI 桥面同源装配；MCP/ACP 不装配零风险）。 */
export const WORKSPACE_TOOL_DEFINITIONS: readonly ToolDefinition[] = [
  {
    // F5 改动四 4.1（2026-09-26）：confirm 型请示——抽取契约发布确认走真人卡面落账，
    // 确认凭据（user_confirmation＋approval_ref）由 harness 合成随工具结果下发。
    name: "ask_user_for_input",
    description:
      "向用户发起确认型请示（须审批——本工具的「审批」即把请示落账并等真人应答）：kind=confirm 用于抽取契约发布前的人工确认。必须给出 candidate_ref（候选契约文件，harness 复算 candidate_digest）；确认报告三要素（Prompt 实文/字段序/坐标策略）以 inline 字段或 report_ref（build_contract_confirmation_report.py 产物）提供，缺任一即拒绝（不渲染空心卡）。用户确认后工具结果携带 user_confirmation（by/at/approval_ref），把它原样写入发布件的用户确认记录（勿改写、勿代签）；用户拒绝则如实停止，勿绕道伪造确认件——内核会复算摘要并 fail-closed。",
    parameters: ASK_USER_PARAMS,
    requires_approval: true,
    canonical_output: ASK_USER_CANONICAL,
  },
  {
    name: "atf_create_experiment",
    description:
      "在工作区内创建实验（须审批）：实验目录 experiments/<实验名>/（run 直挂实验目录，RunLayout/v3 单源），工作区身份文件 .atf/workspace.json 缺席时自动初始化（id=uuid 永不变）。workspace_path 必须是已存在的目录（不代建顶层目录）；实验名重复（同名实验目录已在）即拒绝并指路。工作区未注册到 DSH 侧栏时返回 pending_registration 回执——请引导用户在 WebUI「添加工作区」选择该目录，本工具不代建注册表记录。落点纪律：工作区应在实例根（<ATF_INSTANCE_ROOT>）内——实例根外的工作区不进文件工具白名单，读写会被拒。",
    parameters: CREATE_EXPERIMENT_PARAMS,
    requires_approval: true,
    canonical_output: CREATE_EXPERIMENT_CANONICAL,
  },
];

// ---------------------------------------------------------------- 本地 handler

const stringParam = (params: Record<string, unknown>, key: string): string | undefined => {
  const value = params[key];
  return typeof value === "string" && value !== "" ? value : undefined;
};


/** D71 scratch 通道内核错误码观测账（scratch 内点目录——G5 扫描跳点、晋升面之外）。
 *  append-only JSONL：已知码命中记 kind=known_code（code+原文），未知码记 kind=unknown_code
 *  （code 位+原文）——码与原文的唯一落账面（model-facing 只留人话）。fail-open：账写失败
 *  不阻塞执行返回（与 appendSegmentFact 同款），返回体如实携带替换结果。 */
const KERNEL_ERROR_FACE_LOG_DIR = ".harness";
const KERNEL_ERROR_FACE_LOG_REL = ".harness/kernel-error-face.jsonl";

const appendKernelErrorFaceLog = async (scratchDir: string, entry: {
  kind: "known_code" | "unknown_code";
  key: "stdout" | "stderr_tail";
  code: string;
  raw: string;
}): Promise<boolean> => {
  try {
    await mkdir(join(scratchDir, KERNEL_ERROR_FACE_LOG_DIR), { recursive: true });
    await appendFile(
      join(scratchDir, KERNEL_ERROR_FACE_LOG_REL),
      `${JSON.stringify({ ts: new Date().toISOString(), tool: "atf_scratch_exec", ...entry })}\n`,
      "utf8",
    );
    return true;
  } catch {
    return false; // 观测账写失败不阻塞执行返回
  }
};



// ---------------------------------------------------------------- 目录结构 v1 工具链 handler
// （确定性文件操作单源在 workspaceRegistry.ts——本层只做参数折算与结构化回流：
//   一切业务错误折算 rejected(invalid_params)＋指路文案，不猜测不代建。）

const createExperimentHandler: LocalToolHandler = async (rawParams, host) => {
  if (!isPlainObject(rawParams)) return rejected("invalid_input", { message: "参数须为 JSON 对象" });
  const workspacePath = stringParam(rawParams, "workspace_path");
  const experimentName = stringParam(rawParams, "experiment_name");
  if (workspacePath === undefined) return rejected("invalid_params", { message: "workspace_path 须为非空字符串（工作区根目录绝对路径）" });
  if (experimentName === undefined) return rejected("invalid_params", { message: "experiment_name 须为非空字符串（slug 形态 [a-z0-9][a-z0-9-]*）" });
  let outcome: CreateExperimentOutcome;
  try {
    outcome = createExperimentInWorkspace(workspacePath, experimentName, new Date(), host.dshHome ?? resolveDshHome());
  } catch (cause) {
    return rejected("invalid_params", { message: (cause as Error).message });
  }
  return {
    kind: "executed",
    result: {
      ok: true,
      workspace_path: outcome.workspacePath,
      workspace_id: outcome.workspaceId,
      experiment_dir: outcome.experimentDir,
      experiment_id: outcome.experimentId,
      experiment_name: outcome.experimentName,
      registry_status: outcome.registryStatus,
      ...(outcome.registryStatus === "pending_registration"
        ? { registry_note: "工作区尚未注册到 DSH 侧栏——请在 WebUI「添加工作区」选择该目录（本工具不代建注册表记录）；注册后新会话按 cwd 归属该工作区" }
        : {}),
      experiments_count: outcome.experimentsCount,
      ...(outcome.identityCreated ? { identity_created: true } : {}),
      created_at: outcome.createdAt,
    },
  };
};


/** 工具名 → 本地 handler（executor 本地分派表）。 */
export const WORKSPACE_TOOL_HANDLERS: Readonly<Record<string, LocalToolHandler>> = {
  ask_user_for_input: askUserHandler,
  atf_create_experiment: createExperimentHandler,
};

/** 装配 helper（TUI/resume 消费）：技能常驻清单 systemSuffix（skillsRoot 缺失 = undefined，装载降级）。 */

/**
 * ToolDefinition（任务书 S3-2）：模型可见 schema（白名单）+ canonical output 声明 +
 * 桥接方法名 + 审批要求。内部字段（canonical_output / requires_approval / method /
 * execution 相关的一切）绝不进入模型可见形态——toModelVisible 白名单投影（owner 口径 #5）。
 */
import { type SchemaNode } from "./canonical.js";

export interface ToolDefinition {
  /** 工具名 = 桥接方法名（契约 methods 段登记） */
  name: string;
  /** 模型可见描述 */
  description: string;
  /** 模型可见参数白名单（JSON Schema 方言，见 canonical.ts） */
  parameters: SchemaNode;
  /** 审批轨要求：写动作/闸门推进 = true（调用前须账本预录且未消费）；只读 = false。
   *  基准旗标——当 requiresApproval 谓词存在时以其为准（见下）。 */
  requires_approval: boolean;
  /** 按 params 分派的审批谓词（存在时优先于 requires_approval）。 */
  requiresApproval?: (params: unknown) => boolean;
  /** canonical output schema（成功返回值逐次校验，失败 = err(schema_violation)） */
  canonical_output: SchemaNode;
}

/** 模型可见形态：仅 { name, description, parameters }——内部字段一律不发。 */
export interface ModelVisibleTool {
  name: string;
  description: string;
  parameters: SchemaNode;
}

/**
 * 操作语义分类（D170v2 §4.1 确认卡分派；ADR-0022 后审批拦截已退役——本表只回答
 * 「哪些动作执行前须经业务确认卡」，不再承载档位审批）。
 * 四类闭集:
 *   readonly      只读(query/inspect/status/list/read,无写盘)——直通;
 *   chain_advance 链内推进(写 run 域内、可逆——八段链/裁决/准入/建实验/重绑)——直通留痕;
 *   governance    治理点(不可逆/出链——训练启动/发布/删除/迁移)——业务确认卡(任何档位);
 *   user_decision 裁决决定(D192:裁决是用户决定不是链内推进)——业务确认卡(任何档位)。
 * 表是单源:工具定义引用类别,消费点(requiresUserConfirmationOf)按类别判定;
 * 未收编工具维持既有链(谓词优先,退基准旗标)——渐进收编,不一次性改全部声明。
 */
export type ApprovalSemanticsClass = "readonly" | "chain_advance" | "governance" | "user_decision";

/** 工具名 → 语义类别(单源表)。 */
export const APPROVAL_SEMANTICS_BY_TOOL: Readonly<Record<string, ApprovalSemanticsClass>> = {
  // 只读面
  atf_workspace_status: "readonly",
  atf_fact_scan: "readonly",
  // D192(owner 2026-11-04 1104-5 实锤):裁决是用户决定不是链内推进——
  // agent 代提交=代行(D28:user-confirmed 只认卡面回执);改 user_decision
  // 类,任何档位都走前置确认卡,免审链不放行。
  atf_label_qc_resolve: "user_decision",
  // 链内推进(写 run 域内、可逆)
  atf_create_experiment: "chain_advance",
  // D218(11-05 复验 1105-3 实锚,owner 定论沿 D90/D186):坐标量化写副本=
  // 链内推进(源只读、输出 run 域内可逆)——完全权限档免审,此前未归类走
  // 通用审批面弹卡
  atf_quantize_annotations: "chain_advance",
  atf_pipeline_stage: "chain_advance",
};

/** 语义类别 → 是否须经业务确认卡(单一判定规则;ADR-0022:档位审批轴已退役——
 * chain_advance 直通留痕,只读直通,治理点/裁决确认卡任何档位照出)。 */
const semanticsRequiresConfirmation = (klass: ApprovalSemanticsClass): boolean => {
  if (klass === "readonly") return false;
  if (klass === "governance") return true;
  // D243(四验实锚):user_decision 类没有专属分支时掉进 chain_advance 兜底——
  // 用户决定任何档位都过确认卡,与分类表 D192 注释「免审链不放行」的意图对齐。
  if (klass === "user_decision") return true;
  // chain_advance:ADR-0022 去拦截——原「训练预设+完全权限档双轴免审,其余档位
  // 逐次审批」随审批拦截退役;直通留痕义务由 mcpToolFace 直通分支承载。
  return false;
};

/** 业务确认卡判定单一出口（mcpToolFace 消费点唯一;原审批谓词 requiresApprovalFor
 * 随 ADR-0022 拦截退役改名——语义表优先,未收编工具走既有链——谓词存在以其为准,
 * 否则退回基准旗标）。 */
export const requiresUserConfirmationOf = (definition: ToolDefinition, params: unknown): boolean => {
  const klass = APPROVAL_SEMANTICS_BY_TOOL[definition.name];
  if (klass !== undefined) return semanticsRequiresConfirmation(klass);
  return definition.requiresApproval !== undefined ? definition.requiresApproval(params) : definition.requires_approval;
};

export const toModelVisible = (definition: ToolDefinition): ModelVisibleTool => ({
  name: definition.name,
  description: definition.description,
  parameters: definition.parameters,
});

/** 可选的目标 run（只读查询面与几个桥接类工具共用）。内核表对这些工具声明了可选 run_id，
 *  harness 表跟着声明——校验才认得模型看得到的键；读它的是内核的会话绑定解析，harness 透传。 */
const OPTIONAL_RUN_ID: SchemaNode = {
  type: "string",
  optional: true,
  description: "可选：显式指定目标 run（如 run-bl-ci-mix-01）。会话未绑定 run（如 web 重启后绑定丢失）时必须携带；带显式 run_id 的调用同时恢复会话绑定（D170）。",
};

const HEX64 = "^[0-9a-f]{64}$";

/** 工具面 3 个（2026-12-19 旧流程工具退役：准入/准备/聚类/体检/闸门/登记 6 件退出
 *  产品装配面，留 atf_label_qc_resolve / atf_fact_scan / atf_workspace_status；
 *  内核方法面保留，见 ADR-0024）。前序：R-3 接线批 2026-09-23 工具面 7→9；
 *  K-Gap-2 接线批 2026-09-21 扩 7；R1 扩 5。 */
export const TOOL_DEFINITIONS: readonly ToolDefinition[] = [
  {
    name: "atf_label_qc_resolve",
    // R-3 接线批（2026-09-23）：方法面 12→14 之 S2。裁决落不可变累积产物＋journal 留痕＋
    // 锚挂点——写动作须审批（第二道人审）；item_id 只能来自体检报告（TUI 经确认卡确定性
    // 合成本调用，模型不转写用户裁决）。RPC 显式映射到 atf_label_qc.resolve（内核 §13.14）。
    description:
      "提交标签体检裁决（写动作，须审批）：把逐项确认的处置批次写入累积裁决产物并留痕；全部待确认项确认完毕前该数据集准入保持阻断。decisions 逐项给出：item_id（只能取自体检报告待确认清单，勿自造）、action（accept=按建议处置／modify=自定处置／reject=维持原状不处置——reject≠剔除）、disposition 九项闭集（keep_first/keep_second/keep_both/drop_both/set_value/dedupe/fix_field/clip_to_bounds/no_action；须落该检查类允许组合：Q1 dedupe；Q2 keep_first/keep_second/keep_both/drop_both/set_value；Q3 set_value/fix_field/drop_both；Q4 clip_to_bounds），并按处置齐备必填附加字段（dedupe→keep_ref；keep_first/keep_second→target_candidate_id；keep_both/drop_both→reason_text；set_value→modified_value；fix_field→target_field）。Q2 项须附判断依据（judgements:[{item_id, basis:user|multimodal, reason_text?}]）——judgements 嵌在每个 decision 项内（不是顶层参数），canonical 单项示例（全部形态照此组装）：dataset_id 取登记回执的 dataset_id 字段（ds- 前缀注册标识，如 ds-blci-bl-01）——不是数据集名/前缀名（1109-6 实锚误取 walkthrough-bl 被拒）。{\"dataset_id\":\"<ds-前缀注册标识，取体检报告回执 dataset_id 字段，勿用数据集名>\",\"actor\":\"tui-operator\",\"report_digest\":\"<取体检报告>\",\"run_id\":\"<run-id>\",\"workspace_path\":\"<工作区根绝对路径>\",\"decisions\":[{\"item_id\":\"<取报告>\",\"action\":\"accept\",\"disposition\":\"keep_both\",\"reason_text\":\"<该处置理由>\",\"judgements\":[{\"item_id\":\"<同 item_id>\",\"basis\":\"multimodal\",\"reason_text\":\"<看图结论>\"}]}]}。未决项绝不默认处置——只提交用户逐项确认过的项；**必须收齐该数据集当前报告的全部待裁项后一次提交**（用户在一张卡上汇总确认整批，禁止逐条提交反复弹卡打扰用户）；仅当单项批次过大（>20 项）时才拆分多次，且拆分须按检查类分组，同一 report_digest。幂等：同项同值重放成功、同项异值冲突（label_qc_decision_conflict，转请示勿重试覆盖）。TUI 下推荐走体检确认卡（harness 确定性合成参数，免转写）。",
    parameters: {
      type: "object",
      required: ["dataset_id", "actor", "report_digest", "decisions", "run_id", "workspace_path"],
      properties: {
        run_id: { type: "string", description: "必填：目标 run 标识（如 run-bl-ci-mix-01），取 atf_workspace_status 回执的 run_id。用户确认后 harness 需要它定位 run 目录写凭据（D244）；带显式 run_id 的调用同时恢复会话绑定（D170）。" },
        workspace_path: { type: "string", description: "workspace 根（绝对路径——用户确认后 harness 需要它定位 run 目录写凭据；D244 fail-fast：缺任一参数拒绝执行不弹卡）。会话绑定的工作区根（atf-home 工作区目录下的绝对路径——可从 atf_workspace_status 回执或登记回执取得）。" },
        dataset_id: {
          type: "string",
          description: "注册标识符：取自登记结果或体检报告；非文件路径、不含 @",
        },
        pin: {
          type: "string",
          optional: true,
          description: "显式 pin；同数据集多 pin 登记时必须显式给出",
        },
        actor: {
          type: "string",
          description: "裁决人标签（审批人，仅审计留痕；TUI 确认卡合成时由 harness 填 tui-operator）",
        },
        decided_at: {
          type: "string",
          optional: true,
          description: "裁决时刻（携带时区的 ISO8601；缺省由内核记录接收时间）",
        },
        report_digest: {
          type: "string",
          description: "体检报告身份（取标注体检回执的 report_digest，sha256: 前缀形态；勿自造）",
        },
        decisions: {
          type: "array",
          items: {
            type: "object",
            required: ["item_id", "action"],
            properties: {
              item_id: { type: "string", description: "待确认项稳定幂等键（形态 qc-<q1..q4>-<digest12>；取自体检报告）" },
              action: { enum: ["accept", "reject", "modify"], description: "accept=按建议处置；modify=自定处置；reject=维持原状（不处置，≠剔除）" },
              disposition: {
                enum: ["keep_first", "keep_second", "keep_both", "drop_both", "set_value", "dedupe", "fix_field", "clip_to_bounds", "no_action"],
                optional: true,
                description: "处置（九项闭集；accept/modify 须落该检查类允许组合且≠no_action；reject 只可省略或 no_action）",
              },
              modified_value: { type: "string", optional: true, description: "set_value 必填：归一后的新值" },
              target_field: { type: "string", optional: true, description: "fix_field 必填：修正后的字段归属" },
              target_candidate_id: { type: "string", optional: true, description: "keep_first/keep_second 必填：保留候选（须引用该项 candidates）" },
              keep_ref: { type: "string", optional: true, description: "dedupe 必填：保留项（形态 marks[<下标>]）" },
              reason_text: { type: "string", optional: true, description: "keep_both/drop_both 必填：处置理由" },
              evidence_ref: { type: "string", optional: true, description: "判断依据证据引用（workspace 相对路径；与 judgements 至少其一，Q2 项必需）" },
              judgements: {
                type: "array",
                optional: true,
                items: {
                  type: "object",
                  required: ["item_id", "basis"],
                  properties: {
                    item_id: { type: "string" },
                    basis: { enum: ["multimodal", "user"], description: "判断主体：user=用户裁决；multimodal=多模态查看" },
                    evidence_ref: { type: "string", optional: true },
                    reason_text: { type: "string", optional: true },
                  },
                },
                description: "内联判断依据（与 evidence_ref 至少其一；Q2 项必需）",
              },
            },
          },
          description: "裁决批次（非空数组；只含用户逐项确认过的项——未决项绝不默认处置；可分批增量提交）",
        },
      },
    },
    requires_approval: true,
    canonical_output: {
      type: "object",
      required: ["ok", "dataset_id", "pin", "resolved_count", "pending_count", "decisions_ref", "decisions_sha256", "human_summary"],
      properties: {
        ok: { const: true },
        dataset_id: { type: "string" },
        pin: { type: "string" },
        resolved_count: { type: "integer" },
        pending_count: { type: "integer" },
        decisions_ref: { type: "string" },
        decisions_sha256: { type: "string", pattern: HEX64 },
        human_summary: { type: "object", strict: false },
        // 内核 P-修2 起回执带的两个键（非必填）：归属类项受理后的顺序指路（指路为空时
        // 内核不带这个键）与同规则重提幂等命中计数（整批落账后算）。
        rerun_hint: { type: "string" },
        idempotent_replays: { type: "integer" },
      },
    },
  },
  {
    name: "atf_fact_scan",
    description: "事实索引枚举：列出本 run 可被引用的事实索引（journal_type / fact_id / sha256_digest 三元组）。只读。",
    parameters: { type: "object", required: [], properties: { run_id: OPTIONAL_RUN_ID } },
    requires_approval: false,
    canonical_output: {
      type: "object",
      required: ["ok", "facts", "count"],
      properties: {
        ok: { const: true },
        count: { type: "integer" },
        facts: {
          type: "array",
          items: {
            type: "object",
            required: ["journal_type", "fact_id", "sha256_digest"],
            properties: {
              journal_type: { type: "string" },
              fact_id: { type: "string" },
              sha256_digest: { type: "string", pattern: HEX64 },
            },
          },
        },
      },
    },
  },
  {
    name: "atf_workspace_status",
    description:
      "工作区状态查询：返回当前 run 标识、已准入事实计数与作用域引用 scope_ref（供账本定位）。只读。" +
      "状态面返回的信息供你直接使用与决策——向用户报告时只讲结论与下一步，无需向用户复述其枚举内容。" +
      "工作区结构与数据形态优先由状态面获取；不要遍历文件系统。",
    parameters: { type: "object", required: [], properties: { run_id: OPTIONAL_RUN_ID } },
    requires_approval: false,
    canonical_output: {
      // F6 harness 侧小批（2026-09-21）：状态面数据集概览透传——根 strict:false（内核多返回
      // 顶层字段不 fail-closed），概览深形态校验归内核（不引入第二权威）；既有必填面照校。
      type: "object",
      strict: false,
      required: ["ok", "run_id", "admitted_count", "scope_ref"],
      properties: {
        ok: { const: true },
        run_id: { type: "string" },
        admitted_count: { type: "integer" },
        scope_ref: {
          type: "object",
          required: ["project_id", "scope_type", "scope_id", "scope_mode"],
          properties: {
            project_id: { type: "string" },
            scope_type: { type: "string" },
            scope_id: { type: "string" },
            scope_mode: { type: "string" },
          },
        },
        datasets: {
          type: "array",
          optional: true,
          items: { type: "object", strict: false },
          description: "数据集概览（F6，形态归内核）：已登记 dataset_id＋pin（可多个）＋来源根相对形态摘要＋最近登记时间",
        },
        human_summary: { type: "object", optional: true, strict: false, description: "状态面人读双层报告（若内核给，harness 直渲染）" },
      },
    },
  },
];

export const TOOL_NAMES: readonly string[] = TOOL_DEFINITIONS.map((definition) => definition.name);

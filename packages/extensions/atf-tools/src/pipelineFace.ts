/**
 * atf_pipeline_stage：按段驱动 walkthrough_pipeline 段模式（内核 tag v0.7.18b0 起的
 * --stage 单段执行面，修复批A2.2b 落点单源改造；tag v0.7.19b0 起 K-E14a base 模型语义
 * 拆分——本工具 A-E14b 增 training_prep 段 base_model_path 显式下传；内核 main E10a
 * （2eed2c2，未发版，pin 不动）起 family_split 段 --auto-style-cluster 三态——本工具
 * E10b 增 auto_style_cluster 透传；内核 main E10e/E10f 拒绝带 user_message 业务文案＋
 * --merge-small-clusters——显式声明「合并相近小类」（小簇并入最近簇后再按簇 8:2）
 * --allow-small-cluster-test——本工具 E10d 拒绝面业务化：user_message 原样透传
 * （未带按业务语言兜底并标注来源）、note 改「原样告知 user_message」指引、增
 * allow_small_cluster_test 透传；D89 增 experiment_setup 段 grouping_preset 透传
 * （内核 argparse --grouping-preset A/B，缺省 B——「缺省不静默」：未给按内核缺省处理
 * 并在返回体标注分组来源，审批卡呈现分组方案）；D93 增三参透传（train_all／
 * assignment_source／reuse_experiment_setup——内核全局 argparse 参数，只透传不新增语义）；
 * D99 增 experiment_setup 段 negative_ratio_target 透传（内核 argparse
 * --negative-ratio-target <下限,上限>——D90 用户确认值通路 harness 侧补派：本次训练方案卡
 * 确认值经本参进实验门；显式给才下传且审批卡/返回体标来源，「缺省不静默」同 D89）。
 * E3（缺口 D 产品管道半）增 experiment_setup 段预算三参——max_total_tokens／
 * image_min_pixels／image_max_pixels（内核 b8 argparse --max-total-tokens／
 * --image-min-pixels／--image-max-pixels，harness 先行按惯例 flag 名，re-pin 对账）：
 * 显式 > run 目录 webui/config-snapshot.json 确认快照兜底 > unspecified（不下传）；
 * 来源逐参独立标注 user_specified|config_snapshot|unspecified（审批卡与返回体均
 * 呈现终值与来源）；像素对成对校验（min<max，判据单源 configConfirm
 * pixelPairViolationOf——先于审批，卡前快败业务文案）。方案确认值经本通路进
 * 实验门——确认卡（落快照）与本段工具（快照兜底下传）同源成环，替代任何代写。
 * E4-乙（改动 1）增 training_prep 段 training_overrides——九键白名单（训练参数
 * 单源桥，内核 b9 TRAINING_OVERRIDES_KEYS 逐字同源）：显式 > 确认快照构造
 * （webui/config-snapshot.json confirmed 九键子集）；accum 缺而 bs×nproc 终值在场
 * 时按 global_batch=256 派生（除不尽停点，禁静默取整）；bs 缺按内核缺省分档
 * （cutoff<10000→2）、deepspeed 缺按 ds_z3_offload——convention 态只呈现不注入
 * （缺省单源在内核）。逐键来源 user_confirmed|config_snapshot|derived|convention
 * 双呈现（审批卡与返回体）；像素对与 TokenBudget 三键禁入（分别走 experiment_setup
 * 预算三参与 token 预算链路，双源即红）；其它段收到该参忽略并记 note。注入通路
 * （E5·H1 D139·b10 对齐）：--training-overrides 随本段命令 argv 正常下传（内核 b10
 * 起 walkthrough 段命令接线该参并透传生成器——取代 E4-乙补的「返回体 json＋next_step
 * 指引 agent 经 atf_scratch_exec 直调生成器」过渡形态，该指引已撤销、返回体仅留兼容
 * 说明；b9 快照 walkthrough 无此声明面——PARAM_FACE_WAIVERS 前瞻豁免，re-pin b10
 * 随快照退役）——被采纳键内核落 param_sources=
 * {source:user_confirmed, ref:stage:training_overrides}（取代 confirmFace 直写
 * iteration-config 的旧通道；快照仍是确认值唯一出口）。
 * E5·H3 D140（落点可见）：training_prep 段返回体与审批卡呈现训练输出目录 output_dir
 * 终值——盘上 IterationConfig 的 output.output_dir 单源（live/legacy 双形态探测，
 * prelaunchFace detectIterationConfig 同序；harness 零公式复制），缺席时按内核
 * ADR-0005 run 布局呈现预期值 join(runDir,"training") 并标注来源（段产出后以落盘
 * 终值为准）。
 * E8b·H1（内核 b13 准入闸槽位化对齐）：register 段说明与错误回流改新口径——同一
 * run 可继续登记其它单据（无需 --rerun，多类单据共用一个 run）；同单据本段
 * 重复登记为幂等跳过 register_already_done_skip（ok 零产物不覆写，非错误）；
 * walkthrough_run_dir_not_empty 收缩为「非空但缺合法 run.json」兜底，错误回流
 * 指引（kernelErrorFace）改指补齐 run.json，不引导换 run（换 run 会落成 ADR-0017
 * 明禁的 N+1）。
 * 装配参数（L-修11，2026-11-29）：训练只有一种——每类各准备一次（带 doc_type）→ 不带 doc_type
 * 跑一次完成装配（合并数据、生成训练配置与启动件）→「启动训练」。装配之前做检查（槽位在、
 * 已登记单据与已备槽位一致、每类数据非空、倍率键集一致），装配成功之后应用按类型倍率并写
 * 倍率账（harness-oversample.json——启动确认卡读它）；随机种子只记账、不下传内核。
 *
 * 接口契约（引自内核件 K-A2.2a §二，双件同步；A-E14b 增补 K-E14a 命令面；E10b 增补
 * E10a 命令面；E10d 增补 E10f 命令面；D89 增补 --grouping-preset 命令面；D93 增补
 * 全局三参命令面）：
 *   段名闭集（权威＝内核 STAGE_ORDER 17 段全表，禁增删改序——AB 归一后=KERNEL_STAGE_ORDER）。
 *   命令面（段模式）：--workspace 必填／--stage 取段闭集之一／--run-id 建议显式／
 *   --source-root 仅 register 必填其余可省／--base-model 仅 training_prep（本地模型目录
 *   绝对路径；K-E14a 拆分后渲染位吃 --base-model-family，内核段模式另有盘上只读再水合，
 *   harness 案 a＝必填显式值卡前快败；本次装配时豁免——装配的 base-model 由内核盘上
 *   只读再水合单源，恢复不了内核 blocked 指路）／--assemble 仅 training_prep（E8 store_true：
 *   枚举单据槽位合并＋生成训练数据、迭代配置与启动件；显式给，或没带 --doc-type 时自动
 *   给——带了 --doc-type 即只给这一类做准备、不装配；显式 --assemble 与 --doc-type 互斥，
 *   显式装配时不传 --doc-type，回执标注已忽略）／--base-model-family 全局（内核缺省 qwen3_vl
 *   不下传；显式给且非空才追加——渲染口径用）／--auto-style-cluster 仅 family_split（三态
 *   auto|on|off，缺省 auto；其它段不下传不报错）／--grouping-preset 仅 experiment_setup
 *   （A|B，缺省 B；未给不下传——按内核缺省处理，D89）／--negative-ratio-target 仅
 *   experiment_setup（<下限,上限> 形态如 0.03,0.05；显式给才下传——内核以该值进实验门
 *   并标 user_specified，缺省按构造器常量带兜底，D99）／--train-all／--assignment-source／
 *   --reuse-experiment-setup 全局三参（内核 argparse 已声明、多段读取；给才下传，D93）。
 *   本工具下传 argv 只含上述参数，禁传内核未声明
 *   参数、禁拼第二套路径。
 *   落点（唯一）＝<workspace_path>/experiments/<exp>/<run_id>（RunLayout/v3；v2 存量
 *   <exp>/runs/<run_id> 只读兼容）——本工具内 resolveRunDir 退役
 *   （内核与 harness 同一决定者，其余工具不受影响）。
 *   register 段准入口径（E8b·内核 b13 起）：非空 run 目录不再整体拦——带合法
 *   run.json 即 canonical 复用，同一 run 可继续登记其它单据（无需 --rerun）；
 *   同单据本段已放行且无 --rerun → register_already_done_skip（ok 零产物不覆写）；
 *   walkthrough_run_dir_not_empty 收缩为「非空但缺合法 run.json」兜底（错误回流
 *   kernelErrorFace 指引补齐 run.json，不引导换 run）。
 *   退出码：0 贯通／2 有拒绝（越序等，blocked）／3 环境错误。
 *   摘要面（E10b）：真内核段模式摘要 stdout 回传（D24 配对面）为主，落盘缺省落点
 *   <runDir>/stage-<段>.summary.json 回读兜底（同一份内核摘要；run_id/stage 双对账
 *   防陈旧件），rejections／聚类证据五键等既有透传面据此在真跑下生效。
 *
 * 事实轨与绑定（A2/A3 延续）：exit 0 → appendSegmentFact(runDir, 映射键, 本工具)＋
 *   appendBinding(runDir, sessionId)（sessionId 取不到如实跳过）；exit 2/3 一律零写入。
 *   映射表（kernel stage → UI segment）：experiment_setup→experiment_config、
 *   candidate_build→candidate、family_split→split、training_prep→null（只落事实轨
 *   不点灯——null 即按内核原文名落事实，该名不在前缀闭包读面）；candidate 键亦不在
 *   前缀闭包内（闭包语义不动）。
 *
 * D24h：段放行调用追加账本身份三参——--actor sessionIdOf(exec)??unattributed（会话缺失
 * 如实 unattributed，不伪造 owner 字面量）／--approval-mode ui／--round-dir runDir（本段
 * 落点 run 目录，内核账本 round_dir 字段面）；内核 stdout 携 approval_id 时回传返回体
 * approval_entry_id（解析失败省略键不阻断段回报，stderr 记一条）；卡面追加放行权属行
 * 「仅 owner 可点；执行方不得代点」。
 *
 * 询问闸（DecisionGate/v1）权限档传导：本段命令的子进程 env 追加 ATF_ACCESS_MODE
 * ＝会话权限档（sandboxModeOf(ctx,exec)===DANGER_FULL_ACCESS_SANDBOX ? full : limited；
 * sandbox 值判据单源在 trainingPreset，档位名可改语义不可改）。「问不问」的裁决面在
 * 内核（可推导/策略默认类在完全访问档按数据事实自动推进、受限档停下来问、业务取舍类
 * 恒问），harness 只做确定性传导、零规则复制。用 env 而非 CLI 旗标：pin 内旧内核不认识
 * --access-mode 会让整条链 argparse 失败，env 未识别＝被忽略——升级前后同一份 harness
 * 都安全，re-pin 后自动生效。返回体回传内核渲染的 decision_report（措辞内核单源，段内
 * 判定账 <run>/analysis/decisions/decisions.jsonl 同源；旧内核无该块＝零键降级）。
 */
import { execFile } from "node:child_process";

/** D163/W6：分组确认后落账 inputs.json（resolved_via + groups + provenance）。
 *
 *  这是实验门"inputs_plan"来源的数据源——账本缺席/坏行时实验门回默认链（不猜）。
 */
const writeInputsGrouping = (
  runDir: string,
  entry: { resolved_via: string; groups: Record<string, string[]>; quote?: string | null },
): void => {
  const path = join(runDir, "config", "inputs.json");
  let doc: Record<string, unknown> = {};
  try {
    doc = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    doc = {};
  }
  doc.schema_version = "RunInputs/v1";
  doc.grouping = {
    ...(typeof doc.grouping === "object" && doc.grouping !== null ? doc.grouping : {}),
    resolved_via: entry.resolved_via,
    provenance: entry.resolved_via === "user_stated" ? "user_stated" : "agent_inferred",
    quote: entry.quote ?? null,
    groups: entry.groups,
    decided_at: new Date().toISOString(),
  };
  try {
    // F1e(ci-bl-1103-3):落账不得 mkdir run 树——run 目录不在场即跳过(一次训练
    // 只允许一个 run 目录,落账抢先 mkdir 会造出与真 run 并存的幽灵目录)。
    if (!existsSync(runDir)) return;
    mkdirSync(join(runDir, "config"), { recursive: true });
    writeFileSync(path, `${JSON.stringify(doc, null, 1)}\n`, "utf8");
  } catch {
    // 落账失败不阻断主链——实验门读不到就回默认链（fail-open 到"必问"）
  }
};

import { DANGER_FULL_ACCESS_SANDBOX, sandboxModeOf } from "./trainingPreset.js";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { renderAsJsonText, asToolValue } from "./schemaTranslate.js";
import { approvalDeniedResult, buildApprovalReason, requestApproval } from "./approvalFace.js";
import { readInputsPromptResolvedVia, writeInputsPromptChoice } from "./promptChoiceIo.js";
import { appendSegmentFact, SEGMENT_FACT_BY_KERNEL_STAGE } from "@atf/dsh-atf-core";
import { appendBinding } from "@atf/dsh-atf-core";
import { resolveRunFile, resolveRunSubdir, runFileCandidates, runSubdirCandidates } from "@atf/dsh-atf-core";
import { scanLocalModels } from "@atf/dsh-atf-core";
import { scanKernelErrorFace } from "@atf/dsh-atf-core";
// E3：像素对成对校验判据单源（configConfirm pixelPairViolationOf——文案与本次训练方案卡同源）
import { formAskQuestion, editsFromFormAnswers, visibleDevicesViolationsOf, type ChoiceAskQuestion, type FormAskService } from "./confirmFace.js";
import { decideConstructionParams } from "./constructionGate.js";
import { approvalBypassed, permissionTierOf } from "./permissionTier.js";
import { appendExemptionRecord } from "./approvalExempt.js";
import { pixelPairViolationOf } from "@atf/dsh-atf-core";
// E4-乙：bs 内核缺省分档单源＋accum 派生（training_overrides 桥 convention/derived 兜底）
import { TRAINING_PIN_CONSTANTS, deriveGradAccum, kernelBsDefaultOf } from "@atf/dsh-atf-core";
import { fieldNameMapOf, readExperimentGrouping, renderGroupingSection } from "@atf/dsh-atf-core";
import { fieldsDigestOf, groupingDecisionPathOf, readGroupingDecision, writeGroupingDecision } from "./groupingDecision.js";
import { fieldChoiceAnyLedgerOf, fieldChoiceDetailOf, readFieldChoice, readFieldLabels, writeFieldChoice } from "./fieldChoice.js";
import { escalationKeyOf, escalationFiredOf, clearEscalation, receiptNeedsUser, decorateOutcome, projectUserNotice, receiptIsFailure, type UserSummary } from "./receiptSummary.js";
import { join } from "node:path";
// 装配前检查的单据槽位与已登记清单读侧（全仓唯一路径表——与界面、发布确认同一读侧）
import { countJsonlRows, listDocSlots, runDocRegistry } from "../../atf-ui/src/docSlots.js";

import { tmpdir } from "node:os";

/** D181 机检面:prompt 卡选项表构造(纯函数)——材料/用户信号在场时
 *  不得出现「推荐——没有材料时的缺省」标注(T10 及 UAT 二发教训的机检锚)。 */
/** B3：字段卡不再解析自由文本（字段名解析函数已整体退役）。
 *
 * 产品判据：自由文本 ≠ 工具可解析的结构化输入。用户写「除了 awb_title 都要」
 * 「分两拨」「awb 和 shipper 那俩」，工具内的正则只能覆盖想得到的说法，
 * 覆盖不到就返回空数组——等于「用户没说话」，这句话彻底消失，agent 无从知道
 * 用户表达过意图。语义理解归 agent，工具不代劳。
 *
 * 现在字段卡的答复只走两条明路：
 *  · 选项卡 label 命中（selected）——用户明确选定，工具原样落账；
 *  · 用户手打了文字——**原话原样回传 agent**（见 user_words），由 agent 理解后
 *    原文进 user_words，由 agent 读取后自行决定如何构造 field_config。
 */

export const promptChoiceOptionsOf = (materialHint: string | null): ReadonlyArray<{ label: string; description: string }> => {
  const hasMaterial = materialHint !== null;
  const builtinDesc =
    "产品内置抽取模板（atf-template-v1）：抽取任务描述 + 字段视图（字段名/定义/输出模式 flat|grouped）"
    + " + 坐标声明行；支持整图平铺与分组两种输出形态，坐标空间自动匹配";
  return hasMaterial
    ? [
        { label: "用材料里的抽取说明", description: "按你提供的说明构造 prompt" },
        { label: "用产品内置模板", description: builtinDesc },
      ]
    : [
        { label: "用产品内置模板", description: builtinDesc + "（推荐——没有材料时的缺省）" },
        { label: "我自己提供", description: "在下面的输入框里贴抽取说明或说明要点" },
      ];
};

/** 段名闭集（权威＝内核 STAGE_ORDER 九项——禁增删改序；旧六段名别名不保留。
 *  流程 1 重排(owner 1107 终裁):style_split 插 experiment_setup 后——分组全部
 *  确认→聚类→看图→切分→构造;本闭集与内核 STAGE_ORDER 必须同批同步,单版本源
 *  门的段序断言锚住此双源。 */
// R1 段序单源:内核 codegen 生成物(原手写字面量退役,探针保留双源对账哨兵)
import { KERNEL_STAGE_ORDER } from "../../../../src/core/generated/stageOrder.js";
// R1 段序单源:内核 codegen 生成物(原手写字面量退役,探针保留双源对账哨兵)
export const PIPELINE_STAGES: readonly string[] = KERNEL_STAGE_ORDER;

/** 段名 → 用户面业务话（回执三句话用；不念内部段名）。 */
export const STAGE_BUSINESS: Readonly<Record<string, string>> = {
  // v2 管线 9 段(G1a 新序;工具面 CLI 合同=KERNEL_STAGE_ORDER)
  register: "登记数据集",
  label_qc: "标注检查",
  style_split: "版式聚类",
  experiment_setup: "实验配置",
  family_split: "版式划分",
  candidate_build: "候选样本构造",
  publish: "发布",
  admission: "准入检查",
  training_prep: "训练准备",
  // v2 全段灯面新增 8 段(ADR-0020;灯面显示/卡面引用,不在管线 CLI 合同)
  contract: "提取合同验证",
  ingest: "素材接入",
  inspect: "标注盘点",
  snapshot: "标签快照发布",
  training_run: "训练启动",
  checkpoint_eval: "checkpoint 评估",
  badcase_analysis: "badcase 分析",
  iteration_proposal: "迭代建议",
};
/** D294 C1:对象参数形态闸——引用/局部形态快败判定(D294-1 事故根治)。
 *
 * 1114-1 实锚:agent 四次以 {file:}/{__ref:}/{checklist_digest:单值} 传 visual_check,
 * 写盘转发原样序列化成 0 条空壳,段报不相关的「覆盖不全」→agent 翻内核 3 分钟
 * (同族二发,:3317 注释自供 2.2M token 前科)。生产端闸:引用形态在机制层不可能
 * 再静默通过。
 *
 * :param param: 参数名(报文定位用)。
 * :param value: agent 传入的对象参数值。
 * :param contentKeys: 内容键闭集(合法形态必须含其一,如 visual_check=["results"])。
 * :return: null=形态合法放行;否则返回 {error,note} 快败投影(note=修复指令)。
 */
export const objectParamShapeErrorOf = (
  param: string, value: Record<string, unknown>, contentKeys: readonly string[],
  allowPathRef = false,
): { error: string; note: string } | null => {
  const keys = Object.keys(value);
  const hasPath = allowPathRef && typeof value.path === "string";
  if (hasPath) {
    // D294 复核缺口2:path 与其它键并存→消歧拒绝(纯 path 才放行——引用通道唯一入口,双给不静默取优先级)
    const others = keys.filter((k) => k !== "path");
    if (others.length > 0) {
      return {
        error: `${param}_ref_and_content`,
        note: `path 与其它键(${others.join(",")})并存——二选一后重发:path=桥读盘上文件原文;去掉 path 则传内容对象全文`,
      };
    }
    return null;
  }
  const refKey = keys.find((k) => k === "file" || k === "__ref" || k === "ref");
  const contentKey = contentKeys.find((k) => k in value);
  if (contentKey !== undefined) {
    if (refKey === undefined) return null;
    return {
      error: `${param}_ref_and_content`,
      note: `同时给了引用键 ${refKey} 和内容键 ${contentKey}——引用键不被读取,去掉 ${refKey} 后重发(以内容对象为准)`,
    };
  }
  const shape = refKey !== undefined
    ? `引用形态(只给了 ${refKey} 键)`
    : keys.length === 0 ? "空对象" : `无内容键的局部形态(键:${keys.join(",")})`;
  // D294 复核缺口1:两分支各至少两条改法(owner 硬约束「报错即修复指令:至少两条改法」——advice 分支此前缩水单改法)
  const howTo = allowPathRef
    ? "改法:①用 path 键引用盘上已有 JSON 文件(桥读原文落盘,零转写失真);②用 atf_read 读出全文,把对象整体作为参数值传入;③按本参数 schema description 字段闭集现场构造。"
    : "改法:①用 atf_read 读出文件全文,把对象整体作为参数值传入;②按本参数 schema description 字段闭集现场构造。";
  return {
    error: `${param}_shape_invalid`,
    note: `${param} 须传内容对象全文(含 ${contentKeys.join("/")} 键),不接受${shape}。${howTo}`,
  };
};

/** D280/D294:判读件写盘转发——path 键=桥读盘上文件原文(逐字正确);否则对象序列化。
 *
 * :param value: agent 传入的 visual_readings 对象(已过形态闸)。
 * :param runDir: run 目录(落点 runtime/webui/visual-readings.json)。
 * :return: ok=true 携落盘路径;ok=false 携快败投影(path 文件不存在)。
 */
const forwardReadingObject = (
  value: Record<string, unknown>, runDir: string,
): { ok: true; file: string } | { ok: false; error: string; note: string } => {
  const readingsPath = join(runDir, "runtime", "webui", "visual-readings.json");
  mkdirSync(dirname(readingsPath), { recursive: true });
  const refPath = typeof value.path === "string" ? value.path : "";
  if (refPath !== "") {
    if (!existsSync(refPath)) {
      return {
        ok: false, error: "visual_readings_path_not_found",
        note: `path 指向的文件不存在:${refPath}——确认路径后重发,或传内容对象全文(含 fields 键)`,
      };
    }
    writeFileSync(readingsPath, readFileSync(refPath));
  } else {
    writeFileSync(readingsPath, JSON.stringify(value, null, 1) + "\n", "utf8");
  }
  return { ok: true, file: readingsPath };
};

/** D230 补:从段回执提取内核聚类摘要行(「版式聚类结果:」前缀,首条)。
 *  1106 晚核对发现第三处漏修载体:内核 family_split 摘要行只落 stage 文件,
 *  stageUserSummaryOf 成功态是通用文案——用户面看不到聚类结果。 */
const clusterDigestLineOf = (receipt: Record<string, unknown>): string | null => {
  const results = (receipt["summary"] as { results?: unknown } | undefined)?.results;
  if (!Array.isArray(results)) return null;
  for (const item of results) {
    const missing = (item as { missing?: unknown }).missing;
    if (!Array.isArray(missing)) continue;
    for (const line of missing) {
      if (typeof line === "string" && line.startsWith("版式聚类结果:")) {
        return line.slice("版式聚类结果:".length);
      }
    }
  }
  return null;
};

/** 第 15 段（checkpoint_eval）的用户面三句（P-基6/8/9/10/25 的口径——按段状态说话，
 *  不点专用工具名；段新键 started/metrics_summary/orchestration_block/eval_state 在
 *  stageExtras 并入后在场，按它分派；其余形态回落通用缺省）。 */
const evalStageUserSummaryOf = (receipt: Record<string, unknown>, ok: boolean, stageLabel: string): UserSummary => {
  if (receipt["started"] === true) {
    return {
      conclusion: "评估已启动",
      stage: "评估服务与编排在后台跑（起服务→对齐检查点→正式评测→回灌结果）",
      next: "评估完成会叫醒，届时再调按段推进的 checkpoint_eval 段看结果并继续",
    };
  }
  if (ok) {
    // 指标摘要带 F1 之类的指标（用户面说评估完成——P-基8 的通过态）
    const metricsRec = receipt["metrics_summary"] !== null && typeof receipt["metrics_summary"] === "object"
      ? receipt["metrics_summary"] as Record<string, unknown>
      : null;
    const microRec = metricsRec !== null && metricsRec["micro"] !== null && typeof metricsRec["micro"] === "object"
      ? metricsRec["micro"] as Record<string, unknown>
      : null;
    const f1 = typeof metricsRec?.["f1"] === "number" ? metricsRec["f1"] as number
      : typeof microRec?.["f1"] === "number" ? microRec["f1"] as number : null;
    return {
      conclusion: `评估跑完了${f1 !== null ? `——F1 ${String(f1)}` : ""}`,
      stage: "评估产物（指标摘要与四件套）已落到这一轮的 eval 目录",
      next: "继续调按段推进的 badcase_analysis 段做坏例分析",
    };
  }
  const block = receipt["orchestration_block"];
  if (block !== null && typeof block === "object") {
    const blockRec = block as Record<string, unknown>;
    return {
      conclusion: "评估没起来，已停止",
      stage: `${String(blockRec["block"] ?? "编排某一步失败")}：${String(blockRec["detail"] ?? "")}`,
      next: blockRec["retry_forbidden"] === true
        ? "同一环节已失败两次，不再重试——把失败情况交给用户决定"
        : `按失败块的提示处理（${String(blockRec["next_action"] ?? "看编排日志定位原因")}），排障后再调按段推进的 checkpoint_eval 段`,
    };
  }
  if (receipt["eval_state"] === "waiting_for_release") {
    // 片 0 的口径：两处账本不是同一本（评估工具 eval_orchestration_waiting_for_release 那组现成话）
    return {
      conclusion: "评估在等放行",
      stage: "放行记录已登记，但编排脚本在它查的账本里没找到——两处账本不是同一本账时最常见",
      next: "核对回执里两处账本路径；对齐后再调按段推进的 checkpoint_eval 段出放行卡，不要手工补录账本",
    };
  }
  if (receipt["eval_state"] === "running") {
    return {
      conclusion: "评估在跑",
      stage: "编排在后台推进（起服务→评测→回灌），还没有终局产物",
      next: "评估完成会叫醒；也可以稍后再调按段推进的 checkpoint_eval 段看进度",
    };
  }
  if (typeof receipt["error"] === "string" && receipt["error"] !== "") {
    // 启动链第一步失败（P-修14）——真因的人话在回执 note，这里给三句骨架
    return {
      conclusion: "评估没有启动成功",
      stage: "停在准备阶段（未消耗审批与显卡）",
      next: "按回执 note 里的说明补齐后，带上配置路径再调按段推进的 checkpoint_eval 段",
    };
  }
  if (Array.isArray(receipt["reason_codes"]) && (receipt["reason_codes"] as unknown[]).includes("walkthrough_eval_result_missing")) {
    // 没带评估配置（P-基25）——note 里有点名的必填键清单
    return {
      conclusion: "评估还没跑过——缺评估服务配置",
      stage: "缺 eval_config（评估服务配置文件路径）",
      next: "按回执 note 列的必填键写好配置，带上配置路径再调本段（checkpoint_eval）",
    };
  }
  return {
    conclusion: `${stageLabel}没跑成`,
    stage: "停在本段，前面的产物没有被改",
    next: "按回执里的说明补齐条件后重试；连续没成功会升级给你处理",
  };
};

/** 第 16 段（badcase_analysis）的用户面三句——通过态说报告与查看器落在哪（P-基12① 的
 *  口径）；没跑成（联合分析也没救回）时点名常见原因，不点专用工具名。 */
const badcaseStageUserSummaryOf = (receipt: Record<string, unknown>, ok: boolean, stageLabel: string): UserSummary => {
  if (!ok) {
    return {
      conclusion: `${stageLabel}没跑成`,
      stage: "坏例报告与查看器没有落盘；联合分析也未能补跑成功（常见原因：评估产物不在场，分析无从做起）",
      next: "按回执里的原因处理后重调本段（badcase_analysis）",
    };
  }
  const outputs = receipt["badcase_outputs"] !== null && typeof receipt["badcase_outputs"] === "object"
    ? receipt["badcase_outputs"] as Record<string, unknown>
    : null;
  return {
    conclusion: "坏例分析跑完了",
    stage: outputs !== null
      ? `报告与查看器已落盘：${String(outputs["report_path"] ?? "?")}｜${String(outputs["viewer_path"] ?? "?")}`
      : "报告与查看器已落到这个 run 目录的 analysis/ 下",
    next: "继续调按段推进的 iteration_proposal 段，结合指标与坏例写下一轮迭代建议",
  };
};

/** 第 17 段（iteration_proposal）的用户面三句——通过＝流程走完；卡上三种答案各说各的下手。 */
const proposalStageUserSummaryOf = (receipt: Record<string, unknown>, ok: boolean, stageLabel: string): UserSummary => {
  if (ok) {
    return {
      conclusion: "流程走完——迭代建议已采纳落盘",
      stage: "建议文件已落到 analysis/iteration-recommendations.md（首行带来源标记）",
      next: "下一轮训练可按建议调整后重新发起；要改方向直接说",
    };
  }
  if (receipt["card_answer"] === "改一改再出") {
    return {
      conclusion: "你选了改一改再出——建议没有落盘",
      stage: "修改意见随回执带给模型了（没说要改什么时会先问你）",
      next: "说要改的地方，改完带上建议文本再调按段推进的 iteration_proposal 段",
    };
  }
  if (receipt["card_answer"] === "先不采纳") {
    return {
      conclusion: "你决定先不采纳这份建议",
      stage: "建议没有落盘，流程停在这一步",
      next: "想好下一步（改建议、换思路或就此收尾）直接说",
    };
  }
  return {
    conclusion: `${stageLabel}没跑成`,
    stage: "还没有可采纳的建议文件",
    next: "按回执 note 里的说明写一份建议，带上建议文本再调本段（iteration_proposal）",
  };
};

/** 段回执 → 用户面三句话（业务语言；成败都说清停在哪、下一步是什么）。 */
export const stageUserSummaryOf = (receipt: Record<string, unknown>, ok: boolean, stage: string): UserSummary => {
  const stageLabel = STAGE_BUSINESS[stage] ?? "这一段";
  if (stage === "checkpoint_eval") return evalStageUserSummaryOf(receipt, ok, stageLabel);
  if (stage === "badcase_analysis") return badcaseStageUserSummaryOf(receipt, ok, stageLabel);
  if (stage === "iteration_proposal") return proposalStageUserSummaryOf(receipt, ok, stageLabel);
  if (ok) {
    const clusterDigest = stage === "family_split" ? clusterDigestLineOf(receipt) : null;
    if (clusterDigest !== null) {
      return {
        conclusion: `版式划分跑完了——聚类结果:${clusterDigest}`,
        stage: "聚类明细已随切分产物落盘,以上是簇分布结论",
        next: "对簇数或分组有异议直接说(可调聚类重切);没问题就继续下一段",
      };
    }
    return {
      conclusion: `${stageLabel}跑完了`,
      stage: `${stageLabel}的产物已落到这个 run 目录`,
      next: "看回执里的分组表与缺口提示，确认后继续下一段；要改哪一项直接说",
    };
  }
  return {
    conclusion: `${stageLabel}没跑成`,
    stage: "停在本段，前面的产物没有被改",
    next: "按回执里的说明补齐条件后重试；连续没成功会升级给你处理",
  };
};

/** kernel stage → UI segment 映射表（A2.2b 落常量；D3/D4 起单源迁 src/core/workspace/
 *  segmentFacts.ts——import＋re-export 同一常量，atf-ui 兜底源同表消费，禁第二套）。 */
export { SEGMENT_FACT_BY_KERNEL_STAGE };

/** 会话身份提取（exec.agent.session.id；取不到＝undefined 如实跳过——confirmFace 同款）。 */
const sessionIdOfExec = (exec: unknown): string | undefined => {
  const id = (exec as { agent?: { session?: { id?: unknown } } }).agent?.session?.id;
  return typeof id === "string" && id !== "" ? id : undefined;
};

// ── A-E14b：training_prep 段 base_model_path（案 a 配合 K-E14a 语义拆分）──

/** 卡前快败指路文案（base_model_path_missing）：本地模型目录绝对路径语义＋可用模型清单
 *  来源＝ATF_MODEL_ROOT env（清单经既有 scanLocalModels 单源扫取，零写死模型根、零绝对路径
 *  字面量；清单缺失时只指路 env，不猜）。 */
export const baseModelPathGuidance = (env: Readonly<Record<string, string | undefined>> = process.env): string => {
  const head =
    "training_prep 段必填 base_model_path——本地模型目录绝对路径（目录内须有 config.json）；模型家族名（如 qwen3_vl）不可当路径用";
  const inv = scanLocalModels(env);
  if (inv.models.length > 0) {
    const listing = `${inv.models.slice(0, 3).join("、")}${inv.models.length > 3 ? `（共 ${inv.models.length} 个）` : ""}`;
    return `${head}；可用模型清单（来源 ATF_MODEL_ROOT，前三）：${listing}`;
  }
  return `${head}；可用模型清单来源＝环境变量 ATF_MODEL_ROOT（未设置或无模型时先配置模型存放根再重试）`;
};

/** 返回面 base_model_source 对账值：explicit＝harness 显式下传 --base-model（显式值优先——
 *  内核对显式值不再再水合）；kernel_rehydrated＝内核盘上只读再水合（K-E14a）——对端摘要
 *  携带 base_model_source 字段时透传（对账词汇；本工具 training_prep 必填显式值，
 *  该分支为对端如实回流保留）。 */
export const baseModelSourceOf = (explicit: boolean, summary: unknown): "explicit" | "kernel_rehydrated" | undefined => {
  if (explicit) return "explicit";
  const src = (summary as Record<string, unknown> | null)?.["base_model_source"];
  return src === "kernel_rehydrated" || src === "explicit" ? src : undefined;
};

// ── E10b：family_split 段版式聚类三态透传（内核 main E10a 命令面）──

/** auto_style_cluster 词汇闭集（权威＝内核 argparse choices；缺省 auto 同源）。 */
export const AUTO_STYLE_CLUSTER_VALUES: readonly string[] = ["auto", "on", "off", "no_cluster"];

/** 聚类证据提取：内核段摘要在 results[].raw_response.style_cluster_state 随段留痕
 *  （blocked/通过/异常三路统一嵌套，五键形态）——本工具只透传 {state,pages_total,
 *  pages_with_cluster} 三键供解释「为什么没开」；summary 不携带或形态不合法一律
 *  undefined（不猜值不造默认）。 */
export const styleClusterStateOf = (
  summary: unknown,
): { state: string; pages_total: number; pages_with_cluster: number } | undefined => {
  const results = (summary as Record<string, unknown> | null)?.["results"];
  if (!Array.isArray(results)) return undefined;
  for (const entry of results) {
    const raw = (entry as Record<string, unknown> | null)?.["raw_response"];
    const evidence = (raw as Record<string, unknown> | null)?.["style_cluster_state"];
    if (evidence === null || typeof evidence !== "object") continue;
    const state = (evidence as Record<string, unknown>)["state"];
    const pagesTotal = (evidence as Record<string, unknown>)["pages_total"];
    const pagesWithCluster = (evidence as Record<string, unknown>)["pages_with_cluster"];
    if (typeof state === "string" && typeof pagesTotal === "number" && typeof pagesWithCluster === "number") {
      return { state, pages_total: pagesTotal, pages_with_cluster: pagesWithCluster };
    }
  }
  return undefined;
};

/** 聚类状态拒绝码识别（rejections 数组或单对象两形态都认——内核数组、mock 对象）。
 *  闭集＝三态拒绝三码（E10a 两码＋E10e-1 off 矛盾新码——同属「版式分组状态确认」
 *  决策面，note／user_message 兜底同触发；E10d 扩面登记）。 */
export const styleClusterRejectionOf = (rejections: unknown): boolean => {
  const items = Array.isArray(rejections) ? rejections : [rejections];
  const CLUSTER_CODES: readonly string[] = [
    "style_cluster_state_not_clustered",
    "style_cluster_state_ambiguous",
    "style_cluster_declared_but_absent",
  ];
  for (const item of items) {
    const codes = (item as Record<string, unknown> | null)?.["reason_codes"];
    if (!Array.isArray(codes)) continue;
    if (codes.some((code) => CLUSTER_CODES.includes(code as string))) return true;
  }
  return false;
};

/** 聚类拒绝回流指引（E10d 改版——agent 面产品口径）：内核 user_message 原样告知用户，
 *  用户回答后按其选择重试；不向用户展示内部选项名。 */
export const STYLE_CLUSTER_REJECTION_NOTE =
  "把 user_message 原样告知用户；用户回答后按其选择重试（已分组→直接分层；未分组→先分组再分层）。" +
  "不要向用户展示 auto/on/off 等内部选项名。";

/** user_message 业务兜底（内核未携带时——旧版本/异常；E10d）：业务语言，零内部词。 */
export const STYLE_CLUSTER_USER_MESSAGE_FALLBACK =
  "这批数据的版式分组状态无法确认，请确认数据是否已按版式分组后再试。";

/** user_message 提取：内核拒绝在 raw_response.user_message 携带业务文案（E10e 起，
 *  与 reason_code 并列随段记录）——原样取出，不加工不拼接；无串/形态非法＝undefined。 */
export const userMessageOf = (summary: unknown): string | undefined => {
  const results = (summary as Record<string, unknown> | null)?.["results"];
  if (!Array.isArray(results)) return undefined;
  for (const entry of results) {
    const raw = (entry as Record<string, unknown> | null)?.["raw_response"];
    const message = (raw as Record<string, unknown> | null)?.["user_message"];
    if (typeof message === "string" && message !== "") return message;
  }
  return undefined;
};

// ── D89（G2 退役词汇表）：experiment_setup 段分组方案标识 ──────────────────────
//
// 历史：本处曾内置 {A,B} 闭集，并把**某一批测试样本**的字段名抄成了「各组包含哪些字段」的
// 产品默认文案。owner 2026-10-26 裁定：
// harness 不再持有该词表，分组方案的取值集合与组构成由训练内核声明（内核 argparse choices ＋
// SKILL），harness 只做形状校验与透传。
//
// 通道为何不整套退役（owner 给的两个选项里选「标 deprecated 保留透传」）：内核
// build_experiment_setup.py 的 `--grouping-preset` 是 **required**（choices 由内核自己定义），
// 退掉本通道会让该段内核调用直接缺参失败——退役权在内核侧，harness 单方面摘通道＝把产品
// 打坏。故本通道降级为「值由内核定义、harness 只校形状」的透传位。

/** 分组方案标识的形状校验（不枚举取值——取值集合归内核）：1-32 位的字母数字／下划线／连字符。
 *  越界即拒（不静默纠正、不猜缺省）。 */
export const GROUPING_PRESET_SHAPE = /^[A-Za-z0-9_-]{1,32}$/;

/** 审批卡分组方案行（仅 experiment_setup 段追加——分组方案是 owner 卡上要确认的决策点）。
 *  「缺省不静默」：未给时明示「不预设」——G2 后内核无内置预设，分组唯一来源是
 *  field-config 的 group 键（旧文案「按内核缺省处理」是退役预设的死值残留）。 */
export const groupingPresetApprovalLine = (preset: string): string => {
  if (preset !== "") return `分组方案：${preset}（候选方案由训练内核定义，组构成以内核产出为准）`;
  return "分组方案：未指定——不预设（按字段配置中的分组键走，组构成以内核产出为准）";
};
// ── C2：分组候选（候选制）＝参数面＋四态卡面 ────────────────────────────────
//
// 真实契约（内核 skills/atf-admit-training-data/scripts/grouping_proposal.py）：
//   {schema_version:"GroupingProposal/v1",
//    candidates:[{name, recommended?, groups:[{name, fields:[]}], reason}]}
// 候选标识＝candidates[].name；推荐＝某候选 recommended:true（有且仅一个）；组内字段＝fields。
// 内核校验返回 {ok, errors, recommended:<索引>} 且**不抛异常**——errors 原样进回执。
// 分组不是 harness 的决策：agent 只能提候选，选定权在用户；字段配置里自带 group＝用户
// 已经给了 → 不出卡；完全权限档（既有授权判据 sandboxModeOf===danger-full-access）按
// 推荐候选自动选定、不打断用户（owner 裁定 §8-1-A）。用户可见面只说「分组」。

/** 分组候选语义版本（与内核 GroupingProposal/v1 同字面）。 */
export const GROUPING_PROPOSAL_SCHEMA = "GroupingProposal/v1";

export interface GroupingProposalGroup {
  /** 组名（内核 groups[].name）。 */
  name: string;
  /** 组内字段 id（内核 groups[].fields）。 */
  fields: string[];
}

export interface GroupingProposalCandidate {
  /** 候选名（内核 candidates[].name——卡面标题就是它）。 */
  name: string;
  groups: GroupingProposalGroup[];
  /** 候选理由（内核 candidates[].reason——卡面描述末句）。 */
  reason: string;
}

export interface GroupingProposal {
  candidates: GroupingProposalCandidate[];
  /** 推荐候选下标（由 candidates[].recommended 唯一为 true 的那一项推出）。 */
  recommendedIndex: number;
}

/** 分组四态：source＝回执 grouping_source；decision＝怎么定的（用户选／授权档自动／无）。 */
export interface GroupingFace {
  /** 分组来源五态，优先级即声明顺序：
   *  字段配置自带 group ＞ **上次用户选定（账本沿用）** ＞ 完全权限档自动 ＞ 出卡候选 ＞ 平铺无分组。
   *  prior_decision 是 D-c 的落点：同一次 run 里选过一次就不再重复问。 */
  source: "user_provided" | "prior_decision" | "proposal" | "policy_auto" | "none";
  decision: "user_selected" | "inherited" | "auto" | "none" | "regroup_request" | "regroup_required";
  /** 选定候选的 name（user_provided／none 为 null）。 */
  candidate_name: string | null;
  groups: GroupingProposalGroup[];
  evidence: Record<string, unknown> | null;
  /** 透传内核的候选原文（用户选定后把 recommended 旗标挪到他选的那个）。 */
  payload: Record<string, unknown> | null;
  /** 用户在卡上自述的原话（vendor 原样给出，本工具不做语义解析）；无则 null。 */
  user_words?: string | null;
  note: string;
}

const asRecordOf = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** 分组建议校验：形状不合＝逐条 errors 原样回传（不猜、不纠、不压成一句话）。 */
export const parseGroupingProposal = (
  raw: unknown,
): { ok: true; proposal: GroupingProposal; payload: Record<string, unknown> } | { ok: false; errors: string[] } => {
  const root = asRecordOf(raw);
  if (root === null) {
    return { ok: false, errors: ["grouping_proposal 须为对象：{schema_version:'GroupingProposal/v1', candidates:[…]}"] };
  }
  const errors: string[] = [];
  const schema = typeof root["schema_version"] === "string" ? root["schema_version"] : "";
  if (schema !== "" && schema !== GROUPING_PROPOSAL_SCHEMA) {
    errors.push(`schema_version 须为 ${GROUPING_PROPOSAL_SCHEMA}（得「${schema}」）`);
  }
  const candidatesRaw = Array.isArray(root["candidates"]) ? (root["candidates"] as unknown[]) : null;
  if (candidatesRaw === null || candidatesRaw.length === 0) {
    errors.push("candidates 须为非空数组——每个候选是一套完整分组，供用户挑一套");
  }
  const candidates: GroupingProposalCandidate[] = [];
  let recommendedIndex = -1;
  for (const [index, entry] of (candidatesRaw ?? []).entries()) {
    const row = asRecordOf(entry);
    if (row === null) {
      errors.push(`第 ${String(index + 1)} 套候选方案格式不对（须为对象）`); // D195:用户面去机器路径,工程定位走回执结构
      continue;
    }
    const name = typeof row["name"] === "string" ? row["name"].trim() : "";
    if (name === "") errors.push(`candidates[${String(index)}].name 缺失（候选名就是卡面标题）`);
    if (row["recommended"] === true) {
      if (recommendedIndex >= 0) errors.push("recommended 只能有一个候选为 true（同时推荐了多个）");
      else recommendedIndex = index;
    }
    const groupsRaw = Array.isArray(row["groups"]) ? (row["groups"] as unknown[]) : [];
    if (groupsRaw.length === 0) errors.push(`candidates[${String(index)}].groups 须为非空数组（每组给组名与字段列表）`);
    const groups: GroupingProposalGroup[] = [];
    for (const [gi, groupEntry] of groupsRaw.entries()) {
      const grow = asRecordOf(groupEntry);
      if (grow === null) {
        errors.push(`candidates[${String(index)}].groups[${String(gi)}] 不是对象`);
        continue;
      }
      const groupName = typeof grow["name"] === "string" ? grow["name"].trim() : "";
      if (groupName === "") errors.push(`candidates[${String(index)}].groups[${String(gi)}].name 缺失`);
      const fieldsRaw = Array.isArray(grow["fields"]) ? (grow["fields"] as unknown[]) : null;
      if (fieldsRaw === null || fieldsRaw.length === 0) {
        errors.push(`第 ${String(index + 1)} 套候选的第 ${String(gi + 1)} 组字段清单为空或格式不对（须为字段名列表）`);
      }
      const fields = (fieldsRaw ?? [])
        .filter((field): field is string => typeof field === "string" && field.trim() !== "")
        .map((field) => field.trim());
      groups.push({ name: groupName, fields });
    }
    // D173(owner 2026-11-04):候选组数区间机检——出卡前拦截,不再只标注。
    // >5 拒(对齐内核 GROUPING_MAX_GROUPS);1 组=平铺全字段等同没分组,
    // 字段总数≥4(两两分组可两全)时拒;字段总数<4 豁免(与内核下限同口径)。
    const groupCount = groupsRaw.length;
    const totalFields = groups.reduce((sum, group) => sum + group.fields.length, 0);
    if (groupCount > 5) {
      errors.push(`第 ${String(index + 1)} 套候选方案分了 ${String(groupCount)} 组,超过最多 5 组的限制——请改成 2-3 组(优先)或最多 5 组重新提交`);
    } else if (groupCount < 2 && totalFields >= 4) {
      errors.push(`第 ${String(index + 1)} 套候选方案只有 1 组,等于没分组——字段默认必须分组,请改成 2-3 组重新提交(字段总数少于 4 个时可以不分组)`);
    }
    candidates.push({ name, groups, reason: typeof row["reason"] === "string" ? row["reason"].trim() : "" });
  }
  if (recommendedIndex < 0 && candidates.length > 0) {
    errors.push("recommended 缺失——须恰好有一个候选标 recommended:true（推荐首选）");
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, proposal: { candidates, recommendedIndex }, payload: root };
};

/** 读字段配置里自带的 group（用户在字段配置里已给分组＝不出卡）；读不到/无 group＝null。 */
export const fieldGroupsOf = (path: string): GroupingProposalGroup[] | null => {
  if (path === "" || !existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch {
    return null;
  }
  const root = asRecordOf(parsed);
  const fields = root !== null && Array.isArray(root["fields"]) ? (root["fields"] as unknown[]) : [];
  const buckets = new Map<string, string[]>();
  for (const entry of fields) {
    const row = asRecordOf(entry);
    if (row === null) continue;
    const groupName = typeof row["group"] === "string" ? row["group"].trim() : "";
    const fieldId = typeof row["field_id"] === "string" ? row["field_id"].trim() : "";
    if (groupName === "" || fieldId === "") continue;
    const bucket = buckets.get(groupName) ?? [];
    bucket.push(fieldId);
    buckets.set(groupName, bucket);
  }
  return buckets.size === 0 ? null : [...buckets].map(([name, ids]) => ({ name, fields: ids }));
};

/** D163：运行输入账本（register 段落盘的四类输入出处与形态）。 */
export const REGISTRATION_INPUTS_FILE = "inputs.json";

/** 输入账本路径（run/config/ 下，与内核落点一致）。 */
export const registrationInputsPathOf = (runDir: string): string =>
  join(runDir, "config", REGISTRATION_INPUTS_FILE);

/** 读登记落账的分组来源；文件缺席或坏行返回 null（按未登记处理，走既有链路）。 */
export const readRegistrationGrouping = (
  runDir: string,
): {
  source: string;
  provenance: string;
  quote: string | null;
  basis: string;
  groupCount: number;
  fieldCount: number;
  fieldConfigSha256: string | null;
} | null => {
  if (runDir.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(registrationInputsPathOf(runDir), "utf8")) as unknown;
  } catch {
    return null;
  }
  const root = asRecordOf(parsed);
  const grouping = root === null ? null : asRecordOf(root["grouping"]);
  if (grouping === null) return null;
  const asString = (value: unknown, fallback: string): string =>
    (typeof value === "string" && value.trim() !== "" ? value.trim() : fallback);
  const asNumber = (value: unknown): number => (typeof value === "number" ? value : 0);
  return {
    source: asString(grouping["source"], "absent"),
    provenance: asString(grouping["provenance"], "agent_inferred"),
    quote: typeof grouping["quote"] === "string" && grouping["quote"].trim() !== ""
      ? grouping["quote"].trim()
      : null,
    basis: asString(grouping["basis"], "none"),
    groupCount: asNumber(grouping["group_count"]),
    fieldCount: asNumber(grouping["field_count"]),
    fieldConfigSha256: (() => {
      const fc = asRecordOf(root?.["field_config"]);
      return fc !== null && typeof fc["sha256"] === "string" && fc["sha256"].trim() !== ""
        ? fc["sha256"].trim()
        : null;
    })(),
  };
};

/** D163：字段配置摘要（判断登记时的分组是否仍对应当前这份配置）。 */
export const fileSha256Of = (path: string): string | null => {
  const raw = path.trim();
  if (raw === "") return null;
  try {
    return createHash("sha256").update(readFileSync(raw)).digest("hex");
  } catch {
    return null;
  }
};

/** D163：登记时的分组是否仍适用于当前字段配置。
 *
 *  登记件是那一刻的快照；配置被改写过（字段增删、分组换了一套），快照里的
 *  「用户给的」就不再成立——旧快照不能替新配置背书。
 */
export const registrationGroupingIsStale = (
  registration: { fieldConfigSha256: string | null } | null,
  fieldConfigPath: string,
): boolean => {
  if (registration === null) return false;
  if (registration.fieldConfigSha256 === null) return true;
  const current = fileSha256Of(fieldConfigPath);
  return current === null || current !== registration.fieldConfigSha256;
};

/** D163：分组来路判定（user/agent）。
 *
 *  分组内容只是字段配置里的字符串，从内容反推不出谁写的，只能按文件来路判：落在
 *  run 的实验门/配置落点即本系统生成，属 agent 写入；其余位置（工作区既有文件、
 *  用户目录）按用户提供。判不出一律按 agent——宁可多问一次，也不把 agent 自拟当
 *  成用户的决定（D-f）。
 */


/** 字段业务名（读显式字段配置；读不到＝空表）——分组表显示「货名（goods_name）」而非裸 id。 */
export const fieldNamesOfFieldConfig = (path: string): ReadonlyMap<string, string> => {
  const names = new Map<string, string>();
  if (path === "" || !existsSync(path)) return names;
  try {
    const root = asRecordOf(JSON.parse(readFileSync(path, "utf8")) as unknown);
    const fields = root !== null && Array.isArray(root["fields"]) ? (root["fields"] as unknown[]) : [];
    for (const entry of fields) {
      const row = asRecordOf(entry);
      if (row === null) continue;
      const fieldId = typeof row["field_id"] === "string" ? row["field_id"].trim() : "";
      const zh = typeof row["zh"] === "string" ? row["zh"].trim() : "";
      if (fieldId !== "" && zh !== "") names.set(fieldId, zh);
    }
  } catch { /* 坏件＝不显示业务名，不阻塞段回报 */ }
  return names;
};

/** 候选一行描述（组名 × 每组字段数＋候选理由——用户面只看分组与理由）。 */
export const groupingCandidateDescriptionOf = (candidate: GroupingProposalCandidate): string => {
  const groups = candidate.groups.map((group) => `${group.name} × ${String(group.fields.length)} 个字段`).join("、");
  const head = `${String(candidate.groups.length)} 组：${groups}`;
  // P0-2（owner 2026-11-01：分组不能只 1 组）：单组全字段候选＝mode1 与 mode0 逐条
  // 等价（训练增益等同不分组）——卡面强制披露退化事实，防静默选中。
  const degenerate = candidate.groups.length === 1 ? "；⚠ 单组含全部字段：分组样本与全字段样本逐条等价（等同不分组），建议按字段语义分组" : "";
  const tail = candidate.reason === "" ? "" : `；理由：${candidate.reason}`;
  return `${head}${tail}${degenerate}`;
};

/** 分组表（markdown：分组｜字段数｜字段），供 agent 原样贴到对话——两档共用同一张表。 */
export const renderGroupingReportMarkdown = (
  groups: readonly GroupingProposalGroup[],
  fieldNames: ReadonlyMap<string, string> = new Map<string, string>(),
): string => {
  const lines = ["| 分组 | 字段数 | 字段 |", "| --- | --- | --- |"];
  for (const group of groups) {
    const fields = group.fields
      .map((id) => {
        const zh = fieldNames.get(id) ?? "";
        return zh === "" ? id : `${zh}（${id}）`;
      })
      .join("、");
    lines.push(`| ${group.name} | ${String(group.fields.length)} | ${fields === "" ? "（无）" : fields} |`);
  }
  return lines.join("\n");
};

/** 内核判分组建议不合格时的 errors 原文（内核返回 {ok,errors,recommended} 且不抛异常）。 */
export const groupingProposalErrorsOf = (summary: unknown, stderr: string): unknown[] | null => {
  const fromSummary = groupingErrorsIn(asRecordOf(summary));
  if (fromSummary !== null) return fromSummary;
  for (const marker of ['{"ok": false', '{"ok":false', '{"error": "grouping_proposal_invalid"']) {
    const fromStderr = groupingErrorsIn(extractJsonBody(stderr, marker));
    if (fromStderr !== null) return fromStderr;
  }
  return null;
};

/** 分组候选模板提取：内核段摘要在 results[].raw_response.grouping_template 随段留痕
 *  （根治刀 1113——proposal_template 机械生成，字段集=实验门锁定闭集）。summary 不
 *  携带或形态不合法一律 undefined（不猜值不造默认模板——模板拼装逻辑禁在 harness
 *  二次实现，D173 下限语义归内核单源）。stdout report 与 stage-<stage>.summary.json
 *  落盘件同形状，本提取两来源通吃。 */
export const groupingTemplateOf = (summary: unknown): unknown => {
  const results = (summary as Record<string, unknown> | null)?.["results"];
  if (!Array.isArray(results)) return undefined;
  for (const entry of results) {
    const raw = (entry as Record<string, unknown> | null)?.["raw_response"];
    const template = (raw as Record<string, unknown> | null)?.["grouping_template"];
    if (template !== null && typeof template === "object" && !Array.isArray(template)
        && Array.isArray((template as Record<string, unknown>)["candidates"])) {
      return template;
    }
  }
  return undefined;
};

/** 从内核错误体取 errors（ok:false 或错误码在前才算不合格——不猜）。 */
const groupingErrorsIn = (body: Record<string, unknown> | null): unknown[] | null => {
  if (body === null) return null;
  const errors = body["errors"];
  if (!Array.isArray(errors) || errors.length === 0) return null;
  return body["ok"] === false || body["error"] === "grouping_proposal_invalid" ? (errors as unknown[]) : null;
};

/** 训练启动锚（分组重选硬边界用，返工清单第 298 条）：started.at 在场＝起过（在跑或已退出）；
 *  完成记录可读＝跑完。返回锚形态的人话描述，未起过返回 null。
 *  trainingFace 的读取内联在工具执行体里不导出，此处按同一文件事实做只读检查。 */
const trainingLaunchAnchorOf = (runDir: string): string | null => {
  try {
    const startedAt = readFileSync(join(runDir, "training", "started.at"), "utf8").trim();
    if (startedAt !== "") return `起跑时刻 ${startedAt}`;
  } catch { /* started.at 缺席＝起跑事实不在 */ }
  try {
    const completion = JSON.parse(readFileSync(join(runDir, "training", "completion.json"), "utf8")) as unknown;
    if (asRecordOf(completion) !== null) {
      const status = asRecordOf(completion)?.["status"];
      return `完成记录（状态 ${typeof status === "string" ? status : "在场"}）`;
    }
  } catch { /* 完成记录缺席/坏行＝完成事实不在 */ }
  return null;
};

/** 分组四态判定（仅 experiment_setup 段调用）。
 *  优先级：字段自带 group（用户已给）＞ 候选建议（完全权限档自动选定／其余档出卡）＞ 都没有＝平铺。 */
export const resolveGroupingFace = async (input: {
  ctx: { get(service: string): unknown };
  exec: { agent?: unknown; signal?: unknown };
  runId: string;
  fieldConfigPath: string;
  proposalRaw: unknown;
  /** run 根（定位分组选择账本 `<run>/runtime/webui/grouping-choice.json`）。
   *  缺省＝不读不写账本（保持旧调用方零改动；本工具内恒传）。 */
  runDir?: string;
  /** 本次是否已有「用户在字段清单卡上确认过」的记录（D-f 的判据）。
   *  缺省 undefined＝按未确认处理（宁可多问一次，不把 agent 自拟当用户决定）。 */
  fieldChoiceConfirmed?: boolean;
  /** 单据类型（ci-bl-1103 per-doc 化）：多类单据每类字段分组各自落账/出卡,
   *  卡 id 与 header 带类名（用户辨识）;缺席=单类形态（兼容）。 */
  docType?: string;
  /** 用户明确要求的组数（agent 理解用户原话后显式传入；工具不从自由文本猜）。
   *  传入时落 run 级 marker `runtime/webui/grouping-request.json`，
   *  下一轮出卡以它为硬约束（ci-bl-1103 防循环确认）。 */
  requestedGroupCount?: number;
  /** 用户说分组时的原话（只用于 marker 留痕，不参与解析）。 */
  groupingQuote?: string;
  /** 重新确认分组（返工清单第 298 条）：true＝跳过账本沿用、照常出卡，选定后覆写账本。
   *  仅在训练启动前可用——训练已起过的 run 带本参会被硬边界拒绝并指路开新 run。 */
  groupingReconfirm?: boolean;
}): Promise<GroupingFace | { ok: false; error?: string; errors: string[] }> => {
  const docTag = input.docType !== undefined && input.docType !== "" ? `:${input.docType}` : "";

  // ── 返工清单第 298 条：重选硬边界（owner 2026-12-11）——训练已起过（在跑或跑完）不能改分组，
  // 想改只能开一个新 run 作为一个新的对照实验实例。锚＝训练启动事实，任一在场即拒、不出卡。
  if (input.groupingReconfirm === true && input.runDir !== undefined) {
    const anchor = trainingLaunchAnchorOf(input.runDir);
    if (anchor !== null) {
      return {
        ok: false,
        error: "grouping_reconfirm_locked",
        errors: [
          `本 run 训练已经起过（${anchor}），分组不能再改——训练样本已按既定分组生成。`
            + "想改分组请开一个新 run，作为一个新的对照实验实例；本 run 继续按已选定的分组走",
        ],
      };
    }
  }

  // ci-bl-1103 组数硬约束前置（B3c）：agent 理解用户原话后带 requested_group_count 显式传入，
  // 工具据此落 marker 并直接返回 regroup_request——不必再走后面的出卡链路。
  // 工具不从自由文本猜组数（vendor 的答案原样回交 agent 理解）。
  if (input.requestedGroupCount !== undefined) {
    const requestedCountRaw = input.requestedGroupCount;
    if (input.runDir !== undefined) {
      try {
        const markerDir = join(input.runDir, "runtime", "webui");
        mkdirSync(markerDir, { recursive: true });
        writeFileSync(join(markerDir, "grouping-request.json"),
          JSON.stringify({
            requested_group_count: requestedCountRaw,
            raw_text: typeof input.groupingQuote === "string" ? input.groupingQuote.slice(0, 120) : "",
            at: new Date().toISOString(),
          }, null, 1), "utf-8");
      } catch { /* marker 落盘失败不阻断——靠 note 强指令兜底 */ }
    }
    return {
      source: "proposal",
      decision: "regroup_request",
      candidate_name: null,
      groups: [],
      evidence: {},
      payload: null,
      note: `用户明确要求${String(requestedCountRaw)}组（不要改这个数，这是用户的硬性意愿不是建议）——`
        + `按${String(requestedCountRaw)}组重新设计候选（语义聚合可合并现组），再出分组卡让用户选定；`
        + `不得再带原组数方案重出（ci-bl-1103 循环确认事故）`,
    };
  }
  // P1-6b:agent 没传候选而字段配置自带分组(≥2 组)时,把配置分组合成单候选
  // 走完整出卡链——此前该形态只有审批卡上一行 note,分组确认卡永远不弹
  // (真机 11-06 实锚:用户被迫聊天裁决「ci可以,bl也要3组」)。用户在卡上
  // 确认=落 grouping-choice 账本=凭据成立;不确认不生效,agent 自拟仍不构成用户决定。
  let proposalRaw: unknown = input.proposalRaw;
  if ((proposalRaw === undefined || proposalRaw === null)
      && typeof input.fieldConfigPath === "string" && input.fieldConfigPath !== "") {
    const providedGroups = fieldGroupsOf(input.fieldConfigPath);
    if (providedGroups !== null && providedGroups.length > 1) {
      proposalRaw = {
        schema_version: "GroupingProposal/v1",
        candidates: [{ name: "配置自带分组", groups: providedGroups, recommended: true }],
        recommended_index: 0,
      };
    }
  }
  // D163：分组来源以登记落账为准，不再靠账本反推——账本只在"卡上选过"时才有记录，
  // 用户从外部带进来的分组永远没有记录，用账本判"给没给"必然把预给的判成没给。
  const registrationGrouping = readRegistrationGrouping(input.runDir ?? "");
  // 登记快照过期（配置被改写过）就不再拿它背书：降级成「没给」，重新问。
  const registrationStale = registrationGroupingIsStale(
    registrationGrouping, input.fieldConfigPath,
  );
  const registrationSource = registrationStale ? "absent" : (registrationGrouping?.source ?? null);
  const mustAskGrouping =
    registrationSource === "agent_written" || registrationSource === "degenerate";
  // D163/W4（owner 13:2x 裁定）：五项输入任一没从材料解析出来都要问——出处声明
  // （user_supplied）只改卡面文案（带原话），**不再跳过确认卡**。预给的分组照常
  // 走出卡链，推荐候选预置为账本里的那套，用户点确认或改。
  const registrationQuote = registrationSource === "user_supplied"
    ? (registrationGrouping?.quote ?? null) : null;
  const provided = fieldGroupsOf(input.fieldConfigPath);
  if (provided !== null) {
    // D-f（owner 2026-10-28）：判据从「文件里有 group」改成「用户确认过」。
    // 现场：agent 为出卡先写了 17 个 group 占位值 → 被判「用户已给」→ 卡永远出不来 →
    // 它读内核源码自救 9 分钟。**agent 自己写进配置的东西，不能当成用户的决定。**
    const hasProposal = input.proposalRaw !== undefined && input.proposalRaw !== null;
    // 真机教训（b17 之后的第一次真机）：**不能拿「字段清单确认过」当分组判据**——
    // 用户确认「要训哪些字段」≠ 认可 agent 写进配置的那套分组。当时的现场是：
    // 用户在字段卡上确认了 17 个字段 → 这里的判据为真 → agent 写的 4 组**占位分组**
    // 被当成「用户已给」→ 审批卡写「分组来源：字段配置自带的分组（4 组）——不出卡」。
    // 正确判据是**分组自己的账本**（用户在分组卡上真的选过一套，且字段集合未变）。
    const groupingConfirmed =
      input.runDir !== undefined
        ? readGroupingDecision(input.runDir, fieldsDigestOf(input.fieldConfigPath), input.docType).ok
        : false;
    // D163/W4（owner 13:2x）：分组**始终出卡确认**——账本选过（groupingConfirmed）
    // 时预选那套作为推荐候选（下方 priorDecision 分支会沿用并注明），配置自带时
    // 出卡让用户点头。此处不再短路返回。
    if (groupingConfirmed) {
      // 继续走下方 priorDecision 沿用分支（它带"你选过"文案），落到卡上时预选。
    }
    // 未确认 + agent 给了候选：不短路，继续走候选出卡（下面 parse proposal 那段）
  }
  // ── D-c：用户上次在这个 run 里选过的分组方案 ─────────────────────────────
  // 真机（dev 2026-10-28）：卡弹出、用户选定、随后该段失败零写入 → 选择蒸发，
  // agent 原话「那次零写入，选定记录没存下来」；重跑只能再问一遍，换会话必然重问。
  // 现在先查账本：字段集合没变就沿用（不出卡），变了才作废重问（不拿旧选择套新字段）。
  const priorDecision =
    input.runDir === undefined
      ? ({ ok: false, reason: "absent", note: "" } as const)
      : readGroupingDecision(input.runDir, fieldsDigestOf(input.fieldConfigPath), input.docType);
  // 返工清单第 298 条：重选时不在此沿用——账本降级为「推荐候选预置」参照（parse 之后），
  // 照常走出卡链，用户选定后 writeGroupingDecision 覆写同文件；未带参沿用行为不变。
  if (priorDecision.ok && input.groupingReconfirm !== true) {
    const record = priorDecision.record;
    return {
      source: "prior_decision",
      decision: "inherited",
      candidate_name: record.candidate_name,
      groups: record.groups as unknown as GroupingProposalGroup[],
      evidence: {
        inherited_from: groupingDecisionPathOf(input.runDir as string),
        decided_at: record.decided_at,
        field_count_at_decision: record.field_count,
      },
      payload: record.payload,
      note:
        `沿用你 ${record.decided_at} 选定的「${record.candidate_name}」（${String(record.groups.length)} 组）`
        + `——同一次 run 里不重复问；字段集合与当时一致（${String(record.field_count)} 个字段）。`
        + `要换分组直接说，我重新出卡再选一次。`,
    };
  }
  if (mustAskGrouping && registrationSource === "degenerate") {
    return {
      source: "proposal",
      decision: "none",
      candidate_name: null,
      groups: [],
      evidence: { registration_inputs: registrationInputsPathOf(input.runDir ?? "") },
      payload: null,
      note: "字段配置是一字段一组，没形成业务分组——先问用户想要的分组（或单独一图一条），再把候选传进来；不替他定",
    };
  }
  // P1-6b:agent_written(助手写进配置的分组)不再提前 return——配置分组合成的
  // 单候选已在上方注入,走 D185 字段全集校验+原生分组卡让用户确认/改。
  if (proposalRaw === undefined || proposalRaw === null) {
    // W4（owner 13:2x）：配置自带 group 而用户没确认过 → 不静默平铺，出"待确认"卡
    // （source=proposal/decision=none＝先问用户要哪套分组；卡通道缺席也不替选）。
    const provided = fieldGroupsOf(input.fieldConfigPath);
    if (provided !== null && provided.length > 0) {
      return {
        source: "proposal",
        decision: "none",
        candidate_name: null,
        groups: provided,
        evidence: { registration_inputs: registrationInputsPathOf(input.runDir ?? "") },
        payload: null,
        note: "字段配置自带分组（"
          + String(provided.length) + " 组）但你还没在卡上确认过——先确认这套分组，"
          + "再把选定候选传进来；不替你选",
      };
    }
    return {
      source: "none",
      decision: "none",
      candidate_name: null,
      groups: [],
      evidence: null,
      payload: null,
      note: "没有分组输入（无候选、字段配置无分组）——按必分组规则由段闸拦截指路提候选,不静默平铺",
    };
  }
  // D295b：分组提案校验的 per-doc 设防——单类形态（run 级 field-choice.json 在场）
  // doc_type 缺省合法（校验以 run 级账本为基准）；联合轮形态（per-doc 账本在场而
  // run 级缺席）doc_type 缺失=覆盖校验无比对基准整体跳过（1113-7 真机实锚：混合
  // 分组未经 per-doc 比对直接上卡）——拒绝并指路逐单据类型分别提交。
  if ((input.docType === undefined || input.docType === "") && input.proposalRaw !== undefined && input.runDir !== undefined) {
    const webuiDir = join(input.runDir, "webui");
    let perDocPresent = false;
    let runLevelPresent = false;
    try {
      for (const name of readdirSync(webuiDir)) {
        if (/^field-choice\..+\.json$/.test(name)) perDocPresent = true;
        if (name === "field-choice.json") runLevelPresent = true;
      }
    } catch {
      /* 目录不存在=无账本，交由既有逐校验分支 */
    }
    if (perDocPresent && !runLevelPresent) {
      return {
        source: "proposal",
        decision: "none",
        candidate_name: null,
        groups: [],
        evidence: {},
        payload: null,
        note: "分组提案须逐单据类型提交:联合轮按单据类型分别调用(doc_type=bl 与 doc_type=ci 各一次,"
          + "每次提案的字段必须全部属于该单据类型,不得跨单据类型混分)——本次调用缺 doc_type,"
          + "无法按单据类型校验字段归属,不出卡",
      };
    }
  }
  const parsed = parseGroupingProposal(proposalRaw);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const proposal = parsed.proposal;
  // 返工清单第 298 条：重选卡——推荐候选预置为账本里已选的那套（用户改主意前先看到现行方案），
  // 卡面注明是重选；账本候选不在本次候选集时不强改推荐。
  const reconfirmPrior =
    input.groupingReconfirm === true && priorDecision.ok ? priorDecision.record : null;
  const reconfirmLedgerIndex = reconfirmPrior !== null
    ? proposal.candidates.findIndex((candidate) => candidate.name === reconfirmPrior.candidate_name)
    : -1;
  if (reconfirmLedgerIndex >= 0) proposal.recommendedIndex = reconfirmLedgerIndex;
  // D185(owner 2026-11-04 1104-5 实锤):字段覆盖完整性出卡前校验——候选字段并集
  // 必须=用户在字段清单卡确认的全集(field-choice per-doc 账本);漏/多都拒并点名,
  // 缺陷候选不上卡(此前只有内核全量校验在用户选完后拦——用户白选一次、字段集
  // 变了再重出卡,即「先漏一个字段再重新分」循环的机制根源)。
  if (input.runDir !== undefined) {
    const choice = readFieldChoice(input.runDir, input.docType);
    // D196(11-05 v-round-1105 实锤):去掉 D185 的 !all_fields 条件洞——全选路径
    // (all_fields=true)账本同样记全量清单(回显实证),跳过它=用户分组与字段契约
    // 分叉静默落账;confirmed_fields 空数组(存量旧账本)仍跳过(length>0 防御保留)。
    if (choice !== null && choice.confirmed_fields.length > 0) {
      const expected = new Set(choice.confirmed_fields);
      const offered = new Set<string>();
      for (const candidate of proposal.candidates) {
        for (const group of candidate.groups) for (const f of group.fields) offered.add(f);
      }
      const missing = [...expected].filter((f) => !offered.has(f));
      const extra = [...offered].filter((f) => !expected.has(f));
      if (missing.length > 0 || extra.length > 0) {
        return {
          source: "proposal",
          decision: "none",
          candidate_name: null,
          groups: [],
          evidence: { registration_inputs: registrationInputsPathOf(input.runDir) },
          payload: null,
          note: "分组候选与字段清单不一致,不出卡让用户选:"
            + (missing.length > 0 ? `漏了 ${missing.join("、")}` : "")
            + (missing.length > 0 && extra.length > 0 ? ";" : "")
            + (extra.length > 0 ? `多出清单外字段 ${extra.join("、")}` : "")
            + `——按用户确认的字段全集(共 ${String(expected.size)} 个)重新设计候选再来;用户不该在缺字段的方案上做选择。`
            + `构造规则(与工具描述同款,先核对再提交不要试错):每候选 groups 数组形态、每候选至少 2 组(单组=没分组)、组内字段并集恰好覆盖登记字段全集、每组至少 2 个字段`,
        };
      }
    }
  }
  const pick = (index: number): GroupingProposalCandidate => proposal.candidates[index] ?? proposal.candidates[0]!;
  const evidence: Record<string, unknown> = {
    candidate_count: proposal.candidates.length,
    recommended_index: proposal.recommendedIndex,
    recommended_name: pick(proposal.recommendedIndex).name,
    candidates: proposal.candidates.map((candidate, index) => ({
      name: candidate.name,
      recommended: index === proposal.recommendedIndex,
      group_count: candidate.groups.length,
    })),
  };
  // 用户选定＝把 recommended 旗标挪到他选的那个（内核只认 recommended:true，不新增字段）
  const withChoice = (candidateName: string): Record<string, unknown> => {
    const rawCandidates = Array.isArray(parsed.payload["candidates"]) ? (parsed.payload["candidates"] as unknown[]) : [];
    return {
      ...parsed.payload,
      candidates: rawCandidates.map((entry) => {
        const row = asRecordOf(entry) ?? {};
        return { ...row, recommended: (typeof row["name"] === "string" ? row["name"] : "") === candidateName };
      }),
    };
  };

  // 闸门口径更正（owner 2026-10-28）：**任何权限档位下，只要 agent 传了分组候选，就必须出选项卡**。
  // 理由：传候选这个动作本身就等于「在征求用户意见」——此时按档位静默替他选，用户永远看不到
  // 候选对比，也就永远纠正不了 agent 拟错的分组（真机：full 档下直接「按推荐候选自动选定」，用户
  // 连有第二套方案都不知道）。
  // 覆盖旧裁定 §8-1-A（full 档自动选定、不问）——新口径优先。
  // 仍保留的「不打扰」语义：用户没要求选（agent 不传候选）时，本函数根本走不到这里。
  const svc = input.ctx.get("userQuestions") as FormAskService | undefined;
  if (svc === undefined || typeof svc.ask !== "function") {
    const recommended = pick(proposal.recommendedIndex);
    return {
      source: "proposal",
      decision: "none",
      candidate_name: recommended.name,
      groups: recommended.groups,
      evidence,
      payload: null,
      note: "选择卡通道不可用——不替你选：先问用户要哪套分组，再把选定候选单独传进来重推（本次未下传分组建议）",
    };
  }
  // ci-bl-1103 防循环门:用户已在卡上要求 N 组(marker 在场)而本次候选组数不符
  // → 拒绝出卡(出卡=又一轮违背意愿的确认循环),强制 agent 按 N 组重设计。
  if (input.runDir !== undefined) {
    try {
      const marker = JSON.parse(readFileSync(join(input.runDir, "runtime", "webui", "grouping-request.json"), "utf8")) as { requested_group_count?: unknown };
      const requestedCount = typeof marker.requested_group_count === "number" ? marker.requested_group_count : null;
      if (requestedCount !== null) {
        const mismatched = proposal.candidates.filter((candidate) => candidate.groups.length !== requestedCount);
        if (mismatched.length === proposal.candidates.length) {
          return {
            source: "proposal",
            decision: "regroup_required",
            candidate_name: null,
            groups: [],
            evidence,
            payload: null,
            note: `用户已明确要求${String(requestedCount)}组,本次候选全部不是${String(requestedCount)}组(${proposal.candidates.map((c) => `${c.name}=${String(c.groups.length)}组`).join("、")})——拒绝出卡(否则又是违背意愿的确认循环):按${String(requestedCount)}组重新设计候选后再来`,
          };
        }
      }
    } catch { /* marker 缺席/损坏=无组数约束,照常出卡 */ }
  }
  const question: ChoiceAskQuestion = {
    id: `grouping-${input.runId}${docTag}`,
    question: `分组方案确认 — ${input.runId}${input.docType !== undefined && input.docType !== "" ? `（${input.docType} 类）` : ""}${registrationQuote != null ? `（按你说的「${registrationQuote}」，确认或改）` : ""}${reconfirmPrior !== null ? `（重选——你此前已选定「${reconfirmPrior.candidate_name}」，本次按你的要求重新确认分组${reconfirmLedgerIndex >= 0 ? "，现行这套仍为推荐候选" : "，但它已不在候选里，请从新候选里选或要求重新设计"}）` : ""}`,
    header: input.docType !== undefined && input.docType !== "" ? `分组·${input.docType}` : "分组",
    detail: [
      ...(reconfirmPrior !== null
        ? [`本次是分组重选：你在这个 run 里已选定过「${reconfirmPrior.candidate_name}」，这次改选会覆写原选择（训练尚未启动，改完仍按新分组生成样本）。`]
        : []),
      `这里有 ${String(proposal.candidates.length)} 套分组，请选一套：`,
      ...proposal.candidates.map((candidate) => `  · ${candidate.name}：${groupingCandidateDescriptionOf(candidate)}${(candidate.groups.length > 3) ? "（超出建议组数区间）" : ""}`),
      "建议 2-3 组：字段按语义聚合即可，更多组会稀释每组样本量；下列方案超 3 组的，可在输入框写「改成 N 组」或要求按 2-3 组重新设计。",
      "选完按这套分组生成训练样本，分组表会贴给你看。",
    ].join("\n"),
    options: proposal.candidates.map((candidate) => ({
      label: candidate.name,
      description: groupingCandidateDescriptionOf(candidate),
    })),
    multiSelect: false,
  };
  try {
    const answers = await svc.ask({ questions: [question], agent: input.exec.agent, signal: input.exec.signal });
    const firstAnswer = answers.answers[0];
    const selectedName = firstAnswer !== undefined ? (firstAnswer.selected[0] ?? "") : "";
    const customText = (firstAnswer?.custom ?? "").trim();
    const chosen = proposal.candidates.find((candidate) => candidate.name === selectedName);
    if (chosen === undefined) {
      // 批3-3(#30 账本防污染):用户没在候选里选定(自述分组=custom 自由输入,或未选提交)
      // ——不替选、不落账。此前静默 fallback recommended 会把 agent 的推荐落进
      // user_selected 账本,污染内核凭据比对基准(r2 账本错位形态);自由文本
      // 不直达生成面——把用户原话带回,组装成新候选重新出卡让用户正式选定。
      //
      // B3c（2026-11-21 owner 裁定）：组数不由工具从自由文本猜——闭集查表也是替 agent 做语义理解。
      // 用户原话一律回传 agent；agent 读懂后带 requested_group_count 显式参数重调，
      // 工具据此落 marker 供下一轮出卡做硬约束（ci-bl-1103 防循环确认的护栏因此保住）。
      return {
        source: "proposal",
        decision: "none",
        candidate_name: null,
        groups: [],
        evidence,
        payload: null,
        // 用户在卡上自述的原话（vendor 原样给出，本工具不做语义解析）。
        user_words: customText === "" ? null : customText.slice(0, 200),
        note: customText !== ""
          ? "用户在卡上自述了分组内容（见 user_words），未选候选；本次未下传分组、未落账"
          : "用户未在候选里选定也未自述；本次未下传分组、未落账",
      };
    }
    const chosenPayload = withChoice(chosen.name);
    // ci-bl-1103:用户已选定=组数意愿已满足,清 marker(后续重跑不再受组数门约束)
    if (input.runDir !== undefined) {
      try { rmSync(join(input.runDir, "runtime", "webui", "grouping-request.json"), { force: true }); } catch { /* 清理失败不阻断 */ }
    }
    // ── D-c：选定即落账（**这里就写，不等段成功**）──────────────────────────
    // 顺序是刻意的：段随后可能 blocked/异常，若等段成功再写，选择又会蒸发一次。
    // 落点 runtime/webui（卡面输入态，与 config-snapshot／pending-confirm 同域）——
    // **不是** analysis/decisions：那是内核 DecisionGate 的判定账，语义不同层。
    let decisionPath: string | null = null;
    let decisionWriteNote = "";
    if (input.runDir !== undefined) {
      try {
        decisionPath = writeGroupingDecision(input.runDir, {
          run_id: input.runId,
          candidate_name: chosen.name,
          groups: chosen.groups as unknown as Record<string, unknown>[],
          payload: chosenPayload,
          fields_digest: fieldsDigestOf(input.fieldConfigPath),
          field_count: chosen.groups.reduce((sum, group) => sum + group.fields.length, 0),
          decided_at: new Date().toISOString(),
          source: "user_selected",
        }, input.docType);
      } catch (cause) {
        // 落账失败不改判选择本身（选择仍然本次生效），但必须如实说出「没存住」——
        // 静默失败＝下次又重问一遍，用户会以为系统没记住。
        decisionWriteNote = `（注意：选择已生效，但落账失败 ${String(cause).slice(0, 120)}——重跑可能再问一次）`;
      }
      // W6/D163：同步写 inputs.json（实验门 inputs_plan 来源）——卡上选定＝用户决定
      if (input.runDir !== undefined) {
        const groupMap: Record<string, string[]> = {};
        for (const group of chosen.groups as unknown as Array<{ name: string; fields: string[] }>) {
          groupMap[group.name] = group.fields;
        }
        writeInputsGrouping(input.runDir, {
          resolved_via: registrationQuote != null ? "user_stated" : "user_confirmed",
          groups: groupMap,
          quote: registrationQuote,
        });
      }
    }
    return {
      source: "proposal",
      decision: "user_selected",
      candidate_name: chosen.name,
      groups: chosen.groups,
      evidence: decisionPath !== null ? { ...evidence, decision_ledger: decisionPath } : evidence,
      payload: chosenPayload,
      note:
        `用户选定了「${chosen.name}」（${String(chosen.groups.length)} 组）——按这套分组走`
        + (decisionPath !== null ? `；已记账本，同一次 run 重跑不再重复问` : "")
        + (reconfirmPrior !== null ? `（重选生效：已覆写此前选定的「${reconfirmPrior.candidate_name}」）` : "")
        + decisionWriteNote,
    };
  } catch (cause) {
    const code = (cause as { code?: string }).code;
    const recommended = pick(proposal.recommendedIndex);
    return {
      source: "proposal",
      decision: "none",
      candidate_name: recommended.name,
      groups: recommended.groups,
      evidence,
      payload: null,
      note:
        code === "ASK_CANCELLED"
          ? "用户关掉了分组卡（未选）——按未确认处理：不要替用户假定分组，本次未下传分组建议"
          : `分组卡应答失败：${String(cause).slice(0, 160)}——按未确认处理，本次未下传分组建议`,
    };
  }
};

// ── D99：experiment_setup 段负样本目标带（内核 argparse --negative-ratio-target，
//    D90 用户确认值通路的 harness 侧补派——本次训练方案卡 negative_ratio_target 确认值
//    经本参进实验门；内核显式才下传实验门脚本，来源标 user_specified）──

/** 负样本构造带缺省形态（内核构造器常量 NEGATIVE_RATIO_CONSTRUCTION_BAND=(0.02,0.05)
 *  同源——TRAINING_PIN_CONSTANTS.negative_ratio 同值；「缺省不静默」呈现与返回体
 *  kernel_default 标注共用）。 */
export const NEGATIVE_RATIO_DEFAULT_BAND = "0.02,0.05";

/** 审批卡负样本带行（仅 experiment_setup 段追加——与分组方案行同款「缺省不静默」：
 *  显式给标注用户指定；未给明示按构造器内置常量带兜底，不让缺省偷偷生效）。 */
export const negativeRatioApprovalLine = (band: string): string => {
  if (band !== "") return `负样本构造带：${band}（用户指定——实验门以该值锁定）`;
  return `负样本构造带：未指定——将按构造器内置常量带（${NEGATIVE_RATIO_DEFAULT_BAND}）兜底`;
};

// ── A 面：构造参数确认段（分组确认／mode5 增广／targeted 建议）──────────
//
//  三条都是「必须用户确认」的参数（内核 SKILL：字段分组与 mode5 增广必须用户确认，
//  mode5 扩充倍数不得固定值；targeted 必带字段由风险分析推荐后经用户确认写入配置）。
//  此前 harness 侧**没有任何参数通道**，模型即使分析出建议也表达不出来——这正是
//  「为什么行数这么少」的真实原因之一（分组未确认 → mode1 不生成）。

/** P1-5 卡时机断言:段头风险件是否"分析已完成"(在场且 field_scores 非空)。 */
const mode5AnalysisReadyOf = (runDir: string, docType?: string): boolean => {
  const rel = docType !== undefined && docType !== "" ? `data/risk-signals/${docType}` : "data/risk-signals";
  try {
    const doc = JSON.parse(readFileSync(join(resolveRunSubdir(runDir, rel), "field_risk_signals.json"), "utf8")) as {
      field_scores?: unknown; visual_channel?: { image_semantics?: unknown };
    };
    const scores = doc.field_scores;
    const pending = doc.visual_channel?.image_semantics === "pending_agent_readings";
    return typeof scores === "object" && scores !== null && Object.keys(scores as object).length > 0 && !pending;
  } catch {
    return false;
  }
};

/** 构造参数确认段（仅 experiment_setup 段追加）：三行如实呈现确认态与建议值。
 *
 *  「缺省不静默」：未确认一律明说对应 kind 不生成，不让缺省偷偷生效；
 *  有 agent 建议时把建议值、理由与出处校验态一起摆到卡上（建议值作为默认倍数生效，
 *  卡上可改；targeted 的建议仍须显式采纳）。 */
export const constructionParamsApprovalLines = (input: {
  groupingConfirm: boolean;
  mode5Random: number | undefined;
  /** 调用方在统计件里给的建议倍数（未给则 undefined）：卡面据实呈现，
   *  不硬写某个常数——审批发生在内核计算之前，倍数真值以内核回执为准。 */
  mode5Suggested?: number | undefined;
  targetedAdvice: { carry: string[]; min: number | null; max: number | null; reason: string; evidence: string[]; evidenceStatus: string } | undefined;
  targetedPlan?:
    | { targetRows: number; perPage: number; coverageFloor: number; coveredFields: number; reason: string }
    | undefined;
  riskSignalsProvided?: boolean;
  /** 智能分析完成态(mode5 分析件在盘):未完成时即便有建议值也不出确认形态(卡时机断言)。 */
  analysisReady?: boolean;
}): string => {
  // 问题 6（owner 2026-10-28）：mode0/mode1/mode5/targeted 是工程内部叫法，
  // 一律不得出现在用户可见文案里——按「这套参数会产出什么样本」说人话。
  const partGroup = input.groupingConfirm
    ? "分组：按分组生成（产品默认，必分组不提问）"
    : "分组方案：待定——分组候选上卡后由用户选定（2-3 组优先，上限 5），未选定前不生成分组样本";
  // 未显式给倍数时不写具体数字：倍数由内核按「调用方建议 > 字段难度与预算推荐 >
  // 默认开的最低倍数」定，审批前无法确定——写死数字会与实际执行不一致。
  const suggestedLabel =
    typeof input.mode5Suggested === "number" ? `（建议 ${input.mode5Suggested} 倍）` : "";
  const partM5 =
    // P1-5:显式值(含 0=明确关停)是用户已做的决定,先于分析门槛呈现;
    // 只有「未确认」形态才要求分析在场(分析未完成→不预设默认生成)。
    input.mode5Random === undefined && input.analysisReady !== true
      ? "随机子集增强：**图像分析未完成——本轮不确认倍数**（先按看图清单完成判读回填，"
        + "分析在场后重跑本段，卡上会带建议倍数与难度依据）"
      : input.mode5Random === undefined
        ? `随机子集增强：未确认——**按建议倍数额度默认生成**${suggestedLabel}，` +
          "具体倍数随执行回执给出（受字段难度与预算护栏约束），要改直接说"
        : input.mode5Random === 0
          ? "随机子集增强：0 倍（显式不启用）"
          : `随机子集增强：${input.mode5Random} 倍（已确认）`;
  let partTargeted: string;
  const adv = input.targetedAdvice;
  if (adv === undefined) {
    partTargeted = "重点字段组合：未提供建议（必带字段与字段数区间按当前生效值构造）";
  } else {
    const range = adv.min !== null && adv.max !== null ? `${adv.min}-${adv.max} 字段` : "区间不主张";
    // 出处三态：已校验／待内核校验（风险信号已随调用带上）／无信号不校验
    // ——审批前拿不到内核结论，不能把「待校验」说成「无风险信号」（会误导 owner）。
    const ev =
      adv.evidenceStatus === "verified"
        ? "出处已校验"
        : input.riskSignalsProvided === true
          ? "出处待内核按本批风险信号校验"
          : "未提供风险信号，出处不做校验";
    partTargeted =
      `重点字段组合建议：必带 ${adv.carry.length > 0 ? adv.carry.join("、") : "(无)"}、${range}` +
      `（建议未自动生效；${ev}）——理由：${adv.reason}`;
  }
  // D145：规模（目标条数／每页条数／每组最少次数）由模型判断，卡上必须显形——
  // 此前规模由「风险分≥2.0」隐含决定，383 页只出 83 行也没人看得见。
  const plan = input.targetedPlan;
  const partScale =
    plan === undefined
      ? "重点字段组合规模：未给计划——按「页数×倍率（缺省 1 倍）」反推，每页条数由可用页数算出"
      : `重点字段组合规模：计划 ${plan.targetRows} 条、每页 ${plan.perPage} 条、每个字段至少 ${plan.coverageFloor} 次` +
        `（覆盖 ${plan.coveredFields} 个字段；由模型按数据缺口判断，引擎只做上限护栏）——理由：${plan.reason}`;
  return `构造参数确认：\n- ${partGroup}\n- ${partM5}\n- ${partTargeted}\n- ${partScale}`;
};

// ── E3 补：run 落点解析与内核 canonical RunLayout 对齐 ──

/** run 落点解析（与内核 RunLayout/v3 同序，单源）：
 *   ① v3 实验树 `<wp>/experiments/<exp>/<runId>`（canonical，唯一写面与主读面）；
 *   ② v2 实验树 `<wp>/experiments/<exp>/runs/<runId>`（存量只读兼容）；
 *   ③ legacy `<wp>/workspace/runs/<runId>`（v1 固定名桶）／④ `<wp>/runs/<runId>`。
 *  ①② 与 ③（v1 固定名桶）归 "canonical"，④ 归 "legacy"（存量兼容）。
 *  全缺＝run 尚未创建 → 返回 v3 占位（不建目录，实验归属按内核同式推导为 <YYYYMMDD>-adhoc，
 *  落位归 register 段 create_run）。命中项为软链即拒（E2 同纪律——不接受镜像/软链自救）。 */
export const resolvePipelineRunDir = (
  workspacePath: string,
  runId: string,
  experiment?: string,
): { runDir: string; layout: "canonical" | "legacy" }
  | { error: "run_dir_symlink_rejected" | "run_id_ambiguous"; note: string } => {
  const symlinkRejected = (dir: string): { error: "run_dir_symlink_rejected"; note: string } | null => {
    try {
      if (lstatSync(dir).isSymbolicLink()) {
        return { error: "run_dir_symlink_rejected", note: "run 目录落点是软链——请使用真实工作区路径（不接受镜像/软链）" };
      }
    } catch { /* 不存在/不可探测——按不命中处理 */ }
    return null;
  };
  const experiments = join(workspacePath, "experiments");
  // F1(ci-bl-1103-3):命中口径对齐内核 locate_run_dir——目录存在且带 run.json
  // (卡片落账 mkdir 出来的无 run.json 幽灵目录不算命中,防自我中毒);显式实验
  // 优先(不猜);枚举多命中 fail-closed 报歧义,绝不按目录序挑一个。
  const isRealRun = (dir: string): boolean => existsSync(join(dir, "run.json"));
  if (typeof experiment === "string" && experiment.trim() !== "") {
    const direct = join(experiments, experiment.trim(), runId);
    if (existsSync(direct)) {
      const rejected = symlinkRejected(direct);
      if (rejected !== null) return rejected;
    }
    return { runDir: direct, layout: "canonical" };
  }
  const expNames: string[] = [];
  try {
    for (const entry of readdirSync(experiments, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith(".")) expNames.push(entry.name);
    }
  } catch { /* 无实验树＝纯 legacy 工作区 */ }
  // v3 全树优先于 v2 全树（同 run 在 v3/v2 并存时认 v3——不按实验名字典序偶然择一）
  const v3Hits: string[] = [];
  const v2Hits: string[] = [];
  for (const name of expNames) {
    const v3 = join(experiments, name, runId);
    const v2 = join(experiments, name, "runs", runId);
    if (existsSync(v3) && isRealRun(v3)) v3Hits.push(v3);
    else if (existsSync(v2) && isRealRun(v2)) v2Hits.push(v2);
  }
  const hits = v3Hits.length > 0 ? v3Hits : v2Hits;
  if (hits.length > 1) {
    return {
      error: "run_id_ambiguous",
      note: `同 run_id 在多个实验下命中，拒绝猜测（请显式传 experiment）：${hits.join("；")}`,
    };
  }
  if (hits.length === 1) {
    const rejected = symlinkRejected(hits[0] as string);
    if (rejected !== null) return rejected;
    const v2 = v3Hits.length === 0;
    return { runDir: hits[0] as string, layout: v2 ? "canonical" : "canonical" };
  }
  // v1 固定名桶 `<wp>/workspace/runs/<id>` 仍归 canonical 档（存量只读兼容，语义不变）；
  // `<wp>/runs/<id>`（ADR-0005 旧桶）才是 legacy。
  const v1Bucket = join(workspacePath, "workspace", "runs", runId);
  if (existsSync(v1Bucket)) {
    const rejected = symlinkRejected(v1Bucket);
    if (rejected !== null) return rejected;
    return { runDir: v1Bucket, layout: "canonical" };
  }
  const legacy = join(workspacePath, "runs", runId);
  if (existsSync(legacy)) {
    const rejected = symlinkRejected(legacy);
    if (rejected !== null) return rejected;
    return { runDir: legacy, layout: "legacy" };
  }
  // 全缺＝run 尚未创建：返回**与内核同式的 v3 占位路径**（纯路径计算，不建目录）。
  // 内核 walkthrough_pipeline 的 _resolve_run_target 同样在 run 不在场时取 canonical 占位、
  // 由 register 段 create_run 落位；占位实验归属推导序与之逐条同源
  // （①显式 --experiment ②既有 run 的 experiment_id ③按日期 <YYYYMMDD>-adhoc）。
  // ①② 在此恒不成立（能命中就已在上面的候选扫描里返回；本工具无 --experiment 入参），
  // 故落 ③。**旧实现在此返回 `<wp>/runs/<run_id>`（legacy 桶）当新建落点——写侧自己造
  // 游离 run，正是本轮要消灭的错位桶 bug 的另一半。**
  return { runDir: join(experiments, adhocExperimentId(new Date()), runId), layout: "canonical" };
};

/** 未命名实验（adhoc）标识推导——与内核 `<YYYYMMDD>-adhoc` 同式同值（本地时区日期）。 */
const adhocExperimentId = (now: Date): string => {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-adhoc`;
};

// ── E3：experiment_setup 段预算三参（max_total_tokens／像素对）——显式 > 确认快照
//    兜底 > unspecified（不下传）。本次训练方案卡的预算三要素经本通路进实验门（缺口 D
//    产品管道：确认卡落 config-snapshot.json → 本段工具兜底读并下传，全程零代写）。──


/** 预算三参来源三值闭集（审批卡/返回体逐参标注——「缺省不静默」）。 */
export type ExperimentTokenParamSource = "user_specified" | "config_snapshot" | "unspecified";

/** 预算五参键（参数名与快照 confirmed 键、本次训练方案卡键同名同义）。
 *  C（2026-10-26）五参同门：cutoff_len／max_model_len 与构造上限、像素对一起经本段进
 *  实验门 token_gate——内核 b17 起据此落 <run>/prep/token_budget.json（不再写死基线）。 */
export const EXPERIMENT_TOKEN_PARAM_KEYS: readonly string[] = [
  "max_total_tokens",
  "cutoff_len",
  "max_model_len",
  "image_min_pixels",
  "image_max_pixels",
];

// ── T3：training_prep 段卡位（visible_devices）——显式 > 确认快照 > 不下传（回退 deploy）──
//
// 历史缺口：本次训练方案卡把卡位写进 config-snapshot，但 training_prep 只认工具显式参数，
// 快照桥（training_overrides 九键白名单）**按内核口径排除** visible_devices（内核明确
// 不收该键，执行面走 deploy/launch 的 --visible-devices 旗标）——于是「卡面选了卡位却不生效」。
// 修法不是把它塞进九键（内核会拒），而是让本段的专用旗标也具备「显式 > 快照」来源链，
// 与预算五参同构；两者皆无＝不下传，内核回退 deploy 层 cuda_visible_devices。

/** 卡位来源三值（审批卡/返回体标注——「缺省不静默」）。 */
export type VisibleDevicesSource = "user_specified" | "config_snapshot" | "deploy_default";

export const VISIBLE_DEVICES_SOURCE_LABEL: Readonly<Record<VisibleDevicesSource, string>> = {
  user_specified: "用户指定",
  config_snapshot: "确认快照",
  deploy_default: "未指定——回退部署层（cuda_visible_devices）",
};

/** 快照里的卡位值（confirmed.visible_devices，字符串面；空/非法形态原样返回给调用方判）。 */
export const snapshotVisibleDevicesOf = (runDir: string): string => {
  try {
    const parsed = JSON.parse(readFileSync(resolveRunFile(runDir, "webui/config-snapshot.json"), "utf8")) as {
      confirmed?: Record<string, unknown>;
    };
    const raw = parsed?.confirmed?.["visible_devices"];
    return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
  } catch {
    return "";
  }
};

/** 卡位终值解析（仅 training_prep 段）：显式 > 快照 > 部署缺省；形态非法即拒（不静默纠正、
 *  不猜卡位——卡位错了等于训练跑在错的卡上）。形态判据单源＝confirmFace.visibleDevicesViolationsOf
 *  （与方案卡同一套业务文案）。 */
export const resolveVisibleDevices = (
  args: { visible_devices?: unknown },
  runDir: string,
): { ok: true; value: string; source: VisibleDevicesSource } | { ok: false; error: string; note: string } => {
  const explicit = typeof args.visible_devices === "string" ? args.visible_devices.trim() : "";
  const snapshot = explicit === "" ? snapshotVisibleDevicesOf(runDir) : "";
  const value = explicit !== "" ? explicit : snapshot;
  const source: VisibleDevicesSource = explicit !== "" ? "user_specified" : snapshot !== "" ? "config_snapshot" : "deploy_default";
  if (value === "") return { ok: true, value: "", source };
  const violations = visibleDevicesViolationsOf([{ key: "visible_devices", value }]);
  if (violations.length > 0) {
    const from = source === "config_snapshot" ? "确认快照里的" : "参数里的";
    return { ok: false, error: "visible_devices_invalid", note: `${from}卡位不可用：${violations.join("；")}——请修正后重推（不静默纠正）` };
  }
  return { ok: true, value, source };
};

/** 五参键值类型（缺项＝键不在，不造占位）。 */
export type ExperimentTokenParams = Partial<
  Record<"max_total_tokens" | "cutoff_len" | "max_model_len" | "image_min_pixels" | "image_max_pixels", number>
>;

/** 来源标注文案（审批卡行单源）。 */
export const TOKEN_PARAM_SOURCE_LABEL: Readonly<Record<ExperimentTokenParamSource, string>> = {
  // 语义纠正（owner 2026-10-28 当场指出）：`user_specified` 的真实含义只是「本次调用显式传了」，
  // 而传值的是 agent、不是用户。原先显示「用户指定」＝把 agent 的臆断说成用户的话
  // （真机：用户从没给过 cutoff_len=8192／max_model_len=16384，卡上却写「用户指定」，
  //  用户看到后第一反应是「推理窗口不是定了默认 12800 吗」——完全合理）。
  user_specified: "本次调用传入，非你在方案卡确认",
  config_snapshot: "你在方案卡确认的",
  unspecified: "未指定——内核按缺省处理",
};

/** 显式参数取值校验：安全正整数（非此形态卡前快败——fail-closed 不猜不修不夹取）。 */
export const isSafePositiveInteger = (raw: unknown): raw is number =>
  typeof raw === "number" && Number.isSafeInteger(raw) && (raw as number) > 0;

/** run 目录确认快照兜底读取（webui/config-snapshot.json 的 confirmed 子对象五键；
 *  快照缺席/键非安全正整数＝该键无兜底值（如实 unspecified，不造占位）。 */
export const snapshotTokenParamsOf = (runDir: string): ExperimentTokenParams => {
  const out: ExperimentTokenParams = {};
  try {
    const parsed = JSON.parse(readFileSync(resolveRunFile(runDir, "webui/config-snapshot.json"), "utf8")) as {
      confirmed?: Record<string, unknown>;
    };
    const confirmed = parsed?.confirmed;
    if (confirmed === null || typeof confirmed !== "object") return out;
    for (const key of EXPERIMENT_TOKEN_PARAM_KEYS) {
      const raw = (confirmed as Record<string, unknown>)[key];
      // 快照键值历史形态为字符串（本次训练方案卡值全字符串面）——数字/纯数字串均认
      const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.trim()) : NaN;
      if (isSafePositiveInteger(num)) out[key as keyof ExperimentTokenParams] = num;
    }
  } catch { /* 快照缺席/解析失败＝无兜底值（fail-open：兜底面不阻塞段触发） */ }
  return out;
};

/** 预算五参终值解析（仅 experiment_setup 段调用）：显式参数 > 快照兜底，逐参独立
 *  来源标注；显式值非法形态直接快败（error 不下传不进审批——坏参数不消耗放行）。 */
export const resolveExperimentTokenParams = (
  args: Partial<Record<string, unknown>>,
  runDir: string,
):
  | { ok: true; values: ExperimentTokenParams; sources: Record<string, ExperimentTokenParamSource> }
  | { ok: false; error: string; note: string } => {
  const values: ExperimentTokenParams = {};
  const sources: Record<string, ExperimentTokenParamSource> = {};
  const snapshot = snapshotTokenParamsOf(runDir);
  const labels: Record<string, string> = {
    max_total_tokens: "max_total_tokens（单样本 token 上限，正整数）",
    cutoff_len: "cutoff_len（训练截断长度，正整数；须 ≥ max_total_tokens）",
    max_model_len: "max_model_len（推理窗口，正整数；须 ≥ max_total_tokens）",
    image_min_pixels: "image_min_pixels（最小像素，正整数）",
    image_max_pixels: "image_max_pixels（最大像素，正整数）",
  };
  for (const key of EXPERIMENT_TOKEN_PARAM_KEYS) {
    const raw = (args as Record<string, unknown>)[key];
    if (raw === undefined) {
      const fallback = snapshot[key as keyof ExperimentTokenParams];
      if (fallback !== undefined) {
        values[key as keyof ExperimentTokenParams] = fallback;
        sources[key] = "config_snapshot";
      } else {
        sources[key] = "unspecified";
      }
      continue;
    }
    if (!isSafePositiveInteger(raw)) {
      return { ok: false, error: `${key}_invalid`, note: `${labels[key]}——得 ${String(raw)}（非安全正整数即拒，不夹取）` };
    }
    values[key as keyof ExperimentTokenParams] = raw;
    sources[key] = "user_specified";
  }
  return { ok: true, values, sources };
};

/** 审批卡预算五参行（仅 experiment_setup 段追加——终值与来源双双上卡；unspecified
 *  明示「内核按缺省处理」，缺省不静默）。 */
export const experimentTokenApprovalLine = (
  values: ExperimentTokenParams,
  sources: Record<string, ExperimentTokenParamSource>,
): string =>
  `预算五参（实验门）：${EXPERIMENT_TOKEN_PARAM_KEYS.map((key) => {
    const value = values[key as keyof ExperimentTokenParams];
    return `${key}=${value !== undefined ? String(value) : "未定"}（${TOKEN_PARAM_SOURCE_LABEL[sources[key] ?? "unspecified"]}）`;
  }).join("／")}`;

// ── E4-乙（改动 1）：training_prep 段 training_overrides——九键白名单训练参数单源桥 ──
//    （确认卡 → 快照〔唯一出口〕 → 本桥下传；convention 态只呈现不下传——缺省单源在内核）

/** training_overrides 九键白名单（内核 b9 generate_iteration_config TRAINING_OVERRIDES_KEYS
 *  逐字同源——E4-乙补：harness 原第十键 visible_devices 系误列，内核明确排除（执行面走
 *  deploy/launch）；warmup_ratio 补齐）。base_model_path 走 training_prep 段 --base-model
 *  专参（A-E14b）、dataset_keys 内核实算只读（D92）、negative_ratio_target 归
 *  experiment_setup 段（D99）、visible_devices 走 deploy/launch——皆不入本桥。 */
export const TRAINING_OVERRIDE_KEYS: readonly string[] = [
  "per_device_train_batch_size",
  "gradient_accumulation_steps",
  "nproc_per_node",
  "num_train_epochs",
  "learning_rate",
  "lora_rank",
  "lora_alpha",
  "deepspeed",
  "warmup_ratio",
];

/** 整数键闭集（内核 parse_training_overrides 的 isinstance(value,int) 面——下传 JSON 须原生
 *  整数，字符串数字会被 training_overrides_value_invalid 拒；呈现面仍统一字符串）。 */
export const TRAINING_OVERRIDE_INT_KEYS: ReadonlySet<string> = new Set([
  "per_device_train_batch_size",
  "gradient_accumulation_steps",
  "nproc_per_node",
  "num_train_epochs",
  "lora_rank",
  "lora_alpha",
]);

/** 禁入键专项闭集（像素对＋TokenBudget 三键——分别走 experiment_setup 预算三参（E3）
 *  与 token 预算链路（内核 K1-2：cutoff 唯一来源 prep/token_budget.json）；混入本桥
 *  即双源，卡前快败）。 */
export const TRAINING_OVERRIDE_FORBIDDEN_KEYS: readonly string[] = [
  "image_min_pixels",
  "image_max_pixels",
  "max_total_tokens",
  "cutoff_len",
  "max_model_len",
];

/** training_overrides 逐键来源四值闭集（审批卡/返回体标注——「缺省不静默」）。 */
export type TrainingOverrideSource = "user_confirmed" | "config_snapshot" | "derived" | "convention";

/** 来源标注文案（审批卡行单源；user_confirmed＝当次显式确认值、config_snapshot＝本次训练方案确认值
 *  确认快照、derived＝global_batch=256 派生、convention＝内核惯例缺省〔只呈现不下传〕）。 */
export const TRAINING_OVERRIDE_SOURCE_LABEL: Readonly<Record<TrainingOverrideSource, string>> = {
  user_confirmed: "用户确认",
  config_snapshot: "沿用方案确认值",
  derived: "按总批次自动推算",
  convention: "产品缺省",
};

/** run 目录确认快照兜底读取（webui/config-snapshot.json 的 confirmed 子对象——九键
 *  白名单筛＋bs 分档输入 cutoff_len〔仅判档用，不在白名单、不下传〕；快照缺席/解析
 *  失败＝空兜底（fail-open：兜底面不阻塞段触发）。 */
export const snapshotTrainingOverridesOf = (
  runDir: string,
): { overrides: Record<string, string>; cutoffLen: number | undefined } => {
  const out: Record<string, string> = {};
  let cutoffLen: number | undefined;
  try {
    const parsed = JSON.parse(readFileSync(resolveRunFile(runDir, "webui/config-snapshot.json"), "utf8")) as {
      confirmed?: Record<string, unknown>;
    };
    const confirmed = parsed?.confirmed;
    if (confirmed === null || typeof confirmed !== "object") return { overrides: out, cutoffLen };
    for (const key of TRAINING_OVERRIDE_KEYS) {
      const raw = (confirmed as Record<string, unknown>)[key];
      if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
        out[key] = String(raw);
      }
    }
    const rawCutoff = (confirmed as Record<string, unknown>)["cutoff_len"];
    const cutoffNum = typeof rawCutoff === "number" ? rawCutoff : typeof rawCutoff === "string" ? Number(rawCutoff.trim()) : NaN;
    if (Number.isFinite(cutoffNum) && cutoffNum > 0) cutoffLen = cutoffNum;
  } catch { /* 快照缺席/解析失败＝无兜底值 */ }
  return { overrides: out, cutoffLen };
};

/** training_overrides 终值解析（仅 training_prep 段调用）：显式参数 > 确认快照 >
 *  accum 派生（bs×nproc 终值在场时，global_batch=256 整除校验——除不尽停点）>
 *  convention（bs 内核分档缺省／deepspeed ds_z3_offload——只呈现不下传）。
 *  白名单外键/禁入键/值形态非法＝卡前快败（先于审批，坏参数不消耗放行）。 */
export const resolveTrainingOverrides = (
  args: { training_overrides?: unknown },
  runDir: string,
):
  | {
      ok: true;
      values: Record<string, string>;
      sources: Record<string, TrainingOverrideSource>;
      /** 注入面（convention 态不含——缺省单源在内核；数值键已转内核 parse 契约的
       *  原生 number 形态，learning_rate/deepspeed 保持字符串）。 */
      passDown: Record<string, string | number>;
    }
  | { ok: false; error: string; note: string } => {
  const raw = args.training_overrides;
  const explicit: Record<string, string> = {};
  if (raw !== undefined) {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, error: "training_overrides_invalid", note: `training_overrides 须为键值对象（得 ${Array.isArray(raw) ? "数组" : typeof raw}）` };
    }
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (TRAINING_OVERRIDE_FORBIDDEN_KEYS.includes(key)) {
        return {
          ok: false,
          error: "training_overrides_forbidden_key",
          note: `training_overrides 不收 ${key}——像素对（image_min_pixels/image_max_pixels）与 TokenBudget 三键（max_total_tokens/cutoff_len/max_model_len）分别走 experiment_setup 段预算三参与 token 预算链路，混入即双源`,
        };
      }
      if (!TRAINING_OVERRIDE_KEYS.includes(key)) {
        return { ok: false, error: "training_overrides_invalid", note: `training_overrides 键 ${key} 不在九键白名单（${TRAINING_OVERRIDE_KEYS.join("/")}）——白名单外参数不收` };
      }
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        return { ok: false, error: "training_overrides_invalid", note: `training_overrides[${key}] 须为字符串/数字/布尔（得 ${value === null ? "null" : Array.isArray(value) ? "数组" : typeof value}）` };
      }
      explicit[key] = String(value);
    }
  }
  const snapshotBundle = snapshotTrainingOverridesOf(runDir);
  const snapshot = snapshotBundle.overrides;
  const values: Record<string, string> = {};
  const sources: Record<string, TrainingOverrideSource> = {};
  for (const key of TRAINING_OVERRIDE_KEYS) {
    if (explicit[key] !== undefined) {
      values[key] = explicit[key];
      sources[key] = "user_confirmed";
    } else if (snapshot[key] !== undefined) {
      values[key] = snapshot[key];
      sources[key] = "config_snapshot";
    }
  }
  // derived：accum 无终值而 bs×nproc 终值在场 → global_batch=256 派生（除不尽停点——禁静默取整）
  if (values["gradient_accumulation_steps"] === undefined) {
    const bsNum = Number(values["per_device_train_batch_size"]);
    const nprocNum = Number(values["nproc_per_node"]);
    if (Number.isFinite(bsNum) && bsNum > 0 && Number.isFinite(nprocNum) && nprocNum > 0) {
      const derived = deriveGradAccum(Math.round(bsNum), Math.round(nprocNum));
      if ("error" in derived) {
        return { ok: false, error: "training_overrides_derive_failed", note: `gradient_accumulation_steps 派生失败（bs=${values["per_device_train_batch_size"]}×nproc=${values["nproc_per_node"]}）：${derived.error}——请调整组合或显式给出 accum` };
      }
      values["gradient_accumulation_steps"] = String(derived.accum);
      sources["gradient_accumulation_steps"] = "derived";
    }
  }
  // convention（只呈现不下传——缺省单源在内核）：bs 按 cutoff 分档（cutoff 取快照确认值
  // 〔分档输入，仅判档〕，缺席按惯例基线判档）；deepspeed 与内核统一 ds_z3_offload
  // （E4-乙改动 2 同批）。
  if (values["per_device_train_batch_size"] === undefined) {
    values["per_device_train_batch_size"] = String(kernelBsDefaultOf(snapshotBundle.cutoffLen));
    sources["per_device_train_batch_size"] = "convention";
  }
  if (values["deepspeed"] === undefined) {
    values["deepspeed"] = "ds_z3_offload";
    sources["deepspeed"] = "convention";
  }
  const passDown: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(values)) {
    if (sources[key] === "convention") continue;
    // 内核 parse 契约：整数键原生 number（字符串数字会被拒）；warmup_ratio number；
    // learning_rate 数值串原样（内核 str(value).strip() 面）；deepspeed 字符串。
    if (TRAINING_OVERRIDE_INT_KEYS.has(key)) {
      const num = Number(value);
      if (Number.isFinite(num)) {
        passDown[key] = Math.round(num);
        continue;
      }
    }
    if (key === "warmup_ratio") {
      const num = Number(value);
      if (Number.isFinite(num)) {
        passDown[key] = num;
        continue;
      }
    }
    passDown[key] = value;
  }
  return { ok: true, values, sources, passDown };
};

/** training_overrides 审批卡行（仅 training_prep 段追加——终值与来源逐键上卡；
 *  convention 态明示「内核惯例（只呈现不下传）」，缺省不静默）。 */
export const trainingOverridesApprovalLine = (
  values: Record<string, string>,
  sources: Record<string, TrainingOverrideSource>,
): string =>
  `训练参数覆盖（training_prep）：${
    TRAINING_OVERRIDE_KEYS.filter((key) => values[key] !== undefined)
      .map((key) => `${key}=${values[key]}（${TRAINING_OVERRIDE_SOURCE_LABEL[sources[key] ?? "convention"]}${sources[key] === "convention" ? "·只呈现不下传" : ""}）`)
      .join("／") || "（无终值——全部按内核缺省处理）"
  }`;

// ── E5·H3（D140）：training_prep 段训练输出目录 output_dir 终值呈现（落点可见）──
//    （盘上 IterationConfig 的 output.output_dir 单源——harness 零公式复制；缺席时按
//    内核 ADR-0005 run 布局呈现预期值并标注来源，段产出后以落盘终值为准）

/** output_dir 来源两值闭集：iteration_config＝盘上配置终值（内核产出）；
 *  kernel_layout＝内核 ADR-0005 run 布局预期（<run>/training——审批时点配置未产出的
 *  首跑场景，落点可见的预期呈现）。 */
export type TrainingOutputDirSource = "iteration_config" | "kernel_layout";

/** 训练输出目录终值解析（training_prep 段专用）：盘上 IterationConfig 的
 *  output.output_dir 原样读出（live prep/iteration-config.json ＞ legacy
 *  prep/iteration-config/iteration-config.json——prelaunchFace detectIterationConfig
 *  同序同源；文件在而 output.output_dir 非串＝不采信，按缺席处理不猜值）；
 *  两形态缺席＝内核 ADR-0005 run 布局预期 join(runDir,"training")。 */
export const trainingOutputDirOf = (
  runDir: string,
): { outputDir: string; source: TrainingOutputDirSource } => {
  for (const candidate of [...runFileCandidates(runDir, "prep/iteration-config.json"), ...runFileCandidates(runDir, "prep/iteration-config/iteration-config.json")]) {
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf8")) as {
        output?: { output_dir?: unknown };
      };
      const raw = parsed?.output?.output_dir;
      if (typeof raw === "string" && raw.trim() !== "") return { outputDir: raw, source: "iteration_config" };
    } catch { /* 该形态缺席/解析失败＝试下一形态 */ }
  }
  return { outputDir: join(runDir, "training"), source: "kernel_layout" };
};

/** output_dir 审批卡行（仅 training_prep 段追加——训练产物落点可见；来源随注：
 *  盘上终值〔重跑场景〕或内核 run 布局预期〔首跑——段产出后以落盘终值为准〕）。 */
export const trainingOutputDirApprovalLine = (resolved: { outputDir: string; source: TrainingOutputDirSource }): string =>
  `训练输出目录（output_dir）：${resolved.outputDir}（${resolved.source === "iteration_config" ? "盘上迭代配置终值" : "内核 run 布局预期——段产出后以落盘终值为准"}）`;


/**
 * 段回执的询问闸报告键：内核段摘要 decisions 块在场才出键（措辞由内核渲染单源，
 * harness 不复刻、不暴露内部 id；旧内核无该块＝零键，不造假空报告）。
 *
 * @param summary 内核段摘要（stdout 解析或落盘回读，可为 null）。
 * @returns 报告键集合（report 文本 + auto/ask 计数）；块缺席返回空对象。
 */
export const decisionReportKeys = (summary: unknown): Record<string, unknown> => {
  const block = (summary as { decisions?: { report?: unknown; auto?: unknown; ask?: unknown; access_mode?: unknown } } | null)?.decisions;
  if (block === undefined || block === null || typeof block !== "object") return {};
  const report = typeof block.report === "string" && block.report !== "" ? block.report : null;
  if (report === null) return {};
  return {
    decision_report: report,
    decisions_auto: typeof block.auto === "number" ? block.auto : 0,
    decisions_ask: typeof block.ask === "number" ? block.ask : 0,
    decisions_access_mode: typeof block.access_mode === "string" ? block.access_mode : null,
  };
};

/** --source-root 进 argv 的段闭集——D318 M2 生成物（内核 stage_registry.param_requirements
 *  唯一源 codegen 派生，src/core/generated/stageMatrix.ts；手写形态退役=D317b 时代两仓
 *  各持一份的断裂温床根治，M6 预演+单源门双实锚的 M2 清偿对象）。重生成:
 *  npm run codegen:stage-matrix。 */
import { SOURCE_ROOT_ARGV_STAGES } from "../../../../src/core/generated/stageMatrix.js";
export { SOURCE_ROOT_ARGV_STAGES };

/** 子进程封装（execFile——非零退出/超时如实回传，不抛；F1 预检工具同源复用）。 */
export const runPipeline = (command: string, args: readonly string[], timeoutMs: number,
  extraEnv?: Readonly<Record<string, string>>): Promise<{ code: number | null; stdout: string; stderr: string }> =>
  new Promise((resolve) => {
    const [file, ...rest] = command.split(" ");
    execFile(
      file ?? command,
      [...rest, ...args],
      {
        timeout: timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        // A8 执行来源标记单源注入（1117 真机发现 1 修复）：本函数只服务桥侧段/预检执行
        // （atf_pipeline_stage/F1 预检）——子进程恒属桥形态调用，env 单源补
        // ATF_EXEC_SOURCE=bridge。bootPreflight 的 L1 补齐写 preflightEnv 局部束
        // （不写 process.env——并发互踩面收敛），对本链路不可达，此前段子进程无标记
        // 被内核闸 exec_source_unmarked 拦死（真机首跑实锚）。extraEnv 显式值仍可覆盖
        // （现无调用方覆盖；escape 逃生是用户显式动作，不经本通道）。
        env: { ...process.env, ATF_EXEC_SOURCE: "bridge", ...(extraEnv ?? {}) },
      },
      (error, stdout, stderr) => {
        // 非零退出也返回（如实回报；超时时 code 为 null）
        const rawCode = error === null ? 0 : (error as NodeJS.ErrnoException & { code?: number | string }).code;
        const code = typeof rawCode === "number" ? rawCode : null;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });

/** 从内核 stderr 提取 field_config_invalid 结构化错误体（括号平衡切出，尾部 traceback 不影响）。
 *
 *  C1-L 面（变更单 §3 C1.3）：错误体须原样进回执——压成一句 "ValueError: {...}" 等于
 *  agent 拿不到 skeleton / malformed_fields，只能回头读内核源码（1027-1 现场的样子）。
 *
 *  @param stderr 子进程 stderr 全文。
 *  @return 解析出的对象；不是该错误或解析失败＝null。
 */
/** 从内核输出切出以 marker 开头的结构化错误体（括号平衡；与 field_config 同一手法）。
 *  C2：分组建议不合格时 errors 须原样进回执，不能压成一句话。
 *  @param stderr 子进程 stderr 全文。
 *  @param marker 错误体开头（如 {"ok": false）。
 *  @return 解析出的对象；marker 不在场或解析失败＝null。
 */
const extractJsonBody = (stderr: string, marker: string): Record<string, unknown> | null => {
  const start = stderr.indexOf(marker);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < stderr.length; i += 1) {
    const ch = stderr[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(stderr.slice(start, i + 1)) as unknown;
          return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
};

/**
 * StageIoContract 切片 2·C7（2a 前置）：从落盘 summary 提取 field_config 结构化错误体。
 *
 * 断点实锚（1112 真机）：内核捕获孙进程 ValueError 后只写 summary 的 raw_response.field_config、
 * 不回显自身 stderr → extractFieldConfigError（stderr 面）恒 null → agent 回执丢 how_to_fix/skeleton。
 * 本函数=首选面（summary 已在扩展层解析，零额外 IO）；stderr 面降级为 summary 缺席时的兜底。
 *
 * @param summary 内核 stdout/落盘摘要解析结果（WalkthroughPipelineReport/v1 或 null）。
 * @return field_config 结构化错误体；缺席＝null。
 */
export const summaryFieldConfigErrorOf = (summary: unknown): Record<string, unknown> | null => {
  if (summary === null || typeof summary !== "object") return null;
  const results = (summary as Record<string, unknown>)["results"];
  if (!Array.isArray(results)) return null;
  for (const item of results) {
    if (typeof item !== "object" || item === null) continue;
    const raw = (item as Record<string, unknown>)["raw_response"];
    if (typeof raw === "object" && raw !== null) {
      const fc = (raw as Record<string, unknown>)["field_config"];
      if (typeof fc === "object" && fc !== null && !Array.isArray(fc)) {
        return fc as Record<string, unknown>;
      }
    }
  }
  return null;
};

const extractFieldConfigError = (stderr: string): Record<string, unknown> | null => {
  const marker = '{"error": "field_config_invalid"';
  const start = stderr.indexOf(marker);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < stderr.length; i += 1) {
    const ch = stderr[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(stderr.slice(start, i + 1)) as unknown;
          return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
};

/**
 * D-b：`source_root` 传前校验（纯函数，便于单测）。
 *
 * 真机两次实证（dev 2026-10-28，两个不同会话）：agent 都把**单据目录**当批根传了，
 * 内核拼成 `…/awb/awb` 后只回一句「单据来源目录不可解析」；agent 得读源码/试错才悟出
 * 「来源根要传到 batch 这一层」（首次耗时约 4 分钟）。这是纯可发现性缺陷——口径写在
 * 系统里，不该由用户提示词或试错来传达。
 *
 * 判据是**确定性**的，不是猜：内核 register 段要求 `<source_root>/<doc_type>` 必须存在
 * （`walkthrough_pipeline.py` 里 `self.source_root = self.batch_root / self.doc_type`，
 * 再判 `is_dir()`）。所以这里同一口径、同一判据，只是把它提前到拼参之前，并把
 * 「批根下到底有哪些子目录」直接摆出来。
 *
 * 不做的事：doc_type 缺省时**不校验**（内核按数据/登记面自行推断，harness 不复制推断逻辑）。
 *
 * @param given - 调用方给的 source_root（可能相对）。
 * @param docType - 显式单据类型（空串＝未指定，跳过校验）。
 * @returns 通过时给绝对路径；不通过时给判据、批根实际子目录与可直接展示的说明。
 */
export const sourceRootPrecheckOf = (
  given: string,
  docType: string,
  workspacePath?: string,
):
  | { ok: true; resolved: string }
  | {
      ok: false;
      error: string;
      resolved: string;
      expected_dir: string | null;
      subdirs_present: string[];
      note: string;
    } => {
  // 相对路径锚工作区根解析（真机 web 进程 cwd=vendor 检出域——1113-2 真机实锚
  // 「batch」→ vendor/batch 荒谬落点）；工作区不可得时拒绝相对路径（不给歧义解析）。
  const resolved = isAbsolute(given)
    ? given
    : (workspacePath !== undefined && workspacePath !== ""
        ? resolve(workspacePath, given)
        : "");
  if (!existsSync(resolved)) {
    return {
      ok: false,
      error: "source_root_not_found",
      resolved,
      expected_dir: null,
      subdirs_present: [],
      note:
        `数据批根指不到目录：「${given}」→ 解析为 ${resolved || "（相对路径且工作区不可得——拒绝歧义解析）"}（不存在）。`
        + `相对路径按会话工作区根解析；工作区不可得时请一律给绝对路径。`,
    };
  }
  if (docType.trim() === "") return { ok: true, resolved };
  const expected = join(resolved, docType.trim());
  if (existsSync(expected)) return { ok: true, resolved };
  let subdirs: string[] = [];
  try {
    subdirs = readdirSync(resolved, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .slice(0, 12);
  } catch {
    subdirs = [];
  }
  const looksLikeDocDir = basename(resolved) === docType.trim();
  return {
    ok: false,
    error: "source_root_doc_type_subdir_missing",
    resolved,
    expected_dir: expected,
    subdirs_present: subdirs,
    note:
      `数据批根下没有单据类型目录：应为 ${expected}（不存在）。\n`
      + `口径：source_root 传**批根**——内核拼 <批根>/<单据类型>/ 作为单据所在目录，其下可再有多层子目录（递归识别）。\n`
      + `批根 ${resolved} 下现有子目录：${subdirs.length > 0 ? subdirs.join("、") : "(无子目录)"}\n`
      + (looksLikeDocDir
        ? `你给的路径末尾正好是单据类型名「${docType.trim()}」——很可能把**单据目录本身**当成了批根；请改传它的父目录 ${dirname(resolved)}。`
        : `如果单据确实在别处，请把批根改为包含 <${docType.trim()}> 子目录的那一层。`),
  };
};

/**
 * D-a：`--field-config` 传前校验（纯函数，便于单测）。
 *
 * 现场（dev 2026-10-28 webui 真机）：agent 显式传了 field_config（先相对后绝对），本工具原样
 * 下传；内核按**自己进程的 CWD** 解析相对路径，解析不到就静默降级，最后报
 * 「未显式传 --field-config」——错误归因。agent 因此连续四次撞同一句、怀疑传参链路/审批账本/
 * 白名单，最后读内核源码，单次会话 16m41s、808K token。
 *
 * 所以本工具在拼 argv 之前就做两件事：**统一绝对化**（跨进程传相对路径必然歧义）＋
 * **存在性校验**（不存在就当场拒绝，并把解析后的绝对路径摆出来）。
 *
 * @param given - 调用方给的 `field_config`（可能相对）。
 * @param runDir - 本 run 根（用于给出「run 内登记副本槽位」这条正路的路径）。
 * @param docType - 单据类型（可为空；仅用于拼槽位提示）。
 * @returns 通过时给绝对路径；不通过时给解析后路径与可直接展示的说明。
 */
export const fieldConfigPrecheckOf = (
  given: string,
  runDir: string,
  docType?: string,
): { ok: true; resolved: string } | { ok: false; given: string; resolved: string; note: string } => {
  const resolved = isAbsolute(given) ? given : resolve(given);
  if (existsSync(resolved)) return { ok: true, resolved };
  const slot = `${runDir}/config/experiment-setup/${docType ?? "<单据类型>"}/field-config.json`;
  return {
    ok: false,
    given,
    resolved,
    note:
      `字段配置指不到文件：「${given}」→ 解析为 ${resolved}（不存在）。`
      + `相对路径按本次执行进程的当前目录解析，跨进程传递请一律给绝对路径；`
      + `也可以把它放到 run 内登记副本槽位 ${slot}，本段会自行继承（不传 --field-config 亦可）。`,
  };
};

/**
 * F14：label_qc 段被阻断（exit 2）时的续跑指路。
 *
 * 为什么要有它：内核在待确认项 > 0 时阻断该段，正解是「inspect 取 report_digest 与待裁决项 →
 * resolve 提交二选一 → **同一 run** 重跑 label_qc 段」。回执若不说清这条路，agent 会把任务当成
 * 新的重开，于是同实验下不断新增 run 目录（现场 run-awb-01/03/04 即此痕迹）。故 blocked 回执
 * 必须自带 next 与 same_run_required，并点名两个工具的真实名字（可发现性三面之一）。
 *
 * @param stage - 本次段名（只有 label_qc 命中）。
 * @param code - 内核退出码（2＝blocked）。
 * @returns 追加进回执的键；不命中返回空对象。
 */
/** D187:mode5 期望 vs 实产披露——每图条数语义+不重样组合空间如实说,观感不再是「倍率没生效」。 */
const mode5DisclosureOf = (countsRaw: Record<string, unknown> | null | undefined): string => {
  const kindCounts = (countsRaw?.["kind_counts"] ?? {}) as Record<string, number>;
  const exposure = (countsRaw?.["effective_exposure"] ?? {}) as Record<string, unknown>;
  const perImage = exposure["mode5_random"];
  const produced = kindCounts["mode5_random"];
  if (typeof perImage !== "number" || produced === undefined) return "";
  if (produced === 0) return "\n（mode5 未启用或未生成）";
  return `\n（mode5＝每图 ${String(perImage)} 条随机组合，同图不重样：实产 ${String(produced)} 条，组合空间有限时少于期望，非倍率失效）`;
};

/** D184 重做:质检报告平读(datasets 布局推导+report_digest 对拍,读到 pending 明细项)。 */
const readLabelQcReportFlat = async (
  wsRoot: string, docType: string, receipt: Record<string, unknown>,
): Promise<{ report_digest: string; items: Array<{ item_id: string; check_class: string; human_label: string; value_summary: string; suggested_action: Record<string, unknown>; locator: Record<string, unknown>; candidates: Array<Record<string, unknown>> }> } | null> => {
  const digest = String(firstResultKeyOf(receipt, "report_digest") ?? "");
  const datasetsRoot = join(wsRoot, "datasets");
  if (!existsSync(datasetsRoot)) return null;
  for (const entry of readdirSync(datasetsRoot)) {
    if (docType !== "" && !entry.includes(docType)) continue;
    const reportPath = join(datasetsRoot, entry, "label-qc-report.json");
    if (!existsSync(reportPath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(reportPath, "utf8")) as Record<string, unknown>;
      if (digest !== "" && String(parsed["report_digest"] ?? "") !== digest) continue;
      const items = Array.isArray(parsed["items"]) ? (parsed["items"] as Array<Record<string, unknown>>) : [];
      return {
        report_digest: String(parsed["report_digest"] ?? ""),
        items: items.filter((it) => it["status"] === "pending" || it["decided_by"] == null).map((it) => ({
          item_id: String(it["item_id"] ?? ""),
          check_class: String(it["check_class"] ?? ""),
          human_label: String(it["human_label"] ?? ""),
          value_summary: String(it["value_summary"] ?? ""),
          suggested_action: (it["suggested_action"] ?? {}) as Record<string, unknown>,
          locator: (it["locator"] ?? {}) as Record<string, unknown>,
          candidates: Array.isArray(it["candidates"]) ? (it["candidates"] as Array<Record<string, unknown>>) : [],
        })),
      };
    } catch { /* 报告不可读试下一个 */ }
  }
  return null;
};

/** 裁决卡题面具体化:争议内容(字段对/值摘要/页名)进 question 行,用户第一眼见争议本体。
 *  candidates 成对=同框两值并列(vs);不成对退 value_summary;页名取 locator。 */
const questionSubjectOf = (item: {
  value_summary: string;
  locator: Record<string, unknown>;
  candidates: Array<Record<string, unknown>>;
}): string => {
  const parts: string[] = [];
  if (item.candidates.length >= 2) {
    parts.push(item.candidates.slice(0, 2)
      .map((c) => `${String(c["field"] ?? "?")}＝「${String(c["value"] ?? "?").slice(0, 24)}」`)
      .join(" vs "));
  } else {
    const field = String(item.locator["field"] ?? "");
    const value = item.value_summary !== "" ? item.value_summary.slice(0, 24)
      : String((item.candidates[0] ?? {})["value"] ?? "");
    if (field !== "" || value !== "") {
      parts.push(`${field !== "" ? field : "值"}「${value}」`);
    }
  }
  const page = String(item.locator["page"] ?? item.locator["sample_id"] ?? "");
  if (page !== "") parts.push(`（${page}）`);
  return parts.join(" ");
};

/** D184 重做:建议处置人话化。 */
const suggestedActionTextOf = (item: { suggested_action: Record<string, unknown>; candidates: Array<Record<string, unknown>> }): string => {
  const sa = item.suggested_action;
  // review_hint=内核业务话术单源(Q2 类原始码 review 直出卡面的实锚修正);
  // 旧件缺席时退 disposition_hint/action_hint(读兼容)。
  if (sa["review_hint"] !== undefined && String(sa["review_hint"]) !== "") {
    return String(sa["review_hint"]);
  }
  const hint = String(sa["disposition_hint"] ?? sa["action_hint"] ?? "");
  const target = sa["target_candidate_id"] !== undefined ? String(sa["target_candidate_id"]) : "";
  const targetText = target !== "" && item.candidates.length > 0
    ? `保留 ${String(item.candidates[0]?.["field"] ?? "")}＝「${String(item.candidates[0]?.["value"] ?? "")}」` : "";
  return `${hint}${targetText !== "" ? `（${targetText}）` : ""}`;
};

/** D184/D188:回执 results[0].raw_response 取键（段摘要结构单源）。 */
export const firstResultKeyOf = (receipt: Record<string, unknown>, key: string): unknown => {
  // 键位双形态(复验 11-05 实锚):段工具返回体把内核 document 包在 summary 键下
  // (receipt.summary.results[].raw_response)——旧实现只读顶层 receipt.results,
  // 恒 undefined,label_qc 裁决卡/质检呈现/聚类披露整条装饰链从未触发。
  const direct = receipt["results"];
  const nested = receipt["summary"] as Record<string, unknown> | null | undefined;
  const results = Array.isArray(direct)
    ? (direct as Array<Record<string, unknown>>)
    : (nested !== null && typeof nested === "object" && Array.isArray(nested["results"])
        ? (nested["results"] as Array<Record<string, unknown>>)
        : []);
  const raw = results[0]?.["raw_response"];
  return raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>)[key] : undefined;
};

/** D184:质检检查类码 → 人话（卡面零内部码纪律）。 */
const labelQcClassNameOf = (code: string): string =>
  code === "q1_same_box_same_value_same_field" ? "同框同值同字段（重复标注）"
  : code === "q2_same_box_same_value_diff_field" ? "同框同值不同字段（一字段两用）"
  : code === "q3_value_box_shape_mismatch" ? "值与框形状不匹配"
  : code === "q4_box_out_of_bounds" ? "标注框越界"
  : code === "q_visual_fix_suggested" ? "看图核查建议修正（agent 视觉检查发现，需你确认后才改）"
  : code;

export const labelQcResumeHintOf = (stage: string, code: number | null): Record<string, unknown> => {
  if (stage !== "label_qc" || code !== 2) return {};
  return {
    next_action: "label_adjudication",
    next: "待确认标注项未裁决——读标注质检回执取 report_digest 与待裁决清单，逐项二选一后交 atf_label_qc_resolve 提交（裁决经确认卡落账，段重跑本身不出卡）；看图修正项要带核查件重跑本段才进待判集——通常先裁当前待判项，再带核查件重跑本段，新进的再裁一次；提交与重跑用**同一个 run_id**",
    same_run_required: true,
    same_run_note: "禁止新建 run 绕过：新 run 会丢掉本轮已登记的体检结论与裁决留痕，实验下还会多出空壳目录",
  };
};

/**
 * 装配判定（D3）：不带 doc_type 的训练准备＝装配（合并数据、生成训练配置与启动件）。
 *
 * 为什么要有它：内核 manual 档的 training_prep 只产数据面（`walkthrough_pipeline.py:2692`
 * 注释明写「不写 run 级 config/iteration-config 与 launch」），启动件归 assemble 分支；
 * 而 `assemble` 是显式参数、缺省不传。训练只有一种：每类各准备一次（带 doc_type）→
 * 最后不带 doc_type 跑一次完成装配。
 *
 * 带了 doc_type 就不自动装配——带类型＝给这一类做准备。此前按「任务里已有几类数据」
 * 自动装配，带类型的那一次会同时下传 --doc-type 与 --assemble，内核见到两者同在即报
 * 互斥；那一本该是「给这一类准备」的调用也变成了装配。
 *
 * 显式 assemble=true 恒装配（E8·H1）：装配按槽位枚举、不按单类执行，此时 doc_type 与之
 * 互斥——本工具不下传它，并在回执里如实标注已忽略（不静默丢参数）。
 *
 * @param requested - 工具参数 assemble（显式值；undefined＝未给）。
 * @param docTypeProvided - 工具参数 doc_type 是否给了非空值。
 * @returns assemble＝是否装配；source＝判定来源（显式开／显式关／没给单据类型／给了单据类型）。
 */
export const assembleDecisionOf = (
  requested: boolean | undefined,
  docTypeProvided = false,
): {
  assemble: boolean;
  source: "explicit_on" | "explicit_off" | "no_doc_type" | "doc_type_given";
} => {
  if (requested === true) return { assemble: true, source: "explicit_on" };
  if (requested === false) return { assemble: false, source: "explicit_off" };
  if (!docTypeProvided) return { assemble: true, source: "no_doc_type" };
  return { assemble: false, source: "doc_type_given" };
};

/** 内核装配的合并账文件名（落 prep/variants 根——经目录映射即内核的 data/variants；
 *  rows[].row_index ↔ train.jsonl 非空行一一对应，倍率复制按它驱动）。 */
export const MERGE_MANIFEST_FILENAME = "merge_manifest.json";
/** harness 侧倍率账（与内核合并账并列，不改写内核产物；无时间戳——同种子/倍率重跑逐字节
 *  稳定）。启动确认卡读它呈现单据清单、各类行数×倍率与随机种子。 */
export const OVERSAMPLE_NOTE_FILENAME = "harness-oversample.json";

export interface OversampleOutcome {
  ok: boolean;
  /** 复制后全文（倍率全 1＝原文直通，逐字节一致）。 */
  text: string;
  /** false＝全 1 直通（train.jsonl 零改动）。 */
  changed: boolean;
  final_rows: number;
  error?: "oversample_failed";
  note?: string;
}

/** 行级账驱动的倍率复制：每行按其 doc_type 的倍率原序重复 ratio 次；行内容逐字不动、行序
 *  确定（同输入同倍率 → 行数与 sha 稳定）。账与文件行数不一致＝fail-closed 拒绝。 */
export const applyOversample = (
  trainText: string,
  rows: ReadonlyArray<{ row_index?: unknown; doc_type?: unknown }>,
  ratios: Readonly<Record<string, number>>,
): OversampleOutcome => {
  const lines = trainText.split("\n").filter((line) => line.trim() !== "");
  if (lines.length !== rows.length) {
    return {
      ok: false, text: trainText, changed: false, final_rows: lines.length,
      error: "oversample_failed",
      note: `行级账与合并件行数不一致（账 ${String(rows.length)} 行 / 文件 ${String(lines.length)} 行）——fail-closed 不改写，倍率账不落`,
    };
  }
  const allOne = Object.keys(ratios).length > 0 && Object.values(ratios).every((r) => r === 1);
  if (allOne) {
    return { ok: true, text: trainText, changed: false, final_rows: lines.length };
  }
  const out: string[] = [];
  for (const row of rows) {
    const index = typeof row.row_index === "number" ? row.row_index : -1;
    const line = index >= 0 ? lines[index] : undefined;
    const docType = typeof row.doc_type === "string" ? row.doc_type : "";
    if (line === undefined || docType === "") {
      return {
        ok: false, text: trainText, changed: false, final_rows: lines.length,
        error: "oversample_failed",
        note: "行级账存在缺 row_index/doc_type 的坏行——fail-closed 不改写",
      };
    }
    const ratio = ratios[docType] ?? 1;
    for (let i = 0; i < ratio; i += 1) out.push(line);
  }
  return { ok: true, text: `${out.join("\n")}\n`, changed: true, final_rows: out.length };
};

/** 倍率账读侧：任务目录里有账＝账里的倍率对象、随机种子、单据清单与各类行数×倍率；没有账
 *  或账不可读＝null。两个消费方——启动确认卡据此出训练数据那一段；训练方案卡确认后自动
 *  重触发训练准备时把倍率与种子原样带回（不带倍率重跑装配会把倍率重置）。 */
/** 装配落点候选链里首个在场的子目录（合并数据、合并账与倍率账都并列在这里）；两处皆无＝null。 */
const assembledVariantsRootOf = (runDir: string, markerFile: string): string | null =>
  runSubdirCandidates(runDir, "prep/variants").find((candidate) => existsSync(join(candidate, markerFile))) ?? null;

export const readOversampleNote = (runDir: string): {
  ratios: Record<string, number>;
  seed: number;
  classes: Array<{ doc_type: string; source_rows: number; ratio: number; final_rows: number }>;
  merged_rows: number;
} | null => {
  // 读侧走候选链（v3 名在前、v2 名在后）——不按 run.json 猜：倍率账跟着合并数据所在目录走
  const notePath = assembledVariantsRootOf(runDir, OVERSAMPLE_NOTE_FILENAME);
  if (notePath === null) return null;
  try {
    const note = JSON.parse(readFileSync(join(notePath, OVERSAMPLE_NOTE_FILENAME), "utf8")) as {
      ratios?: unknown;
      seed?: unknown;
      classes?: Array<{ doc_type?: unknown; source_rows?: unknown; ratio?: unknown; final_rows?: unknown }>;
      merged?: { row_count?: unknown };
    };
    if (!Array.isArray(note.classes) || note.classes.length === 0) return null;
    return {
      ratios: Object.fromEntries(Object.entries(note.ratios ?? {}).filter((entry): entry is [string, number] => typeof entry[1] === "number")),
      seed: typeof note.seed === "number" ? note.seed : 0,
      classes: note.classes.map((entry) => ({
        doc_type: String(entry?.doc_type ?? ""),
        source_rows: typeof entry?.source_rows === "number" ? entry.source_rows : 0,
        ratio: typeof entry?.ratio === "number" ? entry.ratio : 1,
        final_rows: typeof entry?.final_rows === "number" ? entry.final_rows : 0,
      })),
      merged_rows: typeof note.merged?.row_count === "number" ? note.merged.row_count : 0,
    };
  } catch {
    return null;
  }
};

/** 装配参数（oversample／seed）的形态校验：坏值在跑内核之前拒。ratios＝null 表示没给倍率。 */
type AssembleParams =
  | { ok: true; ratios: Record<string, number> | null; seed: number }
  | { ok: false; error: string; note: string; detail: Record<string, unknown> };

const parseAssembleParams = (args: { oversample?: unknown; seed?: unknown }): AssembleParams => {
  let ratios: Record<string, number> | null = null;
  if (args.oversample !== undefined && args.oversample !== null) {
    if (asRecordOf(args.oversample) === null) {
      return { ok: false, error: "oversample_invalid", note: "oversample 须为按单据类型的倍率对象（如 {\"pl\":1,\"swb\":2}）；省略＝全部 1 倍", detail: { oversample: null } };
    }
    ratios = {};
    for (const [key, value] of Object.entries(args.oversample as Record<string, unknown>)) {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
        return { ok: false, error: "oversample_invalid", note: `倍率非法：「${key}」＝${JSON.stringify(value ?? null)}——倍率须为 ≥1 的整数`, detail: { doc_type: key, value: value ?? null } };
      }
      ratios[key] = value;
    }
  }
  const seed = args.seed ?? 0;
  if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0) {
    return { ok: false, error: "seed_invalid", note: "seed 须为 ≥0 的整数（记入倍率账；缺省 0）", detail: { seed: seed ?? null } };
  }
  return { ok: true, ratios, seed };
};

/** 装配前检查通过后的装配方案：各类槽位的行数与生效倍率（没给倍率＝全 1）。 */
interface AssemblePlan {
  ratios: Record<string, number> | null;
  effectiveRatios: Record<string, number>;
  slotRows: ReadonlyArray<{ doc_type: string; rows: number | null }>;
}

type AssemblePrecheck =
  | { ok: true; plan: AssemblePlan }
  | { ok: false; error: string; note: string; detail: Record<string, unknown> };

/** 装配前检查（只在本次要装配时做——装配之前拦住，不留下半截产物）：
 *  - 槽位在；
 *  - 已登记单据（run.json 的单据清单）与已备数据槽位是两个事实面，不一致就拒——缺槽位的
 *    已登记类会被合并件无声丢下（防「登记两类只装配一类」）；
 *  - 某类槽位的 train.jsonl 为空就拒；
 *  - 给了倍率时键集须与槽位类型一致（缺键、多键都拒）。 */
const assemblePrecheckOf = (runDir: string, ratios: Record<string, number> | null): AssemblePrecheck => {
  const slots = listDocSlots(runDir);
  const slotTypes = slots.map((slot) => slot.doc_type);
  const fail = (error: string, note: string, detail: Record<string, unknown> = {}): AssemblePrecheck =>
    ({ ok: false, error, note, detail: { doc_types: slotTypes, ...detail } });
  if (slots.length === 0) {
    return fail("assemble_slots_missing", "任务里还没有单据槽位——先对每类单据各带 doc_type 跑一次训练准备（每类一个类型键），槽位备齐后再不带 doc_type 跑一次完成装配");
  }
  const registry = runDocRegistry(runDir);
  if (registry.status === "docs_invalid") {
    return fail("assemble_docs_registry_invalid", "本任务的已登记单据清单（run.json 的 docs）形态非法——登记记录不可信即拒绝装配；核对该任务的登记状态（run.json）修复后再重推");
  }
  const registeredTypes = registry.docs.map((doc) => doc.doc_type);
  const missingSlots = registeredTypes.filter((docType) => !slotTypes.includes(docType));
  const unregisteredSlots = slotTypes.filter((docType) => !registeredTypes.includes(docType));
  if (missingSlots.length > 0 || unregisteredSlots.length > 0) {
    const parts: string[] = [];
    if (missingSlots.length > 0) {
      parts.push(
        `已登记「${missingSlots.join("、")}」但没有训练数据槽位——装配的是全部已登记单据，缺槽位即整体拒绝（不会静默只装配其余类）：` +
        `先对缺的类逐类跑数据准备段（experiment_setup → candidate_build → publish）补齐后再重推`,
      );
    }
    if (unregisteredSlots.length > 0) {
      parts.push(
        `槽位里有「${unregisteredSlots.join("、")}」但不在已登记清单（run.json 的 docs）——数据来历与登记记录不一致：核对该类是否经正式登记后处理`,
      );
    }
    return fail("assemble_docs_slots_mismatch", `已登记单据与已备数据槽位不一致——${parts.join("；")}`, {
      registered: registeredTypes, prepared_slots: slotTypes,
      ...(missingSlots.length > 0 ? { missing_slots: missingSlots } : {}),
      ...(unregisteredSlots.length > 0 ? { unregistered_slots: unregisteredSlots } : {}),
    });
  }
  const slotRows = slots.map((slot) => ({ doc_type: slot.doc_type, rows: countJsonlRows(slot.train_jsonl) }));
  const emptySlots = slotRows.filter((slot) => slot.rows === 0).map((slot) => slot.doc_type);
  if (emptySlots.length > 0) {
    return fail("assemble_slot_empty", `类型「${emptySlots.join("、")}」的训练数据是空的（0 行）——先补齐该类的数据准备段产物再跑装配`, { empty: emptySlots });
  }
  if (ratios !== null) {
    const got = Object.keys(ratios);
    const missingKeys = slotTypes.filter((key) => !got.includes(key));
    const extraKeys = got.filter((key) => !slotTypes.includes(key));
    if (missingKeys.length > 0 || extraKeys.length > 0) {
      return fail("oversample_keyset_mismatch", `倍率键集与单据槽位类型不一致（槽位：${slotTypes.join("、")}）——倍率按类给全或整体省略（缺省全 1）`, { missing_keys: missingKeys, extra_keys: extraKeys });
    }
  }
  return {
    ok: true,
    plan: {
      ratios,
      effectiveRatios: ratios ?? Object.fromEntries(slotTypes.map((docType) => [docType, 1])),
      slotRows,
    },
  };
};

/** 装配成功后应用倍率并写倍率账：在内核装配产出的合并数据上逐类复制行（行内容逐字不动）；
 *  倍率全 1 不碰内核合并件。倍率账每次装配都写（没给倍率＝全 1）。 */
const applyOversampleAfterAssemble = (
  runDir: string,
  plan: AssemblePlan,
  seed: number,
): { ok: true; receipt: Record<string, unknown> } | { ok: false; note: string } => {
  // 读侧走候选链找内核装配的落点（v3 名在前、v2 名在后）——合并数据、合并账与倍率账并列在同一目录
  const variantsRoot = assembledVariantsRootOf(runDir, "train.jsonl");
  if (variantsRoot === null) {
    return { ok: false, note: "装配返回成功但合并数据不在场（装配落点 data/variants 或 prep/variants 下没有 train.jsonl）——倍率未应用、倍率账未落；核对装配段产物后重推" };
  }
  const trainPath = join(variantsRoot, "train.jsonl");
  const classes = plan.slotRows.map((slot) => {
    const ratio = plan.effectiveRatios[slot.doc_type] ?? 1;
    return { doc_type: slot.doc_type, source_rows: slot.rows ?? 0, ratio, final_rows: (slot.rows ?? 0) * ratio };
  });
  const manifestPath = join(variantsRoot, MERGE_MANIFEST_FILENAME);
  if (plan.ratios !== null && !existsSync(manifestPath)) {
    return { ok: false, note: `装配返回成功但合并账不在场（${manifestPath}）——倍率未应用、倍率账未落；核对装配段产物后重推` };
  }
  let oversample: OversampleOutcome;
  let builderMergedSha: string | null = null;
  let finalSha: string | null = null;
  if (plan.ratios === null) {
    // 没给倍率（全 1）——不触碰内核合并件（逐字节保真）
    oversample = { ok: true, text: "", changed: false, final_rows: countJsonlRows(trainPath) ?? 0 };
    builderMergedSha = createHash("sha256").update(readFileSync(trainPath, "utf8")).digest("hex");
    finalSha = builderMergedSha;
  } else {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      rows?: Array<{ row_index?: unknown; doc_type?: unknown }>;
      merged?: { sha256?: unknown };
    };
    const trainText = readFileSync(trainPath, "utf8");
    builderMergedSha = typeof manifest.merged?.sha256 === "string" ? manifest.merged.sha256 : null;
    oversample = applyOversample(trainText, Array.isArray(manifest.rows) ? manifest.rows : [], plan.ratios);
    if (!oversample.ok) return { ok: false, note: `${oversample.note ?? ""}（装配产物已在位，重推只需修倍率）` };
    if (oversample.changed) writeFileSync(trainPath, oversample.text, "utf8");
    finalSha = createHash("sha256").update(oversample.changed ? oversample.text : trainText).digest("hex");
  }
  const notePath = join(variantsRoot, OVERSAMPLE_NOTE_FILENAME);
  writeFileSync(notePath, `${JSON.stringify({
    schema_version: "JointOversampleNote/v1",
    seed,
    ratios: plan.effectiveRatios,
    classes,
    merged: {
      row_count: oversample.final_rows,
      sha256: finalSha,
      builder_sha256: builderMergedSha,
      passthrough: !oversample.changed,
    },
  }, null, 1)}\n`, "utf8");
  return {
    ok: true,
    receipt: {
      oversample_applied: oversample.changed,
      oversample: plan.effectiveRatios,
      seed,
      oversample_note: notePath,
      classes,
      merged_rows: oversample.final_rows,
    },
  };
};

/** 训练准备段回执里倍率与随机种子那几键（其它段不带）。传了倍率或种子而本次没装配时，
 *  回执写明原因与怎么让它生效。 */
const oversampleReceiptOf = (input: {
  assembling: boolean;
  assembled: boolean;
  runDir: string;
  plan: AssemblePlan;
  seed: number;
}): Record<string, unknown> => {
  if (!input.assembling) {
    const skipped = input.plan.ratios !== null || input.seed !== 0;
    return {
      oversample_applied: false,
      ...(skipped ? { oversample_skipped_reason: "本次没有装配（带了单据类型＝只给这一类做准备），倍率与随机种子未生效——每类各准备完之后，再不带 doc_type 跑一次训练准备并带上同样的 oversample 与 seed，装配时才生效" } : {}),
    };
  }
  if (!input.assembled) {
    return { oversample_applied: false, oversample_skipped_reason: "装配未完成，倍率与随机种子未生效——按回执的拒绝原因处理后重推同一调用" };
  }
  const applied = applyOversampleAfterAssemble(input.runDir, input.plan, input.seed);
  return applied.ok ? applied.receipt : { oversample_applied: false, oversample_failed: applied.note };
};

/** 单据槽位探测（D3）：**布局知识不在此处复制**——走 `runSubdirCandidates` 的候选链
 *  （v2 名 → v3 名的映射单源在 `runSubdirs.ts` 的 V2_TO_V3_DIR_MAP，布局演进时只改那一处）。
 *
 *  **只认含 `train.jsonl` 的子目录**——槽位根下还住着 `images/`（变体图片）这类非单据
 *  目录，按 isDirectory() 计数会把 1 个单据算成 2 个（dev 2026-10-28 实测如此）。
 *
 *  @param runDir - run 根目录。
 *  @returns 单据槽位目录数（`<槽位根>/<doc>/train.jsonl` 的 doc 个数，多候选取最大）。
 */
export const VERTICAL_SLOT_MARKER = "train.jsonl";

export const slotDocCountOf = (runDir: string): number => {
  let best = 0;
  for (const root of runSubdirCandidates(runDir, "prep/variants")) {
    try {
      const count = readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .filter((entry) => existsSync(join(root, entry.name, VERTICAL_SLOT_MARKER)))
        .length;
      best = Math.max(best, count);
    } catch {
      // 候选缺席/不可读：换下一个候选（不猜、不阻断）
    }
  }
  return best;
};

/**
 * 启动件在场判定（D3 可发现性面）：train.sh 与 iteration-config.json 齐备才算"能训练"。
 *
 * 回执必须说清这件事——否则现场只能靠 `ls` 三个目录才知道启动件没生成（本轮真机即如此）。
 *
 * @param runDir - run 根目录。
 * @returns present＝两件都在位；缺席时 reason 指明是哪类缺席。
 */
export const launchArtifactsOf = (
  runDir: string,
): {
  present: boolean;
  train_sh: string | null;
  iteration_config: string | null;
  reason: "variants_slots_absent" | "assemble_not_requested" | "assemble_incomplete" | null;
  /** 真实判定依据（槽位计数）——reason 的推导事实，agent 无需翻源码即见判定链（M2）。 */
  verdict_basis: string | null;
} => {
  const trainSh = join(runDir, "launch", "train.sh");
  // 迭代配置的落点名同样走单源（读侧 resolveRunFile：v3 映射形态在前、v2 存量形态在后）。
  const iterConfig = resolveRunFile(runDir, "prep/iteration-config/iteration-config.json");
  const hasTrain = existsSync(trainSh);
  const hasIter = existsSync(iterConfig);
  if (hasTrain && hasIter) {
    return {
      present: true,
      train_sh: relative(runDir, trainSh),
      iteration_config: relative(runDir, iterConfig),
      reason: null,
      verdict_basis: null,
    };
  }
  // StageIoContract M2 修正：reason 由真实判定依据（variants 槽位计数）推导，不再由
  // 启动件文件在场倒推语义（1112 真机实锚：assemble_effective=true 与 reason=
  // assemble_not_requested 并存=倒推测不中真堵点——真堵点是槽位 0）。
  const slotCount = slotDocCountOf(runDir);
  const basis = `variants 槽位数=${String(slotCount)}（联合装配枚举 prep|data/variants/<doc>/ 的槽位目录）`;
  if (hasTrain || hasIter) {
    // 启动件部分在场=装配已跑（缺的是剩余件）——槽位数只作判定依据注记
    return {
      present: false,
      train_sh: hasTrain ? relative(runDir, trainSh) : null,
      iteration_config: hasIter ? relative(runDir, iterConfig) : null,
      reason: "assemble_incomplete",
      verdict_basis: basis,
    };
  }
  if (slotCount === 0) {
    // 两件全缺+槽位 0=真堵点：上游构造产物缺席（1112 真机实锚形态）
    return {
      present: false,
      train_sh: null,
      iteration_config: null,
      reason: "variants_slots_absent",
      verdict_basis: basis,
    };
  }
  return {
    present: false,
    train_sh: null,
    iteration_config: null,
    reason: "assemble_not_requested",
    verdict_basis: basis,
  };
};

/** 装配时注入的执行体结果（receipt 与工具自身回执逐键一致；card 两键给按段推进回执的
 *  card_shown/card_answer——工具面自身不回显卡作答；形态与 trainingFace 的
 *  LaunchExecutionOutcome 结构对齐，两文件不互相 import，靠 index.ts 装配处结构对账）。 */
export interface StageExecutorOutcome {
  receipt: Record<string, unknown>;
  cardShown?: boolean;
  cardAnswer?: string;
}

/** 上次训练未完成的事实（第 14 段出卡时卡面补显——取自内核 raw_response）。 */
export interface StageTrainingFailureFacts {
  exit_code?: number | null;
  log_dir?: string | null;
  steps_done?: number | null;
  steps_expected?: number | null;
}

/** 装配时注入的三个执行体（实现方案第三节 harness 仓第 1 条——装配时注入解循环依赖：
 *  本文件不 import trainingFace，只使用传入的函数；index.ts 装配处传抽出的导出函数——
 *  startTraining＝executeTrainingStart、startEvaluation＝executeEvalStart、
 *  runJointAnalysis＝executeJointAnalysis（第 16 段不自己定位内核脚本，经它接）。 */
export interface PipelineStageDeps {
  startTraining?: (args: {
    train_sh?: string;
    run_id: string;
    prelaunch_report?: string;
    previous_failure?: StageTrainingFailureFacts;
    /** 第 14 段把自己已解析出的任务目录带过去——启动执行体不再按任务号解析第二遍（两边的
     *  解析口径不同：段内认的布局执行体的解析不一定认，曾让通道冒烟在确认卡之前被路径校验拒）。
     *  缺席时执行体回落既有三档解析。 */
    run_dir?: string;
  }, exec: { agent?: unknown; callId?: string; signal?: unknown }) => Promise<StageExecutorOutcome>;
  startEvaluation?: (args: {
    run_id?: string;
    adapter_path?: string;
    lane?: string;
    prompt_mode?: string;
    service_config?: string;
    env_profile?: string;
    deploy?: string;
    concurrency?: number;
    concurrency_reason?: string;
  }, exec: { agent?: unknown; callId?: string; signal?: unknown }) => Promise<StageExecutorOutcome>;
  runJointAnalysis?: (args: {
    run_id?: string;
    lane?: string;
    cluster_reviews?: string;
    review_check?: string;
    workspace_path?: string;
  }, exec: { agent?: unknown; callId?: string; signal?: unknown }) => Promise<StageExecutorOutcome>;
}

/** 第 15 段启动评估的适配器目录（界面侧解析——实现方案第二节第 2 条：任务目录 training/
 *  下最新的、带适配器权重的检查点，checkpoint-<N> 按编号数值序取最大）。与 trainingFace
 *  状态查询的枚举同口径但此处自读目录——本文件不 import trainingFace（循环依赖硬约束，
 *  执行体一律经 deps 注入）。找不到返回 undefined——执行体的 adapter_path_missing 快败面。 */
const latestAdapterDirOf = (runDir: string): string | undefined => {
  const trainingDir = join(runDir, "training");
  let best: { step: number; dir: string } | null = null;
  try {
    for (const entry of readdirSync(trainingDir, { withFileTypes: true })) {
      const m = /^checkpoint-(\d+)$/.exec(entry.name);
      if (entry.isDirectory() && m !== null && existsSync(join(trainingDir, entry.name, "adapter_model.safetensors"))) {
        const step = Number(m[1]);
        if (best === null || step > best.step) best = { step, dir: join(trainingDir, entry.name) };
      }
    }
  } catch { /* 无 training 目录＝无检查点 */ }
  return best?.dir;
};

export const buildPipelineTool = (
  ctx: { get(service: string): unknown },
  pipelineCommand: string,
  pipelineTimeoutMs: number,
  deps?: PipelineStageDeps,
): unknown => {
  const tool = defineTool({
    name: "atf_pipeline_stage",
    description:
      `按段驱动 walkthrough_pipeline 段模式（审批必经）：单段触发 ${PIPELINE_STAGES.join("/")} 之一。` +
      `落点＝<workspace_path>/experiments/<exp>/<run_id>（与内核同源唯一落点·RunLayout/v3；v2 存量 <exp>/runs/<run_id> 只读兼容）；workspace_path 可省（缺省解析并回显），` +
      `run_id 必填；source_root 仅 register 段必填（其余段可省——缺了也不影响非 register 段）。` +
      `【source_root 是数据批根，不是单据目录】内核会拼 <source_root>/<doc_type>/ 作为单据所在目录，` +
      `其下可再有多层子目录（递归识别）：例如批根 …/batch ＋ doc_type=awb → 实际读 …/batch/awb/。` +
      `把单据目录本身（路径末尾正好是 <doc_type>）当批根传入，内核会拼成 …/awb/awb 并报目录不可解析——` +
      `此时应改传它的父目录。本工具在 register 段拼参前就按此口径校验：批根下若无 <doc_type> 子目录，` +
      `当场拒绝并列出批根实际子目录（不把错误留到内核侧变成一句「路径不可解析」）。` +
      `register 段准入口径（一个 run 可承载多类单据）：同一 run 可继续登记其它单据（多类单据共用一个 run，` +
      `无需换 run-id——逐类带各自 doc_type 调 register 即可）；同单据本段重复登记为幂等跳过` +
      `（register_already_done_skip——成功态、零产物、已确认产物不覆写，可直接继续下一段）。` +
      `base_model_path 仅 training_prep 段必填（本地模型目录绝对路径，含 config.json；模型家族名（如 qwen3_vl）不可当路径用——` +
      `缺参/非绝对路径在审批卡前快败，指路 ATF_MODEL_ROOT 可用模型清单；其它段忽略该参）。` +
      `family_split 段另支持 auto_style_cluster 三态（缺省 auto，其它段忽略该参）：` +
      `auto＝先检测——已聚类则不复聚；未聚类/占位簇自动补齐版式聚类后按簇分层` +
      `（D168：版式聚类好的数据是后续步骤的必要强制条件；聚类无法形成有效分组时 blocked 并给出路）。` +
      `family_split 的 blocked 回执 user_message 是给人看的话术，原样转述用户；` +
      `数据划分一律走产品内置规则，禁止根据内部码自行发明划分方案。` +
      `experiment_setup 段另支持 grouping_proposal 分组建议（候选制）：` +
      `{schema_version:"GroupingProposal/v1",candidates:[{name,recommended,groups:[{name,fields}],reason}]}——` +
      `候选名是卡面标题、recommended 有且仅一个为 true、groups 逐组给组名与字段列表、reason 给候选理由；` +
      `构造硬规则（内核 fail-closed 逐条校验，违反即拒不出卡——先核对再提交，不要试错）：每候选至少 2 组（单组等于没分组）；` +
      `每候选的组内字段并集必须恰好覆盖登记字段全集（漏登记字段/含清单外字段都被拒——登记回执的字段清单就是全集，逐字段核对后再提交）；` +
      `每组字段从登记清单选且每组至少 2 个字段；` +
      `传了就按候选出卡让用户挑一套；不传且字段配置自带 group＝用户已给，不出卡；` +
      `完全权限档不出卡、直接按推荐候选选定（复用既有授权档，不新增档位）。` +
      `返回体如实标注分组来源（user_provided／prior_decision／proposal／policy_auto／none）并附分组表（组名｜字段数｜字段），可原样贴给用户。` +
      `用户选定分组后会记进 <run>/runtime/webui/grouping-choice.json：同一次 run 重跑时若字段集合未变，` +
      `直接沿用上次选择、不再重复出卡（来源标 prior_decision）；字段增删则旧选择作废、重新出卡。` +
      `experiment_setup 段另支持 grouping_preset 方案标识（取值由训练内核声明，内核无内置预设；` +
      `不给＝不预设——分组唯一来源是 field-config 的 group 键，其它段忽略该参）。` +
      // A 面可发现性（工具描述面）：模型此前即使被点名要求，也会「不传覆盖参数、按缺省处理」，
      // 于是确认与建议永远到不了内核（真机实证：模型自述「未带任何覆盖参数」）。
      // 这里把「不传的后果」写进工具描述——系统知识不靠用户提示词承载。
      `【构造参数必须作为工具参数显式传入，只在回复文字里说明不会被采纳】experiment_setup 段另有三个` +
      `确认／建议参数：grouping_confirm（确认当前分组方案；不传＝未确认，本轮不生成分组样本。` +
      `分组确认走分组卡（两次触发的参数流由内核固定）：第一次触发 experiment_setup 不带 grouping_confirm、` +
      `只带 grouping_proposal（候选含带风险信号依据的 reason），卡上呈现候选让用户选定后，` +
      `重跑 experiment_setup 才带 grouping_confirm=true——两次触发是设计内流程，不是浪费。` +
      `聊天确认不落分组卡账本，实验门来源只能标 agent_inferred，` +
      `且分组候选没有字段风险信号支撑（问了也白问）。若用户在聊天里主动说了分组意愿，` +
      `如实转成 grouping_proposal 候选走卡，让用户在卡上正式确认）、` +
      `mode5_random（随机子集增强的倍数；不传＝未确认，本轮不生成增强样本）、` +
      `targeted_advice（重点字段组合建议：必带字段／字段数区间／理由／出处，格式 ` +
      `{schema_version:"TargetedRulesAdvice/v1",suggested_carry_fields:[…],suggested_min_fields,suggested_max_fields,` +
      `reason,evidence:["field:signal",…],effective:false}；不传＝未提供建议）。` +
      `当用户已确认分组方案、或你已据字段风险分析得出建议时，必须把这些值通过对应参数传入；` +
      `遗漏时内核按「未确认／未提供」处理、对应样本不生成，审批卡与 variants_report 都会如实标注未确认。` +
      `experiment_setup 段另支持 negative_ratio_target 负样本目标带 <下限,上限>（其它段忽略该参）：` +
      `显式给定时实验门以该值锁定并标注用户指定；不给时按构造器内置常量带兜底（审批卡与返回体均如实标注来源）。` +
      `experiment_setup 段另支持预算五参 max_total_tokens／cutoff_len／max_model_len／image_min_pixels／image_max_pixels（其它段忽略）：` +
      `显式给 > run 目录 webui/config-snapshot.json 确认快照兜底 > 皆无则不下传（内核按缺省处理）；` +
      `审批卡与返回体逐参呈现终值与来源（user_specified／config_snapshot／unspecified）；` +
      `像素对须成对提供且 min<max（成对校验先于审批——单端或越界即卡前快败）。` +
      `label_qc 段是双通道完整体检（机械检测＋看图核查，两通道都过才放行；机械零冲突不免除核查）：` +
      `先裸跑（不带 visual_check）导出核查清单 qc-visual-checklist.json；按核查工单并行看图（工单缺席才单页串行）后按 LabelQcVisualCheck/v1 ` +
      `回填 results 与 checklist_digests，再带 visual_check 参数重跑本段。收到「看图核查缺席/核查件覆盖不全」` +
      `类 blocked 时按此两段式补件重跑——清单 digest 以导出件原值为准（漂移即拒）。` +
      `收到版式聚类状态类拒绝（style_cluster_state_not_clustered／style_cluster_state_ambiguous／` +
      `style_cluster_declared_but_absent）时，先经选项卡问用户「这批数据做过版式聚类吗？」（待笔回执附选项），` +
      `用户确认后再传 on（未聚类——内核自动补簇并产出 StyleClusterManifest/v1，按簇分层）或 off（已聚类——不再聚）重跑；` +
      `禁止在 auto 被拒后自行猜一个值重跑。` +
      `单据类型／数据后缀／字段配置三件可缺省（缺省不上送，各段均有效；数据后缀是内部键，一般不用传）：` +
      `不传 doc_type 时内核按数据/登记面推断单据类型，无法确定即 blocked（会带业务文案指路）——` +
      `需显式指定或补登记面后重跑；field_config 须为字段配置文件显式路径。training_prep 段例外：` +
      `带了 doc_type＝只给这一类做准备，不带＝装配（每类各带类型准备完之后，再不带类型跑一次，见 assemble）。` +
      `train_all／assignment_source／reuse_experiment_setup 三件为全局参数（各段均有效，给才下传，缺省不开）：` +
      `train_all 与 assignment_source 互斥——二选一，同时给会被内核拒绝（harness 不复制该校验）。` +
      `越序段会被内核拒绝（blocked，exit 2）——按段序逐段触发。段成功退出（exit 0）即在落点 run 目录落段事实与会话绑定` +
      `（胶囊数据源；experiment_setup/candidate_build/training_prep 按映射口径落事实，点灯以内核段序闭包为准）；` +
      `exit 2（blocked）／exit 3（环境错误）一律零写入。审批面板放行后才会执行。`,
    parameters: {
      stage: { type: "string", required: true, enum: [...PIPELINE_STAGES], description: "要触发的内核管线段（段名原文，单段）" },
      run_id: { type: "string", required: true, description: "run 标识（落点 <workspace_path>/experiments/<exp>/<run_id>·RunLayout/v3；未指定实验归入当日「未命名实验」）" },
      experiment: { type: "string", description: "实验名（可选；显式给定时内核把 run 归属该实验——register 建 run 与摘要落点单源。缺省不传：内核按「复用该 run 既有归属→当日未命名实验」解析。#26 r2 实锤：指定实验名但段驱动不转发→run 落 adhoc）" },
      workspace_path: { type: "string", description: "workspace 根（可选覆盖——缺省按会话 cwd→工作区身份→实例配置解析，并回显所用根与依据；显式给时必须是已初始化的工作区——含 .atf/workspace.json、datasets+splits、runs、experiments、workspace/runs(v1 存量) 任一标记，裸目录被 workspace_path_invalid 拒绝、不在错路径上静默建骨架）。注意：会话未绑定工作区时本参数**必须显式传**（绝对路径）——漏传会在段入口被拒（workspace_path_missing），白白多一轮" },
      source_root: {
        type: "string",
        description:
          "数据批根（**不是单据目录**）：内核拼 <批根>/<单据类型>/ 作为单据所在目录，其下可再有多层子目录（递归）。" +
          "例：批根 …/batch ＋ doc_type awb → 实际读 …/batch/awb/。" +
          "传成单据目录会拼出 …/awb/awb 并报目录不可解析。register+contract/ingest/inspect（链首三段——早于 register 无登记件可再水合）必填；其余段可省（内核经登记件 refs 再水合）。",
      },
      contract_candidate: {
        type: "string",
        description:
          "候选合同信封路径（仅 contract 段；JSON，信封 ContractCandidateSubmission/v1 或裸候选）——" +
          "候选=agent 判读产物（按段一回执导出的候选工单生产：workorder_digest 原样抄回+23 键闭集）。" +
          "工单落点见 contract 段首跑回执（candidate_workorder）。",
      },
      base_model_path: { type: "string", description: "本地模型目录绝对路径（含 config.json）；模型家族名（如 qwen3_vl）不可当路径用（training_prep 段必填，其它段忽略；本次装配时豁免——不带 doc_type 或显式 assemble=true：装配的基模型由内核盘上再水合，恢复不了内核 blocked 指路）" },
      assemble: { type: "boolean", description: "装配（仅 training_prep 段有效，其它段忽略）：下传 --assemble——内核枚举 run 的单据槽位（prep/variants/<doc>/）合并生成训练数据、迭代配置与启动件。训练流程：每类各准备一次（带 doc_type）→ 最后不带 doc_type 再跑一次完成装配并生成启动件。不给本参时：没带 doc_type＝装配（回执 assemble_auto=no_doc_type）；带了 doc_type＝只给这一类做准备、不装配（assemble_auto=doc_type_given）。与 doc_type 互斥：显式给 true 时不下传 doc_type（给了也在回执里标注已忽略）；回执的 launch_artifacts 恒说明启动件是否已生成" },
      base_model_family: { type: "string", description: "基模型家族标识（内核全局参数，渲染口径用，缺省 qwen3_vl 不下传；显式给且非空才追加）" },
      auto_style_cluster: {
        type: "string",
        enum: [...AUTO_STYLE_CLUSTER_VALUES],
        description:
          "版式聚类三态（仅 family_split 段有意义，其它段忽略该参）：auto＝先检测（缺省）——已聚类则不复聚；" +
          "未聚类/占位簇自动补齐版式聚类后按簇分层（D168：版式聚类好的数据是后续必要强制条件；" +
          "聚类无法形成有效分组时 blocked 并给出路＝确认合并相近小类或补充各版式样本，此时如实转述用户）。" +
          "on＝显式开启内核自动补簇。off＝声明已聚类（与事实矛盾会被拒）。" +
          "每页图片是独立样本：同份文档多页分跨 train/test 是版式簇内等比的正确行为，不是数据泄露；" +
          "泄露仅指像素重复副本跨集。禁止以「同份文档不泄露」为由自行发明划分方案。" +
          "family_split 的 blocked 回执 user_message 原样转述用户；" +
          "对用户表述用业务语言：问「这批数据是否已经按版式分好组」，不要念枚举值",
      },
      style_clusters_source: {
        type: "string",
        enum: ["auto", "directory", "placeholder", "layout"],
        description:
          "版式簇来源声明（仅 register 段有效，其它段忽略）：不给＝按目录形态判——来源目录分了多个子目录时会拒绝，" +
          "回执列出各目录页数并问明「这些子目录是按版式分的吗」；答是就传 directory 重跑（目录名即簇，切分按你的划分走），" +
          "答否就传 placeholder（目录只是批次/来源/时间组织，不参与切分分层）。" +
          "layout=版式按标注框布局聚类（版式=布局结构，弱化文字内容与缩放——目录/自带簇过度碎片化时的布局口径通道，StyleClusterManifest 落盘可重放）；" +
          "回执出现 layout_recluster_hint（目录划分碎片化、布局口径显著更少簇）时，把对比讲给用户听，用户认可布局口径就传 layout 重跑。" +
          "对用户表述用业务语言：问「这些子目录是按版式分的吗」，不要念枚举值",
      },
      split_id: {
        type: "string",
        description:
          "登记切分目录名（缺省＝walkthrough-<doc_type>）：同工作区多批内容不同的数据分别登记时必须换新名，" +
          "否则撞既有切分证据 immutable 冲突（split_manifest_immutable_conflict——旧证据不可覆写）。" +
          "登记段给值即透传；内容相同的重跑不需要传（同内容幂等）。对用户表述用业务语言：" +
          "问「这批数据的切分目录叫什么名」，不要念参数名",
      },
      merge_small_clusters: {
        type: "boolean",
        description:
          "版式分组过碎时的出路之一：把过小的分组并入最近的组再切分（仅 family_split 段有意义，其它段忽略）。" +
          "收到「每类不足 N 页无法留出测试集」类拒绝时，先问用户选哪条出路：合并相近小类／全部用于训练／" +
          "每个小类各留 1 页做测试；用户明确说「合并小类」才传 true，缺省不开、不自动推断",
      },
      allow_small_cluster_test: {
        type: "boolean",
        description:
          "当所有版式分组都太小、无法留出测试集时，用户坚持要测试集才用；每个小类只留 1 页，测试样本很少" +
          "（仅 family_split 段有意义，其它段忽略；缺省不开，不由系统自动推断）",
      },
      grouping_preset: {
        type: "string",
        description:
          "实验分组方案标识（仅 experiment_setup 段有意义，其它段忽略该参）：取值集合与各方案的分组" +
          "构成均由训练内核声明（本工具不复制词表——按内核报错回流取值即可）。内核无内置预设，不给＝" +
          "不预设（分组唯一来源是 field-config 的 group 键；不静默——返回体如实标 undeclared，审批卡亦明示）",
      },
      grouping_proposal: {
        type: "object",
        additionalProperties: true,
        description:
          "分组建议（候选制）：{schema_version:'GroupingProposal/v1', candidates:[{name, recommended, groups:[{name, fields}], reason}]}——" +
          "name＝候选名（卡面标题）、recommended 有且仅一个候选为 true（推荐首选）、groups 逐组给组名与字段 id 列表、reason 给候选理由。" +
          "传了就按候选出卡让用户选；不传且字段自带 group＝用户已给，不出卡（仅 experiment_setup 段有意义，其它段忽略该参）",
      },
      grouping_provenance: {
        type: "string",
        enum: ["user_stated", "agent_inferred"],
        description:
          "这套字段分组是谁定的：user_stated＝用户在本次任务里说过（必须同时给 grouping_quote 原话）——"
          + "用户给分组没有固定形态，口头说的、贴的一份表、一张截图都算，你负责把它落成配置并留下原话；"
          + "agent_inferred＝你自己推断的（缺省）。声称用户说过却拿不出原话会被拒。",
      },
      grouping_quote: {
        type: "string",
        description:
          "用户说分组时的原话（一句话即可，原样，不要改写）——只用于回执与审计，不参与解析。"
          + "grouping_provenance=user_stated 时必填。",
      },
      requested_group_count: {
        type: "number",
        description:
          "用户明确要求的组数（仅 experiment_setup 段有意义）。传入时本工具落 run 级 marker "
          + "(runtime/webui/grouping-request.json)，下一轮出卡以它为硬约束。不填＝无组数约束。",
      },
      grouping_confirm: {
        type: "boolean",
        description:
          "确认当前分组方案为选定方案（仅 experiment_setup 段有意义）：确认后内核按分组逐组各生成一条样本；" +
          "不给＝未确认，本轮不生成分组样本（卡面明示）。分组必须用户确认——agent 给出的只是候选，不得默认成立。" +
          "分组确认走分组卡（两次触发的参数流由内核固定）：第一次触发 experiment_setup 只带 grouping_proposal（不带本参），" +
          "卡上让用户选定后，重跑 experiment_setup 才带 grouping_confirm=true——两次触发是设计内流程，不是浪费。" +
          "聊天确认不落分组卡账本，实验门来源只能标助手推断，且候选没有字段风险信号支撑（问了也白问）。" +
          "【凭据制】user-confirmed 只认分组卡账本:用户在卡上选定即落 <run>/runtime/webui/grouping-choice.json,内核实验门读该回执且分组内容逐字一致才落 user-confirmed——本旗标无论何时都只落 agent-confirmed,不再构成用户确认事实。凭据在场匹配时旗标可省(内核凭据自主成立)。用户在聊天里主动说了分组意愿时，如实转成 grouping_proposal 候选走卡，让用户在卡上正式确认",
      },
      grouping_reconfirm: {
        type: "boolean",
        description:
          "重新确认分组（仅 experiment_setup 段有意义，其它段忽略该参）：只在用户明确说要改分组时才用——"
          + "不带本参时，同一次 run 里已选定的分组沿用账本不重复问。仅在训练启动前可用：本 run 训练已经起过（在跑或跑完）时"
          + "带本参会被拒绝并指路开一个新 run（作为一个新的对照实验实例）。带上后照常出分组卡让用户改选"
          + "（推荐候选预置为账本里已选的那套，卡面注明是重选），用户选定后覆写分组账本，后续链路照旧",
      },
      mode5_random: {
        // D170v2/P1(汇报义务——owner 2026-11-01):倍数由你给建议时必须同时给理由
        // (数据量/字段难度/token 预算任一依据),并在卡面/对话向用户转述理由;
        // 只给数字不给理由=履职缺失。缺建议时如实不传(引擎按难度与预算推荐)。
        type: "number",
        description:
          "随机子集增强的倍数（仅 experiment_setup 段有意义，其它段忽略；0=不启用）：倍数＝产出总量相对" +
          "「基线行数」的倍数，基线行数＝每页一条全字段的行数（一页一行，即页数）；分组样本与重点字段组合样本" +
          "产出的行不计入基线。倍数不固定：显式给定 > 统计件里的建议倍数 > 默认最低倍数。" +
          "不给＝按默认最低倍数生成（这是标准构造动作），卡面会问你沿用还是改",
      },
      prompt_material_hint: {
        type: "string",
        description:
          "用户已提供抽取说明(prompt)时必传——把来源与要点摘要传入(如「用户在对话中提供的抽取说明:以航空运单字段表为准」);" +
          "不传而材料 schema 也无 template 时,卡面按「没有抽取说明」推荐内置模板——用户明明给了还被推荐内置=违背用户已表达语义" +
          "(T10 及其 UAT 二发教训:确认卡必须忠实用户已提供的信号)",
      },
      mode5_advice_stats: {
        type: "object",
        additionalProperties: true,
        description:
          "随机子集增强建议所依据的数据规模统计（Mode5AdviceStats/v1：images／full_field_baseline_rows／可选 suggested_mode5_random）。" +
          "【形态】传内容对象全文（含 images 键），不是文件路径/引用——引用/局部形态当场拒绝（param_shape_invalid）。" +
          "（仅 experiment_setup 段有意义）。【owner 2026-11-07 裁定】分析归你(看图判读→风险件)、" +
          "数值映射归引擎：引擎已按你的判读风险件自动推导建议值(来源标 engine_derived,随卡呈现)——" +
          "你不需要也不应自己编建议数值,把判读做实即可;本参仅在你有更优确定性统计时显式覆盖" +
          "(来源标 agent_advice,超上限执行标 *_capped)。可直接给对象，无需自行落盘",
      },
      targeted_advice: {
        // D170v2/P1:targeted 建议须带计划(目标字段优先序+行数依据),构造器
        // 缺计划时按 1 倍兜底是 fail-closed,不是你省略计划的理由。
        type: "object",
        additionalProperties: true,
        description:
          "重点字段组合的 agent 建议（TargetedRulesAdvice/v1）（仅 experiment_setup 段有意义）。" +
          "【形态】传内容对象全文（含 suggested_carry_fields 键），不是文件路径/引用——引用/局部形态当场拒绝（param_shape_invalid）。" +
          "字段 suggested_carry_fields／suggested_min_fields／suggested_max_fields／reason／" +
          "evidence（形如 container_no:occurrence_rate，须能在本批风险信号里查到）／effective（必须 false）。" +
          "建议不自动生效、随卡呈现；必带字段与区间须由风险分析得出，无理由或无出处会被拒。可直接给对象，无需自行落盘",
      },
      visual_check: {
        type: "object",
        additionalProperties: true,
        description:
          "label_qc 看图核查件 LabelQcVisualCheck/v1（仅 label_qc 段有意义，其它段忽略）。" +
          "【形态】传内容对象全文（含 results 键）或用 path 键引用盘上已有 JSON 文件（桥读原文零转写失真）；file/__ref 引用与局部摘要当场拒绝（param_shape_invalid）。" +
          "机械检测之外的第二检查通道。" +
          "两段式流程：先不带本参数触发 label_qc（裸跑导出核查清单 qc-visual-checklist.json——机械冲突项全量＋每字段抽样）；" +
          "看图核查（框位对不对、值抄录是否一致、字段归属是否正确——这类问题只有看图能查出）后，" +
          "按清单回填 results[{key, verdict(ok|issue), note}] 并带上 checklist_digests（按清单原值，单类 checklist_digest/多类逐类 digests map）。" +
          "核查工单（qc-parallel-workorders.json）在场=页数达并行阈值：必须按工单分片走 dispatch_parallel 并行派发，不许逐张串行 read_image——" +
          "机械零冲突不免除看图核查；含 issue 项会被并入披露面。缺本参数时该段 blocked 并附清单路径指路（非失败，按指路补件重跑）",
      },
      visual_readings: {
        type: "object",
        additionalProperties: true,
        description:
          "看图判读结果（仅候选构造段有意义）。" +
          "【形态】传内容对象全文（含 fields 键）或用 path 键引用盘上已有 JSON 文件（桥读原文零转写失真）；file/__ref 引用与局部摘要当场拒绝（param_shape_invalid）。" +
          "你直接看数据原图后，把结论按结构化回填——" +
          "fields[{field_id, signals[], evidence[{page, note}]}] 逐个字段报「找得到吗、分得清吗」，" +
          "pages[{page, signals[], note}] 报整页形态（版式风格、表格形态、成像质量），" +
          "coverage{pages_reviewed[], pages_remaining, incomplete_reason} 报看过多少页。" +
          "字段级与页级信号是两套闭集，写错位置会被拒并指路。必须带页名证据，不许只报结论",
      },
      visual_plan_only: {
        type: "boolean",
        description:
          "只要看图清单（仅候选构造段有意义）：为 true 时本步只导出页清单与看图包（整页图 + 每字段局部图），" +
          "返回清单路径与各自路径；看完图后再带 visual_readings 调一次做正式构造",
      },
      visual_wave_size: {
        type: "number",
        description:
          "看图波次容量（配合 visual_plan_only）：每波多少页由你按本次能看多少张决定，不设固定阈值；" +
          "清单会按此给你的页分批，便于逐波看完并报覆盖",
      },
      targeted_plan: {
        type: "object",
        additionalProperties: true,
        description:
          "重点字段组合的规模计划（TargetedPlan/v1）（仅 experiment_setup 段有意义）。" +
          "【形态】传内容对象全文（含 target_rows 键），不是文件路径/引用——引用/局部形态当场拒绝（param_shape_invalid）。" +
          "target_rows／per_page／coverage_floor（三键均为正整数）／可选 covered_fields（缺省=全部参与训练字段）" +
          "／可选 fields_band 与 carry_fields／reason／evidence（形如 container_no:occurrence_rate，须能在本批风险信号里查到）。" +
          "规模是**你的判断**：按覆盖缺口（哪些字段还没练过组合）与数据规模定，不要套固定倍数；" +
          "引擎只做确定性与上限护栏（每页条数不超该页可生成组合数、条数×单行长度不超预算、单页/单字段曝光占比上限）。" +
          "不给则按「页数×倍率（缺省 1 倍）」反推。可直接给对象，无需自行落盘",
      },
      negative_ratio_target: {
        type: "string",
        description:
          "负样本目标带 <下限,上限>（仅 experiment_setup 段有意义，其它段忽略该参）：用户确认的" +
          "负样本构造配额带（如 0.03,0.05）。显式给定时实验门以该值锁定并标注来源为用户指定；" +
          "不给时按构造器内置常量带（0.02,0.05）兜底（不静默——审批卡与返回体如实标注来源）。" +
          "本次训练方案卡的 negative_ratio_target 值在本段触发时应原样带入",
      },
      // owner 2026-10-26（T4 放宽）：像素下限偏离惯例基线时的理由位（harness 侧账，不下传内核）
      pixel_pair_reason: {
        type: "string",
        description:
          "像素下限偏离惯例基线时的理由（仅 experiment_setup 段有意义；**不传给内核**，只进本工具回执与卡面账）：" +
          "下限默认锚定惯例基线（训练/评估用同一对值）。若确需别的下限，在此写清原因即可放行；" +
          "不写原因即拒（不静默放行、也不静默改回基线）",
      },
      // H7h：卡位（仅 training_prep 段；显式 > 确认快照兜底 > 不下传，回退 deploy 层）
      visible_devices: {
        type: "string",
        description:
          "训练绑卡（仅 training_prep 段有意义，其它段忽略该参）：形如 0-7 或 4,5,6,7。" +
          "显式给定时原样下传内核 --visible-devices（nproc ≤ 卡数 由内核校验）；" +
          "不给时读 run 目录 webui/config-snapshot.json 的确认值兜底（本次训练方案卡选的卡位即由此生效）；" +
          "两者皆无＝不下传（回退 deploy 层 cuda_visible_devices）。形态非法即拒（不静默纠正）",
      },
      // E3：预算五参（仅 experiment_setup 段；显式 > 确认快照兜底 > unspecified 不下传）
      max_total_tokens: {
        type: "number",
        description:
          "单样本 token 上限（仅 experiment_setup 段有意义，其它段忽略该参；安全正整数）：与截断/推理窗口、像素对成组进实验门。" +
          "未显式给定时读 run 目录 webui/config-snapshot.json 确认快照兜底（方案确认值通路——原样带入）；" +
          "两者皆无则不下传（内核按缺省处理，来源如实标注 unspecified）",
      },
      cutoff_len: {
        type: "number",
        description:
          "训练截断长度（仅 experiment_setup 段有意义，其它段忽略该参；安全正整数，须 ≥ max_total_tokens）：" +
          "系统惯例基线 **9000**（上限 12800）。与 max_model_len 独立取值、禁互相推导。" +
          "**用户没给就不要传**——不传即按基线走；自行编一个数（如 8192）等于替用户改训练口径，" +
          "且卡面会标成「本次调用传入（非你在方案卡确认的值）」，用户一眼看出不是他要的。" +
          "进实验门后由内核落 <run>/prep/token_budget.json 并注入训练配置；" +
          "未显式给定时读确认快照兜底；皆无则不下传（内核按缺省＝基线处理）",
      },
      max_model_len: {
        type: "number",
        description:
          "推理窗口（仅 experiment_setup 段有意义，其它段忽略该参；安全正整数，须 ≥ max_total_tokens）：" +
          "系统惯例基线 **12800**（这就是用户口中的「默认 12800」）。独立取值、禁由 cutoff 推导；" +
          "**用户没给就不要传**——不传即按 12800；自行编 16384 之类属于替用户改推理口径。" +
          "进实验门后由内核落预算文件并被评估服务引用；" +
          "未显式给定时读确认快照兜底；皆无则不下传（内核按缺省＝基线处理）",
      },
      image_min_pixels: {
        type: "number",
        description:
          "最小像素下限。**固定 65536，不接受任何改动**（数据构造/训练/评估必须用同一对象素值，改下限会让三段各说各话）。" +
          "⚠ 802816 与 1605632 是 **image_max_pixels 的两个可选档位**，与下限没有任何关系——" +
          "不要把 802816 当 min 传（真机发生过：传了就被内核以 pixel_pair_min_not_pinned_without_reason 拦下）。" +
          "一般根本不用传这个参数（不传即 65536；未显式给定时读确认快照兜底，皆无则不下传）。",
      },
      image_max_pixels: {
        type: "number",
        description:
          "最大像素上限，两个可选档位 **802816／1605632**（这是「像素对」里唯一可调的那一端）。" +
          "与 image_min_pixels 成对提供（单端即卡前快败），且须 65536 < 本值。改值影响坐标换算与 token 预算。" +
          "未显式给定时读确认快照兜底；皆无则不下传（内核按第一档 802816）",
      },
      doc_type: { type: "string", description: "单据类型（可缺省——缺省不上送，内核按数据/登记面推断，无法确定即 blocked；给了则显式指定）。training_prep 段例外：带了＝只给这一类做准备（不装配）；不带＝装配（合并数据、生成训练配置与启动件）——每类各带类型准备完之后，再不带类型跑一次" },
      unit_bindings: { type: "object", additionalProperties: true, description: "显式 unit 捆绑声明（JSON:unit_id 到页列表的映射；数据图片无特殊说明时默认一页一独立切分单元，多页捆绑或整数据集共用一个切分单元时才需要本参数；不给=全部按页独立）" },
      field_config: {
        type: "string",
        description:
          "字段配置 JSON 路径（可缺省——缺省不上送，内核走 run 内／登记面既有来源）。" +
          "显式给出时须为 PromptFieldConfig/v1：顶层 document_type／document_zh／" +
          "template（含 {extraction_info} 占位符）／training_excluded_fields（不排除写 []）／" +
          "fields[]，fields 每项须含 field_id／zh／definition／group；group 键声明语义分组" +
          "（按分组逐组各生成一条）。传入其他形态会得到一次性全量缺失清单与最小合法骨架。",
      },
      train_all: {
        type: "boolean",
        description:
          "全部样本入训（后置全量置 train 分区；缺省不开。与 assignment_source 互斥——二选一，同时给会被内核拒绝）",
      },
      assignment_source: {
        type: "string",
        description:
          "外部划分清单目录绝对路径（含 train.txt 与 test.txt 两份页名清单——高级用法，仅显式给定才生效；与 train_all 互斥）",
      },
      reuse_experiment_setup: {
        type: "boolean",
        description:
          "复用 run 内已有用户确认态实验配置、跳过实验门重生成（配置不在场时内核拒绝；缺省不开）",
      },
      // D108 harness 半：token 真算门禁 provider＋坐标 pending 重试两旗标透传（内核全局
      // argparse 参数，不按段 gate——与 D93 三参同款「给才追加」，段内消费语义归内核单源）
      token_provider: {
        type: "string",
        description:
          "token 真算门禁 provider 脚本路径（CPU-only；传入即对变体行真算 token，超实验门上限拒绝落账）。" +
          "显式通道——预检之外需要真算门禁时给；walkthrough 演示链可经内核豁免通道跳过（本参数与豁免互斥，内核裁决）",
      },
      retry_coordinate_pending: {
        type: "boolean",
        description:
          "坐标换算待处理清单重试（训练准备段只重试 pending 清单里的图，成功自动并入 transforms.jsonl 并从清单移除，不重跑全批；清单缺席即无事可做）。缺省不开",
      },
      // E4-乙（改动 1）：training_prep 段训练参数单源桥（九键白名单；显式 > 确认快照构造；
      // E5·H1 D139：随本段命令 argv 直接下传——无需任何后续注入步骤；其它段忽略并记 note）
      training_overrides: {
        type: "object",
        additionalProperties: true,
        description:
          "训练参数覆盖（仅 training_prep 段消费，其它段忽略并记 note）：九键白名单 per_device_train_batch_size／gradient_accumulation_steps／nproc_per_node／num_train_epochs／learning_rate／" +
          "lora_rank／lora_alpha／deepspeed／warmup_ratio——像素对（image_min_pixels/image_max_pixels）与 TokenBudget 三键（max_total_tokens/cutoff_len/max_model_len）不得出现（分别走 experiment_setup 段预算三参与" +
          " token 预算链路，混入即卡前拒绝）；卡位 visible_devices 走 deploy/launch 亦不收。未显式给时读 run 目录 webui/config-snapshot.json 确认快照构造（方案确认值通路——快照是训练参数唯一出口，" +
          "本桥不做任何代写）；accum 缺而 bs×nproc 在场时按 global_batch=256 派生（除不尽停点）；bs 缺按内核缺省（cutoff<10000→2）、deepspeed 缺按 ds_z3_offload——逐键来源 user_confirmed/config_snapshot/" +
          "derived/convention 在审批卡与返回体呈现（convention 态只呈现，缺省单源在内核）。注入通路（E5·H1 D139）：终值随本段命令 argv 直接下传内核生成器（--training-overrides）——被采纳键内核落账" +
          " param_sources user_confirmed(ref=stage:training_overrides)；本段命令完成后无需任何后续注入步骤",
      },
      // 装配参数：倍率在 harness 侧应用到内核装配的合并数据上、随机种子只记倍率账——都不下传内核
      oversample: {
        type: "object",
        additionalProperties: true,
        description:
          "按单据类型的倍率（可选，缺省全 1；如 {\"pl\":1,\"swb\":2}）：装配合并之后，在该类的训练数据上按倍率重复行" +
          "（行内容逐字不动），并写倍率账。倍率须为 ≥1 的整数；键集须与任务里的单据槽位类型一致（缺键、多键都拒）。" +
          "只在 training_prep 段且本次实际装配时生效——带了 doc_type 的那一次是给这一类做准备、不装配，倍率不生效（回执会说明）；其它段忽略",
      },
      seed: {
        type: "integer",
        description: "随机种子（可选；记入倍率账，缺省 0）。只在 training_prep 段且本次实际装配时生效，其它情况忽略",
      },
      // 入口并一（P-修8 修订）：三个界面侧参数——不传给内核脚本（段命令 argv 零追加，
      // 内核参数面闭集不变）；哪个段消费由 execute 的段分叉决定，其它段忽略不报错。
      proposal: {
        type: "string",
        description: "迭代建议全文（可选；只在 iteration_proposal 段消费）：按技能说明结合指标摘要与坏例报告写好的建议文本，带上它调本段才会上建议卡与落盘；其它段忽略",
      },
      eval_config: {
        type: "string",
        description: "评估服务配置文件路径（EvalServiceConfig/v1 JSON，可选；只在 checkpoint_eval 段消费）：按技能说明写好配置（port/TP/显存/mm 像素对/adapters 挂载表等必填项）后带上路径调本段，没带时回执说明要写什么；其它段忽略",
      },
      env_profile: {
        type: "string",
        description: "环境档案名（可选；只在 checkpoint_eval 段消费）：评估环境配置层——端口/连接机器事实的数据源，缺省按实例档案目录派生；其它段忽略",
      },
    },
    output: {
      // 声明面（保守）：additionalProperties 保持开放；零 required；只声明跨返回路径
      // 类型稳定的顶层键，多值/不定形态字段用 oneOf 或 json（annotation-only，任意无损
      // JSON）。依据＝execute 全部 return 逐条核对：约 30 条 fail-closed 参数早退
      // （workspace/source_root/base_model/grouping/像素对/形态闸/落点解析）均为
      // {ok:false, stage, run_id, error, note[, 诊断键]}；主链（内核段执行回执 3922）
      // 恒带 stage/run_id/workspace_path/run_dir/run_dir_layout/ok/exit_code/
      // approval_decided_by/access_mode/segment_fact_recorded/session_bound＋按段与
      // 退出码的条件键；外层包装（4161）经 decorateOutcome 无差别追加 user_summary
      // （escalate 时再加 escalate_to_user/failure_count）。exit_code 与预算/像素/卡位
      // 等 null-able 值一律 oneOf [值型, null]（校验器对 null 按声明类型报错——见
      // vendor json-schema.ts case 'string'/'number' 分支）；summary/rejections/
      // io_projection/approval_entry_id 等内核原样透传键声明 json（形态随内核版本）。
      schema: {
        type: "object",
        additionalProperties: true,
        properties: {
          ok: { type: "boolean", description: "false＝段未成功（参数早退拒绝或内核非零退出）；true＝段成功（exit 0）" },
          stage: { type: "string", description: "本次执行的段名（register/style_split/family_split/experiment_setup/label_qc/contract/candidate_build/training_prep 等）" },
          run_id: { type: "string", description: "run 标识（回显）" },
          error: { type: "string", description: "拒绝/错误码（harness 侧参数闸或 kernel_exception_exit_1）；业务语言说明见 note" },
          note: { type: "string", description: "人读说明与修复指引（含内核错误码人话回流）" },
          workspace_path: { type: "string", description: "workspace 根（回显，主链路径）" },
          run_dir: { type: "string", description: "run 目录绝对路径" },
          run_dir_layout: { type: "string", description: "落点形态（canonical＝RunLayout/v3；legacy＝<wp>/runs 旧形态）" },
          exit_code: { oneOf: [{ type: "number" }, { type: "null" }], description: "内核段命令退出码（0 成功；2＝blocked 拒绝；3＝环境错误；1＝内核未捕获异常；null＝进程未跑起来）" },
          approval_decided_by: { type: "string", description: "审批决定来源（policy＝直通留痕）" },
          access_mode: { type: "string", description: "询问闸权限档（full/limited）" },
          segment_fact_recorded: { type: "boolean", description: "true＝段事实已登记（仅 exit 0 后为 true）" },
          session_bound: { type: "boolean", description: "true＝run 已绑定当前会话" },
          fact_segment: { type: "string", description: "段事实映射键（成功路径）" },
          summary: { type: "json", description: "内核段摘要原文（stdout JSON 或落盘 stage-<段>.summary.json 回读——形态随内核版本，含 construction_report/counts/raw_response 等段事实）" },
          rejections: { type: "json", description: "内核拒绝清单（exit 2 且摘要携带时，原样透传）" },
          io_projection: { type: "json", description: "内核链视图与缺件修复指令（io_projection 单源生成，旧内核无此键）" },
          approval_entry_id: { type: "json", description: "内核 stdout 账本 approval_id（解析失败/缺席省略）" },
          user_summary: {
            type: "object",
            additionalProperties: true,
            description: "用户面三句话摘要（外层装饰恒追加——成功失败都带）",
            properties: {
              conclusion: { type: "string", description: "结论一句话" },
              stage: { type: "string", description: "所属段名" },
              next: { type: "string", description: "下一步指引" },
            },
          },
          escalate_to_user: { type: "boolean", description: "true＝连续失败达阈值，已向用户升级" },
          failure_count: { type: "number", description: "连续失败计数（升级时随 escalate_to_user 出现）" },
          grouping_source: { type: "string", description: "分组来源五态（user_provided/prior_decision/proposal/policy_auto/none——experiment_setup 段）" },
          grouping_decision: { type: "string", description: "分组决定形态（user_selected/inherited/auto/regroup_request 等——experiment_setup 段）" },
          grouping_candidate_name: { oneOf: [{ type: "string" }, { type: "null" }], description: "选定候选名（user_provided/none 为 null）" },
          grouping_note: { type: "string", description: "分组判定说明" },
          grouping_section: { type: "string", description: "分组表（跑完后重读产物渲染，agent 可原样贴对话——experiment_setup 段）" },
          grouping_report: { type: "string", description: "分组卡 markdown 报告（候选组非空时）" },
          grouping_user_words: { oneOf: [{ type: "string" }, { type: "null" }], description: "用户在分组卡上自述的原话（vendor 原样给出，本工具不做语义解析）；无则 null——experiment_setup 段" },
          grouping_preset: { oneOf: [{ type: "string" }, { type: "null" }], description: "分组方案取值（experiment_setup 段——显式传了为值本身，未传为 null 即 undeclared）" },
          grouping_preset_source: { type: "string", description: "分组方案来源（explicit/undeclared）" },
          grouping_errors: { type: "json", description: "内核判分组建议不合格时的逐条 errors 原文" },
          grouping_template: { type: "json", description: "内核分组候选模板原样透传（experiment_setup 段，字段集全集序）" },
          grouping_evidence: { type: "object", additionalProperties: true, description: "分组判定证据（在场时）" },
          construction_decided_by: { type: "string", description: "构造参数决定者（user＝卡上选定；agent＝代决——experiment_setup 段审批免档）" },
          construction_card_answers: {
            type: "array",
            description: "用户在构造参数卡上的作答原文（vendor 原样给出，本工具不做语义解析）——experiment_setup 段构造卡问过且用户作答时出现；结构化终值以落账 construction-choice.json 为准",
            items: {
              type: "object",
              additionalProperties: true,
              properties: {
                field: { type: "string", description: "哪一问（业务语言）" },
                said: { type: "string", description: "用户原文（点选的选项 label 或手打文字）" },
              },
            },
          },
          field_choice: { type: "object", additionalProperties: true, description: "字段清单确认结果（register 段即时确认——confirmed_fields/all_fields/total_fields；用户手打原话在 user_words 键；卡未确认时 skipped:true）" },
          prompt_choice: { type: "object", additionalProperties: true, description: "训练 prompt 确认结果（register 段——picked/typed/resolved_via）" },
          assemble_auto: { type: "string", description: "装配判定来源（training_prep 段：explicit_on／explicit_off／no_doc_type／doc_type_given）" },
          assemble_effective: { type: "boolean", description: "本次是否装配（training_prep 段）" },
          launch_artifacts: {
            type: "object",
            additionalProperties: true,
            description: "启动件在位事实（training_prep 段恒在场）",
            properties: {
              present: { type: "boolean", description: "true＝launch/train.sh 与 iteration-config 都在位" },
              train_sh: { oneOf: [{ type: "string" }, { type: "null" }], description: "train.sh 相对路径（缺席 null）" },
              iteration_config: { oneOf: [{ type: "string" }, { type: "null" }], description: "iteration-config 相对路径（缺席 null）" },
              reason: { oneOf: [{ type: "string" }, { type: "null" }], description: "缺席原因（variants_slots_absent/assemble_not_requested/assemble_incomplete；在位 null）" },
              verdict_basis: { oneOf: [{ type: "string" }, { type: "null" }], description: "判定依据（槽位计数）" },
            },
          },
          launch_next: { type: "string", description: "启动件缺席时的修复指引（training_prep 段且未产启动件时）" },
          doc_type_ignored: { type: "string", description: "显式装配（assemble=true）时忽略了所给的单据类型——如实标注，不静默（training_prep 段）" },
          output_dir: { type: "string", description: "训练输出目录终值（training_prep 段）" },
          output_dir_source: { type: "string", description: "输出目录来源（iteration-config 实值/内核布局预期）" },
          visible_devices: { oneOf: [{ type: "string" }, { type: "null" }], description: "卡位终值（training_prep 段——空＝null 即走 deploy 缺省）" },
          visible_devices_source: { type: "string", description: "卡位来源（explicit/snapshot/deploy_default）" },
          training_overrides_resolution: { type: "object", additionalProperties: true, description: "训练参数逐键终值与来源（training_prep 段九键——{键:{value,source}}，无终值 value=null）" },
          training_overrides_delivery: { type: "string", description: "训练参数下传通道（segment_argv/none）" },
          training_overrides_note: { type: "string", description: "训练参数下传说明" },
          training_overrides_ignored: { type: "boolean", description: "true＝training_overrides 在非消费段被忽略（不报错）" },
          oversample_applied: { type: "boolean", description: "倍率是否已应用到合并数据（training_prep 段恒在场——本次装配且倍率不全为 1 才是 true；没装配／装配未完成／倍率全 1 都是 false）" },
          oversample: { oneOf: [{ type: "object", additionalProperties: true }, { type: "null" }], description: "生效的按类型倍率（本次装配时在场——没传即全 1；没装配时省略）" },
          seed: { oneOf: [{ type: "number" }, { type: "null" }], description: "生效的随机种子（本次装配时在场；没装配时省略）" },
          oversample_note: { type: "string", description: "倍率账路径（本次装配时在场）" },
          oversample_skipped_reason: { type: "string", description: "传了倍率或随机种子而本次没生效的原因与怎么让它生效" },
          oversample_failed: { type: "string", description: "装配完成但倍率没应用成的原因（合并数据或合并账不在场、行级账与合并件对不上）" },
          classes: { type: "array", description: "各类构造事实（本次装配时在场）", items: { type: "object", additionalProperties: true, properties: { doc_type: { type: "string", description: "单据类型" }, source_rows: { type: "number", description: "该类训练数据行数" }, ratio: { type: "number", description: "该类倍率" }, final_rows: { type: "number", description: "行数×倍率" } } } },
          merged_rows: { type: "number", description: "合并后训练数据总行数（本次装配时在场）" },
          negative_ratio_target: { type: "string", description: "负样本目标带终值（experiment_setup 段——显式值或内核缺省带）" },
          negative_ratio_target_source: { type: "string", description: "负样本带来源（explicit/kernel_default）" },
          max_total_tokens: { oneOf: [{ type: "number" }, { type: "null" }], description: "预算终值（experiment_setup 段五键恒在场——未定 null）" },
          max_total_tokens_source: { type: "string", description: "预算来源（explicit/snapshot/unspecified）" },
          cutoff_len: { oneOf: [{ type: "number" }, { type: "null" }], description: "训练截断长度终值（experiment_setup 段——未定 null）" },
          cutoff_len_source: { type: "string", description: "截断长度来源" },
          max_model_len: { oneOf: [{ type: "number" }, { type: "null" }], description: "推理窗口终值（experiment_setup 段——未定 null）" },
          max_model_len_source: { type: "string", description: "推理窗口来源" },
          image_min_pixels: { oneOf: [{ type: "number" }, { type: "null" }], description: "像素下限终值（experiment_setup 段——未定 null）" },
          image_min_pixels_source: { type: "string", description: "像素下限来源" },
          image_max_pixels: { oneOf: [{ type: "number" }, { type: "null" }], description: "像素上限终值（experiment_setup 段——未定 null）" },
          image_max_pixels_source: { type: "string", description: "像素上限来源" },
          pixel_pair_exception: {
            type: "object",
            additionalProperties: true,
            description: "像素下限偏离基线且带理由的例外账（experiment_setup 段）",
            properties: {
              image_min_pixels: { type: "number" },
              baseline: { type: "number" },
              reason: { type: "string" },
            },
          },
          kernel_stderr: { type: "string", description: "内核原始 stderr 尾部（exit 2 无摘要时——按它定位，不要靠猜）" },
          kernel_stderr_tail: { type: "string", description: "内核 stderr 尾部 2000 字符（exit 2 带拒绝时）" },
          kernel_stdout_tail: { type: "string", description: "内核 stdout 尾部 1000 字符（非空时）" },
          stderr_tail: { type: "string", description: "stderr 尾部（exit 1/3 环境错误形态）" },
          stdout_head: { type: "string", description: "stdout 头部（成功但无 JSON 摘要时）" },
          user_message: { type: "string", description: "内核拒绝的 user_message 原样透传（不加工不拼接）" },
          user_message_source: { type: "string", description: "user_message 来源（fallback＝harness 兜底文案）" },
          label_qc_decisions: { type: "object", additionalProperties: true, description: "label_qc 段待裁决指路（pending>0 时——asked/note）" },
          cluster_route_answered: { type: "object", additionalProperties: true, description: "style_split 段聚类路线应答事实（choice/source/ledger/note 或 asked/note）" },
          base_model_source: { type: "string", description: "基模型对账来源（explicit/内核摘要）" },
          style_cluster_state: { type: "object", additionalProperties: true, description: "聚类证据三键（内核摘要携带时——为什么开/没开聚类）" },
          visual: { type: "object", additionalProperties: true, description: "看图通道两态回执（candidate_build 段——mode:plan_only 带清单路径；mode:readings 带判读件路径）" },
          field_config: { type: "object", additionalProperties: true, description: "field_config_invalid 的结构化错误体（原样透出）" },
          // ── 入口并一（P-修15）：后四段回执的新键（约定 2026-12-04 第二节第 4 条）──
          reason_codes: { type: "array", items: { type: "string" }, description: "本次段结果的内核原因码（后四段——从内核摘要 results[0].reason_codes 平铺到顶层；内核摘要文档本身没有顶层码；无结果条目时缺席）" },
          next_stage: { type: "string", description: "下一次该调的段名（后四段）：段通过＝段表里的下一段；已启动或判在跑、等叫醒＝本段名；前序检查失败＝内核点名的上游段；没有明确的下一次调用时缺席" },
          started: { type: "boolean", description: "true＝本次调用已把训练/评估起起来（第 14/15 段启动执行体成功出口）；缺席＝本次没有启动动作" },
          card_shown: { type: "boolean", description: "true＝本次调用出过确认卡（训练启动卡/评估放行卡）；false＝启动动作走了无人值守/审批面板；缺席＝没有启动动作" },
          card_answer: { type: "string", description: "用户在确认卡上选的选项原文（卡答过才有——点选 label，自由输入兜底）" },
          training_completion: { oneOf: [{ type: "object", additionalProperties: true }, { type: "null" }], description: "训练完成事实（第 14 段——内核 raw_response 原样：status/exit_code/steps_done/steps_expected/final_loss/checkpoint；判在跑时为 null）" },
          eval_state: { oneOf: [{ type: "string" }, { type: "null" }], description: "评估现状（第 15 段——blocked/waiting_for_release/running，与状态查询同口径）" },
          orchestration_block: { oneOf: [{ type: "object", additionalProperties: true }, { type: "null" }], description: "编排失败块原文（第 15 段——block/detail/attempts/retry_forbidden/next_action 五键在场）" },
          eval_round: { oneOf: [{ type: "string" }, { type: "null" }], description: "评估轮目录（第 15 段）" },
          metrics_summary: { oneOf: [{ type: "object", additionalProperties: true }, { type: "null" }], description: "完成轮指标摘要（第 15/17 段——metrics_summary.json 的指标）" },
          eval_outputs: { oneOf: [{ type: "object", additionalProperties: true }, { type: "null" }], description: "评估四件套与回灌件的轮内相对路径（第 15/17 段——件名为键）" },
          badcase_outputs: { oneOf: [{ type: "object", additionalProperties: true }, { type: "null" }], description: "分析报告与查看器路径（第 16/17 段——report_path/viewer_path）" },
          badcase_excerpt: { oneOf: [{ type: "string" }, { type: "null" }], description: "坏例报告前 40 行（第 17 段——机械截取）" },
          proposal_path: { type: "string", description: "建议文件路径（第 17 段——取自内核 raw_response.iteration_proposal，按约定改名后透出）" },
          steps_done: { oneOf: [{ type: "number" }, { type: "null" }], description: "已跑步数（第 14 段判在跑/未跑够时——内核训练状态文件；状态文件不在为 null）" },
          steps_expected: { oneOf: [{ type: "number" }, { type: "null" }], description: "预期步数（第 14 段——启动清单按 epochs×ceil(train_samples/global_batch) 派生）" },
          started_at: { oneOf: [{ type: "string" }, { type: "null" }], description: "训练起跑时间（第 14 段判在跑时；取不到为 null）" },
          launch_receipt: { type: "json", description: "第 14/15 段启动执行体的原回执（tmux/release/probe 等启动事实——与启动工具 start 回执同形；整体放键名下不平铺，避免与段回执自己的 exit_code/ok 撞语义）" },
        },
      },
      render: renderAsJsonText,
    },
    async execute(
      args: { stage: string; run_id: string; experiment?: string; workspace_path?: string; source_root?: string; contract_candidate?: string; base_model_path?: string; assemble?: boolean; base_model_family?: string; auto_style_cluster?: string; style_clusters_source?: string; split_id?: string; allow_small_cluster_test?: boolean; merge_small_clusters?: boolean; grouping_preset?: string; negative_ratio_target?: string; max_total_tokens?: number; cutoff_len?: number; max_model_len?: number; image_min_pixels?: number; image_max_pixels?: number; pixel_pair_reason?: string; doc_type?: string; unit_bindings?: Record<string, unknown>; field_config?: string; train_all?: boolean; assignment_source?: string; reuse_experiment_setup?: boolean; token_provider?: string; retry_coordinate_pending?: boolean; visible_devices?: string; training_overrides?: Record<string, unknown>; grouping_proposal?: Record<string, unknown>; grouping_provenance?: string; grouping_quote?: string; grouping_confirm?: boolean; grouping_reconfirm?: boolean; requested_group_count?: number; prompt_material_hint?: string; mode5_random?: number; mode5_advice_stats?: Record<string, unknown>; targeted_advice?: Record<string, unknown>; targeted_plan?: Record<string, unknown>; visual_readings?: Record<string, unknown>; visual_check?: Record<string, unknown>; visual_plan_only?: boolean; visual_wave_size?: number; oversample?: unknown; seed?: unknown; proposal?: string; eval_config?: string; env_profile?: string },
      exec: { agent?: unknown; callId?: string; signal?: unknown },
    ) {
      // fail-closed 参数面（先于审批——坏参数不消耗放行）：workspace_path 必填绝对路径；
      // register 段 source_root 必填；training_prep 段 base_model_path 必填（A-E14b 卡前快败）。
      const workspacePath = typeof args.workspace_path === "string" ? args.workspace_path.trim() : "";
      if (workspacePath === "") {
        return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: "workspace_path_missing", note: "workspace_path 必填（绝对路径，内核贯通 workspace 根）——落点＝<workspace_path>/runs/<run_id>，不做 env 隐式缺省" });
      }
      if (!isAbsolute(workspacePath)) {
        return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: "workspace_path_not_absolute", note: `workspace_path 须为绝对路径（得 ${workspacePath}）` });
      }
      // D133: 显式 workspace_path 合法性拦截——描述面早已声明标记集，拦截面缺位致错路径
      // 静默建旁支骨架树(my-zito 双旁支实锚)。标记覆盖三代布局：.atf/workspace.json
      // (产品入口)/datasets+splits(内核 init)/runs(v2 存量)/experiments(v3)。裸目录=拒。
      const wsLooksInitialized = existsSync(join(workspacePath, ".atf", "workspace.json"))
        || (existsSync(join(workspacePath, "datasets")) && existsSync(join(workspacePath, "splits")))
        || existsSync(join(workspacePath, "runs"))
        || existsSync(join(workspacePath, "experiments"))
        || existsSync(join(workspacePath, "workspace", "runs"));
      if (!wsLooksInitialized) {
        return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: "workspace_path_invalid",
          note: `workspace_path 不是已初始化的 ATF 工作区（得 ${workspacePath}——.atf/workspace.json、datasets+splits、runs、experiments、workspace/runs 标记全缺）。how_to_fix:走产品入口创建/登记工作区后重试，或核对路径拼写；本工具不在裸目录上静默建骨架` });
      }
      if (args.stage === "register" && (args.source_root === undefined || args.source_root.trim() === "")) {
        return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: "source_root_missing", note: "register 段必填 source_root（源文档根绝对路径）——其余段可省略该参数。另：run 不存在时 register 段会自动创建，不要先单独调用创建实验的工具（那会多撞一次审批）" });
      }
      // A-E14b：base_model_path——training_prep 段必填（卡前快败 base_model_path_missing，
      // 指路 ATF_MODEL_ROOT 清单；不触审批面板）；其它段忽略该参（不报错、不下传）。
      // harness 只查非空与绝对路径（家族名形态在此 fail-closed，不等内核 exit 2）——
      // 路径是否合法（目录在位/config.json 在场）＝内核闸单源，harness 不复制。
      // 装配判定只看参数（显式 assemble、有没有带单据类型），先在这里算出——基模型必填的
      // 豁免、doc_type 是否下传、回执与下方装配前检查同用这一份结论。
      const docTypeGiven =
        typeof args.doc_type === "string" && args.doc_type.trim() !== "";
      const assembleDecision =
        args.stage === "training_prep"
          ? assembleDecisionOf(args.assemble, docTypeGiven)
          // 非 training_prep 段恒不装配（来源值不进回执——下方 training_prep 分支才带两键）
          : { assemble: false, source: "doc_type_given" as const };
      // 本次装配时豁免必填（显式 assemble=true，或不带 doc_type 的自动装配）：装配的 base-model
      // 由内核盘上只读再水合单源（experiment-config/iteration-config/launch argv 三源），
      // 恢复不了内核 blocked 指路；harness 不复制再水合（禁第二套水合面）。
      const needsBaseModel = args.stage === "training_prep" && !assembleDecision.assemble;
      const baseModelPath = typeof args.base_model_path === "string" ? args.base_model_path.trim() : "";
      // 本次是否显式下传基模型（给了路径就下传，不论装配与否）——argv 与回执的对账来源同用这一判据；
      // 不能借用必填标志：装配豁免必填，但给了路径仍是显式下传
      const baseModelPassedDown = args.stage === "training_prep" && baseModelPath !== "";
      if (needsBaseModel && baseModelPath === "") {
        return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: "base_model_path_missing", note: baseModelPathGuidance() });
      }
      if (baseModelPath !== "" && !isAbsolute(baseModelPath)) {
        return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: "base_model_path_not_absolute", note: `base_model_path 须为本地模型目录绝对路径（得 ${baseModelPath}）——模型家族名（如 qwen3_vl）不可当路径用；目录内须有 config.json（合法性由内核闸复核）` });
      }
      // 装配参数（倍率／随机种子）形态校验——training_prep 段给就查，坏值在跑内核之前拒；其它段忽略
      const assembleParams = args.stage === "training_prep" ? parseAssembleParams(args) : { ok: true as const, ratios: null, seed: 0 };
      if (!assembleParams.ok) {
        return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: assembleParams.error, note: assembleParams.note, ...assembleParams.detail });
      }
      // D89：分组方案取值（审批前定——卡面要呈现分组方案行；「按未给处理」＝trim 后空串
      // 一律视同未指定，内核缺省 B 生效。harness 不复制枚举外的校验，choices 越界由框架
      // enum 校验与内核 argparse 双闸）。
      const groupingPreset = typeof args.grouping_preset === "string" ? args.grouping_preset.trim() : "";
      // G2：形状校验（取值集合归内核，harness 不再持有 A/B 词表）——形状不合即拒，不猜不改
      if (groupingPreset !== "" && !GROUPING_PRESET_SHAPE.test(groupingPreset)) {
        return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: "grouping_preset_invalid", note: `grouping_preset 形状不合法（得「${groupingPreset.slice(0, 32)}」）：应为 1-32 位字母数字／下划线／连字符；具体取值集合以训练内核声明为准` });
      }
      // D99：负样本目标带取值（同 D89 口径——trim 后空串视同未指定；形态合法性由内核
      // 实验门脚本解析（float 化失败即业务拒绝），harness 不复制格式校验不夹取）。
      const negativeRatioTarget = typeof args.negative_ratio_target === "string" ? args.negative_ratio_target.trim() : "";
      // H7h/T3：卡位终值（仅 training_prep；内核 b16 K-E9c 专用旗标）。不走 --training-overrides
      // ——内核九键白名单明确排除 visible_devices；来源链＝显式 > 确认快照 > 不下传，
      // 解析在 runDir 就绪后的 training_prep 分支执行（下方 resolvedDevices）。
      let visibleDevices = "";
      let visibleDevicesSource: VisibleDevicesSource = "deploy_default";
      // E3：落点单源提前到审批前（预算三参快照兜底要读 run 目录）；canonical 在场优先
      // （内核 RunLayout v1 同口径——canonical <wp>/workspace/runs/<id>，legacy 公式兜底；
      // 软链拒）。argv 的 --workspace 仍传用户原值（workspace 根贯通内核——内核自解析
      // 落点，harness 不代传展开后的路径）。
      const resolvedRun = resolvePipelineRunDir(workspacePath, args.run_id,
        typeof args.experiment === "string" ? args.experiment : undefined);
      if ("error" in resolvedRun) {
        return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: resolvedRun.error, note: resolvedRun.note });
      }
      const runDir = resolvedRun.runDir;
      // 本次要装配：装配之前先过装配前检查（槽位、已登记与已备一致、数据非空、倍率键集）——
      // 拦住就不跑内核，不留下半截产物。不装配时方案只留「有没有给倍率」，回执说明用。
      let assemblePlan: AssemblePlan = { ratios: assembleParams.ratios, effectiveRatios: {}, slotRows: [] };
      if (assembleDecision.assemble) {
        const precheck = assemblePrecheckOf(runDir, assembleParams.ratios);
        if (!precheck.ok) {
          return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, run_dir: runDir, error: precheck.error, note: precheck.note, ...precheck.detail });
        }
        assemblePlan = precheck.plan;
      }
      // E3：预算三参（仅 experiment_setup 段）——终值解析（显式 > 确认快照兜底 >
      // unspecified 不下传）＋像素对成对校验（min<max，判据单源 pixelPairViolationOf）；
      // 坏值一律卡前快败不进审批（不消耗放行）；其它段零进入（不加键不下传）。
      let tokenParams:
        | { values: ExperimentTokenParams; sources: Record<string, ExperimentTokenParamSource> }
        | undefined;
      /** T4 例外账（下限偏离基线且理由在场时才填——回执与卡面双呈现）。 */
      let pixelPairException: { image_min_pixels: number; baseline: number; reason: string } | undefined;
      if (args.stage === "experiment_setup") {
        const resolvedParams = resolveExperimentTokenParams(args, runDir);
        if (!resolvedParams.ok) {
          return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: resolvedParams.error, note: resolvedParams.note });
        }
        // E3：像素对成对校验（内核 b8 main() 参数形状层同款口径——单端即拒，业务
        // 文案对齐；先于审批不消耗放行）＋两端在场时的 min<max 关系校验（判据单源
        // pixelPairViolationOf——与本次训练方案卡同一文案面）。
        const minPx = resolvedParams.values.image_min_pixels;
        const maxPx = resolvedParams.values.image_max_pixels;
        if ((minPx !== undefined) !== (maxPx !== undefined)) {
          return asToolValue({
            ok: false,
            stage: args.stage,
            run_id: args.run_id,
            error: "pixel_pair_half_given",
            note: "像素对必须成对提供：只给一端会得到半新半旧的像素对（坐标换算与 token 预算会用两套口径）——请把 image_min_pixels 与 image_max_pixels 一起提供，或都不提供（走确认快照或内核缺省）",
          });
        }
        const pixelViolation =
          minPx !== undefined && maxPx !== undefined
            ? pixelPairViolationOf([
                { key: "image_min_pixels", value: String(minPx) },
                { key: "image_max_pixels", value: String(maxPx) },
              ])
            : null;
        if (pixelViolation !== null) {
          return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: "pixel_pair_violation", note: pixelViolation });
        }
        // T4：像素对不变量下沉到段参数通道（此前只有确认卡 overrides 分支有）——
        // ①上限必须落在两档闭集（单源 TRAINING_PIN_CONSTANTS，与方案卡 clamp 域同源）；
        // ②下限锚定惯例基线（原则一：训练/评估必须同一对值，评估只引用训练确认值）。
        // 越界即拒，**不静默纠正**（clamp 是卡面交互的事，段通道一旦静默改写就等于
        // 用户确认值与实际生效值两份账）。
        if (maxPx !== undefined && !TRAINING_PIN_CONSTANTS.image_max_pixels.includes(maxPx)) {
          return asToolValue({
            ok: false,
            stage: args.stage,
            run_id: args.run_id,
            error: "pixel_pair_max_not_in_closed_set",
            note: `image_max_pixels=${String(maxPx)} 不在两档闭集（${TRAINING_PIN_CONSTANTS.image_max_pixels.map((value) => value.toLocaleString("en-US")).join(" / ")}）——请改选其中一档后重推（不静默纠正）`,
          });
        }
        // owner 裁定（2026-10-26）：护栏防的是「两本账不一致」，不是「用户明确选择的不同下限」——
        // 下限偏离基线时**带理由即放行**（理由进回执与卡面账），缺理由才拒；不静默改写。
        const pixelPairReason = typeof args.pixel_pair_reason === "string" ? args.pixel_pair_reason.trim() : "";
        if (minPx !== undefined && minPx !== TRAINING_PIN_CONSTANTS.image_min_pixels) {
          if (pixelPairReason === "") {
            return asToolValue({
              ok: false,
              stage: args.stage,
              run_id: args.run_id,
              error: "pixel_pair_min_not_pinned_without_reason",
              note: `image_min_pixels=${String(minPx)} 与惯例基线 ${TRAINING_PIN_CONSTANTS.image_min_pixels.toLocaleString("en-US")} 不一致——训练与评估必须用同一对像素值，改下限要有可解释的理由：请在 pixel_pair_reason 写明原因后重推（缺理由即拒；本通道不改写、不静默回退）`,
            });
          }
          pixelPairException = { image_min_pixels: minPx, baseline: TRAINING_PIN_CONSTANTS.image_min_pixels, reason: pixelPairReason };
        }
        tokenParams = { values: resolvedParams.values, sources: resolvedParams.sources };
      }
      // E4-乙（改动 1）：training_overrides——仅 training_prep 段解析（九键白名单＋来源四值；
      // 坏值/禁键/派生除不尽一律卡前快败不进审批——不消耗放行）；其它段收到该参忽略并记
      // note（返回体 training_overrides_ignored——非消费段传参不报错）。
      let trainingOverrides:
        | { values: Record<string, string>; sources: Record<string, TrainingOverrideSource>; passDown: Record<string, string | number> }
        | undefined;
      const overridesIgnored = args.training_overrides !== undefined && args.stage !== "training_prep";
      // A 面：构造参数通道（分组确认／mode5 增广／targeted 建议）。
      // 三条都是「必须用户确认」的参数，此前 harness 侧完全没有通道——模型即使分析出
      // 结论也表达不出来（真机表现：分组未确认 → mode1 不生成 → 行数少）。内联对象
      // 由本层落 <run>/prep 再传路径，模型不需要自己写文件。
      let constructionParams:
        | {
            groupingConfirm: boolean;
            mode5Random: number | undefined;
            // D177:targeted 倍率/序列长度上限(构造参数卡三问)与智能默认呈现值
            targetedMultiplier?: number;
            cutoffLen?: number;
            targetedSuggested?: number;
            targetedAdvice:
              | { carry: string[]; min: number | null; max: number | null; reason: string; evidence: string[]; evidenceStatus: string }
              | undefined;
            targetedPlan:
              | { targetRows: number; perPage: number; coverageFloor: number; coveredFields: number; reason: string }
              | undefined;
            mode5Suggested: number | undefined;
          }
        | undefined;
      const constructionAdvicePaths: { mode5AdviceStats?: string; targetedAdvice?: string; targetedPlan?: string; riskSignals?: string } = {};
      // D90：构造参数的真实来源（用户/agent）与一句话说明——上审批卡、进返回体。
      // 完全权限档下审批免了，这两项就是「谁定了分组与增强」的唯一凭据。
      let constructionDecisionNote: string | undefined;
      let constructionDecidedBy: "user" | "agent" | undefined;
      // A2（2026-11-22）：用户构造卡作答原文透传——B3c 放进 decideConstructionParams
      // 返回的 card_answers 此前在此被丢弃（只落账本），agent 在工具返回面看不到。
      let constructionCardAnswers: ReadonlyArray<{ readonly field: string; readonly said: string }> | undefined;
      if (args.stage === "experiment_setup") {
        const groupingConfirm = args.grouping_confirm === true;
        const mode5Random = typeof args.mode5_random === "number" ? Number(args.mode5_random) : undefined;
        // run 尚未创建（register 段前）且本次要落 advice 文件时不落任何目录：在占位路径下
        // 建目录会让内核 create_run 判「落点已被占用且缺合法 run.json」而永久拒绝该 run_id。
        // 不带 advice 参数的 experiment_setup 段（常规路径）不受影响——本工具只读不建。
        const wantsAdviceWrite =
          args.mode5_advice_stats !== undefined
          || args.targeted_advice !== undefined
          || args.targeted_plan !== undefined;
        if (wantsAdviceWrite && !existsSync(runDir)) {
          return asToolValue({
            ok: false, stage: args.stage, run_id: args.run_id, run_dir: runDir,
            error: "run_not_created",
            note: "run 尚未创建（register 段经内核 create_run 落位）——先跑 register 段再带 advice 参数重推；"
              + "本工具不在未创建的 run 路径下建目录（否则内核将无法落位该 run_id）",
          });
        }
        // D294 C1:advice 三参同款形态闸(引用/局部形态取键全 undefined→静默写空壳,
        // 卡面全空值——写盘前当场快败)
        for (const [p, v, ck] of [
          ["mode5_advice_stats", args.mode5_advice_stats, ["images"]],
          ["targeted_advice", args.targeted_advice, ["suggested_carry_fields"]],
          ["targeted_plan", args.targeted_plan, ["target_rows"]],
        ] as const) {
          if (v === undefined) continue;
          const shapeErr = objectParamShapeErrorOf(p, v, ck);
          if (shapeErr !== null) {
            return asToolValue({
              ok: false, stage: args.stage, run_id: args.run_id,
              error: shapeErr.error, param: p, note: shapeErr.note,
            });
          }
        }
        const writeAdviceFile = (name: string, payload: unknown): string => {
          // RunLayout/v3：prep → data（存量 v2 run 的 prep/ 经 resolveRunSubdir 只读兼容）；
          // 产物路径以显式路径回传内核（--mode5-advice-stats/--targeted-advice），落点不猜
          const prepDir = resolveRunSubdir(runDir, "prep");
          mkdirSync(prepDir, { recursive: true });
          const target = join(prepDir, name);
          writeFileSync(target, JSON.stringify(payload, null, 1) + "\n", "utf-8");
          return target;
        };
        if (args.mode5_advice_stats !== undefined) {
          constructionAdvicePaths.mode5AdviceStats = writeAdviceFile("mode5-advice-stats.json", args.mode5_advice_stats);
        }
        let targetedAdvice:
          | { carry: string[]; min: number | null; max: number | null; reason: string; evidence: string[]; evidenceStatus: string }
          | undefined;
        if (args.targeted_advice !== undefined) {
          const raw = args.targeted_advice as Record<string, unknown>;
          constructionAdvicePaths.targetedAdvice = writeAdviceFile("targeted-advice.json", raw);
          const asStrings = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)) : []);
          targetedAdvice = {
            carry: asStrings(raw["suggested_carry_fields"]),
            min: typeof raw["suggested_min_fields"] === "number" ? Number(raw["suggested_min_fields"]) : null,
            max: typeof raw["suggested_max_fields"] === "number" ? Number(raw["suggested_max_fields"]) : null,
            reason: String(raw["reason"] ?? ""),
            evidence: asStrings(raw["evidence"]),
            // 卡面先按未校验呈现；真实校验态以内核返回的 construction 为准（下一步会带回来）
            evidenceStatus: "pending_kernel_verify",
          };
        }
        // D145：规模计划（TargetedPlan/v1）——目标条数/每页条数/每组最少次数由模型判断；
        // 本工具只落盘并透传，合法性与出处由内核实验门校验（不在这里替模型定数）。
        let targetedPlan:
          | { targetRows: number; perPage: number; coverageFloor: number; coveredFields: number; reason: string }
          | undefined;
        if (args.targeted_plan !== undefined) {
          const rawPlan = args.targeted_plan as Record<string, unknown>;
          constructionAdvicePaths.targetedPlan = writeAdviceFile("targeted-plan.json", rawPlan);
          const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Number(v) : 0);
          const covered = Array.isArray(rawPlan["covered_fields"]) ? rawPlan["covered_fields"].length : 0;
          targetedPlan = {
            targetRows: num(rawPlan["target_rows"]),
            perPage: num(rawPlan["per_page"]),
            coverageFloor: num(rawPlan["coverage_floor"]),
            coveredFields: covered,
            reason: String(rawPlan["reason"] ?? ""),
          };
        }
        // P1-5 补:盘面统计件(内核生产者落 data/risk-signals/<doc>/mode5-advice-stats.json)
        let mode5StatsOnDisk: { suggested_mode5_random?: unknown; suggested_basis?: { derived_multiplier?: unknown } } | null = null;
        const mode5StatsPathOf = (rd: string, a: Record<string, unknown>): string => {
          const doc = typeof a["doc_type"] === "string" && String(a["doc_type"]).trim() !== "" ? String(a["doc_type"]).trim() : undefined;
          return join(resolveRunSubdir(rd, doc !== undefined ? `data/risk-signals/${doc}` : "data/risk-signals"), "mode5-advice-stats.json");
        };
        // 统计件里的建议倍数：只用于卡面据实呈现（审批前内核还没算），
        // 不做任何决定——真值由内核按来源分档给出并随回执返回。
        const mode5SuggestedRaw = (args.mode5_advice_stats as Record<string, unknown> | undefined)
          ?.["suggested_mode5_random"];
        let mode5Suggested =
          typeof mode5SuggestedRaw === "number" && Number.isFinite(mode5SuggestedRaw)
            ? Number(mode5SuggestedRaw)
            : undefined;
        // P1-5 补(1106 晚 owner 质询「倍数卡还是没变」):agent 未传统计件时,从
        // run 内核生产者落的 mode5-advice-stats.json 取建议值——此前该值只从
        // agent 传参解析,真机 agent 没传→卡面恒「未经智能分析默认 2 条」,
        // 分析做了也白做。盘面件在场即带建议上卡(时序:首跑分析未完成不弹卡,
        // 看图重跑时统计件已产→卡面呈现分析建议)。
        if (mode5Suggested === undefined) {
          try {
            mode5StatsOnDisk = JSON.parse(readFileSync(mode5StatsPathOf(runDir, args), "utf8")) as {
              suggested_mode5_random?: unknown; suggested_basis?: { derived_multiplier?: unknown };
            };
            if (typeof mode5StatsOnDisk.suggested_mode5_random === "number" && Number.isFinite(mode5StatsOnDisk.suggested_mode5_random)) {
              mode5Suggested = Number(mode5StatsOnDisk.suggested_mode5_random);
            }
          } catch { mode5StatsOnDisk = null; /* 盘面件缺席=首跑形态,如实呈现 */ }
        }
        constructionParams = { groupingConfirm, mode5Random, targetedAdvice, targetedPlan, mode5Suggested };
        // D90：审批免的档位（完全权限／全自动）下，「构造参数」不能再靠审批卡承载——
        // 审批一免，卡上那几行「未确认」就没人看见（10-29 真机：八段跑完零问题卡，
        // 分组与增强全程未确认，样本一条没多生成）。故此处当场补一个决策闸：
        //   完全权限档 → 原生问题卡问人（分组要不要、增强几倍）；
        //   全自动档   → 不问人，由 agent 自决并落账 decided_by: agent；
        //   guarded 档 → 零变化（审批卡照弹、用户看得见）。
        // 段序修正:构造参数卡须在智能分析完整后呈现——判读缺席/风险件 pending 时
        // 跳过卡(内核 experiment_setup 门槛已 blocked 指引看图闭环;分析完整后
        // 的下一次调用卡才弹,mode5/targeted 建议值才有依据)。
        const _rsDoc = typeof args.doc_type === "string" && args.doc_type.trim() !== "" ? args.doc_type.trim() : "do";
        let _analysisComplete = args.visual_readings !== undefined;
        if (!_analysisComplete) {
          for (const _rsBase of [join(runDir, "data", "risk-signals", _rsDoc), join(runDir, "prep", "risk-signals", _rsDoc)]) {
            const _rsF = join(_rsBase, "field_risk_signals.json");
            if (existsSync(_rsF)) {
              try {
                const _vc = (JSON.parse(readFileSync(_rsF, "utf8")) as { visual_channel?: { mode?: string; image_semantics?: string } }).visual_channel ?? {};
                _analysisComplete = _vc.mode === "enabled" && _vc.image_semantics !== "pending_agent_readings";
              } catch { _analysisComplete = false; }
              break;
            }
          }
        }
        // P1-5 补:targeted 建议值(agent 传参优先→盘面统计件同源值兜底)
        const targetedFromArg = typeof (args.targeted_plan as Record<string, unknown> | undefined)?.["multiplier"] === "number"
          ? Number((args.targeted_plan as Record<string, unknown>)["multiplier"])
          : undefined;
        const targetedDerivedOnDisk = mode5StatsOnDisk !== null ? mode5StatsOnDisk.suggested_basis?.derived_multiplier : undefined;
        const targetedSuggestedResolved = targetedFromArg
          ?? (typeof targetedDerivedOnDisk === "number" && Number.isFinite(targetedDerivedOnDisk) ? targetedDerivedOnDisk : undefined);
        if (approvalBypassed(permissionTierOf(ctx, exec)) && _analysisComplete) {
          const decided = await decideConstructionParams({
            ctx,
            exec,
            runId: args.run_id,
            runDir,
            state: {
              // agent 传了分组候选＝分组由卡上选定那套决定（已在分组卡里问过），
              // 决策闸不再重复问「要不要分组」，只补真缺的增强倍数。
              groupingConfirm: args.grouping_proposal !== undefined ? true : constructionParams.groupingConfirm,
              mode5Random: constructionParams.mode5Random,
              // D210 终版:mode5 建议值随 state 进卡(此前解析后被丢弃,卡面恒写死
              // 『默认 2 条』)——两个倍数的建议值各自独立来自智能分析
              mode5Suggested: constructionParams.mode5Suggested,
              // D177+P1-5 补:targeted 智能默认=agent 传参优先,缺席从盘面统计件
              // suggested_basis.derived_multiplier 同源取(targeted/mode5 共享难度推导)。
              targetedSuggestedResolved,
              cutoffLen: typeof args.cutoff_len === "number" ? args.cutoff_len : undefined,
            },
          });
          constructionParams = {
            ...constructionParams,
            // 传了候选时分组口径归候选通道，本闸不改写 grouping_confirm 参数
            groupingConfirm:
              args.grouping_proposal !== undefined ? constructionParams.groupingConfirm : decided.groupingConfirm,
            mode5Random: decided.mode5Random,
            targetedMultiplier: decided.targetedMultiplier,
            cutoffLen: decided.cutoffLen,
            targetedSuggested: decided.targetedSuggested,
          };
          constructionDecisionNote = decided.note;
          constructionDecidedBy = decided.decided_by;
          constructionCardAnswers = decided.card_answers;
        }
        // 风险信号在场才带：targeted evidence 的出处校验要用它（缺则内核标未校验）
        const riskDocType = typeof args.doc_type === "string" && args.doc_type.trim() !== "" ? args.doc_type.trim() : "do";
        const riskPath = resolveRunFile(runDir, `prep/risk-signals/${riskDocType}/field_risk_signals.json`);
        if (existsSync(riskPath)) constructionAdvicePaths.riskSignals = riskPath;
      }
      // 采纳卡退场(owner 2026-11-07 裁定):targeted 建议在场即由内核默认写入构造规则
      // (来源标 advice_default),唯一确认面=构造确认卡随其他构造项一次确认——不再有独立
      // yes/no 采纳链(harness 不拼 --targeted-accept,内核参数已退役)。
      // D282:判读件路径暂存——argv 声明在本函数后段(training_prep 分支先行写盘),
      // 此处只暂存路径,声明后统一 push(patch 插码必核声明位置:argv TDZ 教训第三起)
      let trainingPrepReadingsPath: string | undefined;
      if (args.stage === "training_prep") {
        // D262:training_prep 段同样过视觉闸(_run_risk_signals_with_gate,
        // walkthrough:4733)——判读件缺失会重跑 field_risk_signals 覆盖
        // style_split 已写完成态的 rs_file,段 blocked 回落 pending。与
        // style_split/experiment_setup 同款写盘转发。
        if (args.visual_readings !== undefined) {
          const readingsPath = join(runDir, "runtime", "webui", "visual-readings.json");
          mkdirSync(dirname(readingsPath), { recursive: true });
          writeFileSync(readingsPath, JSON.stringify(args.visual_readings, null, 1) + "\n", "utf8");
          trainingPrepReadingsPath = readingsPath;
        }
        // T3：卡位来源链（快照兜底接线——方案卡选的卡位由此真正进启动件）
        const resolvedDevices = resolveVisibleDevices(args, runDir);
        if (!resolvedDevices.ok) {
          return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: resolvedDevices.error, note: resolvedDevices.note });
        }
        visibleDevices = resolvedDevices.value;
        visibleDevicesSource = resolvedDevices.source;
        const resolvedOverrides = resolveTrainingOverrides(args, runDir);
        if (!resolvedOverrides.ok) {
          return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: resolvedOverrides.error, note: resolvedOverrides.note });
        }
        trainingOverrides = { values: resolvedOverrides.values, sources: resolvedOverrides.sources, passDown: resolvedOverrides.passDown };
      }
      // ── C2 分组四态（仅 experiment_setup 段）：字段自带 group＞候选建议＞都没有＝平铺 ──
      // 完全权限档不出卡、直接按推荐候选选定（owner 裁定 §8-1-A）；其余档出原生选项卡。
      // 字段清单确认已前移到 register 段之后（owner 2026-10-28 顺序纠正：
      // 字段是登记时从标注梳理出来的，确认必须紧跟着做，不能拖到实验配置段）。
      // 这里只读账本，供回执与后续判据使用。
      // D191:字段确认 per-doc 判定(多类 run 逐类各自确认;doc_type 缺席回落 run 级)
      // D224(真机 11-06 实锚):裸调(无 doc_type)回落 run 级账本恒缺席→误报
      // field_choice_unconfirmed+假指路「重跑 register/聊天确认」——用户 15:43 已在
      // 卡上确认 per-doc 账本,16:06 裸调仍被拦,被迫聊天二次确认。
      // 闸语义(三态):带 doc_type→查该类账本;裸调→盘 per-doc 账本,有任何一份
      // (=register 过且确认过)即放行交内核逐类拦截(带真因);fresh run(无任何
      // 账本)保持 fail-closed 拦截(E3 语义:未确认不得进实验门,被拦零目录创建)。
      const fieldChoiceDoc = typeof args.doc_type === "string" ? args.doc_type.trim() : undefined;
      const fieldChoiceConfirmed = args.stage === "experiment_setup"
        && (fieldChoiceDoc !== undefined
          ? readFieldChoice(runDir, fieldChoiceDoc) !== null
          : fieldChoiceAnyLedgerOf(runDir));
      let fieldChoiceLine = "";
      if (args.stage === "experiment_setup") {
        const prior = readFieldChoice(runDir, fieldChoiceDoc);
        if (prior !== null) {
          fieldChoiceLine = `字段清单：${String(prior.total_fields)} 个（你在登记后确认过${
            prior.all_fields ? "，全部训练" : `，训练 ${prior.confirmed_fields.join("、")}`
          }）`;
        }
      }
      let groupingFace: GroupingFace | undefined;
      if (args.stage === "experiment_setup") {
        // ci-bl-1103 字段确认放行门(owner 时序裁定:字段确认→分组,不得倒置):
        // 字段清单未经用户确认(无 field-choice 落账)时实验配置不放行——agent
        // 自拟 field_config 不构成用户决定(D-f 判据),先回字段确认环节。
        if (!fieldChoiceConfirmed) {
          return asToolValue({
            ok: false,
            stage: args.stage,
            run_id: args.run_id,
            error: "field_choice_unconfirmed",
            note: `字段清单未经用户确认(doc_type=${String(fieldChoiceDoc)})——两条改法:①重跑 register 段(带同 doc_type=${String(fieldChoiceDoc)})触发字段清单确认卡;②用户在对话里明确字段范围后由你代传。多类 run 必须逐类带 doc_type 调用本段(裸调由内核拦截);agent 自拟的字段配置不构成用户决定`,
          });
        }
        const fieldConfigPath = typeof args.field_config === "string" ? args.field_config.trim() : "";
        const resolvedGrouping = await resolveGroupingFace({
          ctx,
          exec,
          runId: args.run_id,
          // D175:per-doc 接线——experiment_setup 逐类调用时卡带类名(header 分组·<doc>)
          // 与 per-doc 账本;内核已强制该段带 doc_type(多类裸调拦截),这里透传即可。
          docType: typeof args.doc_type === "string" ? args.doc_type.trim() : undefined,
          fieldConfigPath,
          proposalRaw: args.grouping_proposal,
          runDir,
          fieldChoiceConfirmed,
          // B3c：组数由 agent 理解用户原话后显式传入（工具不猜自由文本）。
          requestedGroupCount: typeof args.requested_group_count === "number"
            && Number.isInteger(args.requested_group_count) && args.requested_group_count >= 1
            ? args.requested_group_count
            : undefined,
          // G6 集成侧补漏：groupingQuote 声明与读侧（marker raw_text）都在，
          // 但调用点此前未透传 → marker 的 raw_text 恒空串（G6 执行者发现）。
          groupingQuote: typeof args.grouping_quote === "string" ? args.grouping_quote : undefined,
          groupingReconfirm: args.grouping_reconfirm === true,
        });
        if ("ok" in resolvedGrouping) {
          // 重选硬边界拒绝（训练已起过）与提案格式不合格分流：前者指路原文直接上回执
          const reconfirmLocked = resolvedGrouping.error === "grouping_reconfirm_locked";
          return asToolValue({
            ok: false,
            stage: args.stage,
            run_id: args.run_id,
            error: reconfirmLocked ? "grouping_reconfirm_locked" : "grouping_proposal_invalid",
            errors: resolvedGrouping.errors,
            note: reconfirmLocked
              ? (resolvedGrouping.errors[0] ?? "")
              : "分组建议格式不合格——errors 是逐条原因（原样，不压缩成一句话）；按它改好再重推，或去掉该参数让字段配置自带的 group 生效",
          });
        }
        groupingFace = resolvedGrouping;
        // D173 必分组(owner 两周前裁定,1106 晚补批三):字段默认必须分组——
        // 无候选、字段配置也无分组时不得静默平铺过闸(平铺=1 组=D173 剔除形态);
        // 拦下指路 agent 按区间(2-3 组优先,上限 5)拟候选,用户在分组卡上选定。
        // 用户显式要平铺(1 组)是其明确决定,可在候选里自定义为用户输入。
        if (resolvedGrouping.source === "none") {
          return asToolValue({
            ok: false,
            stage: args.stage,
            run_id: args.run_id,
            error: "grouping_candidates_missing",
            note: "字段默认必须分组(2-3 组优先,上限 5)——本次既没有分组候选,字段配置也没有分组声明。两条改法:①按字段语义拟区间内分组候选(每字段恰属一组,组数 2-5)传 grouping_proposal,用户在分组卡上选定;②用户明确说了分组意愿(含要 1 组平铺)时,如实转成候选走卡,由用户在卡上确认",
          });
        }
      }
      // 分组节（读内核 experiment-config 的新 keys；列表形态只读 group_plan——groups 是 dict）：
      // 仅当 run 里已有一次实验配置时上卡（重跑/复用场景，用户确认要不要沿用）；
      // 首次跑没有产物就不占卡面视线。
      const priorGrouping = args.stage === "experiment_setup" ? readExperimentGrouping(runDir) : null;
      const priorGroupingSection = priorGrouping === null
        ? undefined
        : `（以下是 run 里已有的一次实验配置，本次会按当前输入重算）\n${renderGroupingSection(priorGrouping, fieldNameMapOf(runDir))}`;
      // ADR-0022：段审批卡（chain_advance 档位审批）退役——直通留痕；
      // 业务终值确认已由提问卡体系（分组卡/字段清单卡/构造确认卡）承担。
      await appendExemptionRecord(`atf_pipeline_stage:${args.stage}`, "chain");
      console.warn(`[approval] atf_pipeline_stage（${String(args.stage)}）直通放行（chain 留痕，ADR-0022）`);
      // 落点单源（A2.2b）：与内核同一决定者 <workspace_path>/runs/<run_id>；resolveRunDir 本工具内退役
      // （E3：runDir 已提前到审批前计算——预算三参快照兜底同源落点，此处不复算）。
      // argv 只传内核声明参数（register 时含 --source-root；training_prep 时含 --base-model
      // ——A-E14b，其它段不追加；family_split 时含 --auto-style-cluster——E10b，缺省 auto
      // 也显式上线解析值；E10d：allow_small_cluster_test 仅 family_split 且 true 才追加
      // 开关，缺省不出现在 argv，其它段不追加不报错）；禁拼第二套路径。
      const argv: string[] = ["--workspace", workspacePath, "--run-id", args.run_id, "--stage", args.stage];
      // D282:training_prep 判读件写盘在前段完成,路径在此统一入 argv(声明后追加)
      if (trainingPrepReadingsPath) {
        argv.push("--visual-readings", trainingPrepReadingsPath);
      }
      // 实验名显式才透传（#26）：缺省不传——内核按「复用 run 既有归属→adhoc」解析,
      // 不替调用方补默认(实验名是业务决策)。
      if (typeof args.experiment === "string" && args.experiment.trim() !== "") {
        argv.push("--experiment", args.experiment.trim());
      }
      // 看图通道（仅候选构造段）：模型直接读图 → 交判读结果；或先只要页清单。
      // 旗标名与中间文件路径不下发给模型——工具参数即接口，模型只负责「看」和「报」。
      
/** D163/W2：字段卡来源——方案稿/登记账本带字段配置＝config 源，否则 labels（标注统计）。 */
const fieldCardSourceOf = (runDir: string): "labels" | "config" => {
  try {
    const parsed = JSON.parse(readFileSync(join(runDir, "config", "inputs.json"), "utf8")) as {
      field_config?: { ref?: unknown };
    };
    const ref = parsed.field_config?.ref;
    return typeof ref === "string" && ref.trim() !== "" && existsSync(ref) ? "config" : "labels";
  } catch {
    return "labels";
  }
};

/** D163/P1-3：字段卡同 run 失败去重——账本缺席但本次会话已弹过且被跳过时不再重弹。 */
const fieldCardAskedRuns = new Set<string>();



/** D163/W3：prompt 确认卡——材料抽取说明 vs 产品内置模板（atf-template-v1）。
 *
 *  owner 13:2x 裁定：训练 prompt 没从材料解析出来也要问；内置默认先摆出来。
 *  卡通道缺席/被跳过 → 不替选，回执交 agent 追问（与字段卡同模式）。
 */
const askPromptChoice = async (
  input: { runId: string; runDir?: string },
  exec: { agent: unknown; signal: unknown },
  svc: FormAskService,
  materialHint: string | null,
): Promise<Record<string, unknown>> => {
  const hasMaterial = materialHint !== null;
  const builtinDesc =
    "产品内置抽取模板（atf-template-v1）：抽取任务描述 + 字段视图（字段名/定义/输出模式 flat|grouped）"
    + " + 坐标声明行；支持整图平铺与分组两种输出形态，坐标空间自动匹配";
  const detail = hasMaterial
    ? `材料里带抽取说明（${materialHint}）。训练 prompt 用你给的这份，还是产品内置模板？`
    : "材料里没有抽取说明。训练 prompt 用产品内置模板吗？\n\n内置模板结构：\n· 抽取任务描述（文档类型/输出模式）\n"
      + "· 字段视图（逐字段：字段名、定义、输出模式 flat 或 grouped）\n· 坐标声明行（bbox 坐标空间，自动匹配模型）";
  const answers = await svc.ask({
    questions: [{
      id: `prompt-choice-${input.runId}`,
      question: `训练 prompt 用哪套？— ${input.runId}`,
      header: "训练prompt",
      detail,
      options: promptChoiceOptionsOf(materialHint).slice() as Array<{ label: string; description: string }>,
      multiSelect: false,
    }],
    agent: exec.agent,
    signal: exec.signal,
  });
  const picked = answers.answers.flatMap((answer) => [...answer.selected])[0] ?? "";
  const typed = answers.answers
    .map((answer) => answer.custom ?? "")
    .filter((value) => value.trim() !== "")
    .join("；")
    .trim();
  const resolvedVia = hasMaterial
    ? (picked.startsWith("用材料") ? "material" : "builtin_default")
    : (picked.startsWith("用产品内置") ? "builtin_default" : "user_stated");
  return {
    picked: picked || "(no pick)",
    typed,
    resolved_via: resolvedVia,
    // D214(e2e 轮实锚,owner 2026-11-05 反验收):「产品内置模板」的机器语义=
    // 不写 template——后续 experiment_setup 段不传 --prompt-template,field-config
    // .template 保持空,构造渲染自动走 atf-template-v1 骨架(1126 现役句式:文档类型
    // 句+平铺语义+全字段名列出+格式规范段)。真机曾把「选内置」执行成手写 217 字
    // 短句冒充 template 覆盖,骨架全部丢失——本指令是 agent 侧唯一正确动作。
    ...(resolvedVia === "builtin_default"
      ? { instructions: "选产品内置＝后续 experiment_setup 段【不传】--prompt-template（field-config.template 保持空）——渲染走 atf-template-v1 骨架。禁止把任何手写模板文本写进 template 键冒充内置。" }
      : {}),
  };
};

let visualSummary: Record<string, unknown> | undefined;
      if (args.stage === "candidate_build") {
        const visualPrepDir = resolveRunSubdir(runDir, "prep");
        mkdirSync(visualPrepDir, { recursive: true });
        if (args.visual_plan_only === true) {
          // 只导出页清单 + 看图包（整页图 + 字段局部），本步不做信号计算。
          const planPath = join(visualPrepDir, "visual-sample-plan.json");
          const bundleDir = join(visualPrepDir, "visual-bundles");
          // D194:视觉通道 v1.16 恒开(内核 choices 收敛为 enabled)——plan_only 步
          // (只导看图清单,本步不做信号计算)同样 enabled;disabled 旧形态撞 choices 拒绝。
          argv.push("--visual-sample-plan", planPath, "--visual-bundle-out", bundleDir,
                    "--visual-channel", "enabled");
          if (typeof args.visual_wave_size === "number") {
            argv.push("--visual-wave-size", String(Math.max(1, Math.trunc(args.visual_wave_size))));
          }
          visualSummary = {
            mode: "plan_only",
            plan_path: planPath,
            bundle_dir: bundleDir,
            note: "本步只导出看图清单（含整页图与字段局部图路径）；看完后带 visual_readings 再调一次做正式构造",
          };
        } else if (args.visual_readings !== undefined) {
          // 交判读结果：声明「能看」并落盘判读件，内核据此判 available / partial。
          const readingsPath = join(visualPrepDir, "visual-readings.json");
          writeFileSync(readingsPath, JSON.stringify(args.visual_readings, null, 1) + "\n", "utf-8");
          argv.push("--visual-readings", readingsPath, "--visual-channel", "enabled");
          visualSummary = { mode: "readings", readings_path: readingsPath };
        }
        // 两者都不给：不传 → 内核默认 disabled（无图分析，报告如实披露缺版式/语义分量）
      }
      // D317b 补：contract 段候选信封路径通道（1117-2 真机实锚——工具参数面此前
      // 缺该参数，agent 产出信封后无法经工具传路径，被迫手搓直跑=上轮绕行根因）。
      // 内核 blocked walkthrough_contract_candidate_missing 的指路「带 --contract-candidate
      // <信封路径> 重跑本段」在工具面上必须可执行。
      if (args.stage === "contract" && typeof args.contract_candidate === "string" && args.contract_candidate.trim() !== "") {
        argv.push("--contract-candidate", args.contract_candidate.trim());
      }
      if (SOURCE_ROOT_ARGV_STAGES.has(args.stage)) {
        // D-b：传前按内核同一判据校验（批根 + 单据类型 → 子目录必须存在），
        // 不把「拼成 …/awb/awb 不存在」这种可自证的错误留到内核侧只有一句「不可解析」。
        // M6 预演实锚（1118 首跑）：source_root 缺省时此前裸 TypeError——工具面 crash
        // 非结构化回执。缺省直通内核：链首/登记段缺参语义归内核单源判定
        // （walkthrough_contract_source_required 等 clean blocked+how_to_fix），
        // harness 不代判不中断。
        const sourceRootGiven = typeof args.source_root === "string" ? args.source_root.trim() : "";
        if (sourceRootGiven === "") {
          // 缺省：不组装 --source-root，内核按段需求矩阵给 clean blocked 回执
        } else {
        const docTypeForRoot = typeof args.doc_type === "string" ? args.doc_type.trim() : "";
        const workspacePathForRoot = typeof args.workspace_path === "string" ? args.workspace_path.trim() : "";
        const rootPrecheck = sourceRootPrecheckOf(sourceRootGiven, docTypeForRoot, workspacePathForRoot !== "" ? workspacePathForRoot : undefined);
        if (!rootPrecheck.ok) {
          return asToolValue({
            ok: false,
            stage: args.stage,
            run_id: args.run_id,
            error: rootPrecheck.error,
            source_root_given: sourceRootGiven,
            source_root_resolved: rootPrecheck.resolved,
            doc_type: docTypeForRoot === "" ? null : docTypeForRoot,
            ...(rootPrecheck.expected_dir !== null ? { expected_dir: rootPrecheck.expected_dir } : {}),
            subdirs_present: rootPrecheck.subdirs_present,
            note: rootPrecheck.note,
          });
        }
          argv.push("--source-root", rootPrecheck.resolved);
        }
      }
      // 显式给的基模型一律下传（assemble 模式亦然）：再水合只是「没给」时的兜底，
      // 不能把用户显式值静默丢掉（不静默原则——丢了就是 blocked 与卡上填值不符）。
      // 只有训练准备段接受 --base-model（其它段内核不声明该参数，传了会被 argparse 拒）。
      // 段内：不装配时必传（上方已校验非空）；装配形态此前被 needsBaseModel 判成
      // 「不需要」而把显式值一起丢掉——真机事故：卡上填了基模型、系统报「路径未提供」。
      if (baseModelPassedDown) argv.push("--base-model", baseModelPath);
      if (args.stage === "register") {
        const clustersSource = typeof args.style_clusters_source === "string"
          ? args.style_clusters_source.trim()
          : "";
        if (clustersSource === "directory" || clustersSource === "placeholder" || clustersSource === "auto") {
          argv.push("--style-clusters-source", clustersSource);
        }
      }
      // N3：登记切分目录名透传（内核 --split-id 已声明，缺省 walkthrough-<doc_type>）——
      // 同工作区多批内容不同的数据分别登记必须换名，否则撞 immutable 冲突且 agent 无解
      // （S1 真机：被逼翻内核找出口）。显式给且 trim 非空才追加；register 段专用。
      if (args.stage === "register") {
        const splitId = typeof args.split_id === "string" ? args.split_id.trim() : "";
        if (splitId !== "") argv.push("--split-id", splitId);
      }
      // D294 C1:visual_check/visual_readings 形态闸(引用/局部形态写盘成空壳→段报
      // 不相关拒绝→agent 源码考古——1114-1 事故链;写盘转发前当场快败)。
      // path 键=盘上文件引用,放行走转发点读原文(D280 语义)。
      {
        const visualViolations: Array<{ param: string; error: string; note: string }> = [];
        for (const [p, v, ck] of [
          ["visual_check", args.visual_check, ["results"]],
          ["visual_readings", args.visual_readings, ["fields"]],
        ] as const) {
          if (v === undefined) continue;
          const e = objectParamShapeErrorOf(p, v, ck, true);
          if (e !== null) visualViolations.push({ param: p, ...e });
        }
        if (visualViolations.length > 0) {
          return asToolValue({
            ok: false, stage: args.stage, run_id: args.run_id,
            error: "param_shape_invalid",
            violations: visualViolations,
            note: "对象参数只接受内容对象全文或 path 引用盘上文件,不接受 file/__ref 引用与局部摘要"
              + "(file/__ref 形态会被写盘成空壳,段读到 0 条后报不相关的拒绝——1114-1 事故链)。",
          });
        }
      }
      // 段序修正(owner 2026-11-05):分析先于确认卡——experiment_setup 判读对象
      // R2.5(D237):label_qc 看图核查件透传——与 visual_readings 同款写盘转发形态,
      // 消除「段 blocked 指路指向工具面不可达参数」的断裂(agent 源码考古 2.2M token 实锚)
      if (args.stage === "label_qc" && args.visual_check !== undefined) {
        const checkPath = join(runDir, "runtime", "webui", "label-qc-visual-check.json");
        mkdirSync(dirname(checkPath), { recursive: true });
        // D280/D294:path 键=桥读盘上文件原文落盘转发(逐字正确,agent 转写易失真);否则对象序列化
        const vcRefPath = typeof (args.visual_check as Record<string, unknown>).path === "string"
          ? (args.visual_check as Record<string, unknown>).path as string : "";
        if (vcRefPath !== "") {
          if (!existsSync(vcRefPath)) {
            return asToolValue({
              ok: false, stage: args.stage, run_id: args.run_id,
              error: "visual_check_path_not_found",
              note: `path 指向的文件不存在:${vcRefPath}——确认路径后重发,或传内容对象全文(含 results 键)`,
            });
          }
          writeFileSync(checkPath, readFileSync(vcRefPath));
        } else {
          writeFileSync(checkPath, JSON.stringify(args.visual_check, null, 1) + "\n", "utf8");
        }
        argv.push("--visual-check", checkPath);
      }
      // 写盘转发内核(--visual-readings→风险步 --agent-signals)。
      // D256:style_split 是内核 --visual-readings 的唯一消费段(walkthrough:2449
      // 风险步 --agent-signals)——此前只转发 experiment_setup/candidate_build,
      // style_split 断链(agent 看完 35 页构造判读件重跑仍 pending,对象直传被丢)。
      if (args.stage === "style_split" && args.visual_readings !== undefined) {
        const fr = forwardReadingObject(args.visual_readings as Record<string, unknown>, runDir);
        if (fr.ok) argv.push("--visual-readings", fr.file);
        else return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: fr.error, note: fr.note });
      }
      if (args.stage === "experiment_setup" && args.visual_readings !== undefined) {
        const fr = forwardReadingObject(args.visual_readings as Record<string, unknown>, runDir);
        if (fr.ok) argv.push("--visual-readings", fr.file);
        else return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: fr.error, note: fr.note });
      }
      // D262:training_prep 段同过视觉闸(_run_risk_signals_with_gate,walkthrough:4733)——
      // 无转发则重跑 field_risk_signals 覆盖 style_split 已写完成态的 rs_file→回落 pending。
      if (args.stage === "training_prep" && args.visual_readings !== undefined) {
        const fr = forwardReadingObject(args.visual_readings as Record<string, unknown>, runDir);
        if (fr.ok) argv.push("--visual-readings", fr.file);
        else return asToolValue({ ok: false, stage: args.stage, run_id: args.run_id, error: fr.error, note: fr.note });
      }
      if (args.stage === "family_split") argv.push("--auto-style-cluster", args.auto_style_cluster ?? "auto");
      if (args.stage === "family_split" && args.allow_small_cluster_test === true) argv.push("--allow-small-cluster-test");
      // D163/W1（T2）：登记账本透传（仅 experiment_setup 段）——run 的 config/inputs.json
      // 存在才追加（账本是登记卡选定分组的落账，缺席=登记面没落成分组，不冒充有用户决定）。
      // 内核侧照 negative_ratio_target 同款显式才下传纪律；argparse 未声明该参的旧内核
      // 不受影响（本分支只在 experiment_setup 段追加，re-pin 后自动生效）。
      if (args.stage === "experiment_setup") {
        const inputsLedgerPath = join(runDir, "config", "inputs.json");
        if (existsSync(inputsLedgerPath)) {
          argv.push("--inputs-file", inputsLedgerPath);
        }
      }

      // 显式声明「合并相近小类」：内核只在声明时合并，缺省保持产品原语义（拒绝并给三条出路）
      if (args.stage === "family_split" && args.merge_small_clusters === true) argv.push("--merge-small-clusters");
      // D82：单据类型三件透传（给才追加、trim 后非空才上线，缺省不上送——内核自行推断，
      // doc_type 推断不出即 blocked；各段均有效）。与上方段特定追加逻辑并存，零触碰其语义。
      // E8·H1：显式装配（assemble=true）与 doc_type 互斥（内核 argparse 同裁）——装配按槽位
      // 枚举、不按单类执行，显式装配时 doc_type 一律不下传，回执如实标注已忽略（不静默）。
      const docType = typeof args.doc_type === "string" ? args.doc_type.trim() : "";
      const docTypeIgnored = assembleDecision.source === "explicit_on" && docType !== "";
      if (docType !== "" && !docTypeIgnored) argv.push("--doc-type", docType);
      // A2 lane 退役+A5 显式捆绑:lane_suffix argv 通道退役（内核 argparse 已删该旗标,
      // 真传必报 unrecognized——跨仓断裂修复）;--unit-bindings 显式声明通道接管
      const unitBindings = args.unit_bindings;
      if (unitBindings !== undefined && unitBindings !== null) {
        const { tmpdir } = await import("node:os");
        const { join } = await import("node:path");
        const { writeFileSync } = await import("node:fs");
        const bindingsPath = join(tmpdir(), `atf-unit-bindings-${Date.now()}.json`);
        writeFileSync(bindingsPath, JSON.stringify(unitBindings), "utf-8");
        argv.push("--unit-bindings", bindingsPath);
      }
      const fieldConfig = typeof args.field_config === "string" ? args.field_config.trim() : "";
      if (fieldConfig !== "") {
        // D-a：传前校验＋绝对化（纯函数单测覆盖；见 fieldConfigPrecheckOf）
        const precheck = fieldConfigPrecheckOf(fieldConfig, runDir, args.doc_type);
        if (!precheck.ok) {
          return asToolValue({
            ok: false,
            stage: args.stage,
            run_id: args.run_id,
            error: "field_config_not_found",
            field_config_given: precheck.given,
            field_config_resolved: precheck.resolved,
            note: precheck.note,
          });
        }
        argv.push("--field-config", precheck.resolved);
        // D163：分组出处声明——用户给分组没有固定形态（自然语言/表/截图都可能），
        // 内核不猜「怎么给的」，只认「有没有用户原话」。声称用户说过却拿不出原话会被拒。
        if (args.stage === "register" || args.stage === "experiment_setup") {
          const provenance = typeof args.grouping_provenance === "string"
            ? args.grouping_provenance.trim()
            : "";
          const quote = typeof args.grouping_quote === "string" ? args.grouping_quote.trim() : "";
          if (provenance === "user_stated" && quote === "") {
            return asToolValue({
              ok: false,
              stage: args.stage,
              run_id: args.run_id,
              error: "grouping_quote_required",
              note: "要说这套分组是用户给的，就把用户原话带上（grouping_quote，一句话即可）；"
                + "拿不出原话就按助手推断传，别替用户认领",
            });
          }
          if (provenance === "user_stated" || provenance === "agent_inferred") {
            argv.push("--grouping-provenance", provenance);
          }
          if (quote !== "") argv.push("--grouping-quote", quote);
        }
      }
      // 装配旗标（仅 training_prep 段且本次要装配才追加——显式 true，或没带单据类型；
      // 缺省不出现在 argv，其它段不追加不报错；内核声明面 store_true）。
      if (args.stage === "training_prep" && assembleDecision.assemble) argv.push("--assemble");
      // 基模型家族透传（内核全局参数、多段读取——D93 先例不按段 gate；
      // 显式给且 trim 非空才追加，缺省 qwen3_vl 由内核自带不下传）。
      const baseModelFamily = typeof args.base_model_family === "string" ? args.base_model_family.trim() : "";
      if (baseModelFamily !== "") argv.push("--base-model-family", baseModelFamily);
      // D89：分组方案透传（仅 experiment_setup 段；显式给且 trim 非空才追加——未给不追加，
      // 内核缺省 B 生效；其它段忽略该参不下传不报错）。与上方段特定/全局追加逻辑并存。
      if (args.stage === "experiment_setup" && groupingPreset !== "") argv.push("--grouping-preset", groupingPreset);
      // C2：分组建议透传（仅 experiment_setup 段且候选已定）——临时 JSON 落系统临时目录，
      // 段命令退出即删（不落工作区，避免被当成产物）；用户选定后推荐值改成他选的那个。
      let groupingProposalPath: string | null = null;
      if (args.stage === "experiment_setup" && groupingFace?.payload != null) {
        const safeRunId = args.run_id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40);
        const proposalPath = join(tmpdir(), `atf-grouping-proposal-${safeRunId}-${String(process.pid)}.json`);
        try {
          writeFileSync(proposalPath, `${JSON.stringify(groupingFace.payload, null, 1)}\n`, "utf8");
        } catch (cause) {
          return asToolValue({
            ok: false,
            stage: args.stage,
            run_id: args.run_id,
            error: "grouping_proposal_unwritable",
            note: `分组建议落临时文件失败（${proposalPath}）：${String(cause).slice(0, 160)}——本次没有下传分组建议，按字段配置或内核缺省走`,
          });
        }
        groupingProposalPath = proposalPath;
        argv.push("--grouping-proposal", groupingProposalPath);
      }
      // D99：负样本目标带透传（仅 experiment_setup 段；显式给且 trim 非空才追加——内核
      // :1155 显式才下传实验门并标 user_specified；未给不追加，构造器常量带兜底；其它段
      // 忽略该参不下传不报错）。
      if (args.stage === "experiment_setup" && negativeRatioTarget !== "") argv.push("--negative-ratio-target", negativeRatioTarget);
      // A 面：构造参数透传（分组确认/mode5/targeted 建议＋风险信号出处校验文件）
      if (args.stage === "experiment_setup" && constructionParams !== undefined) {
        if (constructionParams.groupingConfirm) argv.push("--grouping-confirm");
        if (constructionParams.mode5Random !== undefined) argv.push("--mode5-random", String(constructionParams.mode5Random));
        // D177:targeted 倍率独立通道(与 mode5 分用不同倍率,owner 2026-11-04 裁定)
        if (constructionParams.targetedMultiplier !== undefined) argv.push("--targeted-multiplier", String(constructionParams.targetedMultiplier));
        if (constructionAdvicePaths.mode5AdviceStats !== undefined) argv.push("--mode5-advice-stats", constructionAdvicePaths.mode5AdviceStats);
        if (constructionAdvicePaths.targetedAdvice !== undefined) argv.push("--targeted-advice", constructionAdvicePaths.targetedAdvice);
        if (constructionAdvicePaths.targetedPlan !== undefined) argv.push("--targeted-plan", constructionAdvicePaths.targetedPlan);
        if (constructionAdvicePaths.riskSignals !== undefined) argv.push("--risk-signals", constructionAdvicePaths.riskSignals);
      }
      // E3：预算三参透传（仅 experiment_setup 段；终值在场才追加——显式值与快照兜底值
      // 同面下传（内核 b8 argparse --max-total-tokens／--image-min-pixels／
      // --image-max-pixels）；unspecified 不出现在 argv，零新增语义）。
      // H7h：绑卡下传（仅 training_prep；缺省不追加，回退 deploy 层）
      if (args.stage === "training_prep" && visibleDevices !== "") argv.push("--visible-devices", visibleDevices);
      if (args.stage === "experiment_setup" && tokenParams !== undefined) {
        if (tokenParams.values.max_total_tokens !== undefined) argv.push("--max-total-tokens", String(tokenParams.values.max_total_tokens));
        // C（2026-10-26）：训练截断与推理窗口同门下传（内核 b17 argparse 新增）——
        // 缺项不追加（内核侧门内 null，预算落盘缺项才回退基线）。
        // D177:构造参数卡确认的序列长度上限优先;无卡确认回落五参确认快照
        const effectiveCutoffLen = constructionParams?.cutoffLen ?? tokenParams.values.cutoff_len;
        if (effectiveCutoffLen !== undefined) argv.push("--cutoff-len", String(effectiveCutoffLen));
        if (tokenParams.values.max_model_len !== undefined) argv.push("--max-model-len", String(tokenParams.values.max_model_len));
        // 问题 4（owner 2026-10-28）：像素下限固定 65536——**在拼参前拦**，不给它走到内核
        // 变成一句 pixel_pair_min_not_pinned_without_reason（那句话只说「与基线不一致」，
        // 没说「802816 其实该填在 max_pixels」，用户和 agent 都得再猜一轮）。
        // 只拦**owner 指出的那种错**：把 image_max_pixels 的档位（802816／1605632）当 min 传。
        // 不拦其它偏离值——下调下限（如小字号数据用 1024）是合法场景，内核允许带
        // pixel_pair_reason 说明理由后放行；harness 比内核更严会造成「内核允许但工具不让」。
        const minPixelsAsMaxTier = [802_816, 1_605_632];
        if (tokenParams.values.image_min_pixels !== undefined && minPixelsAsMaxTier.includes(tokenParams.values.image_min_pixels)) {
          return asToolValue({
            ok: false,
            stage: args.stage,
            run_id: args.run_id,
            error: "image_min_pixels_is_max_tier",
            image_min_pixels_given: tokenParams.values.image_min_pixels,
            note:
              `${String(tokenParams.values.image_min_pixels)} 是 **image_max_pixels 的档位**，不是像素下限——两者没有任何关系。`
              + `像素下限（image_min_pixels）的基线与上限都是 65,536；要调像素请改 image_max_pixels`
              + `（两档 802816／1605632 二选一）。本次未下传任何像素参数。`,
          });
        }
        if (tokenParams.values.image_min_pixels !== undefined) argv.push("--image-min-pixels", String(tokenParams.values.image_min_pixels));
        if (tokenParams.values.image_max_pixels !== undefined) argv.push("--image-max-pixels", String(tokenParams.values.image_max_pixels));
      }
      // D93：三参透传（内核全局 argparse 参数、多段读取——不按段 gate；train_all 与
      // assignment_source 的互斥校验在内核每次进程 __init__，harness 不复制；开关 false/
      // 路径空白＝「按未给处理」不追加，只传内核已声明参数、零新增语义）。
      if (args.train_all === true) argv.push("--train-all");
      const assignmentSource = typeof args.assignment_source === "string" ? args.assignment_source.trim() : "";
      if (assignmentSource !== "") {
        // 给了清单就是要用它：内核 --split-assignment-mode 缺省是 recompute_with_policy
        // （清单只当审计输入，分区仍由自动分层重算）。不显式切模式，清单会被**完全忽略**——
        // 真机实测（awb-e2e-1028）：同份 3 页被自动聚类拆到不同簇 → 判「不可分」；
        // 改人工清单（明确 10/2、同份同侧）后仍撞 split_partition_empty:test，
        // 因为清单根本没生效。故 assignment_source 在场即切清单模式。
        argv.push("--assignment-source", assignmentSource);
        argv.push("--split-assignment-mode", "source_assignment");
      }
      if (args.reuse_experiment_setup === true) argv.push("--reuse-experiment-setup");
      // D108 harness 半：provider/retry 旗标透传（内核全局参数、不按段 gate——给才追加：
      // token_provider trim 非空才上线（路径合法性＝内核闸单源，harness 不复制）；
      // retry_coordinate_pending 开关 true 才追加，缺省不出现在 argv——零新增语义）
      const tokenProvider = typeof args.token_provider === "string" ? args.token_provider.trim() : "";
      if (tokenProvider !== "") argv.push("--token-provider", tokenProvider);
      if (args.retry_coordinate_pending === true) argv.push("--retry-coordinate-pending");
      // E5·H1 D139（b10 对齐）：training_overrides 作为正常 stage 参数随本段命令下传
      // （内核 b10 起 walkthrough 段命令接线 --training-overrides 并透传生成器；b9 快照
      // 无此声明面——guardFixture PARAM_FACE_WAIVERS 前瞻豁免，re-pin b10 随快照退役）。
      // 仅 training_prep 段且 passDown 非空才追加（convention 态不下传——缺省单源在
      // 内核；全 convention 零键＝argv 零追加）；JSON 数值形态＝内核 parse 契约
      // （整数键原生数字——resolveTrainingOverrides passDown 构造面单源）。
      if (args.stage === "training_prep" && trainingOverrides !== undefined && Object.keys(trainingOverrides.passDown).length > 0) {
        argv.push("--training-overrides", JSON.stringify(trainingOverrides.passDown));
      }
      // D24h：放行登记带会话身份与 ui 模式（actor＝会话 id，缺失＝unattributed——不伪造 owner）；
      // round_dir＝本段落点 run 目录（内核账本 round_dir 字段面，与评估 D20 同构）
      argv.push("--actor", sessionIdOfExec(exec) ?? "unattributed", "--approval-mode", "ui", "--round-dir", runDir);
      // 询问闸权限档（DecisionGate/v1）：会话权限档＝完全访问时下传 full，其余一律
      // limited——「问不问」的裁决面在内核（同一份规则单源），harness 只做确定性传导。
      // 用 env 而非 CLI 旗标：pin 内旧内核不认识 --access-mode 会让整条链 argparse
      // 失败，env 未识别＝被忽略——升级前后同一份 harness 都安全，re-pin 后自动生效。
      const accessMode = sandboxModeOf(ctx, exec) === DANGER_FULL_ACCESS_SANDBOX ? "full" : "limited";
      // 权限三档传导（D317 owner 裁定「全自动 preset 下才 agent 自决，其余必须出卡」）：
      // 内核 D279 事实性修正自动通路按档闸——仅 unattended 放行；guarded/full-access
      // 转 pending 出卡（agent 建议进卡面，用户逐项确认）。缺省判定走 permissionTierOf
      // 单源（guarded=没给完全权限）。旧内核未识别该键＝忽略（同 access-mode 安全先例）。
      const permissionTier = permissionTierOf(ctx, exec);
      // C1'（切片 2）/ADR-0022（D287 单值化）：直通形态统一 decided_by=policy——
      // 档位推导（approvalDecidedByOf）随审批拦截退役；内核 Ledger record 语义不变。
      const approvalDecidedBy = "policy" as const;
      const result = await runPipeline(pipelineCommand, argv, pipelineTimeoutMs,
        { ATF_ACCESS_MODE: accessMode, ATF_APPROVAL_DECIDED_BY: approvalDecidedBy, ATF_PERMISSION_TIER: permissionTier });
      // C2：分组建议临时件用完即删（scratch/tmp 语义——不留在工作区冒充产物）
      if (groupingProposalPath !== null) {
        try { rmSync(groupingProposalPath, { force: true }); } catch { /* 删不掉不阻塞段回报 */ }
      }
      // ── 字段清单确认（问题 1）──────────────────────────────────────────────
      // **紧接登记**：字段清单是 register 段从标注梳理出来的（field-labels.json），
      // 所以登记一成功就问「这些字段对不对、要训哪些」——顺序上不能滞后。
      // owner 2026-10-28 当场纠正过一次（原实现拖到 experiment_setup 才问）。
      let fieldChoiceSummary: Record<string, unknown> | undefined;
      let promptChoiceSummary: Record<string, unknown> | undefined;
      if (args.stage === "register" && result.code === 0) {
        // F1d(ci-bl-1103-3):段已成功=run.json 已落盘——卡片与落账锚定执行后重解析
        // 的真 run。执行前的外层解析在 run 未建时只能给占位路径,曾连带 mkdir 出
        // 幽灵 run 目录(owner 裁定:一次训练只允许一个 run 目录)。
        const afterRun = resolvePipelineRunDir(workspacePath, args.run_id,
          typeof args.experiment === "string" ? args.experiment : undefined);
        if ("error" in afterRun) {
          fieldChoiceSummary = { skipped: true,
                                 note: `run 目录解析失败，字段/prompt 落账跳过:${afterRun.note}` };
        } else {
        const runDir = afterRun.runDir;
        const labels = readFieldLabels(runDir);
        if (labels !== null) {
          // D191:per-doc 读取与去重(多类 run 各自弹卡各自落账)
          const registerDoc = typeof args.doc_type === "string" ? args.doc_type.trim() : undefined;
          const registerDocTag = registerDoc !== undefined && registerDoc !== "" ? `:${registerDoc}` : "";
          const prior = readFieldChoice(runDir, registerDoc);
          if (prior === null && fieldCardAskedRuns.has(args.run_id + registerDocTag)) {
            // P1-3：本会话已弹过且未确认——不重弹，交给 agent 按上次回执追问。
            fieldChoiceSummary = { reused: false, asked_once: true,
                                   note: "字段清单卡本会话已弹过未确认——按上次回执向用户追问，不重复弹卡" };
          } else if (prior !== null) {
            fieldChoiceSummary = {
              confirmed_fields: prior.confirmed_fields,
              all_fields: prior.all_fields,
              total_fields: prior.total_fields,
              reused: true,
              decided_at: prior.decided_at,
            };
          } else {
            const svc = ctx.get("userQuestions") as FormAskService | undefined;
            if (svc !== undefined && typeof svc.ask === "function") {
              try {
                // 提问卡：**两个选项 + 自由输入框**（owner 2026-10-28 指定形态）。
                // vendor `QuestionComposer` 在有 options 时会额外渲染一个自由输入 textarea
                // （`customInline` variant）——它的 placeholder 不进 innerText，所以探针看不见，
                // 但它确实在场。第二项的说明直接指过去，用户不用猜。
                const answers = await svc.ask({
                  questions: [{
                    id: `field-choice-${args.run_id}${registerDocTag}`,
                    question: `这批数据的字段清单要全用它吗？— ${args.run_id}${registerDoc !== undefined && registerDoc !== "" ? `（${registerDoc} 类）` : ""}`,
                    header: registerDoc !== undefined && registerDoc !== "" ? `字段清单·${registerDoc}` : "字段清单",
                    detail: fieldChoiceDetailOf(labels, null, fieldCardSourceOf(runDir)),
                    options: [
                      {
                        label: `全部 ${String(labels.label_count)} 个字段都训练`,
                        description: `推荐——共 ${String(labels.box_count)} 个框、覆盖 ${String(labels.page_count)} 页`,
                      },
                      {
                        label: "我要挑几个字段",
                        description: "选这个，然后在下面的输入框里写字段名（如 awb, shipper）；也可以直接在输入框写",
                      },
                    ],
                    multiSelect: false,
                  }],
                  agent: exec.agent,
                  signal: exec.signal,
                });
                const picked = answers.answers.flatMap((answer) => [...answer.selected])[0] ?? "";
                const typed = answers.answers
                  .map((answer) => answer.custom ?? "")
                  .filter((value) => value.trim() !== "")
                  .join("；")
                  .trim();
                // B3：字段卡不再解析自由文本（字段名解析函数已整体退役）。
                // 选项卡 label 命中＝明确决定，原样落账；手打文字＝原话回传 agent。
                const allLabels = labels.labels.map((item) => item.label);
                const pickAll = picked.startsWith("全部 ") && typed === "";
                if (pickAll) {
                  writeFieldChoice(runDir, {
                    run_id: args.run_id,
                    confirmed_fields: allLabels,
                    all_fields: true,
                    total_fields: labels.label_count,
                    decided_at: new Date().toISOString(),
                    source: "user_confirmed",
                  }, registerDoc);
                  fieldChoiceSummary = {
                    confirmed_fields: allLabels,
                    all_fields: true,
                    total_fields: labels.label_count,
                  };
                } else {
                  // 用户手打了文字：原话照录进 user_words 返回（无解析、无追问）。
                  // 「分两拨」「除了 X 都要」「awb 和 shipper 那俩」都走这一条，
                  // 无论工具能否理解，agent 一定看得到用户到底说了什么。
                  const said = typed !== "" ? typed : (picked !== "" ? picked : "");
                  fieldChoiceSummary = {
                    confirmed_fields: [],
                    all_fields: false,
                    total_fields: labels.label_count,
                    needs_selection: true,
                    user_words: said,
                    retry_hint: said === ""
                      ? "用户既没选「全部训练」也没写字（或直接关了卡）"
                      : "用户手打了文字，原文在 user_words",
                    all_field_names: allLabels,
                    note: said === ""
                      ? "用户没有确认「全部训练」，也没有写字；本次未落字段选择"
                      : "用户手打了文字（见 user_words），未选「全部训练」；本次未落字段选择",
                  };
                }
              } catch {
                // 卡被关掉/通道失败 → 不造假确认；P1-3：同 run 记一次"已问过"，
                // 重试进段不再重弹（交给 agent 按上一次回执追问，避免卡轰炸）。
                fieldCardAskedRuns.add(args.run_id + registerDocTag);
                fieldChoiceSummary = { confirmed_fields: [], all_fields: false, total_fields: labels.label_count, skipped: true };
              }
            }
          }
        }
        // W3/D163：prompt 确认卡（owner 13:2x——训练 prompt 没解析出来也要问；
        // 内置 atf-template-v1 先摆出来）。同 register 块、卡服务可用才问；失败不重试。
        const promptSvc = ctx.get("userQuestions") as FormAskService | undefined;
        if (promptSvc !== undefined && typeof promptSvc.ask === "function"
            && !fieldCardAskedRuns.has(args.run_id)) {
          try {
            const priorPrompt = readInputsPromptResolvedVia(runDir);
            if (priorPrompt !== null) {
              // 已决(前一类 register 时确认过/深解析已落账)——run 级复用,不再弹卡
              promptChoiceSummary = { reused: true, resolved_via: priorPrompt };
            } else {
            // P0-3b(2026-11-01 owner 纠正):schema 自带 template＝材料内嵌抽取说明——
            // 深解析件 field_config_draft.json 的 template.present 为真时,材料面
            // 如实呈现"材料里带抽取说明",不再按"没有"推荐内置模板。
            let p03bHint: string | null = null;
            try {
              const wsRoot = typeof args.workspace_path === "string" && args.workspace_path !== ""
                ? args.workspace_path
                : null;
              if (wsRoot !== null) {
                const dsRoot = join(wsRoot, "datasets");
                for (const entry of existsSync(dsRoot) ? readdirSync(dsRoot) : []) {
                  const draftPath = join(dsRoot, entry, "field_config_draft.json");
                  if (!existsSync(draftPath)) continue;
                  const draft = JSON.parse(readFileSync(draftPath, "utf8")) as {
                    template?: { present?: boolean; locator?: string } | null;
                  };
                  if (draft?.template?.present === true) {
                    p03bHint = `字段配置里自带的 template（${draft.template.locator ?? "template"}）`;
                    break;
                  }
                }
              }
            } catch {
              // 深解析件缺席/不可读——按没有材料处理(与原行为一致)
            }
            // D181:用户信号优先——agent 传 prompt_material_hint(用户对话/资料已指明)时,
            // 卡面按「用户已提供」呈现,不走「没有抽取说明→推荐内置」分支(T10 二发修)
            const agentHint = typeof args.prompt_material_hint === "string" && args.prompt_material_hint.trim() !== ""
              ? args.prompt_material_hint.trim() : null;
            const promptSummary = await askPromptChoice(
              { runId: args.run_id, runDir }, { agent: exec.agent, signal: exec.signal },
              promptSvc, agentHint ?? p03bHint,
            );
            writeInputsPromptChoice(runDir, { ...promptSummary,
              quote: typeof promptSummary.typed === "string" && promptSummary.typed !== "" && promptSummary.typed !== "(no pick)" ? promptSummary.typed : undefined });
            promptChoiceSummary = promptSummary;
            }
          } catch {
            promptChoiceSummary = { skipped: true, note: "训练 prompt 卡未确认——按内置模板缺省走，agent 追问" };
          }
        }
        }
      }
      let summary: unknown = null;
      const trimmed = result.stdout.trim();
      const jsonStart = trimmed.indexOf("{");
      if (jsonStart >= 0) {
        try {
          summary = JSON.parse(trimmed.slice(jsonStart)) as unknown;
        } catch {
          summary = null;
        }
      }
      // E10b：内核摘要 stdout 回传（D24 配对面）为主；stdout 解析缺席时回读落盘原文
      // （内核 main 缺省落点 <runDir>/stage-<段>.summary.json——同一份内核摘要，零二次
      // 解释；run_id/stage 双对账，陈旧件/他 run 件一律不采纳）。
      // 摘要在场（stdout 或落盘）即走既有透传面：rejections／style_cluster_state 等。
      if (summary === null && (result.code === 0 || result.code === 2)) {
        try {
          const disk = JSON.parse(readFileSync(join(runDir, `stage-${args.stage}.summary.json`), "utf8")) as Record<string, unknown>;
          if (disk["run_id"] === args.run_id && disk["stage"] === args.stage) summary = disk;
        } catch { /* 落盘摘要不在场＝如实 null */ }
      }
      // D24h：内核 stdout 账本 approval_id 回传返回体（只认 stdout——落盘摘要回读面不承担
      // 账本回传；解析失败省略键不阻断段回报——stderr 记一条）
      let approvalEntryId: unknown;
      if (jsonStart >= 0) {
        try { approvalEntryId = (JSON.parse(trimmed.slice(jsonStart)) as Record<string, unknown>)["approval_id"]; }
        catch { console.error("[atf-pipeline-stage] 内核 stdout 非 JSON——返回体省略 approval_entry_id（不阻断段回报）"); }
      }
      // 失败语义：exit 2（blocked——越序等拒绝）／exit 3（环境错误）一律零写入；
      // exit 0 → 段事实（映射键）＋会话绑定。
      const rejections =
        summary !== null && typeof summary === "object" && (summary as Record<string, unknown>)["rejections"] !== undefined
          ? (summary as Record<string, unknown>)["rejections"]
          : null;
      let segment_fact_recorded = false;
      let session_bound = false;
      let fact_segment: string | null = null;
      if (result.code === 0) {
        const mapped = SEGMENT_FACT_BY_KERNEL_STAGE[args.stage] ?? args.stage;
        fact_segment = mapped;
        try {
          appendSegmentFact(runDir, mapped, "atf_pipeline_stage");
          segment_fact_recorded = true;
        } catch { /* fail-open（事实轨写失败不阻塞段回报） */ }
        const sessionId = sessionIdOfExec(exec);
        if (sessionId !== undefined) {
          appendBinding(runDir, sessionId);
          session_bound = true;
        }
      }
      // 批次 R H1-3：失败输出扫描内核错误码（token_budget_* / token_gate_not_configured——
      // 提前接线：内核 v0.7.24b0 未发版，当前无真实来源；发版后经 stdout/stderr 流回即人话）。
      const kernelFace = result.code !== 0 ? scanKernelErrorFace([result.stdout, result.stderr]) : null;
      // C1-L 面（变更单 §3 C1.3）：field_config_invalid 的结构化错误体原样透出。
      // 内核以 `ValueError: {"error": "field_config_invalid", ...}` 抛出，stderr 尾部
      // 可能还跟 traceback——用括号平衡切出对象，不靠整段 JSON.parse。
      // C7（2a）：落盘 summary 的 raw_response.field_config 优先（内核只写盘不回显 stderr——
      // stderr 提取面对段内校验错误恒 null，1112 真机实锚）；stderr 面保留为 summary 缺席兜底。
      const fieldConfigError = summaryFieldConfigErrorOf(summary)
        ?? (result.code !== 0 ? extractFieldConfigError(result.stderr) : null);
      // C2：内核判分组建议不合格（grouping_proposal_invalid）时 errors 原样透出——不压成一句话
      const groupingKernelErrors = result.code !== 0 ? groupingProposalErrorsOf(summary, result.stderr) : null;
      // 分组表的字段名：run 内字段配置＋本次显式字段配置（后者优先——用户刚给的那份最新）
      const groupingFieldNames = new Map<string, string>(fieldNameMapOf(runDir));
      for (const [fieldId, zh] of fieldNamesOfFieldConfig(typeof args.field_config === "string" ? args.field_config.trim() : "")) {
        groupingFieldNames.set(fieldId, zh);
      }
      // ── 入口并一（P-修8）：后四段在拿到段结果后按 args.stage 分叉 ────────────
      // 内核段摘要条目（record() 条目——码在 results[] 里，摘要文档没有顶层 reason_codes，
      // 约定 2026-12-04 更正）；missing＝内核补救目录的逐条 fix 行（指路的文字来源）。
      const lateStage = args.stage === "training_run" || args.stage === "checkpoint_eval"
        || args.stage === "badcase_analysis" || args.stage === "iteration_proposal";
      const summaryResults = summary !== null && typeof summary === "object"
        ? (summary as Record<string, unknown>)["results"]
        : null;
      const firstEntry = Array.isArray(summaryResults) && summaryResults.length > 0
        && summaryResults[0] !== null && typeof summaryResults[0] === "object"
        ? summaryResults[0] as Record<string, unknown>
        : null;
      const entryCodes = firstEntry !== null && Array.isArray(firstEntry["reason_codes"])
        ? (firstEntry["reason_codes"] as unknown[]).map((code) => String(code))
        : null;
      const entryFixLines = firstEntry !== null && Array.isArray(firstEntry["missing"])
        ? (firstEntry["missing"] as unknown[]).map((line) => String(line)).filter((line) => line !== "")
        : [];
      const entryRaw = firstEntry !== null && firstEntry["raw_response"] !== undefined
        && firstEntry["raw_response"] !== null && typeof firstEntry["raw_response"] === "object"
        ? firstEntry["raw_response"] as Record<string, unknown>
        : null;
      const trainingCompletion = entryRaw !== null && entryRaw["training_completion"] !== null
        && typeof entryRaw["training_completion"] === "object"
        ? entryRaw["training_completion"] as Record<string, unknown>
        : null;
      // 上次训练未完成的事实（第 14 段出卡卡面补显——failed 带退出码与日志路径、
      // incomplete 带实际/预期步数；pending 无失败事实＝不传）
      const stage14Failure = trainingCompletion !== null || typeof entryRaw?.["log_dir"] === "string" || typeof entryRaw?.["steps_done"] === "number"
        ? {
            ...(trainingCompletion !== null && typeof trainingCompletion["exit_code"] === "number" ? { exit_code: trainingCompletion["exit_code"] as number } : {}),
            ...(typeof entryRaw?.["log_dir"] === "string" ? { log_dir: entryRaw["log_dir"] as string } : {}),
            ...(typeof entryRaw?.["steps_done"] === "number" ? { steps_done: entryRaw["steps_done"] as number } : {}),
            ...(typeof entryRaw?.["steps_expected"] === "number" ? { steps_expected: entryRaw["steps_expected"] as number } : {}),
          }
        : undefined;
      // 第 14 段（training_run）分派：pending/failed/incomplete → 调注入的启动执行体
      // （确认卡→登记放行→起训练→挂看门表——抽出前是 atf_run_training start 的主路；
      // train_sh 从任务目录 launch/train.sh 取，启动前报告执行体自带 prelaunch* 扫描）。
      // running → 渲染在跑不动手；通过/其余段 → 现状主路。deps 未注入（三参直装的既有
      // 用例）时不出卡不起训练——保持现状主路形态。
      const pendingCodes = ["walkthrough_training_pending", "walkthrough_training_failed", "walkthrough_training_incomplete"];
      const stageLaunch = lateStage && args.stage === "training_run" && result.code === 2
        && entryCodes !== null && entryCodes.some((code) => pendingCodes.includes(code))
        && deps?.startTraining !== undefined
        ? await deps.startTraining({
            train_sh: join(runDir, "launch", "train.sh"),
            run_id: args.run_id,
            previous_failure: stage14Failure,
            // 任务目录由本工具解析，直接带过去——执行体不再按任务号解析第二遍（段内认的
            // 布局执行体的解析不一定认，工作区没在宿主注册时也会落空；见入口并一的预演与冒烟事实）
            run_dir: runDir,
          }, exec)
        : null;
      // 第 15 段（checkpoint_eval）分派：result_missing → 接启动评估执行体（放行卡→登记→
      // 起编排；适配器目录由本工具从任务目录解析，评估服务配置与环境档案是本段的两个界面
      // 侧可选参数 eval_config/env_profile，不传给内核脚本）。blocked/waiting_for_release/
      // running 三码渲染现状不动手；没带 eval_config 不启动（P-基25——回执点名列必填键与
      // 指路，不点专用工具名）；deps 未注入（三参直装的既有用例）时保持现状主路形态。
      const evalResultMissing = lateStage && args.stage === "checkpoint_eval" && result.code === 2
        && entryCodes !== null && entryCodes.includes("walkthrough_eval_result_missing");
      const evalConfigGiven = typeof args.eval_config === "string" && args.eval_config.trim() !== "";
      const evalLaunch = evalResultMissing && evalConfigGiven && deps?.startEvaluation !== undefined
        ? await deps.startEvaluation({
            run_id: args.run_id,
            adapter_path: latestAdapterDirOf(runDir),
            service_config: (args.eval_config as string).trim(),
            ...(typeof args.env_profile === "string" && args.env_profile.trim() !== "" ? { env_profile: args.env_profile.trim() } : {}),
          }, exec)
        : null;
      // 第 16 段（badcase_analysis）分派：不通过且注入了联合分析执行体 → 调它（P-修8——
      // 与 atf_analyze_badcases 现在调的同一命令，本工具不自己定位内核脚本），跑完重跑
      // 一次段方法判。重判通过＝分析落盘救回、ok 置真渲染指路；仍不通过＝分析没跑成
      // （内核联合入口在评估标签缺席时 fail-closed——P-基12②「只有保留目录没有评估产物」
      // 的现场走到这里），原因经执行体回执进 note。deps 未注入（三参直装的既有用例）时
      // 保持现状主路。
      const stage16Blocked = lateStage && args.stage === "badcase_analysis" && result.code === 2
        && firstEntry !== null;
      const jointRun = stage16Blocked && deps?.runJointAnalysis !== undefined
        ? await deps.runJointAnalysis({ run_id: args.run_id, workspace_path: workspacePath }, exec)
        : null;
      // 第 17 段（iteration_proposal）建议卡分派（P-修10）：不通过且带了 proposal → 出建议
      // 卡（三选项；答案含「采纳」才落盘 analysis/iteration-recommendations.md，首行来源
      // 标记 `<!-- atf-proposal source=model run=<任务号> ts=<时间> -->`，落盘后重判一次）；
      // 无人值守档不出卡——agent 自决采纳直接落盘重判（自决规则随片 4，本片默认）；没带
      // proposal 不出卡，只渲染写建议指路（stageExtras 分派处）。
      const stage17Blocked = lateStage && args.stage === "iteration_proposal" && result.code === 2
        && firstEntry !== null;
      const proposalText = typeof args.proposal === "string" ? args.proposal.trim() : "";
      const proposalRecPath = join(runDir, "analysis", "iteration-recommendations.md");
      let proposalOutcome: {
        decision: "adopt" | "revise" | "reject" | "cancelled" | "no_pick" | "no_channel";
        cardShown: boolean;
        cardAnswer?: string;
        custom?: string;
      } | null = null;
      if (stage17Blocked && proposalText !== "") {
        if (permissionTierOf(ctx, exec) === "unattended") {
          proposalOutcome = { decision: "adopt", cardShown: false };
        } else {
          const proposalSvc = ctx.get("userQuestions") as FormAskService | undefined;
          if (proposalSvc === undefined || typeof proposalSvc.ask !== "function") {
            // 提问通道缺席＝fail-closed 不落盘（card_shown 语义：通道缺席为假）
            proposalOutcome = { decision: "no_channel", cardShown: false };
          } else {
            const proposalQuestion: ChoiceAskQuestion = {
              id: `iteration-proposal-${args.run_id}`,
              question: `迭代建议确认 — ${args.run_id}`,
              header: "迭代建议",
              detail: [
                proposalText,
                "采纳后建议落盘 analysis/iteration-recommendations.md（首行带来源标记）并重判本段，通过即流程走完；选「改一改再出」请在自由输入里说要改什么。",
              ].join("\n\n"),
              options: [
                { label: "采纳", description: "建议落盘（analysis/iteration-recommendations.md），作为下一轮迭代的建议" },
                { label: "改一改再出", description: "不落盘——在自由输入里说要改什么，改完带上建议文本再调本段" },
                { label: "先不采纳", description: "不落盘；等你决定下一步" },
              ],
              multiSelect: false,
            };
            try {
              const answers = await proposalSvc.ask({ questions: [proposalQuestion], agent: exec.agent, signal: exec.signal });
              const answer = answers.answers[0];
              const picked = [...(answer?.selected ?? [])].map((label) => String(label));
              const custom = typeof answer?.custom === "string" ? answer.custom : "";
              const pickedText = picked.join("");
              proposalOutcome = {
                decision: picked.includes("采纳") ? "adopt"
                  : picked.includes("改一改再出") || custom.trim() !== "" ? "revise"
                  : picked.includes("先不采纳") ? "reject"
                  : "no_pick",
                cardShown: true,
                ...(pickedText !== "" || custom !== "" ? { cardAnswer: pickedText !== "" ? pickedText : custom } : {}),
                ...(custom !== "" ? { custom } : {}),
              };
            } catch (cause) {
              // 卡被关掉＝问过即真（约定第 4 条「确认、暂停、被关掉都算」）；其余异常＝通道异常为假
              proposalOutcome = (cause as { code?: string }).code === "ASK_CANCELLED"
                ? { decision: "cancelled", cardShown: true }
                : { decision: "no_channel", cardShown: false };
            }
          }
        }
      }
      // 段方法重判（第 16 段联合分析后／第 17 段建议落盘后各至多一次——P-修8/P-修10）：
      // 同 argv 同 env 再跑一次驱动脚本，解析新摘要（stdout 优先、落盘回读兜底——与首判
      // 同口径；run_id/stage 双对账防陈旧件）。
      const rejudgeStage = async (): Promise<{ code: number | null; summary: Record<string, unknown> | null }> => {
        const rerun = await runPipeline(pipelineCommand, argv, pipelineTimeoutMs,
          { ATF_ACCESS_MODE: accessMode, ATF_APPROVAL_DECIDED_BY: approvalDecidedBy, ATF_PERMISSION_TIER: permissionTier });
        let rerunSummary: Record<string, unknown> | null = null;
        const rerunTrimmed = rerun.stdout.trim();
        const rerunJsonStart = rerunTrimmed.indexOf("{");
        if (rerunJsonStart >= 0) {
          try {
            const parsed = JSON.parse(rerunTrimmed.slice(rerunJsonStart)) as Record<string, unknown>;
            if (parsed["run_id"] === args.run_id && parsed["stage"] === args.stage) rerunSummary = parsed;
          } catch { /* 重判 stdout 非 JSON＝如实 null */ }
        }
        if (rerunSummary === null && (rerun.code === 0 || rerun.code === 2)) {
          try {
            const disk = JSON.parse(readFileSync(join(runDir, `stage-${args.stage}.summary.json`), "utf8")) as Record<string, unknown>;
            if (disk["run_id"] === args.run_id && disk["stage"] === args.stage) rerunSummary = disk;
          } catch { /* 落盘摘要不在场＝如实 null */ }
        }
        return { code: rerun.code, summary: rerunSummary };
      };
      const jointRejudge = jointRun !== null ? await rejudgeStage() : null;
      // 采纳落盘（写盘失败＝跳过重判，回执按没写成如实回报）；无人值守档同形态，只是没出卡
      let proposalRejudge: { code: number | null; summary: Record<string, unknown> | null } | null = null;
      if (proposalOutcome?.decision === "adopt") {
        let written = false;
        try {
          mkdirSync(join(runDir, "analysis"), { recursive: true });
          writeFileSync(proposalRecPath, `<!-- atf-proposal source=model run=${args.run_id} ts=${new Date().toISOString()} -->\n${proposalText}\n`, "utf8");
          written = true;
        } catch { /* 写盘失败——不重判，回执按没写成回报 */ }
        if (written) proposalRejudge = await rejudgeStage();
      }
      // 救回重判的结果（第 16/17 段互斥，至多一个非空）：通过＝段结果以重判为准——码、
      // 事实键与 next_stage 都改按重判摘要取
      const rescue = jointRejudge ?? proposalRejudge;
      const rescuePassed = rescue !== null && rescue.code === 0 && rescue.summary !== null;
      const rescueResults = rescue !== null && rescue.summary !== null
        ? (rescue.summary as Record<string, unknown>)["results"]
        : null;
      const rescueEntry = Array.isArray(rescueResults) && rescueResults.length > 0
        && rescueResults[0] !== null && typeof rescueResults[0] === "object"
        ? rescueResults[0] as Record<string, unknown>
        : null;
      const rescueCodes = rescueEntry !== null && Array.isArray(rescueEntry["reason_codes"])
        ? (rescueEntry["reason_codes"] as unknown[]).map((code) => String(code))
        : null;
      const rescueRaw = rescueEntry !== null && rescueEntry["raw_response"] !== undefined
        && rescueEntry["raw_response"] !== null && typeof rescueEntry["raw_response"] === "object"
        ? rescueEntry["raw_response"] as Record<string, unknown>
        : null;
      const factsCodes = rescueCodes ?? entryCodes;
      const factsRaw = rescueRaw ?? entryRaw;
      // 后四段共用的回执新键（约定第二节第 4 条）。next_stage：段通过＝段表下一段（末段
      // 缺席）；已启动或判在跑、等放行、失败块（排障后再调本段）＝本段名；前序检查失败＝
      // 内核点名的上游段；否则缺席。
      const stageIdx = KERNEL_STAGE_ORDER.indexOf(args.stage);
      const runningHere = entryCodes?.includes("walkthrough_training_running") === true
        || entryCodes?.includes("walkthrough_eval_running") === true;
      const evalWaitingHere = entryCodes?.includes("walkthrough_eval_waiting_for_release") === true
        || entryCodes?.includes("walkthrough_eval_blocked") === true;
      const upstreamNamed = entryCodes?.includes("walkthrough_upstream_not_ok") === true
        && typeof entryRaw?.["upstream_stage"] === "string" && (entryRaw["upstream_stage"] as string) !== "";
      const anyLaunch = stageLaunch ?? evalLaunch;
      const nextStage = !lateStage
        ? undefined
        : (result.code === 0 || rescuePassed) && stageIdx >= 0 && stageIdx < KERNEL_STAGE_ORDER.length - 1
          ? KERNEL_STAGE_ORDER[stageIdx + 1]
          : anyLaunch !== null && anyLaunch.receipt["started"] === true
            ? args.stage
            : runningHere || evalWaitingHere
              ? args.stage
              : upstreamNamed
                ? entryRaw?.["upstream_stage"] as string
                : undefined;
      const stageExtras: Record<string, unknown> = {};
      if (lateStage) {
        if (factsCodes !== null) stageExtras["reason_codes"] = factsCodes;
        if (nextStage !== undefined) stageExtras["next_stage"] = nextStage;
        // 内核事实键提到顶层，与 raw_response 同名（约定第 4 条；例外 proposal_path←
        // iteration_proposal；另带在跑现场的步数三键——P-基4③ 的断言面）。键在
        // raw_response 里才挂（缺席不造 null；training_completion 判在跑时是显式 null）。
        // 救回重判通过时改按重判摘要的 raw_response 取（factsRaw——首判的 missing/excerpt
        // 不再顶在回执上误导）。
        if (factsRaw !== null) {
          for (const key of ["training_completion", "eval_state", "orchestration_block", "eval_round", "metrics_summary", "eval_outputs", "badcase_outputs", "badcase_excerpt", "steps_done", "steps_expected", "started_at"] as const) {
            if (key in factsRaw) stageExtras[key] = factsRaw[key];
          }
          if ("iteration_proposal" in factsRaw) stageExtras["proposal_path"] = factsRaw["iteration_proposal"];
        }
        // 建议卡事实（card_shown 语义照约定第 4 条：有人值守问过即真，无人值守/通道缺席
        // 或异常为假）；第 17 段没走到卡（没带建议/骨架现场/已通过）也如实标 false。
        if (proposalOutcome !== null) {
          stageExtras["card_shown"] = proposalOutcome.cardShown;
          if (proposalOutcome.cardAnswer !== undefined && proposalOutcome.cardAnswer !== "") stageExtras["card_answer"] = proposalOutcome.cardAnswer;
        } else if (args.stage === "iteration_proposal") {
          stageExtras["card_shown"] = false;
        }
      }
      if (stageLaunch !== null) {
        // 启动回执整体放键名下不平铺——直接展开会撞段回执自己的 exit_code/ok 语义
        stageExtras["launch_receipt"] = stageLaunch.receipt;
        const launchStarted = stageLaunch.receipt["started"] === true;
        stageExtras["started"] = launchStarted;
        stageExtras["card_shown"] = stageLaunch.cardShown === true;
        if (stageLaunch.cardAnswer !== undefined && stageLaunch.cardAnswer !== "") stageExtras["card_answer"] = stageLaunch.cardAnswer;
        if (launchStarted) {
          // ok 口径（主会话 2026-12-04 定）：训练已启动＝正常流程——ok 置真、段未通过的码
          // 仍在 reason_codes；不随段方法 exit 2 走（假失败会记外层失败账、触发连续失败升级）
          stageExtras["ok"] = true;
          stageExtras["next_stage"] = args.stage;
          stageExtras["note"] = `${String(stageLaunch.receipt["note"] ?? "")}。训练完成会叫醒，届时再调按段推进的 ${args.stage} 段确认完成并续跑`;
        } else {
          // 未起（卡上暂停/通道缺席/启动失败）：ok 保持段结果的假；指路＝内核补救行＋diagnose
          const launchNote = String(stageLaunch.receipt["note"] ?? "");
          const fixPart = entryFixLines.length > 0 ? `${entryFixLines.join("；")}；` : "";
          stageExtras["note"] = `训练未启动——${launchNote}${launchNote !== "" ? "；" : ""}${fixPart}失败诊断材料用训练工具的 diagnose 动作取（完整日志、启动命令、参数）`;
        }
      } else if (evalLaunch !== null) {
        // 启动回执整体放键名下不平铺（撞段回执自己的 exit_code/ok 语义）；P-修14：启动链
        // 失败时 error/note 提到顶层——真因的人话不再只盖在 launch_receipt 里（error 仍是
        // 冒号前的 base 码，完整码不进模型可见面＝D77 不推翻）
        stageExtras["launch_receipt"] = evalLaunch.receipt;
        const evalStarted = evalLaunch.receipt["started"] === true;
        stageExtras["started"] = evalStarted;
        stageExtras["card_shown"] = evalLaunch.cardShown === true;
        if (evalLaunch.cardAnswer !== undefined && evalLaunch.cardAnswer !== "") stageExtras["card_answer"] = evalLaunch.cardAnswer;
        if (evalStarted) {
          // ok 口径同第 14 段（主会话 2026-12-04 定）：评估已启动＝正常流程——ok 置真、段未
          // 通过的码仍在 reason_codes；结束叫醒已随执行体成功出口挂上（P-修12）
          stageExtras["ok"] = true;
          stageExtras["next_stage"] = args.stage;
          stageExtras["note"] = "评估编排已启动。评估完成会叫醒，届时再调按段推进的 checkpoint_eval 段看结果并续跑";
        } else if (typeof evalLaunch.receipt["error"] === "string") {
          stageExtras["error"] = evalLaunch.receipt["error"];
          stageExtras["note"] = String(evalLaunch.receipt["note"] ?? "");
        } else {
          // 用户在放行卡上暂停：ok 保持段结果的假；指路＝放行卡的话＋内核补救行＋再调本段
          const launchNote = String(evalLaunch.receipt["note"] ?? "");
          const fixPart = entryFixLines.length > 0 ? `${entryFixLines.join("；")}；` : "";
          stageExtras["note"] = `评估未启动（放行卡上暂停）——${launchNote}${launchNote !== "" ? "；" : ""}${fixPart}改好参数后带上配置路径再调本段`;
        }
      } else if (evalResultMissing && !evalConfigGiven) {
        // P-基25：没带评估配置——不调执行体不启动；点名列必填键与指路（不点专用工具名）
        stageExtras["ok"] = false;
        stageExtras["next_stage"] = args.stage;
        stageExtras["note"] = "评估还没跑过——本段需要评估服务配置（eval_config 参数，EvalServiceConfig/v1 JSON 文件路径）。配置里必填：run_id、base_model_name、tensor_parallel_size、gpu_memory_utilization、port、mm_processor；并发数 max_num_seqs 也建议写上。写好后带上配置路径再调本段（checkpoint_eval）";
      } else if (jointRun !== null) {
        // 第 16 段已跑联合分析并重判（P-修8）：通过＝ok 置真（口径同启动——救回是正常
        // 流程，不随首判 exit 2 记假失败账、触发连续失败升级）；仍不通过＝分析没跑成，
        // 执行体回执的原因（内核联合入口在评估标签缺席时 fail-closed）与内核补救行一起给
        if (rescuePassed) {
          stageExtras["ok"] = true;
          stageExtras["note"] = `坏例分析首判没过——已调内核联合分析入口补跑，报告与查看器落盘后重判本段通过；下一步调按段推进的 ${String(nextStage)} 段写迭代建议`;
        } else {
          const jointNote = String(jointRun.receipt["note"] ?? jointRun.receipt["error"] ?? "内核联合入口非零退出");
          const jointTail = typeof jointRun.receipt["stderr_tail"] === "string" ? String(jointRun.receipt["stderr_tail"]).trim().slice(-400) : "";
          stageExtras["note"] = `联合分析没跑成——${jointNote}${jointTail !== "" ? `（stderr 尾部：${jointTail}）` : ""}${entryFixLines.length > 0 ? `；${entryFixLines.join("；")}` : ""}；按原因处理后重调本段（badcase_analysis）`;
        }
      } else if (proposalOutcome !== null) {
        // 第 17 段建议卡分派（P-修10）：采纳＝落盘重判；改一改再出/先不采纳/卡被关/没作答/
        // 通道缺席＝不落盘，各按答案给下一手
        switch (proposalOutcome.decision) {
          case "adopt":
            if (rescuePassed) {
              stageExtras["ok"] = true;
              stageExtras["note"] = proposalOutcome.cardShown === true
                ? "建议已采纳落盘（analysis/iteration-recommendations.md，首行带来源标记），重判本段通过——流程走完"
                : `无人值守档：建议由 agent 自决采纳（不出卡），已落盘 analysis/iteration-recommendations.md 并重判通过——流程走完。建议全文：\n${proposalText}`;
            } else {
              stageExtras["note"] = `建议已按采纳落盘，但重判没通过——${entryFixLines.join("；")}；核对文件形态后带上建议文本再调本段（iteration_proposal）`;
            }
            break;
          case "revise":
            stageExtras["next_stage"] = args.stage;
            stageExtras["note"] = proposalOutcome.custom !== undefined && proposalOutcome.custom.trim() !== ""
              ? `用户在建议卡上选了「改一改再出」，修改意见：${proposalOutcome.custom.trim()}——按意见改好建议后带上建议文本再调本段（iteration_proposal）`
              : "用户在建议卡上选了「改一改再出」但没有说要改什么——问用户要改哪些地方，改完带上建议文本再调本段（iteration_proposal）";
            break;
          case "reject":
            stageExtras["note"] = "用户在建议卡上决定先不采纳——建议没落盘，等用户说下一步（改建议、换思路或就此收尾）";
            break;
          case "cancelled":
            stageExtras["next_stage"] = args.stage;
            stageExtras["note"] = "建议卡被关闭（取消）——建议没落盘；带上建议文本再调本段（iteration_proposal）重新出卡";
            break;
          case "no_pick":
            stageExtras["next_stage"] = args.stage;
            stageExtras["note"] = "建议卡上没给出明确选择——建议没落盘；问用户是采纳、要改还是先不采纳，改完带上建议文本再调本段（iteration_proposal）";
            break;
          case "no_channel":
            stageExtras["next_stage"] = args.stage;
            stageExtras["note"] = "建议卡通道不可用——建议没落盘。把建议全文呈给用户当面定夺，或修复卡通道后带上建议文本再调本段（iteration_proposal）";
            break;
        }
      } else if (stage17Blocked && proposalText === "") {
        // P-基14：没带 proposal——不出卡不落盘；指标摘要与坏例要点已在顶层事实键，这里给
        // 建议落点与「写一份、带上再调本段」
        stageExtras["next_stage"] = args.stage;
        stageExtras["note"] = "还没有迭代建议文件（建议落点 analysis/iteration-recommendations.md）。结合回执里的指标摘要（metrics_summary）与坏例报告要点（badcase_excerpt，完整报告与查看器见 badcase_outputs）写一份建议，写好后带上建议文本（proposal 参数）再调本段（iteration_proposal）";
      } else if (lateStage && args.stage === "iteration_proposal" && result.code === 0) {
        // 第 17 段通过＝流程走完（末段无下一段，next_stage 缺席）
        stageExtras["note"] = "迭代建议段通过——流程走完。下一轮训练可按建议调整后重新发起";
      } else if (lateStage && result.code === 2 && entryFixLines.length > 0 && kernelFace === null) {
        // 分支未接的段结果（第 15 段 blocked/waiting/running 三码与 deps 未注入形态；第 16/17
        // 段本轮仍主路；第 14 段 running）——补救行上 note（rejections 里有原文，这里给可读面）
        stageExtras["note"] = entryFixLines.join("；");
      } else if (lateStage && result.code === 0 && nextStage !== undefined) {
        stageExtras["note"] = `${STAGE_BUSINESS[args.stage] ?? args.stage}段完成——下一步调按段推进的 ${nextStage} 段继续`;
      }
      return asToolValue({
        stage: args.stage,
        run_id: args.run_id,
        workspace_path: workspacePath,
        run_dir: runDir,
        // E3 补：落点形态对账（canonical＝内核 RunLayout v1 形态；legacy＝<wp>/runs 旧形态）
        run_dir_layout: resolvedRun.layout,
        // D3：training_prep 段必须说清"启动件有没有生成、装配是显式还是自动"——否则现场只能
        // 靠 ls 三个目录才发现 launch/train.sh 不存在（本轮真机即如此，训练因此没能拉起）。
        ...(args.stage === "training_prep"
          ? (() => {
              const artifacts = launchArtifactsOf(runDir);
              return {
                assemble_auto: assembleDecision.source,
                assemble_effective: assembleDecision.assemble,
                ...(docTypeIgnored ? { doc_type_ignored: `本次显式装配，已忽略单据类型 ${docType}` } : {}),
                launch_artifacts: artifacts,
                ...(artifacts.present || !(result.code === 0)
                  ? {}
                  : {
                      launch_next:
                        artifacts.reason === "variants_slots_absent"
                          ? "上游产物缺席——variants 槽位 0 个（构造段产物未落位）：先完成 candidate_build 段产出 data/variants/<doc>/train.jsonl 槽位，再重跑本段（槽位 0 时 assemble 无输入，跑了也不产启动件）"
                          : "启动件尚未生成——再跑一次训练准备（不带单据类型）完成装配，然后用按段推进的 training_run 段启动",
                    }),
                // 倍率与随机种子（本次装配且成功才生效；没生效时写明原因）
                ...oversampleReceiptOf({ assembling: assembleDecision.assemble, assembled: result.code === 0, runDir, plan: assemblePlan, seed: assembleParams.seed }),
              };
            })()
          : {}),
        ok: result.code === 0,
        exit_code: result.code,
        // C1'：审批决定来源上回执（agent/用户可见——账面如实，不伪装 owner 决定）
        approval_decided_by: approvalDecidedBy,
        // 询问闸：本次权限档 + 内核渲染的判定报告（「怎么执行 → 得到什么结果」，
        // 与内核 <run>/analysis/decisions/decisions.jsonl 同源；旧内核无该块＝省略键）。
        access_mode: accessMode,
        ...decisionReportKeys(summary),
        segment_fact_recorded,
        session_bound,
        ...(fact_segment !== null ? { fact_segment } : {}),
        // D24h：账本 approval_id 回传（解析失败/缺席省略键——typert lossless 拒 undefined 键）
        ...(approvalEntryId !== undefined ? { approval_entry_id: approvalEntryId } : {}),
        // StageIoContract C3/C4：链视图+缺件修复指令（内核 io_projection_of 单源生成，
        // 本层零解释透传；旧内核无该键＝省略降级）。
        ...(summary !== null && typeof summary === "object"
              && (summary as Record<string, unknown>)["io_projection"] !== undefined
            ? { io_projection: (summary as Record<string, unknown>)["io_projection"] }
            : {}),
        // A-E14b：base_model 对账值（explicit＝显式下传优先；对端摘要携带 source 时透传）
        ...(baseModelSourceOf(baseModelPassedDown, summary) !== undefined ? { base_model_source: baseModelSourceOf(baseModelPassedDown, summary) } : {}),
        // D89：分组方案标注（仅 experiment_setup 段）——「缺省不静默」：显式给标注 explicit，
        // 未给标 undeclared——内核无内置预设，分组唯一来源是 field-config 的 group 键
        // （可见、可对账；其它段不加两键）
        ...(args.stage === "experiment_setup"
          ? {
              grouping_preset: groupingPreset !== "" ? groupingPreset : null,
              grouping_preset_source: groupingPreset !== "" ? "explicit" : "undeclared",
            }
          : {}),
        // D90：构造参数来源（仅 experiment_setup 段）——分组与增强「谁定的」必须可对账：
        // 完全权限档下审批已免，这一行就是唯一凭据（user＝卡上选定；agent＝代决，无人确认）。
        ...(args.stage === "experiment_setup" && constructionDecidedBy !== undefined
          ? {
              construction_decided_by: constructionDecidedBy,
              // A2：作答原文一并回传（纯数据，不解读——语义理解归 agent，AGENTS.md 硬约束 8）。
              ...(constructionCardAnswers !== undefined && constructionCardAnswers.length > 0
                ? { construction_card_answers: constructionCardAnswers }
                : {}),
            }
          : {}),
        // 看图通道（仅候选构造段）：把「只导出了清单」与「已交判读件」两态如实回传，
        // 模型据此决定是继续看图还是直接跑正式构造。
        ...(args.stage === "candidate_build" && visualSummary !== undefined
          ? { visual: visualSummary }
          : {}),
        // D99：负样本带标注（仅 experiment_setup 段）——「缺省不静默」同 D89：显式给标
        // explicit，未给按构造器常量带标注 kernel_default（值与来源两侧可对账；其它段不加两键）
        ...(args.stage === "experiment_setup"
          ? {
              negative_ratio_target: negativeRatioTarget !== "" ? negativeRatioTarget : NEGATIVE_RATIO_DEFAULT_BAND,
              negative_ratio_target_source: negativeRatioTarget !== "" ? "explicit" : "kernel_default",
            }
          : {}),
        // E3：预算五参终值与来源（仅 experiment_setup 段五键恒在场——「缺省不静默」：
        // unspecified 如实标注、值未定＝null 呈现不造缺省值；其它段零键）
        ...(args.stage === "experiment_setup" && tokenParams !== undefined
          ? {
              max_total_tokens: tokenParams.values.max_total_tokens ?? null,
              max_total_tokens_source: tokenParams.sources["max_total_tokens"] ?? "unspecified",
              cutoff_len: tokenParams.values.cutoff_len ?? null,
              cutoff_len_source: tokenParams.sources["cutoff_len"] ?? "unspecified",
              max_model_len: tokenParams.values.max_model_len ?? null,
              max_model_len_source: tokenParams.sources["max_model_len"] ?? "unspecified",
              image_min_pixels: tokenParams.values.image_min_pixels ?? null,
              image_min_pixels_source: tokenParams.sources["image_min_pixels"] ?? "unspecified",
              image_max_pixels: tokenParams.values.image_max_pixels ?? null,
              image_max_pixels_source: tokenParams.sources["image_max_pixels"] ?? "unspecified",
            }
          : {}),
        // E4-乙（改动 1）＋E5·H1 D139：training_overrides 逐键终值与来源（仅 training_prep 段
        // 九键恒在场——无终值键 value=null＋convention）。注入通路已改段命令 argv 直传
        // （内核 b10 接线）——E4-乙补的 training_overrides_json＋training_overrides_next_step
        // （指引经 atf_scratch_exec 直调生成器）主路径撤销；delivery 键＋兼容说明保留（零
        // 指令性措辞——模型可见面不导流任何二次注入步骤）。
        ...(args.stage === "training_prep"
          ? { visible_devices: visibleDevices === "" ? null : visibleDevices, visible_devices_source: visibleDevicesSource }
          : {}),
        // 字段清单确认结果（register 段即时确认）——**必须进回执**：
        // 否则 agent 不知道用户只确认了哪几个字段，后续还会按 17 个字段往下走
        // （真机发现：用户在卡上只留了 awb/shipper，agent 的回复里完全没提这件事）。
        // 字段确认结果回执里附「写字段配置的正确姿势」——这是系统知识，
        // 不能让 agent 靠试错发现（真机代价：裁 fields 表达「只训几个」，
        // 发布段字段对账与映射覆盖两道闸全过不去，最后读内核源码才悟出来）。
        ...(fieldChoiceSummary !== undefined
          ? {
              field_choice: {
                ...fieldChoiceSummary,
                config_advice:
                  "写字段配置时：fields 要声明**标注全量**（标注里出现的每个字段都要有），"
                  + "本次不训练的字段列进 training_excluded_fields —— 训练只跑未排除的那些，"
                  + "契约仍覆盖全部字段。不要用「裁 fields」表达「只训几个」：那样契约覆盖不了"
                  + "标注里的原字段，发布段会拦（字段对账与标注映射覆盖两道闸）。",
              },
            }
          : {}),
        // 分组节（跑完后重读本次产物——卡面与回执同一渲染单源）
        ...(args.stage === "experiment_setup"
          ? { grouping_section: renderGroupingSection(readExperimentGrouping(runDir), fieldNameMapOf(runDir)) }
          : {}),
        // 根治刀（1113）：内核 grouping_template 原样透传（results[].raw_response 层——
        // 与回放断言同层、与内核 record() 序列化同构）——分组候选模板单源=内核
        // proposal_template 机械生成（字段集=实验门锁定闭集），harness 只透传不拼装，
        // agent 出分组卡前即得可照抄全集序（罗列动作从 agent 消失）。
        ...(args.stage === "experiment_setup" && groupingTemplateOf(summary) !== undefined
          ? { grouping_template: groupingTemplateOf(summary) }
          : {}),
        // C2：分组四态回执（grouping_source／grouping_decision）＋分组表（两档都必须有，
        // agent 可原样贴到对话）＋内核判不合格时的 errors 原文
        ...(args.stage === "experiment_setup" && groupingFace !== undefined
          ? {
              grouping_source: groupingFace.source,
              grouping_decision: groupingFace.decision,
              grouping_candidate_name: groupingFace.candidate_name,
              grouping_note: groupingFace.note,
              // 用户在卡上自述的原话（vendor 原样给出）；无则 null。
              grouping_user_words: groupingFace.user_words ?? null,
              ...(groupingFace.evidence !== null ? { grouping_evidence: groupingFace.evidence } : {}),
              ...(groupingFace.groups.length > 0
                ? { grouping_report: renderGroupingReportMarkdown(groupingFace.groups, groupingFieldNames) }
                : {}),
            }
          : {}),
        ...(groupingKernelErrors !== null ? { grouping_errors: groupingKernelErrors } : {}),
        ...(pixelPairException !== undefined ? { pixel_pair_exception: pixelPairException } : {}),
        ...(args.stage === "training_prep" && trainingOverrides !== undefined
          ? {
              training_overrides_resolution: Object.fromEntries(
                TRAINING_OVERRIDE_KEYS.map((key) => [
                  key,
                  {
                    value: trainingOverrides.values[key] ?? null,
                    source: trainingOverrides.sources[key] ?? "convention",
                  },
                ]),
              ),
              training_overrides_delivery: Object.keys(trainingOverrides.passDown).length > 0 ? "segment_argv" : "none",
              training_overrides_note:
                "训练参数终值已随本段命令直接下传内核（convention 态除外——缺省单源在内核）；历史版本曾要求把训练参数 JSON 另行注入生成器，该要求已随段命令直传下线，本段完成后无需任何后续注入步骤",
            }
          : {}),
        // E5·H3 D140：训练输出目录终值（仅 training_prep 段——段执行后重读盘上
        // IterationConfig 优先〔内核产出单源〕，缺席按内核 ADR-0005 run 布局预期呈现）。
        ...(args.stage === "training_prep"
          ? (() => {
              const outDir = trainingOutputDirOf(runDir);
              return { output_dir: outDir.outputDir, output_dir_source: outDir.source };
            })()
          : {}),
        ...(overridesIgnored ? { training_overrides_ignored: true, training_overrides_note: "training_overrides 仅 training_prep 段消费——本次忽略（段外传参不报错，argv 零追加）" } : {}),
        // E10b：聚类证据三键透传（内核摘要携带时）——「为什么没开/为什么开」的解释面
        ...(styleClusterStateOf(summary) !== undefined ? { style_cluster_state: styleClusterStateOf(summary) } : {}),
        // E10d：内核拒绝的 user_message 原样透传（不加工不拼接）；聚类状态拒绝未携带时
        // 按业务语言兜底并标注来源 fallback
        ...(userMessageOf(summary) !== undefined ? { user_message: userMessageOf(summary) } : {}),
        ...(userMessageOf(summary) === undefined && styleClusterRejectionOf(rejections)
          ? { user_message: STYLE_CLUSTER_USER_MESSAGE_FALLBACK, user_message_source: "fallback" }
          : {}),
        ...(summary !== null ? { summary } : {}),
        ...(result.code === 2 && rejections !== null
          ? {
              rejections,
              // D257②:rejections 在场不等于失败原因齐全——段可能在候选校验之外
              // 失败(产物生成期),内核 stderr/stdout 尾随回执透传,agent 不再翻日志考古。
              kernel_stderr_tail: result.stderr.slice(-2000),
              ...(result.stdout.trim() !== "" ? { kernel_stdout_tail: result.stdout.trim().slice(-1000) } : {}),
            }
          : {}),
        // exit 2 且无摘要：最常见是「命令参数内核不认」——argparse 会直接 exit 2 且零写入，
        // 报错只在 stderr。原实现把手里的 stderr 丢掉、只回一句「摘要未含 rejections 原文」，
        // 现场导致 agent 读内核源码 15 分钟仍定位不到（真凶是 --grouping-proposal 未接线）。
        ...(result.code === 2 && rejections === null
          ? {
              note:
                "内核拒绝，但没拿到可采纳的摘要——两种常见成因：①命令参数内核不认（argparse 直接 exit 2、零写入）；"
                + "②落盘摘要的 run_id/stage 与本段不符被丢弃。内核原始输出见 kernel_stderr / kernel_stdout_tail：按它定位，不要靠猜或读源码。",
              kernel_stderr: result.stderr.slice(-2000),
              ...(result.stdout.trim() !== ""
                ? { kernel_stdout_tail: result.stdout.trim().slice(-1000) }
                : {}),
            }
          : {}),
        // E10d：聚类状态拒绝的回流指引（把 user_message 原样告知用户，不展示内部选项名）
        ...(result.code === 2 && styleClusterRejectionOf(rejections) ? { note: STYLE_CLUSTER_REJECTION_NOTE } : {}),
        ...(promptChoiceSummary !== undefined ? { prompt_choice: promptChoiceSummary } : {}),
        ...(result.code === 3 || result.code === null
          ? { stderr_tail: result.stderr.slice(-2000), note: "环境错误（exit 3）——零写入；核管线环境（python 依赖/数据在位）后重试" }
          : {}),
        // 1113 实锚:内核段内未捕获异常 exit 1（如 PosixPath 不可 JSON 序列化），stdout 空、
        // summary=null——不落任何分支,回执裸 ok:false 连 stderr 都不给,agent 被迫翻 run
        // 目录日志考古。exit 1 与 exit 3 同属异常/环境形态:stderr 栈投影+修复指令
        // （报错即修复指令元规则;栈尾最后一行 TypeError/Exception 即真因）。
        ...(result.code === 1
          ? {
              stderr_tail: result.stderr.slice(-2000),
              error: "kernel_exception_exit_1",
              note:
                "内核段内未捕获异常（exit 1）——大概率零写入。真因=stderr 栈的最后一行"
                + "（TypeError/Exception 行），按它定位；常见成因：产物 document 混入非 JSON 类型"
                + "（如 Path 未转字符串）、段内前置产物形态漂移。不要靠猜或读源码。",
            }
          : {}),
        ...(summary === null && result.code === 0 ? { note: "段命令成功退出但无 JSON 摘要输出", stdout_head: trimmed.slice(0, 2000) } : {}),
        // 批次 R H1-3：内核错误码人话回流（提前接线——token_budget_missing /
        // token_budget_inconsistent:<detail> / token_gate_not_configured 构造期码命中即转
        // 人话 note（覆盖上方笼统 note——更具体的用户文案优先）；未命中＝既有 note 不变。
        // D77：完整码不进模型可见返回体——模型照抄进散文即用户可见；对账面＝scratch 观测账。
        ...(kernelFace !== null ? { note: kernelFace.note } : {}),
        ...(fieldConfigError !== null ? { field_config: fieldConfigError } : {}),
        // F14：label_qc 阻断 → 续跑指路（同 run 裁决后重跑，不得新建 run）
        ...labelQcResumeHintOf(args.stage, result.code),
        // 入口并一：后四段回执的新键（reason_codes/next_stage/事实键/启动事实/note 指路——
        // 放在全部既有键之后，段通过与启动场景的 ok/note 覆盖在此生效）
        ...stageExtras,
      });
    },
  }) as unknown as { execute: (args: Record<string, unknown>, exec: unknown) => Promise<Record<string, unknown>> };
  // F6：回执挂用户面三句话（user_summary）＋连续失败升级——用户不必靠 agent 转述；
  // 回执内容零改写，只增键（decorateOutcome 口径）。
  const runStage = tool.execute.bind(tool);
  return {
    ...tool,
    execute: async (args: Record<string, unknown>, exec: unknown) => {
      const receipt = await runStage(args, exec);
      const ok = !receiptIsFailure(receipt);
      // D184/D188:报告呈现进会话流(markdown+文件链接,不依赖 agent 转述)——
      // label_qc 质检报告(必做流程不问句,呈现+建议即推进);
      // training_prep 构造报告(行数组成+JSONL 样例+报告链接)。
      try {
        const stage = String(args["stage"] ?? "");
        const wsRoot = typeof args["workspace_path"] === "string" ? String(args["workspace_path"]) : "";
        const execCwd = (exec as { agent?: { session?: { header?: { cwd?: unknown } } } })?.agent?.session?.header?.cwd;
        const effectiveWs = wsRoot !== "" ? wsRoot : (typeof execCwd === "string" ? execCwd : "");
        if (stage === "label_qc" && effectiveWs !== "") {
          // D184 重做(owner 复述定稿):逐项裁决卡——原生问题卡承载标签分析报告
          // +处理建议,每项决定用户在卡上做(必做流程不问做不做);卡上选择=
          // user_confirmed 凭据,落 label-qc-decisions 账本供 resolve 直通比对。
          const counts = firstResultKeyOf(receipt, "counts") as Record<string, unknown> | undefined;
          const pending = counts !== undefined ? Number(counts["pending"] ?? 0) : 0;
          if (pending > 0) {
            const qcSvc = ctx.get("userQuestions") as FormAskService | undefined;
            const docTagQc = String(args["doc_type"] ?? "");
            const report = await readLabelQcReportFlat(effectiveWs, docTagQc, receipt);
            if (qcSvc !== undefined && typeof qcSvc.ask === "function" && report !== null) {
              // 轮三时序修正:检测完不立即弹裁决卡(无分析支撑的第一问退役)。
              // 唯一确认面=atf_label_qc_resolve 执行前的 D192 确认卡(agent 看图
              // 分析的结论随 decisions 上卡,用户确认即凭据落账);此处只指路。
              receipt["label_qc_decisions"] = {
                asked: false,
                // D277 汇总纪律+D279 事实修正分流(owner 1111):机械裁决项全部检查
                // 完成后一次性汇总提交(不分批多次调用);看图核查 issue 项(标注抄录
                // 误差类)不进 resolve——走核查件 resolution 通路(内核自动修正+留痕,
                // 无需用户卡)。
                note: `待裁决 ${String(pending)} 项——**UI 确认优先**（owner 1117 裁 M5②）:pending 待裁决项已由 inspect 挂卡/确认卡直接呈现给用户（卡即裁决——用户卡上逐项确认后凭据落 user_confirmed，内核重跑本段即按凭据落账,零模型大调用依赖）。仅当卡面未出/用户要求经你转达时才调 atf_label_qc_resolve:支持**快捷形态**（短数组按 pending 序逐项给处置码如 ["keep_both","no_action"],或 {"item":<1-based 序号>,"d":"<处置码>"} 子集指定,内核从报告派生全量结构——1117-2 塌缩事件回归锚）。看图核查发现的标注抄录误差类 issue 不进本工具——在核查件该条目带 resolution(set_value+field/page/old_value/new_value/basis)交内核自动修正+留痕,无需用户卡`,
              };
            } else {
              receipt["label_qc_decisions"] = { asked: false, note: "卡通道缺席或报告不可读——按回执指路文案走标注质检逐项流程" };
            }
          }
        }
        //         // D209(e2e 轮实锚,owner 反验收):版式聚类结果上用户面——簇数/单页簇/
        // 布局参考簇数只在回执 json 里沉底不算披露;切分被拦时用户更要看到
        // 「为什么拦」的聚类事实(layout_recluster_hint 全量呈现)。
        if (stage === "family_split") {
          const hint = firstResultKeyOf(receipt, "layout_recluster_hint") as Record<string, unknown> | undefined;
          if (hint !== undefined) {
            const hintLines = [
              `- 目录簇数：${String(hint["source_clusters"] ?? "?")}（单页簇 ${String(hint["source_single_page_clusters"] ?? "?")}）`,
              `- 布局口径参考簇数：${String(hint["layout_clusters"] ?? "?")}（可分层页 ${String(hint["layout_minable_pages"] ?? "?")}/${String(hint["pages"] ?? "?")}）`,
              ...(Array.isArray(hint["how_to_fix"])
                ? (hint["how_to_fix"] as string[]).map((fix) => `- 改法：${fix}`)
                : []),
            ].join("\n");
            projectUserNotice(exec as { deferContext?: (context: unknown) => void } | undefined, {
              conclusion: `版式聚类对账（目录划分碎片化，布局口径显著更少簇）：\n${hintLines}`,
              stage: "family_split",
              next: "版式划分权威在你——合并相近小类重切或维持目录口径:经原生卡/选项卡确认后生效（聊天文本答复不构成放行凭据,#13 统一问询通道）",
            });
          }
        }
        // 批 5 3b/3c:聚类路线待答——内核 style_split 段回执携带 cluster_route_choice
        // (state=pending,两条产品路线分叉=真决策点,owner 2026-11-16 裁定)→ 原生
        // 选项卡问用户(#13 统一问询通道,分组卡同款);应答直写内核决策账本
        // cluster-choice.json(source=user_selected,#33 用户决定凭据;单源路径=
        // answer_ledger),回执附应答事实与重跑指路。卡通道缺席=回执原样带指路
        // (聊天转述兜底),零越权代答。
        if (stage === "style_split") {
          const scs = firstResultKeyOf(receipt, "style_cluster_state") as Record<string, unknown> | undefined;
          const pendingChoice = scs !== undefined && typeof scs === "object"
            ? (scs["cluster_route_choice"] as Record<string, unknown> | undefined)
            : undefined;
          if (pendingChoice !== undefined && pendingChoice["state"] === "pending") {
            const ledger = typeof pendingChoice["answer_ledger"] === "string" ? String(pendingChoice["answer_ledger"]) : "";
            const rawOptions = Array.isArray(pendingChoice["options"]) ? (pendingChoice["options"] as unknown[]) : [];
            const optionRows = rawOptions
              .map((entry) => (entry !== null && typeof entry === "object" ? entry as Record<string, unknown> : undefined))
              .filter((entry): entry is Record<string, unknown> => entry !== undefined);
            const options = optionRows.map((entry) => ({
              label: String(entry["label"] ?? entry["id"] ?? ""),
              description: "",
            }));
            const choiceSvc = ctx.get("userQuestions") as FormAskService | undefined;
            if (choiceSvc !== undefined && typeof choiceSvc.ask === "function" && ledger !== "" && optionRows.length === 2) {
              try {
                const answered = await choiceSvc.ask({
                  questions: [{
                    id: "cluster-route-choice",
                    question: String(pendingChoice["question"] ?? "这批素材要不要按版式聚类后再划分训练/测试集?"),
                    header: "版式聚类",
                    detail: "两条路线:\n· 按版式聚类:同版式归同簇,簇内等比例分层切分(两侧均含各版式样本)\n· 不聚类:每页各自成类,按全数据随机切分",
                    options,
                    multiSelect: false,
                  }],
                  agent: (exec as { agent?: unknown }).agent,
                  signal: (exec as { signal?: unknown }).signal,
                });
                const firstAnswer = answered.answers[0];
                const selectedLabel = firstAnswer !== undefined ? (firstAnswer.selected[0] ?? "") : "";
                const selectedRow = optionRows.find(
                  (entry) => String(entry["label"] ?? entry["id"] ?? "") === selectedLabel
                    || String(entry["id"] ?? "") === selectedLabel);
                const choice = selectedRow !== undefined ? String(selectedRow["id"] ?? "") : "";
                if (choice === "cluster" || choice === "no_cluster") {
                  mkdirSync(dirname(ledger), { recursive: true });
                  writeFileSync(ledger, JSON.stringify({
                    schema_version: "ClusterChoice/v1",
                    choice,
                    source: "user_selected",
                    note: "聚类路线选项卡应答(批 5 真决策点,用户卡上选定)",
                  }, null, 1) + "\n", "utf8");
                  receipt["cluster_route_answered"] = {
                    choice,
                    source: "user_selected",
                    ledger,
                    note: "用户已在选项卡选定聚类路线并落账 cluster-choice.json——重跑 style_split 段即按所选路线推进(账本直读,勿重复提问)",
                  };
                } else {
                  receipt["cluster_route_answered"] = {
                    asked: true,
                    note: "选项卡应答未落选定(未选提交/自由输入)——把用户原话带回确认两条路线(按版式聚类/不聚类随机切分)后重跑本段",
                  };
                }
              } catch (cause) {
                receipt["cluster_route_answered"] = {
                  asked: false,
                  note: `选项卡应答失败(${String(cause).slice(0, 120)})——聚类路线仍待用户选择,改在聊天里转述两条路线后按答案重跑本段`,
                };
              }
            } else if (optionRows.length === 2) {
              receipt["cluster_route_answered"] = {
                asked: false,
                note: "选项卡通道缺席——聚类路线待用户选择:向用户转述两条路线(①按版式聚类:同版式归同簇,簇内等比例分层切分——两侧均含各版式样本;②不聚类:一页一类全数据随机切分),按答案带 --auto-style-cluster on/no_cluster 重跑本段",
              };
            }
          }
        }
        if (stage === "training_prep" && ok) {
          const report = firstResultKeyOf(receipt, "construction_report") as Record<string, unknown> | undefined;
          if (report !== undefined) {
            const countsRaw = report["variants_counts"] as Record<string, unknown> | null | undefined;
            const kindCounts = (countsRaw?.["kind_counts"] ?? {}) as Record<string, number>;
            const docTag = String(args["doc_type"] ?? "");
            const kindLines = Object.entries(kindCounts).map(([kind, n]) => `- ${kind}：${String(n)} 行`).join("\n");
            const analysisPath = typeof report["analysis_report"] === "string" ? report["analysis_report"] : "";
            const jsonlPath = typeof report["train_jsonl"] === "string" ? report["train_jsonl"] : "";
            let sampleLine = "";
            if (jsonlPath !== "") {
              try { sampleLine = readFileSync(jsonlPath, "utf8").split("\n")[0] ?? ""; } catch { /* 样例缺席不阻断 */ }
            }
            projectUserNotice(exec as { deferContext?: (context: unknown) => void } | undefined, {
              conclusion: `数据构造报告${docTag !== "" ? `（${docTag} 类）` : ""}：共 ${String(report["train_rows"] ?? "?")} 行训练样本\n${kindLines}` + mode5DisclosureOf(countsRaw)
                + (sampleLine !== "" ? `\nJSONL 样例（首行截断）：\n\`${sampleLine.slice(0, 300)}\`` : ""),
              stage: "training_prep",
              next: analysisPath !== "" ? `[查看完整构造分析报告](${analysisPath})` : "构造完成，进入启动前检查",
            });
          }
        }
      } catch { /* 报告呈现失败不阻断段回执 */ }
      const escScope = `${String(args["stage"] ?? "")}:${typeof args["doc_type"] === "string" ? String(args["doc_type"]) : ""}`;
      const escKey = escalationKeyOf(sessionIdOfExec(exec) ?? null, "atf_pipeline_stage", escScope);
      const hadEscalation = escalationFiredOf(escKey);
      const decorated = decorateOutcome(
        receipt,
        sessionIdOfExec(exec) ?? null,
        "atf_pipeline_stage",
        ok,
        stageUserSummaryOf(receipt, ok, String(args["stage"] ?? "")),
        // P1-8:按段+doc 分键计数——ci 的失败不连带 bl 提前「连续两次」升级
        escScope,
      );
      // C4.1（子切片 4）：自愈对账——上一轮升级、本轮成功=补发作废对冲（append-only 流的撤回形态）
      if (ok && hadEscalation) {
        clearEscalation(escKey);
        projectUserNotice(exec as { deferContext?: (context: unknown) => void } | undefined, {
          conclusion: `${String(args["stage"] ?? "")} 段已自愈成功——前述「连续两次没成功」提醒作废，无需处理`,
          stage: String(args["stage"] ?? ""),
          next: "继续后续段即可",
        });
      }
      if (decorated.escalate_to_user === true) {
        // C4.1：文案与真实可介入性挂钩——凭据/白名单/审批类=owner 决定才能解（强文案）；
        // 缺件/参数/schema 类=agent 可自愈（软文案；自愈成功会对冲作废——1112 实锚 13 条假告警的修正）
        // 批 5 3c:码级三分表主判(need_user=强文案;self_heal/record=软文案+自愈
        // 对冲;越集默认呈人 fail-closed)——文案正则主判退役(1112 稀释形态终结)。
        const ownerNeeded = receiptNeedsUser(receipt as Record<string, unknown>);
        const summary: UserSummary = {
          ...decorated.user_summary,
          next: ownerNeeded
            ? "连续两次没成功——需要你介入：缺失条件属于凭据/白名单/审批类（只有你能决定），看一眼回执"
            : "连续两次没成功——我先按回执缺的条件继续处理；若最终卡住会再向你报告（你也可以随时说换做法）",
        };
        decorated.user_summary = summary;
        // 升级是「必须被看见」的一条：直接进会话流（不依赖 agent 转述）
        projectUserNotice(exec as { deferContext?: (context: unknown) => void } | undefined, summary);
      }
      // D223(lossless 吞单):装饰链(label_qc_decisions/聚类披露/分组行/escalate 等)
      // 在早期 asToolValue 之后改写回执,出口必须再清洗一次——否则夹带的 undefined
      // 会让 vendor snapshotToolValue 拒收整张段回执(ToolOutputError)。
      return asToolValue(decorated);
    },
  };
};


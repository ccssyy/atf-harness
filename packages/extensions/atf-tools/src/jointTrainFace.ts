/**
 * atf_joint_train——单 run 槽位联合训练唯一入口（E8 第二批重写；内核 pin v0.7.25b12）。
 *
 * E8 裁定 A 形态（一个 run、N 个 <doc> 槽位）：本工具＝「一张确认卡 → 内核 assemble
 * （walkthrough training_prep --assemble）→ atf_run_training 同一执行函数」——类数据
 * 全在本 run 的单据槽位里（每类各跑 data-prep 段产出），无跨 run 收集、无 target run
 * 落点概念、不出现旧 datasets/field_specs 参数面（旧「每类一个 run_id」形态整链退役）。
 *
 * 执行链（内核 b12 只读面取证 2026-10-25）：
 * - 槽位枚举单源＝atf-ui/src/docSlots.ts listDocSlots（全仓唯一路径表——与 server
 *   段灯/发布确认同一读侧；禁第二套实现）。卡前快败四态（零产物零审批零 spawn）：
 *   run 解析不到／槽位缺失／某类槽位 train.jsonl 为空／倍率非法（值与键集）＋seed 形态。
 * - assemble＝atf_pipeline_stage 工具执行函数直调（stage=training_prep＋assemble=true，
 *   base_model_family 非缺省才透传；argv/审批/摘要/事实轨/绑定全在 pipelineFace 单源，
 *   本工具零复制段调用面）。内部段审批（atf_pipeline_stage）由本卡承接（allowed-once），
 *   其余审批请求与 user-questions 双启请示等非审批闸原样透传真实服务。
 * - 倍率（oversample 按类，缺省全 1）：内核 builder 无倍率旗标（b12 assemble 链同），
 *   倍率由本工具确定性落地（E4-乙先例 applyJointOversample——行级账驱动的原序复制，
 *   行内容逐字不动；倍率全 1 零改动直通）。倍率账注记 harness-oversample.json（无时间
 *   戳——同 seed/倍率重跑逐字节稳定）。seed 为 harness 侧记账面（b12 assemble 链不透传
 *   builder --seed——如实注记不冒充内核 plan 字段）。
 * - 训练直调＝buildRunTrainingTool 的 execute 原样执行（DRY_RUN 校验/prelaunch 检查/
 *   端口预检/GPU 排队/双启请示/探活进料全链零复制）；train_sh＝本 run assemble 产物
 *   launch/train.sh（不再是调用参数）；内部段审批与启动确认卡由本卡承接（见 innerCtx）。
 * - run 落点单源＝resolvePipelineRunDir（与 atf_pipeline_stage 同一决定者：canonical
 *   <wp>/workspace/runs/<run_id> 在场即用，否则 legacy <wp>/runs/<run_id>；软链拒）；
 *   workspace_path 必填（E3 同裁——内核贯通 workspace 根，不做 env 隐式缺省）。
 * E8b·H2（内核 b13 docs[] 对齐）：已登记单据清单读侧＝docSlots runDocRegistry（run.json
 *   docs[] 优先，缺键目录探测标 legacy，形态非法 fail-closed）；卡前新增「已登记 vs 已备
 *   槽位」集合比对快败 joint_docs_slots_mismatch——防「登记两类只装配一类」的静默漏类。
 *   装配面（内核 assemble 槽位枚举）与 docs[] 是两个事实面（已备数据 vs 已登记清单），
 *   本工具校验两面前置，不合并不重写内核准入。
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { ChoiceAskQuestion, FormAskService } from "./confirmFace.js";
import { isAbsolute, join } from "node:path";
import { createHash } from "node:crypto";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { asToolValue, renderAsJsonText } from "./schemaTranslate.js";
import { approvalDeniedResult, buildApprovalReason, requestApproval, type ApprovalFace } from "./approvalFace.js";
import { buildRunTrainingTool, type TrainingToolsConfig } from "./trainingFace.js";
import { buildPipelineTool, resolvePipelineRunDir } from "./pipelineFace.js";
import { resolveRunSubdir } from "@atf/dsh-atf-core";
import { listDocSlots, countJsonlRows, runDocRegistry } from "../../atf-ui/src/docSlots.js";
import { listRegistryRecords, resolveDshHome } from "../../../../src/core/workspace/workspaceRegistry.js";
import { formatRowCount } from "../../atf-ui/src/jointTrainState.js";
import type { RegistryWorkspaceSeed } from "../../atf-ui/src/server.js";

/** 内核 assemble 合并账文件名（data/variants 根·v3；v2 存量 prep/variants 只读兼容——
 *  b12 assemble 产物，行级账驱动倍率复制）。 */
export const JOINT_MANIFEST_FILENAME = "merge_manifest.json";
/** harness 侧倍率账注记（与内核合并账并列，不改写内核产物）。 */
export const JOINT_OVERSAMPLE_NOTE_FILENAME = "harness-oversample.json";

// ── oversample 确定性倍率复制（纯函数——E4-乙先例，测试锚）──

export interface JointOversampleOutcome {
  ok: boolean;
  /** 复制后全文（倍率全 1＝原文直通，逐字节一致）。 */
  text: string;
  /** false＝全 1 直通（train.jsonl 零改动——sha 不变）。 */
  changed: boolean;
  final_rows: number;
  error?: "joint_oversample_failed";
  note?: string;
}

/** 行级账驱动的倍率复制：manifest rows[].row_index ↔ train.jsonl 非空行序一一对应，
 *  每行按其 doc_type 的倍率原序重复 ratio 次；行内容逐字不动、行序确定性（同输入同
 *  倍率 → 行数与 sha 稳定）。账与文件行数不一致＝fail-closed 拒绝。 */
export const applyJointOversample = (
  trainText: string,
  rows: ReadonlyArray<{ row_index?: unknown; doc_type?: unknown }>,
  ratios: Readonly<Record<string, number>>,
): JointOversampleOutcome => {
  const lines = trainText.split("\n").filter((line) => line.trim() !== "");
  if (lines.length !== rows.length) {
    return {
      ok: false, text: trainText, changed: false, final_rows: lines.length,
      error: "joint_oversample_failed",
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
        error: "joint_oversample_failed",
        note: "行级账存在缺 row_index/doc_type 的坏行——fail-closed 不改写",
      };
    }
    const ratio = ratios[docType] ?? 1;
    for (let i = 0; i < ratio; i += 1) out.push(line);
  }
  return { ok: true, text: `${out.join("\n")}\n`, changed: true, final_rows: out.length };
};

// ── 工具构造 ──

export interface JointTrainToolsConfig {
  runsRoot: string;
  logDir: string;
  /** 内核仓根（透传给「启动训练」执行函数——登记放行记录的命令所在）。 */
  kernelDir: string;
  /** 段命令（atf_pipeline_stage 装配面同源注入——assemble 直调执行面）。 */
  pipelineCommand: string;
  pipelineTimeoutMs: number;
  /** 训练直调用（与 atf_run_training 同一执行函数——models 清单随卡面回流）。 */
  models?: { root: string; names: string[] };
  bindRun?: (runId: string) => Promise<void>;
  /** 注册工作区种子（测试注入面；缺省＝listRegistryRecords(resolveDshHome(env)) 实例态）。 */
  registryWorkspaces?: ReadonlyArray<RegistryWorkspaceSeed>;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const nonBlankString = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export const buildJointTrainTool = (ctx: { get(service: string): unknown }, cfg: JointTrainToolsConfig): unknown =>
  defineTool({
    name: "atf_joint_train",
    description:
      "单 run 槽位联合训练（唯一训练入口的多类面——单类是 N=1 特例，不要拆步）：对本 run 内已备好的 N 类单据槽位一次完成「联合装配（合并训练数据＋迭代配置＋启动件）→ 训练启动」。" +
      "run_id＝本 run（类数据全在它的单据槽位里——每类先各跑数据准备段）；workspace_path 必填（workspace 根绝对路径——落点与 atf_pipeline_stage 同一决定者）；oversample＝按类型倍率对象（可选，缺省全 1 倍；如 {\"pl\":1,\"swb\":2}，键集须与槽位类型一致）；seed（缺省 0，记入倍率账）；base_model_family（缺省 qwen3_vl）；prelaunch_report 可选。" +
      "确认卡会呈已登记单据清单／类型清单／各类行数／合并倍率／seed——一张卡放行整链（内部段审批与训练启动由本卡承接）。" +
      "卡前快败（零消耗）：已登记单据（run.json 单据清单）与已备数据槽位不一致（缺槽位的已登记类会导致整体拒绝——不会静默只装配其余类）、槽位缺失、某类数据为空——先补齐对应数据准备段再重推。",
    parameters: {
      // schema 全可选（必填语义由 description 携带）——卡前快败结构化码在 execute 内
      // 单源产出（quantize/D32 先例：schema 硬校验会抢走结构化错误面）。
      // oversample 用 object+additionalProperties（vendor 类型词典 json＝作者侧专用）。
      run_id: { type: "string", description: "必填：本 run（类数据全在它的单据槽位里）" },
      workspace_path: { type: "string", description: "必填：workspace 根（绝对路径；落点与 atf_pipeline_stage 同一决定者——canonical <workspace_path>/workspace/runs/<run_id> 在场即用，否则 <workspace_path>/runs/<run_id>）" },
      oversample: { type: "object", additionalProperties: true, description: "可选：按类型倍率对象（如 {\"pl\":1,\"swb\":2}）；省略＝全部类型 1 倍。倍率须为 ≥1 整数且键集与槽位类型一致" },
      seed: { type: "integer", description: "可选：随机种子（记入倍率账，缺省 0）" },
      base_model_family: { type: "string", description: "可选：基座模型族（渲染口径，缺省 qwen3_vl）" },
      prelaunch_report: { type: "string", description: "可选：build_prelaunch_report.py 产物路径（缺省自动扫 train.sh 同目录 prelaunch*）" },
    },
    output: {
      // 声明面（保守）：additionalProperties 保持开放；只声明跨全部 return 路径类型稳定的
      // 顶层键，一律不写 required。依据＝execute 十九条 return 逐条核对：卡前快败十一态
      // 均为 {ok:false,error,note[,run_id,run_dir,...]}（快败细节键随态：doc_types/
      // registered/prepared_slots/missing_slots/unregistered_slots/empty/oversample/
      // doc_type/value/missing_keys/extra_keys/seed）；确认卡三态（服务缺席/暂停）为
      // {ok:false,error,run_id,run_dir,note}；装配失败 {ok:false,...,stage_result,note}；
      // 倍率失败 {ok:false,error,note}；train.sh 缺席 {ok:false,...,train_sh,assemble,note}；
      // 成功体 {ok:true,started,action,run_id,run_dir,run_dir_layout,docs_registry,doc_types,
      // seed,base_model_family,classes,oversample,train_jsonl,manifest_path,oversample_note,
      // merged_rows,merged_sha256,oversample_passthrough,assemble,training,note}。
      schema: {
        type: "object",
        additionalProperties: true,
        properties: {
          ok: { type: "boolean", description: "false＝卡前快败或链内失败（error+note 带修复指引）；true＝装配完成（训练是否启动看 started 与 training 载荷）" },
          error: { type: "string", description: "拒绝码（joint_run_missing/workspace_path_*/joint_run_unresolved/joint_slots_missing/joint_docs_registry_invalid/joint_docs_slots_mismatch/joint_slot_empty/joint_oversample_invalid/joint_oversample_keyset_mismatch/joint_seed_invalid/joint_launch_confirm_unavailable/joint_launch_paused/joint_assemble_failed/joint_oversample_failed/joint_train_sh_missing 及落点解析码）——note 里有对应业务语言说明" },
          note: { type: "string", description: "人读说明与修复指引（成功路径为装配/启动摘要）" },
          run_id: { type: "string", description: "run 标识（回显）" },
          run_dir: { type: "string", description: "run 目录绝对路径" },
          started: { type: "boolean", description: "true＝训练进程已启动（成功体；false＝装配完成但训练未启动，按 training 载荷处理）" },
          action: { type: "string", description: "已执行动作（成功体恒 \"joint_train\"）" },
          run_dir_layout: { type: "string", description: "落点形态（canonical/legacy——resolvePipelineRunDir 单源）" },
          docs_registry: { type: "object", additionalProperties: true, description: "已登记单据清单读侧投影（{source,doc_types}——run.json docs[] 优先，目录探测标 legacy）" },
          doc_types: { type: "array", description: "已备槽位类型清单（快败空态为空数组）" },
          registered: { type: "array", description: "已登记类型清单（joint_docs_slots_mismatch 时）" },
          prepared_slots: { type: "array", description: "已备槽位类型清单（joint_docs_slots_mismatch 时）" },
          missing_slots: { type: "array", description: "已登记但缺槽位的类型（joint_docs_slots_mismatch 时）" },
          unregistered_slots: { type: "array", description: "槽位有但未登记的类型（joint_docs_slots_mismatch 时）" },
          empty: { type: "array", description: "训练数据为空的类型（joint_slot_empty 时）" },
          oversample: { oneOf: [{ type: "object", additionalProperties: true }, { type: "null" }], description: "倍率对象（成功体＝生效值；快败态＝null）" },
          doc_type: { type: "string", description: "倍率非法的具体类型键（joint_oversample_invalid 时）" },
          value: { type: "json", description: "非法倍率原值（joint_oversample_invalid 时——任意 JSON 值原样回显）" },
          missing_keys: { type: "array", description: "倍率键集缺的类型（joint_oversample_keyset_mismatch 时）" },
          extra_keys: { type: "array", description: "倍率键集多出的类型（joint_oversample_keyset_mismatch 时）" },
          seed: { type: "json", description: "随机种子（成功体＝整数；joint_seed_invalid 时＝用户传入原值，形态不定）" },
          stage_result: { type: "object", additionalProperties: true, description: "装配段执行结果（joint_assemble_failed 时——按其 rejections/note 处理后重推）" },
          train_sh: { type: "string", description: "启动件路径（joint_train_sh_missing 时）" },
          assemble: { type: "object", additionalProperties: true, description: "装配段完整回执（成功体/train.sh 缺席时）" },
          classes: { type: "array", description: "各类构造事实（[{doc_type,rows,ratio}]——成功体）" },
          base_model_family: { type: "string", description: "基座模型族（成功体）" },
          train_jsonl: { type: "string", description: "合并训练数据路径（成功体）" },
          manifest_path: { type: "string", description: "内核合并账路径（成功体）" },
          oversample_note: { type: "string", description: "harness 倍率账注记路径（成功体）" },
          merged_rows: { type: "number", description: "合并后总行数（成功体）" },
          merged_sha256: { type: "string", description: "合并件 sha256（成功体）" },
          oversample_passthrough: { type: "boolean", description: "true＝全 1 倍直通（合并件逐字节保真——成功体）" },
          training: { type: "object", additionalProperties: true, description: "训练直调回执（atf_run_training 执行函数产出——含 started/error/note 等）" },
        },
      },
      render: renderAsJsonText,
    },
    presentCall: function(args: { run_id?: string }) {
      return { card: "generic" as const, title: `联合训练（槽位装配）— ${args.run_id ?? "未指定实验"}`, kind: "other" as const };
    },
    async execute(
      args: {
        run_id?: unknown;
        workspace_path?: unknown;
        oversample?: unknown;
        seed?: unknown;
        base_model_family?: unknown;
        prelaunch_report?: unknown;
      },
      exec: { agent?: unknown; callId?: string; signal?: unknown },
    ) {
      // ── ① 卡前快败（零产物零审批零 spawn——先于一切生成）──
      const runId = nonBlankString(args.run_id);
      if (runId === "") {
        return asToolValue({ ok: false, error: "joint_run_missing", note: "run_id 必填：联合训练对本 run 的单据槽位装配（类数据全在本 run 内）" });
      }
      const workspacePath = nonBlankString(args.workspace_path);
      if (workspacePath === "") {
        return asToolValue({ ok: false, error: "workspace_path_missing", note: "workspace_path 必填（绝对路径，内核贯通 workspace 根）——落点与 atf_pipeline_stage 同一决定者，不做 env 隐式缺省" });
      }
      if (!isAbsolute(workspacePath)) {
        return asToolValue({ ok: false, error: "workspace_path_not_absolute", note: `workspace_path 须为绝对路径（得 ${workspacePath}）` });
      }
      // run 落点单源（resolvePipelineRunDir——与 atf_pipeline_stage 同一决定者）；
      // 软链拒在先（镜像/软链形态不可绕过），落点目录缺席＝run 解析不到。
      const resolvedRun = resolvePipelineRunDir(workspacePath, runId);
      if ("error" in resolvedRun) {
        return asToolValue({ ok: false, error: resolvedRun.error, note: resolvedRun.note });
      }
      const runDir = resolvedRun.runDir;
      if (!existsSync(runDir)) {
        return asToolValue({
          ok: false, error: "joint_run_unresolved", run_id: runId, run_dir: runDir,
          note: `实验 ${runId} 解析不到（落点 ${runDir} 不存在）——核对 workspace_path 与 run_id 后重推`,
        });
      }
      // 槽位枚举单源（docSlots 唯一路径表）：缺失／空数据两态如实指明类。
      const slots = listDocSlots(runDir);
      if (slots.length === 0) {
        return asToolValue({
          ok: false, error: "joint_slots_missing", run_id: runId, run_dir: runDir, doc_types: [],
          note: `实验 ${runId} 内还没有单据槽位——先对每类单据各跑一次数据准备段（每类一个类型键），槽位备齐后再联合训练`,
        });
      }
      // E8b·H2：已登记单据清单（run.json docs[] 单源；缺键目录探测标 legacy）与已备槽位
      // 集合比对——不一致即卡前快败（装配面＝内核 assemble 仍按已备槽位枚举，本校验防
      // 「登记两类只装配一类」的静默：缺槽位的已登记类会被合并件无声丢下）。
      const registry = runDocRegistry(runDir);
      if (registry.status === "docs_invalid") {
        return asToolValue({
          ok: false, error: "joint_docs_registry_invalid", run_id: runId, run_dir: runDir,
          note: "本 run 的已登记单据清单（run.json 的 docs）形态非法——登记记录不可信即拒绝联合训练；核对该 run 的登记状态（run.json）修复后再重推",
        });
      }
      const registeredTypes = registry.docs.map((doc) => doc.doc_type);
      const slotTypes = slots.map((slot) => slot.doc_type);
      const missingSlots = registeredTypes.filter((docType) => !slotTypes.includes(docType));
      const unregisteredSlots = slotTypes.filter((docType) => !registeredTypes.includes(docType));
      if (missingSlots.length > 0 || unregisteredSlots.length > 0) {
        const parts: string[] = [];
        if (missingSlots.length > 0) {
          parts.push(
            `已登记「${missingSlots.join("、")}」但没有训练数据槽位——联合训练装配的是全部已登记单据，缺槽位即整体拒绝（不会静默只装配其余类）：` +
            `先对缺的类逐类跑数据准备段（experiment_setup → candidate_build → publish）补齐后再重推`,
          );
        }
        if (unregisteredSlots.length > 0) {
          parts.push(
            `槽位里有「${unregisteredSlots.join("、")}」但不在已登记清单（run.json 的 docs）——数据来历与登记记录不一致：核对该类是否经正式登记后处理`,
          );
        }
        return asToolValue({
          ok: false, error: "joint_docs_slots_mismatch", run_id: runId, run_dir: runDir,
          registered: registeredTypes, prepared_slots: slotTypes,
          ...(missingSlots.length > 0 ? { missing_slots: missingSlots } : {}),
          ...(unregisteredSlots.length > 0 ? { unregistered_slots: unregisteredSlots } : {}),
          note: `已登记单据与已备数据槽位不一致——${parts.join("；")}`,
        });
      }
      const slotRows = slots.map((slot) => ({ doc_type: slot.doc_type, rows: countJsonlRows(slot.train_jsonl) }));
      const emptySlots = slotRows.filter((slot) => slot.rows === 0);
      if (emptySlots.length > 0) {
        return asToolValue({
          ok: false, error: "joint_slot_empty", run_id: runId, run_dir: runDir,
          empty: emptySlots.map((slot) => slot.doc_type),
          note: `类型「${emptySlots.map((slot) => slot.doc_type).join("、")}」的训练数据是空的（0 行）——先补齐该类的数据准备段产物再联合训练`,
        });
      }
      // 倍率（键集与槽位类集恰一致＋整数 ≥1）与 seed 形态。
      let ratios: Record<string, number> | null = null;
      if (args.oversample !== undefined && args.oversample !== null) {
        if (!isPlainObject(args.oversample)) {
          return asToolValue({ ok: false, error: "joint_oversample_invalid", oversample: null, note: "oversample 须为按类型的倍率对象（如 {\"pl\":1,\"swb\":2}）；省略＝全部 1 倍" });
        }
        ratios = {};
        for (const [key, value] of Object.entries(args.oversample)) {
          if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
            return asToolValue({ ok: false, error: "joint_oversample_invalid", doc_type: key, value: value ?? null, note: `倍率非法：「${key}」＝${JSON.stringify(value ?? null)}——倍率须为 ≥1 的整数` });
          }
          ratios[key] = value;
        }
        const want = slots.map((slot) => slot.doc_type).sort();
        const got = Object.keys(ratios).sort();
        if (got.join("\u0000") !== want.join("\u0000")) {
          return asToolValue({
            ok: false, error: "joint_oversample_keyset_mismatch",
            missing_keys: want.filter((k) => !got.includes(k)), extra_keys: got.filter((k) => !want.includes(k)),
            note: `倍率键集与槽位类型不一致（槽位：${want.join("、")}）——倍率按类给全或整体省略（缺省全 1）`,
          });
        }
      }
      const seed = args.seed ?? 0;
      if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0) {
        return asToolValue({ ok: false, error: "joint_seed_invalid", seed: seed ?? null, note: "seed 须为 ≥0 的整数（记入倍率账；缺省 0）" });
      }
      const baseModelFamily = nonBlankString(args.base_model_family) || "qwen3_vl";
      const prelaunchReport = nonBlankString(args.prelaunch_report);
      const effectiveRatios = ratios ?? Object.fromEntries(slots.map((slot) => [slot.doc_type, 1]));
      const classFacts = slotRows.map((slot) => ({
        doc_type: slot.doc_type,
        rows: slot.rows ?? 0,
        ratio: effectiveRatios[slot.doc_type] ?? 1,
      }));
      const estimatedRows = classFacts.reduce((sum, c) => sum + c.rows * c.ratio, 0);

      // ── ② 训练启动确认卡(原生问题卡,轮三改造:审批卡面孔退役——D208 裁定形态,
      //     完全授权档照弹=停等确认卡;构造结果与训练参数一张卡,确认时点在构造完成后)──
      const typeList = slots.map((slot) => slot.doc_type).join("、");
      const rowDetail = classFacts.map((c) => `${c.doc_type} ${formatRowCount(c.rows)}×${String(c.ratio)}`).join(" ＋ ");
      // 「合并倍率」概念退役(轮三实锚:缺省全 1 时是无信息行):只在显式超采样时呈现。
      const ratioLine = ratios === null
        ? []
        : [`- 各类配比（超采样）：${classFacts.map((c) => `${c.doc_type} ×${String(c.ratio)}`).join(" · ")}`];
      // 确定性重放提示(D220 轻量面):run 内已有 checkpoint 时,若本次参数与上轮一致,
      // 直接确认会重付整轮训练——卡面提示可复用。
      const checkpointHint = (() => {
        try {
          const has = readdirSync(runDir).some((name) => name.startsWith("checkpoint-"));
          return has ? ["- 本 run 已有训练 checkpoint：若本次配置与上轮一致（确定性重放），可复用既有 checkpoint 跳过重训——确认前请核对"] : [];
        } catch { return []; }
      })();
      const confirmSvc = ctx.get("userQuestions") as FormAskService | undefined;
      let launchConfirmed = false;
      let pauseNote = "";
      if (confirmSvc !== undefined && typeof confirmSvc.ask === "function") {
        const question: ChoiceAskQuestion = {
          id: `joint-launch-${runId}`,
          question: `训练启动确认 — ${runId}（${typeList}，${String(slots.length)} 类联合）`,
          header: "训练启动确认",
          detail: [
            `- 已登记单据（${registry.source === "run_json_docs" ? "run.json 单据清单" : "目录探测（legacy run）"}）：${registeredTypes.join("、")}${registry.source === "run_json_docs" ? "" : "——run 缺登记清单，按登记摘要探测"}`,
            "构造结果：",
            `- 各类训练行数（实测）：${rowDetail}（合计约 ${formatRowCount(estimatedRows)} 行）`,
            ...ratioLine,
            ...(prelaunchReport !== undefined && prelaunchReport !== ""
              ? [`- 启动前报告：${prelaunchReport}`] : []),
            "",
            "训练参数：",
            `- seed：${String(seed)} · 基座族：${baseModelFamily}`,
            "- 卡数/量化/deepspeed/像素对与预算三键以启动件为准（生成前会再逐项过目）",
            ...checkpointHint,
            "",
            "训练启动不可自动回滚（GPU 占用与产物写入）；装配产物可人工清理。",
            "选「确认启动」按上述内容装配并启动；选「暂停调整」先改参数再重来。",
          ].join("\n"),
          options: [
            { label: "确认启动", description: `按上述构造结果与参数装配并启动训练（合计约 ${formatRowCount(estimatedRows)} 行）` },
            { label: "暂停调整", description: "先调整构造/训练参数，调整后重新发起" },
          ],
          multiSelect: false,
        };
        const answers = await confirmSvc.ask({ questions: [question], agent: exec.agent, signal: exec.signal });
        const first = answers.answers[0];
        const picked = (first?.selected[0] ?? "").trim();
        launchConfirmed = picked === "确认启动";
        if (!launchConfirmed) {
          pauseNote = (first?.custom ?? "").trim();
        }
      } else {
        // user_questions 服务缺席:降级为拒绝执行(训练启动必须经确认卡,不静默开跑)。
        return asToolValue({
          ok: false, error: "joint_launch_confirm_unavailable", run_id: runId, run_dir: runDir,
          note: "训练启动确认卡服务不可用——启动必须经确认卡(owner 停等裁定),修复会话卡片服务后重试",
        });
      }
      if (!launchConfirmed) {
        return asToolValue({
          ok: false, error: "joint_launch_paused", run_id: runId, run_dir: runDir,
          note: `训练启动已暂停（用户未确认启动${pauseNote !== "" ? `；备注：${pauseNote}` : ""}）——调整参数后重新发起联合训练`,
        });
      }

      // ── ③ 装配：atf_pipeline_stage 执行函数直调（assemble=true——argv/审批/摘要/
      //    事实轨/绑定全在 pipelineFace 单源；内部段审批由本卡承接）──
      // 一张卡语义（E8 §三.2）：内部段的审批与训练启动确认卡由本卡承接——内部审批面对
      // toolName∈{atf_pipeline_stage, atf_run_training} 的请求应答 allowed-once；「启动训练」
      // 的启动确认卡（问题 id 以 launch-confirm- 起头）直接应答「确认启动」（本卡已出过
      // 一张确认卡，不弹第二张）；其余服务原样透传真实 ctx（user-questions 双启请示等
      // 非审批闸零触碰——该卡照常真人应答）。
      const realGet = (service: string): unknown => ctx.get(service);
      const innerCtx: { get(service: string): unknown } = {
        get: (service: string) => {
          if (service === "approval") {
            const real = realGet("approval") as ApprovalFace | undefined;
            if (real === undefined || typeof real.request !== "function") return undefined;
            return {
              request: async (req: { toolName: string }) =>
                req.toolName === "atf_pipeline_stage" || req.toolName === "atf_run_training"
                  ? "allowed-once"
                  : await real.request(req as never),
            };
          }
          if (service === "userQuestions") {
            const real = realGet("userQuestions") as FormAskService | undefined;
            if (real === undefined || typeof real.ask !== "function") return undefined;
            const isLaunchConfirm = (question: { id: string }): boolean => question.id.startsWith("launch-confirm-");
            return {
              ask: async (request: Parameters<FormAskService["ask"]>[0]) => {
                const passthrough = request.questions.filter((question) => !isLaunchConfirm(question));
                const answers = passthrough.length > 0
                  ? (await real.ask({ ...request, questions: passthrough })).answers
                  : [];
                return {
                  answers: [
                    ...request.questions.filter(isLaunchConfirm).map((question) => ({ id: question.id, selected: ["确认启动"], custom: "" })),
                    ...answers,
                  ],
                };
              },
            };
          }
          return realGet(service);
        },
      };
      const innerPipeline = buildPipelineTool(innerCtx, cfg.pipelineCommand, cfg.pipelineTimeoutMs) as {
        execute: (args: Record<string, unknown>, exec: unknown) => Promise<Record<string, unknown>>;
      };
      const assembleResult = await innerPipeline.execute(
        {
          stage: "training_prep",
          run_id: runId,
          workspace_path: workspacePath,
          assemble: true,
          ...(baseModelFamily !== "qwen3_vl" ? { base_model_family: baseModelFamily } : {}),
        },
        exec,
      );
      if (assembleResult["ok"] !== true) {
        return asToolValue({
          ok: false, error: "joint_assemble_failed", run_id: runId, run_dir: runDir,
          stage_result: assembleResult,
          note: `装配未完成（放行已消耗——按 stage_result 的 rejections/note 处理后重推；数据产物状态以盘面为准）`,
        });
      }

      // ── ④ 倍率（全 1 直通零写；行级账驱动确定性复制）＋倍率账注记 ──
      const variantsRoot = resolveRunSubdir(runDir, "prep/variants");
      const trainPath = join(variantsRoot, "train.jsonl");
      const manifestPath = join(variantsRoot, JOINT_MANIFEST_FILENAME);
      let oversample = { ok: true, text: "", changed: false, final_rows: 0 } as JointOversampleOutcome;
      let builderMergedSha: string | null = null;
      let finalSha: string | null = null;
      if (ratios === null) {
        // 缺省全 1——不触碰内核合并件（逐字节保真），账面记 passthrough。
        const rows = countJsonlRows(trainPath);
        oversample = { ok: true, text: "", changed: false, final_rows: rows ?? 0 };
        builderMergedSha = createHash("sha256").update(readFileSync(trainPath, "utf8")).digest("hex");
        finalSha = builderMergedSha;
      } else {
        const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
          rows?: Array<{ row_index?: unknown; doc_type?: unknown }>;
          merged?: { sha256?: unknown };
        };
        const rowsLedger = Array.isArray(manifest.rows) ? manifest.rows : [];
        builderMergedSha = typeof manifest.merged?.sha256 === "string" ? manifest.merged.sha256 : null;
        const trainText = readFileSync(trainPath, "utf8");
        oversample = applyJointOversample(trainText, rowsLedger, ratios);
        if (!oversample.ok) {
          return asToolValue({ ok: false, error: oversample.error, note: `${oversample.note}（放行已消耗；装配产物已在位，重推只需修倍率）` });
        }
        if (oversample.changed) writeFileSync(trainPath, oversample.text, "utf8");
        finalSha = createHash("sha256").update(oversample.changed ? oversample.text : trainText).digest("hex");
      }
      const note = {
        schema_version: "JointOversampleNote/v1",
        seed,
        ratios: effectiveRatios,
        classes: classFacts.map((c) => ({ doc_type: c.doc_type, source_rows: c.rows, ratio: c.ratio, final_rows: c.rows * c.ratio })),
        merged: {
          row_count: oversample.final_rows,
          sha256: finalSha,
          builder_sha256: builderMergedSha,
          passthrough: !oversample.changed,
        },
      };
      const notePath = join(variantsRoot, JOINT_OVERSAMPLE_NOTE_FILENAME);
      writeFileSync(notePath, `${JSON.stringify(note, null, 1)}\n`, "utf8");

      // ── ⑤ 训练直调（atf_run_training 执行函数原样——启动件＝装配产物 launch/train.sh）──
      const trainSh = join(runDir, "launch", "train.sh");
      if (!existsSync(trainSh)) {
        return asToolValue({
          ok: false, error: "joint_train_sh_missing", run_id: runId, run_dir: runDir, train_sh: trainSh,
          assemble: assembleResult,
          note: `装配返回成功但启动件不在场（${trainSh}）——核对装配段产物后重推（倍率账已落，重推装配幂等）`,
        });
      }
      const trainCfg: TrainingToolsConfig = {
        runsRoot: cfg.runsRoot,
        logDir: cfg.logDir,
        kernelDir: cfg.kernelDir,
        ctx: innerCtx,
        ...(cfg.models !== undefined ? { models: cfg.models } : {}),
        ...(cfg.bindRun !== undefined ? { bindRun: cfg.bindRun } : {}),
        // D49：canonical 解析种子透传（registryWorkspaces 同源 path）
        canonicalRoots: (cfg.registryWorkspaces ??
          listRegistryRecords(resolveDshHome(process.env))
            .filter((record) => record.exists)
            .map((record) => ({ path: record.path, title: record.title, sessionIds: record.sessionIds }))).map((ws) => ws.path),
      };
      const innerTraining = buildRunTrainingTool(innerCtx, trainCfg) as {
        execute: (args: Record<string, unknown>, exec: unknown) => Promise<Record<string, unknown>>;
      };
      const trainingResult = await innerTraining.execute(
        {
          action: "start",
          train_sh: trainSh,
          run_id: runId,
          ...(prelaunchReport !== "" ? { prelaunch_report: prelaunchReport } : {}),
        },
        exec,
      );

      // ── ⑥ 返回体（typert lossless——条件 spread 拒 undefined 键）──
      return asToolValue({
        ok: true,
        started: trainingResult["started"] === true,
        action: "joint_train",
        run_id: runId,
        run_dir: runDir,
        // 落点形态如实标注（resolvePipelineRunDir 单源——canonical/legacy）
        run_dir_layout: resolvedRun.layout,
        // 已登记单据清单读侧投影（E8b·H2——run.json docs[] 优先，缺键目录探测标 legacy）
        docs_registry: { source: registry.source, doc_types: registeredTypes },
        doc_types: slots.map((slot) => slot.doc_type),
        seed,
        base_model_family: baseModelFamily,
        classes: classFacts,
        oversample: effectiveRatios,
        train_jsonl: trainPath,
        manifest_path: manifestPath,
        oversample_note: notePath,
        merged_rows: oversample.final_rows,
        merged_sha256: finalSha,
        oversample_passthrough: !oversample.changed,
        assemble: assembleResult,
        training: trainingResult,
        note: trainingResult["started"] === true
          ? `装配完成（${String(slots.length)} 类，${formatRowCount(oversample.final_rows)} 行）且训练已启动——status 跟进训练进度；评估按类各自选字段集`
          : `装配完成（${String(slots.length)} 类，${formatRowCount(oversample.final_rows)} 行）但训练未启动——按 training 载荷的 error/note 处理后重推（装配产物已在位，重推只需补训练）`,
      });
    },
  });

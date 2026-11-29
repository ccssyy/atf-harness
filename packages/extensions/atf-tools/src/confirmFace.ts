/**
 * 批⑱-M2——确认卡工具面（ui-atf-confirm 的数据与语义源）。
 *
 * atf_config_confirm：本次训练方案确认卡——构造/改参/重呈/快照全链复用手搓
 * src/webui/configConfirm.ts（buildConfigConfirmFields/saveConfigSnapshot——逻辑零重写）。
 * 批㊶-W F5 合并版表单化（R2）：第一段改参收集＝DSH 原生问题卡 form intent 表单卡
 * （vendor patch 0003——逐键输入框＋现值预填＋clamp 域提示；结构化 key=value selected 回传，
 * 协议零改动）；第二段授权＝审批卡 Allow once（账本留痕不变）。审批卡 Reject → 回表单卡
 * （带上次值）循环；纯文字 amend 解析链退役（工具链零文字解析引用——自由文本
 * 永不直达生成面，agent 语义理解走结构化 edits 参数）。
 * atf_publish_confirm：发布确认 digest 卡（契约件 digest 凭据同构）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { buildConfigConfirmFields, saveConfigSnapshot, renderTokenBudgetRows, pixelPairViolationOf, READONLY_CONFIG_KEYS, configFieldPlaceholderOf, configBlockOf, configChoiceValuesOf } from "@atf/dsh-atf-core";
import { buildPipelineTool, readOversampleNote } from "./pipelineFace.js";

/** 卡面字段（buildConfigConfirmFields 返回形态——本地结构类型；批㊶-Q 增第四态 agent_recommend，
 *  仅全自动档采纳 agent 参数推荐时由本文件后处理标注，buildConfigConfirmFields 不产出该态）。
 *  A1 导出：configFormFieldsOf／回归断言共用。 */
export type ConfigConfirmField = { key: string; value: string; tag: "need_confirm" | "from_registry" | "default_used" | "agent_recommend" };
import { approvalDeniedResult, buildApprovalReason, requestApproval } from "./approvalFace.js";
import { appendAskFailureDiagnostic } from "./askDiagnostics.js";
import { appendSegmentFact } from "@atf/dsh-atf-core";
import { appendNotification } from "@atf/dsh-atf-core";
import { evalAgentRecommend, type RecommendVerdict } from "@atf/dsh-atf-core";
import { isTrainingAutopilot, ATF_TRAINING_PRESET } from "./trainingPreset.js";
import {
  FIXED_SMART_DEFAULTS,
  CLAMP_DOMAINS,
  TRAINING_PIN_CONSTANTS,
  deriveGradAccum,
  clampLearningRate,
  clampEpochs,
  clampLoraRank,
  loraAlphaFor,
  clampCutoffLen,
  clampImageMaxPixels,
  clampNegativeRatio,
  checkTokenBudget,
  SMART_DEEPSPEED_DEFAULT,
  kernelBsDefaultOf,
  detectAvailableGpuCount,
  guardNprocAntiPatterns,
  defaultBaseModelPath,
} from "@atf/dsh-atf-core";
import { appendBinding } from "@atf/dsh-atf-core";
import { legacyCandidatePath, listDocSlots } from "../../atf-ui/src/docSlots.js";
import { readLaunchKpi } from "@atf/dsh-atf-core";
import { isValidRunId, resolveRunDir, resolveRunFile, resolveRunSubdir, sessionWorkspaceSlug } from "@atf/dsh-atf-core";
import { registeredWorkspaceRoots } from "../../../../src/core/workspace/workspaceRegistry.js";
// F1 前置预检共用交互流（循环 import 安全：两侧顶层均零执行对方导出——函数体内引用）
import { preflightScriptAvailable, runPreflightFlow, resolvePreflightRunDir, type PreflightDeps, type PreflightRunDirSource } from "./preflightFace.js";
import { openSettingsStore } from "@atf/dsh-atf-core";
import { instanceSettingsPath } from "@atf/dsh-atf-core";

/** 批㊶-N N-5：会话身份提取（exec.agent.session.id；取不到＝undefined 如实跳过）。 */
const sessionIdOfExec = (exec: unknown): string | undefined => {
  const id = (exec as { agent?: { session?: { id?: unknown } } }).agent?.session?.id;
  return typeof id === "string" && id !== "" ? id : undefined;
};
import { asToolValue } from "./schemaTranslate.js";

/** 表单类问题（原生 form intent：逐键输入框）。 */
export interface FormAskQuestion {
  id: string;
  question: string;
  header?: string;
  detail?: string;
  intent: {
    kind: "form";
    fields: ReadonlyArray<{ key: string; label: string; value?: string; placeholder?: string; hint?: string; required?: boolean }>;
    submitLabel?: string;
  };
}

/** 选项类问题（原生 options/multiSelect：决策面用下拉/多选，**不设 intent**）。
 *  「其他」自由输入由客户端在选项组末尾自带（答案的 custom 字段），与选项视觉分区。 */
export interface ChoiceAskQuestion {
  id: string;
  question: string;
  header?: string;
  detail?: string;
  options: ReadonlyArray<{ label: string; description?: string }>;
  multiSelect?: boolean;
}

/** DSH user-questions 服务消费面（结构类型——零 import；plan-mode 同款直调 ask() 通道）。
 *  批㊶-P1 S3：导出共享——atf_run_training 双启请示闸同走本通道（请示是一等工具）。
 *  owner 2026-10-26：question 面放开「表单类 | 选项类」两形态（原生本就支持，此前未用）。 */
export interface FormAskService {
  ask(request: {
    questions: ReadonlyArray<FormAskQuestion | ChoiceAskQuestion>;
    agent?: unknown;
    signal?: unknown;
  }): Promise<{ answers: ReadonlyArray<{ id: string; selected: ReadonlyArray<string>; custom?: string }> }>;
  /** DSH 原生限时等待通道（`UserQuestionService.askTimed`——vendor 已有，非自造）。
   *  超时不失败、转 `{pending:true, callId}` 供后续续答；解 zcode A3「resolve 挂起
   *  25 分钟无超时无告警」。结构类型消费，零 import。 */
  askTimed?(request: {
    questions: ReadonlyArray<FormAskQuestion | ChoiceAskQuestion>;
    agent: unknown;
    signal?: unknown;
  }, callId: string, timeoutMs: number): Promise<
    | { answers: ReadonlyArray<{ id: string; selected: ReadonlyArray<string>; custom?: string }> }
    | { pending: true; callId: string }
  >;
}

/** 卡面前台等待缺省时长（毫秒）。超过即转 pending——不阻塞 agent 回合，
 *  用户在后续轮次仍可作答（vendor `askTimed` 语义）。env 可覆盖，0=关闭限时。 */
export const ASK_TIMEOUT_MS_DEFAULT = 120_000;

/** 读取限时等待配置（`ATF_ASK_TIMEOUT_MS`；缺省 120s，显式 0 = 关闭限时走阻塞通道）。 */
export const askTimeoutMsOf = (env: Readonly<Record<string, string | undefined>> = process.env): number | null => {
  const raw = env["ATF_ASK_TIMEOUT_MS"];
  if (raw === undefined || raw.trim() === "") return ASK_TIMEOUT_MS_DEFAULT;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return ASK_TIMEOUT_MS_DEFAULT;
  return parsed === 0 ? null : Math.floor(parsed);
};

/** 统一卡面等待入口：有 `askTimed` 能力且开启限时 → 走限时；超时返回 pending 标记。
 *  其余情形（无 askTimed / 关闭限时 / 无 callId / 无 agent）回落既有 `ask`，行为逐字不变。
 *  返回 `{ pending: true }` 时调用方须如实回执「等待超时，卡待续答」，不得静默当作未作答。 */
export const askWithTimeout = async (
  svc: FormAskService,
  request: {
    questions: ReadonlyArray<FormAskQuestion | ChoiceAskQuestion>;
    agent?: unknown;
    signal?: unknown;
  },
  exec: { callId?: string },
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<
  | { answers: ReadonlyArray<{ id: string; selected: ReadonlyArray<string>; custom?: string }>; pending?: false }
  | { answers: []; pending: true; callId: string }
> => {
  const timeoutMs = askTimeoutMsOf(env);
  const callId = exec.callId;
  const askTimed = svc.askTimed;
  if (timeoutMs === null || callId === undefined || typeof askTimed !== "function" || request.agent === undefined) {
    const answers = await svc.ask(request);
    return { answers: answers.answers };
  }
  const result = await askTimed.call(svc, { ...request, agent: request.agent }, callId, timeoutMs);
  if ("pending" in result) return { answers: [], pending: true, callId: result.callId };
  return { answers: result.answers };
};

/** 表单卡问题对象单源（A1：confirmFace/trainingFace 两调用面与源面回归断言
 *  tests/dshTools/askFormIntent.test.ts 同构——intent 形态漂移即测试红）。
 *  可选键条件 spread（typert lossless 拒绝嵌套 undefined——批㊶-W 真机修正同纪律）。 */
export const formAskQuestion = (q: {
  id: string;
  question: string;
  header?: string;
  detail?: string;
  fields: ReadonlyArray<{ key: string; label: string; value?: string; placeholder?: string; hint?: string; required?: boolean }>;
  submitLabel: string;
}): {
  id: string;
  question: string;
  header?: string;
  detail?: string;
  intent: { kind: "form"; fields: ReadonlyArray<{ key: string; label: string; value?: string; placeholder?: string; hint?: string; required?: boolean }>; submitLabel: string };
} => ({
  id: q.id,
  question: q.question,
  ...(q.header !== undefined ? { header: q.header } : {}),
  ...(q.detail !== undefined ? { detail: q.detail } : {}),
  intent: { kind: "form", fields: q.fields, submitLabel: q.submitLabel },
});

/** b5 像素对复用补丁：像素对两键卡面中文名（用户面零内部键名——指令 b5 §三；表单卡
 *  输入框 key 与结构化回传面不变，仅呈现名替换）。其余键维持键名既有形态。 */
const PIXEL_PAIR_LABELS: Record<string, string> = {
  image_min_pixels: "最小像素",
  image_max_pixels: "最大像素",
};

/** 确认卡字段 → 表单卡逐键输入行（label＝键名·现值预填·clamp 域 hint；max_total_tokens
 *  空值＝必填拦空兜底＋建议值前置（D36——参考值口径引 TRAINING_PIN_CONSTANTS 单源，
 *  批次 R H1-2 改值后建议值＝9000 惯例基线；必填拦空兜底保留——用户清空提交仍拦）。
 *  批次 R H1-1：max_model_len 只读——不生成输入框（值恒单源惯例基线，卡面三要素区只读呈现，
 *  独立取值禁 cutoff 推导）。A1：与回归断言单源。b5 像素对：两键呈现名中文化＋hint 尾
 *  来源标注（默认/用户——指令 b5 §三）。H7c：留空＝回退 deploy 的键（卡位）补输入框占位
 *  提示——空值看着像没填，提示文案单源 configFieldPlaceholderOf，提示不入值。 */
/** 卡面只读行（D92 单源）：dataset_keys 不入表单输入框（READONLY_CONFIG_KEYS 过滤），
 *  实算值经只读行如实呈现——值在＝「数据集键（实算，只读）：<值>」；值缺（IterationConfig
 *  缺席/未实算）＝如实「实算值未产出」，不造占位数。 */
export const datasetKeysFaceLineOf = (fields: ReadonlyArray<{ key: string; value: string }>): string => {
  const value = (fields.find((field) => field.key === "dataset_keys")?.value ?? "").trim();
  return value === "" ? "数据集键（实算，只读）：实算值未产出（IterationConfig 缺席）" : `数据集键（实算，只读）：${value}`;
};

export const configFormFieldsOf = (
  fields: ConfigConfirmField[],
  gpuCount: number | null,
  options: { collectedByChoices?: boolean; notes?: Readonly<Record<string, string>> } = {},
) =>
  fields
    // D92：只读键单源过滤（max_model_len 惯例基线＋dataset_keys 内核实算——卡上可编辑值不消费）
    .filter((field) => !READONLY_CONFIG_KEYS.has(field.key))
    // 闭集已被决策卡收集（present 形态）→ 表单不再生成同键输入框（「可编辑不消费」禁的反面：
    // 「已收集不重复收」）。amend 形态不带决策卡，故照旧保留输入框（改参数值不丢能力）。
    // visible_devices 例外：卡位除枚举外还接受 a-b 区间（自由输入通道留在表单）。
    .filter((field) =>
      options.collectedByChoices !== true
      || field.key === "visible_devices"
      || configChoiceValuesOf(field.key).length === 0)
    .map((field) => {
    const hint = domainHintOf(field.key, gpuCount);
    const pixelPair = PIXEL_PAIR_LABELS[field.key] !== undefined;
    const sourceNote = pixelPair ? `（来源：${field.tag === "need_confirm" ? "用户" : "默认"}）` : "";
    // 卡数来源标注 / 累积待定（与像素对来源同形态：跟在同一行 hint 上，用户一眼看到「谁给的」）
    const extraNote = options.notes?.[field.key] ?? "";
    // H7c：留空＝回退 deploy 的键补占位提示（呈现层，不入值——值仍为空串）
    const emptyHint = configFieldPlaceholderOf(field.key, gpuCount);
    // 六区块呈现：原生 form intent 无分节能力（扁平 fields）——区块标题作为标签前缀，
    // 保证区块内键相邻且顺序＝CONFIG_CONFIRM_BLOCKS 声明序（排序理由见 configConfirm 头注）。
    const block = configBlockOf(field.key);
    const label = PIXEL_PAIR_LABELS[field.key] ?? field.key;
    return {
      key: field.key,
      label: block === undefined ? label : `${block.title}｜${label}`,
      value: field.value,
      ...(hint !== undefined || sourceNote !== "" || extraNote !== ""
        ? { hint: [hint ?? "", sourceNote, extraNote].filter((text) => text !== "").join("；") }
        : {}),
      ...(emptyHint !== undefined ? { placeholder: emptyHint } : {}),
      ...(field.key === "max_total_tokens" && field.value.trim() === ""
        ? {
            required: true,
            placeholder: `必填——建议直接填 ${TRAINING_PIN_CONSTANTS.max_total_tokens}（单样本 token 上限，超长单据在数据构造期截断/拒绝；确认卡已核可再改）`,
          }
        : {}),
    };
  });

/** 选项类问题的回传索引（label → value）：解析单源，不另写第二套解析器。 */
export interface ChoicePick {
  readonly questionId: string;
  readonly key: string;
  readonly multiSelect?: boolean;
  readonly options: ReadonlyArray<{ label: string; value: string }>;
}

/** 答案 → 结构化 edits（唯一解析器，三种编码同口）：
 *  ① 表单/文字编码：selected 逐条 `key=value`（首个 = 拆分；批㊶-W F5 唯一回传面）；
 *  ② 选项编码：selected 是所选选项 label → 经 picks 映射回 key=value（多选以逗号拼接）；
 *  ③ 自由输入：选项组末尾「其他」（答案 custom）——含 `=` 按 `key=value` 解析，否则视为
 *     本问的裸值（用户直接填档位名/卡位串）。
 *  未登记的选项问（id 不在 picks）其 selected 不参与 ② —— 未知面不猜。 */
export const editsFromFormAnswers = (
  answers: { answers: ReadonlyArray<{ id: string; selected: ReadonlyArray<string>; custom?: string }> },
  picks: readonly ChoicePick[] = [],
): Record<string, string> => {
  const edits: Record<string, string> = {};
  const pickById = new Map(picks.map((pick) => [pick.questionId, pick]));
  for (const item of answers.answers) {
    const pick = pickById.get(item.id);
    if (pick === undefined) {
      // ① 表单/文字编码：仅对未登记为选项问的条目生效（选项问的 selected 是 label，
      //    不含 key=value；混着解析会把两套编码串味）
      for (const entry of item.selected) {
        const eq = entry.indexOf("=");
        if (eq <= 0) continue;
        const key = entry.slice(0, eq).trim();
        if (key !== "") edits[key] = entry.slice(eq + 1).trim();
      }
      continue;
    }
    if (item.selected.length > 0) {
      const values = item.selected
        .map((label) => pick.options.find((option) => option.label === label)?.value)
        .filter((value): value is string => value !== undefined && value !== "");
      if (values.length > 0) {
        edits[pick.key] = pick.multiSelect === true ? values.join(",") : (values[0] as string);
      }
    }
    const custom = typeof item.custom === "string" ? item.custom.trim() : "";
    if (custom === "") continue;
    if (custom.includes("=")) {
      for (const pair of custom.split(/[，,；;\s]+/)) {
        const eq = pair.indexOf("=");
        if (eq <= 0) continue;
        edits[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
      }
    } else {
      edits[pick.key] = custom;
    }
  }
  return edits;
};

/**
 * 决策卡问题单源（选项形态；owner 2026-10-26）：只收「闭集决策」，录入类留在表单卡。
 * 与录入卡同一次确认链：决策先问（点选），录入卡随后（预填现值，可精改）。
 * @param fields 当前卡面字段（现值进 detail，让用户点选时看得见「不选就是它」）。
 * @param gpuCount 机器事实可用卡数（null＝未探测，卡位问题不生成——不猜域）。
 * @returns questions＝原生问题项（无 intent、不设 form）；picks＝解析索引（同序）。
 */
export const buildConfigChoiceQuestions = (
  fields: ReadonlyArray<{ key: string; value: string }>,
  gpuCount: number | null,
): { questions: ChoiceAskQuestion[]; picks: ChoicePick[] } => {
  const questions: ChoiceAskQuestion[] = [];
  const picks: ChoicePick[] = [];
  const push = (question: ChoiceAskQuestion, pick: ChoicePick): void => {
    questions.push(question);
    picks.push(pick);
  };
  const currentOf = (key: string): string => (fields.find((field) => field.key === key)?.value ?? "").trim();

  // A 运行环境：卡位（b39 改判：从 multiSelect 选项组撤出，归录入卡文本输入框）
  // 理由（Harness 归位）：卡号是开集录入值（a-b 区间/逗号列举），不是闭集决策——
  // owner 2026-10-26 决策卡只收闭集，把录入伪装成 8 个复选框＝形态错位
  // （T7 实证：机器卡数变化即选项失效；a-b 区间无法表达；驱动器与人手都要逐个点）。
  // 归位后：visible_devices 只在录入卡出现（现值预填、格式提示「逗号分隔或 a-b 区间」），
  // 校验单源不变（visibleDevicesViolationsOf——卡位个数与训练卡数一致的判定照旧）。
  // gpuCount 仍探测（录入卡 detail 提示「本机可用卡 0-(N-1)」，不猜域）。

  // C 长度与预算：像素上限（两档闭集）
  const pixelOptions = configChoiceValuesOf("image_max_pixels");
  if (pixelOptions.length > 0) {
    push(
      {
        id: "config-choice-image-max-pixels",
        header: "长度与预算",
        question: "像素上限取哪一档？",
        detail: `与像素下限成对确认（min < max）。现值：${currentOf("image_max_pixels") || "（未定）"}`,
        options: pixelOptions,
      },
      {
        questionId: "config-choice-image-max-pixels",
        key: "image_max_pixels",
        options: pixelOptions.map((option) => ({ label: option.label, value: option.value })),
      },
    );
  }

  // D 优化设置：LoRA 容量档 + 显存策略（deepspeed 闭集——必须下拉，不手打）
  const rankOptions = configChoiceValuesOf("lora_rank");
  if (rankOptions.length > 0) {
    push(
      {
        id: "config-choice-lora-rank",
        header: "优化设置",
        question: "LoRA 容量取哪一档？",
        detail: `alpha 随 rank 联动（2×rank）。现值：${currentOf("lora_rank") || "（未定）"}`,
        options: rankOptions,
      },
      {
        questionId: "config-choice-lora-rank",
        key: "lora_rank",
        options: rankOptions.map((option) => ({ label: option.label, value: option.value })),
      },
    );
  }
  const deepspeedOptions = configChoiceValuesOf("deepspeed");
  if (deepspeedOptions.length > 0) {
    push(
      {
        id: "config-choice-deepspeed",
        header: "优化设置",
        question: "显存策略取哪一档（DeepSpeed）？",
        detail: `档位闭集来自训练内核内置配置；现值：${currentOf("deepspeed") || "（未定）"}。单卡×非 Z0 档与 QLoRA 同时出现会被内核拒绝。`,
        options: deepspeedOptions,
      },
      {
        questionId: "config-choice-deepspeed",
        key: "deepspeed",
        options: deepspeedOptions.map((option) => ({ label: option.label, value: option.value })),
      },
    );
  }
  return { questions, picks };
};

/** clamp 域提示（表单卡逐键 hint——min/max 可读；数值全部单源派生零硬编码）。 */
export const domainHintOf = (key: string, gpuCount: number | null): string | undefined => {
  switch (key) {
    case "learning_rate":
      return `域 [${CLAMP_DOMAINS.lr.min.toExponential().replace("e-", "e-")}, ${CLAMP_DOMAINS.lr.max.toExponential()}]（LoRA 惯用科学计数法）`;
    case "num_train_epochs":
      return `域 [${CLAMP_DOMAINS.epochs.min}, ${CLAMP_DOMAINS.epochs.max}] 整数`;
    case "lora_rank":
      return `档位 {${CLAMP_DOMAINS.lora_rank.join(", ")}}（alpha=2×rank 联动）`;
    case "cutoff_len":
      // 批次 R H1-1：TokenBudget 口径——cutoff 只在训练时生效且会截断（禁当数据筛选阈值）；
      // 变更须与预算同步（等值）或填不同步理由（预算 ≤ cutoff 不变式由 checkTokenBudget 拦）。
      return `≤ ${CLAMP_DOMAINS.cutoff_len.max}；训练截断——须与 max_total_tokens 同步（等值）或填不同步理由（预算超过 cutoff 会禁确认）`;
    case "max_model_len":
      return `只读＝${TRAINING_PIN_CONSTANTS.max_model_len}（推理窗口，独立取值——禁由 cutoff 推导）`;
    case "image_min_pixels":
      // b5 像素对复用补丁：下限域提示（默认单源 TRAINING_PIN_CONSTANTS——不新写域）。
      return `正整数，默认 ${TRAINING_PIN_CONSTANTS.image_min_pixels.toLocaleString("en-US")}（256²）——构造/训练/推理同一对值`;
    case "image_max_pixels":
      // b5 像素对复用补丁：两档闭集沿用＋变更影响提示（指令 b5 §三——提示不阻塞）。
      return `两档 {${(CLAMP_DOMAINS.image_max_pixels as number[]).map((v) => v.toLocaleString("en-US")).join(", ")}}；改后将影响坐标换算与 token 预算（不阻塞，可清空恢复默认）`;
    case "per_device_train_batch_size":
      // E4-乙（改动 2）：卡面 bs 缺省＝内核缺省分档（convention——cutoff<10000→2，否则 1；
      // kernelBsDefaultOf 单源，与 training_overrides 桥同源；删 `?? 2` 硬编码）。
      return "正整数；默认＝内核缺省（convention：cutoff<10000→2，≥10000→1）";
    case "negative_ratio_target":
      return `构造带 [${CLAMP_DOMAINS.negative_ratio.min}, ${CLAMP_DOMAINS.negative_ratio.max}]`;
    case "nproc_per_node":
      return gpuCount !== null ? `[1, 可用卡数 ${gpuCount}]` : "须为本机可用卡数内（机器事实）";
    case "visible_devices":
      // D76 卡位入卡：域提示与内核侧键语义逐字一致（逗号/a-b 段、0–7、个数=nproc；留空回退 deploy）。
      // b39：决策卡撤出后此处是卡位唯一入口——补本机可用卡数事实（不猜域）。
      return gpuCount !== null && Number.isInteger(gpuCount) && gpuCount > 0
        ? `本机可用卡 0-${gpuCount - 1}；逗号分隔卡号或 a-b 区间（如 0-3）；不重复；个数须与训练卡数一致；留空＝全部可见卡（deploy 缺省）`
        : "逗号分隔卡号或 a-b 区间（如 4,5,6,7 或 4-7）；卡号 0–7、不重复；个数须与训练卡数一致；留空＝全部可见卡（deploy 缺省）";
    case "max_total_tokens":
      // 批次 R H1-2：建议值单源 9000（惯例基线 owner 2026-10-22——65536 域参考值退役）。
      return `正整数；建议 ${TRAINING_PIN_CONSTANTS.max_total_tokens}（单样本 token 上限，超长单据构造期截断/拒绝；与 cutoff/max_model_len 的关系由三要素校验拦）`;
    default:
      return undefined;
  }
};

/** 批次 R H1-1：fields → TokenBudget 三值校验（服务端闸单源入口——手动档表单卡循环与
 *  自动档落快照前共用；violations 非空＝禁确认）。 */
export const tokenBudgetCheckOf = (
  fields: ReadonlyArray<ConfigConfirmField>,
  syncReason: string,
): { violations: string[]; needsSync: boolean } =>
  checkTokenBudget(
    {
      maxTotalTokens: fields.find((f) => f.key === "max_total_tokens")?.value,
      cutoffLen: fields.find((f) => f.key === "cutoff_len")?.value,
      maxModelLen: fields.find((f) => f.key === "max_model_len")?.value,
    },
    { syncReason },
  );

// ── D76 卡位入卡（指令《ATF_指令_D76_卡位入卡_20261023》§二 harness 1/2）──
// 键名/校验语义与内核侧 generate_iteration_config 的 visible_devices 逐字一致
// （逗号分隔整数或 a-b 段、元素 0–7、不重复、个数须等于 nproc_per_node）；
// 卡前拒绝一律业务语言红字，不得出现 visible_devices_nproc_mismatch 等码原文（§四红线）。

/** 卡位串 → 卡号集合（单一解析器：卡位校验、卡数派生、数量对账共用）。
 *  形态坏＝null（调用方按形态错处理，不猜）；空串＝[]（留空＝全部可见卡）。 */
export const visibleDevicesIdsOf = (raw: string): number[] | null => {
  const text = raw.trim();
  if (text === "") return [];
  const ids: number[] = [];
  for (const token of text.split(",").map((t) => t.trim()).filter((t) => t !== "")) {
    const range = /^(\d+)-(\d+)$/.exec(token);
    if (range !== null) {
      const lo = Number(range[1]);
      const hi = Number(range[2]);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) return null;
      for (let i = lo; i <= hi; i++) ids.push(i);
      continue;
    }
    if (!/^\d+$/.test(token)) return null;
    ids.push(Number(token));
  }
  return ids;
};

/** 卡位个数（卡数来源链的一级：用户没填卡数时按声明的卡位个数取）。
 *  形态坏/留空＝null（不当作 0 张，也不猜）。 */
export const visibleDevicesCountOf = (raw: string): number | null => {
  const ids = visibleDevicesIdsOf(raw);
  if (ids === null || ids.length === 0) return null;
  return ids.length;
};

/** 卡位卡前校验（卡前红字单源——手动档表单卡循环与自动档落快照前共用）。
 *  留空＝全部可见卡（回退 deploy 缺省，不校验）。返回红字行（业务语言）；空数组＝通过。 */
export const visibleDevicesViolationsOf = (
  fields: ReadonlyArray<{ key: string; value: string }>,
): string[] => {
  const raw = (fields.find((f) => f.key === "visible_devices")?.value ?? "").trim();
  if (raw === "") return [];
  const shapeNote = "卡位形态不对——应为逗号分隔卡号或 a-b 区间（如 4,5,6,7 或 4-7），每张卡最多出现一次";
  const ids = visibleDevicesIdsOf(raw);
  if (ids === null) return [shapeNote];
  const outOfRange = [...new Set(ids.filter((id) => id < 0 || id > 7))];
  if (outOfRange.length > 0) return [`卡位含本机不存在的卡号 ${outOfRange.join("、")}——可用卡号为 0–7`];
  const duplicated = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (duplicated.length > 0) return [`卡位有重复卡号 ${duplicated.join("、")}——每张卡只能出现一次`];
  return nprocDeviceConsistencyNoteOf(raw, (fields.find((f) => f.key === "nproc_per_node")?.value ?? "").trim()) === null
    ? []
    : [nprocDeviceConsistencyNoteOf(raw, (fields.find((f) => f.key === "nproc_per_node")?.value ?? "").trim()) as string];
};

/** 卡数 × 卡位 一致性（同源同传的唯一判据）：卡位个数必须等于训练卡数。
 *  任一未填＝不判（留空＝全部可见卡、卡数待定两种情况都不在这里拒）。
 *  @returns 不一致时的业务话（同时对账错误码 visible_devices_inconsistency）；一致/不判＝null。 */
export const nprocDeviceConsistencyNoteOf = (visibleDevicesRaw: string, nprocRaw: string): string | null => {
  const count = visibleDevicesCountOf(visibleDevicesRaw);
  const nproc = Number(nprocRaw.trim());
  if (count === null) return null;
  if (nprocRaw.trim() === "" || !Number.isFinite(nproc) || nproc <= 0) return null;
  if (count === nproc) return null;
  return `卡位个数（${String(count)} 张：${visibleDevicesRaw.trim()}）与训练卡数（${String(nproc)}）不一致——两者必须同源相等：要么把卡数改成 ${String(count)}，要么把卡位改成 ${String(nproc)} 个`;
};

/** 训练卡数来源的用户面说法（owner 2026-10-26：跟像素对那条一样，让用户知道哪些不是自己填的）。
 *  实例基线那条要一眼看出「不是用户填的」——预填 8 本身合法，但不能伪装成用户的选择。 */
export const NPROC_SOURCE_LABEL: Readonly<Record<"user" | "snapshot" | "settings" | "devices" | "none", string>> = {
  user: "你填写",
  snapshot: "已确认的方案（沿用上次确认值）",
  settings: "实例基线，不是你填的，可改",
  devices: "卡位个数",
  none: "待定",
};

/** 确认字段 → 快照 confirmed（D76：卡位留空＝全部可见卡，空值不落快照——禁空串覆盖
 *  deploy 的 cuda_visible_devices 缺省；手动档/自动档落盘共用单源）。 */
export const confirmedSnapshotOf = (fields: ReadonlyArray<ConfigConfirmField>): Record<string, string> => {
  const confirmed: Record<string, string> = {};
  for (const field of fields) {
    if (field.key === "visible_devices" && field.value.trim() === "") continue;
    confirmed[field.key] = field.value;
  }
  return confirmed;
};

/** TokenBudget 三要素区文本（表单卡 detail / pending 卡 / 审批卡 reason 共用单源——
 *  三行呈现＋violations 红字行）。 */
export const tokenBudgetFaceText = (
  fields: ReadonlyArray<ConfigConfirmField>,
  violations: readonly string[],
): string => [
  "TokenBudget（三要素）:",
  ...renderTokenBudgetRows(fields),
  ...(violations.length > 0 ? violations.map((v) => `⚠ ${v}`) : []),
].join("\n");

/** b5 像素对复用补丁：max 变更提示（不阻塞——指令 b5 §三；基线缺省＝惯例档位首值，
 *  与 CONFIG_CONFIRM_KEYS default 同源）。 */
export const pixelPairChangeNoteOf = (
  fields: ReadonlyArray<ConfigConfirmField>,
  baseline: Record<string, string>,
): string | undefined => {
  const maxField = fields.find((f) => f.key === "image_max_pixels");
  if (maxField === undefined) return undefined;
  const before = baseline["image_max_pixels"] ?? String(TRAINING_PIN_CONSTANTS.image_max_pixels[0]);
  return before === maxField.value ? undefined : "最大像素已变更——将影响坐标换算与 token 预算（不阻塞，可清空恢复默认）";
};

/** b5 像素对复用补丁：min<max 关系警示（判据单源 configConfirm pixelPairViolationOf——只提示不阻塞）。 */
export const pixelPairViolationNoteOf = (fields: ReadonlyArray<ConfigConfirmField>): string | undefined => {
  const violation = pixelPairViolationOf(fields.map((f) => ({ key: f.key, value: f.value })));
  return violation === null ? undefined : `⚠ ${violation}`;
};

/** 三态标记（卡面文本化：⚠ 已用缺省／◆ 来自登记／? 需确认——与手搓批⑮三态标签同源语义）。
 *  批㊶-Q 增第四态：◇ agent 推荐（全自动档采纳的 agent 参数推荐——来源标注进 sources/通报）。 */
const TAG_MARK: Record<ConfigConfirmField["tag"], string> = {
  default_used: "已用缺省 ⚠",
  from_registry: "来自登记 ◆",
  need_confirm: "需确认 ?",
  agent_recommend: "agent 推荐 ◇",
};

const renderFields = (fields: ConfigConfirmField[]): string =>
  fields.map((field) => `  ${field.key}: ${field.value}（${TAG_MARK[field.tag]}）`).join("\n");

const cardBlocks = (title: string, fields: ConfigConfirmField[], note: string) => [
  { type: "text" as const, text: `${title}\n${renderFields(fields)}\n${note}` },
];

interface ConfirmDeps {
  runsRoot: string;
  ctx: { get(service: string): unknown };
  /** RunLayout/v3 canonical 档根清单（缺省＝注册工作区根；测试可注入固定清单）。 */
  canonicalRoots?: readonly string[];
  /** 批㊶R前置：可用卡数探测注入（vitest 假件；缺省＝真实机器事实通道 nvidia-smi/CUDA_VISIBLE_DEVICES）。 */
  gpuProbe?: () => number | null;
  /** F1：前置预检装配（本次训练方案卡前先出预检卡；缺席＝不出预检卡，训练方案链现状语义）。 */
  preflight?: PreflightDeps;
  /** 三期批 1a：确认落账自动重触发 training_prep 段（T7 时序硬规则下移机制；
   *  缺席＝不重触发并如实回执 skipped（测试注入面渐进装配，生产 index.ts 必传）。 */
  pipeline?: { command: string; timeoutMs: number };
}

/** 三期批 1a：段重触发结果 → training_prep_auto 回执投影（纯函数——组件测试锚）。
 *  ok 态说明确认值已进启动件;失败态不遮蔽确认成功,note 带显式重调指引(报错即修复指令)。 */
export const trainingPrepAutoOf = (result: Record<string, unknown>): { ok: boolean; note: string } => {
  if (result["ok"] === true) {
    return { ok: true, note: "training_prep 段已自动重触发,确认值已进 iteration-config 与启动件" };
  }
  const reason = typeof result["note"] === "string" ? result["note"] : JSON.stringify(result).slice(0, 300);
  return { ok: false, note: `快照已落盘;training_prep 自动重触发失败——请显式调 atf_pipeline_stage(stage=training_prep),失败原因:${reason}` };
};

/** 三期批 1a：确认落账后自动重触发 training_prep 段（T7 时序硬规则下移——确认的新值
 *  即时进 iteration-config 与启动件,确认后不存在「旧参数产物」状态;失败不遮蔽确认成功,
 *  回执 training_prep_auto 如实投影并带显式重调指引）。innerCtx 里对 atf_pipeline_stage 的
 *  审批请求直通（确认刚完成的段重触发不再弹审批）。
 *
 * 不带 doc_type 的 training_prep 即装配,所以任务目录里已有倍率账（harness-oversample.json）
 * 时要把账里的倍率与种子原样带上——不带倍率重跑装配会把合并数据重置成未加倍率的状态,
 * 用户在确认卡上看到过的倍率不能被一次自动重跑悄悄重置。没有倍率账就不带。 */
export const autoRetriggerTrainingPrep = async (
  deps: ConfirmDeps,
  ctx: { get(service: string): unknown },
  exec: unknown,
  runId: string,
  workspacePath: string | undefined,
  runDir: string,
): Promise<{ ok: boolean; note: string } | { skipped: string }> => {
  if (deps.pipeline === undefined) {
    return { skipped: "pipeline 未装配（非生产装配形态）——快照已落盘。改法一:显式调 atf_pipeline_stage(stage=training_prep) 刷新启动件;改法二:核对装配面——生产 index.ts 装配 buildConfirmTools 必传 pipeline(与段工具同源 pipelineCommand)" };
  }
  const realGet = (service: string): unknown => ctx.get(service);
  const innerCtx: { get(service: string): unknown } = {
    get: (service: string) => {
      if (service !== "approval") return realGet(service);
      const real = realGet("approval") as { request?: (req: unknown) => Promise<unknown> } | undefined;
      const realRequest = real?.request;
      if (typeof realRequest !== "function") return undefined;
      return {
        request: async (req: { toolName: string }) =>
          req.toolName === "atf_pipeline_stage" ? "allowed-once" : await realRequest(req as never),
      };
    },
  };
  const innerPipeline = buildPipelineTool(innerCtx, deps.pipeline.command, deps.pipeline.timeoutMs) as {
    execute: (args: Record<string, unknown>, exec: unknown) => Promise<Record<string, unknown>>;
  };
  const oversampleNote = readOversampleNote(runDir);
  try {
    const result = await innerPipeline.execute(
      {
        stage: "training_prep",
        run_id: runId,
        ...(workspacePath !== undefined ? { workspace_path: workspacePath } : {}),
        ...(oversampleNote !== null ? { oversample: oversampleNote.ratios, seed: oversampleNote.seed } : {}),
      },
      exec,
    );
    return trainingPrepAutoOf(result);
  } catch (error) {
    return { ok: false, note: `快照已落盘;training_prep 自动重触发异常——请显式调 atf_pipeline_stage(stage=training_prep),异常:${String(error).slice(0, 200)}` };
  }
};

/** pending 卡落盘（刷新重建源：<runDir>/runtime/webui/pending-confirm.json——RunLayout/v3；
 *  存量 v2 run 的 <runDir>/webui/ 经 resolveRunSubdir 只读兼容，落点单源不劈两处。
 *  runDir 由 resolveConfirmRunDir 单源解析（本函数不再自带形态判定）。 */
const writePending = (runDir: string, payload: Record<string, unknown>): void => {
  const dir = resolveRunSubdir(runDir, "webui");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "pending-confirm.json"), `${JSON.stringify(payload, null, 1)}\n`, "utf8");
};

/** 批㊶Q增补二3：pending 卡清理（确认/放行完成后——备份先行改名 .answered.<毫秒戳>.json，
 *  审计留存；文件缺席/改名失败静默 fail-open）。残留实证：P 批 run-regress-large-pl 确认
 *  完成后卡文件留存 8h＋，UI 持续渲染待确认态。批㊶Q增补三段4.2：存量残留在同步器侧
 *  sweepAnsweredPendings 兜底（完成证据判据），本函数只管本 run 完成即清。 */
const clearPending = (runDir: string): void => {
  try {
    const path = join(resolveRunSubdir(runDir, "webui"), "pending-confirm.json");
    if (!existsSync(path)) return;
    renameSync(path, `${path}.answered.${Date.now()}.json`);
  } catch { /* fail-open */ }
};


/** amend 缺结构化 edits 的统一拒绝文案（参数面校验先于落点解析——单源）。 */
const AMEND_EDITS_REQUIRED_NOTE = "amend 需结构化 edits（键值对象，如 {\"num_train_epochs\":\"4\",\"learning_rate\":\"2e-4\"}）——请把用户改参话术转成具体键值后传入；自由文本不再解析（表单化）";

/** 批㊶-U §五：双段式共用 helper（问题卡收改参→amend 校验 clamp 重呈→审批卡落闸）。
 *  四张确认卡统一复用（本次训练方案/评估 EVAL_RELEASE/凭据卡退化/S1 publish_model 随后）——
 *  禁每卡手搓。批㊶-W F5：第一段指引改表单卡语义（改参在表单卡改值提交；纯文字应答
 *  通道退役）；第二段授权仍走审批卡 Allow once（账本留痕不变）。凭据卡（amendable=false）
 *  退化形式：仅统一卡面说明＋复核通道，不虚构可调参数（诚实呈现原则）。 */
export const dualStageNote = (cardLabel: string, opts?: { amendable?: boolean; amendNote?: string; extra?: string }): string => {
  const amendable = opts?.amendable !== false;
  const head = amendable
    ? `${cardLabel}（双段式：改参在表单卡改值提交；不改直接提交表单，再于审批卡点 Allow once）`
    : `${cardLabel}（凭据确认卡：无可调参数；如对凭据有疑义请回复说明，复核通道＝聊天重呈）`;
  const tail = [opts?.amendNote, opts?.extra].filter((x): x is string => typeof x === "string" && x !== "");
  return [head, ...tail].join("｜");
};

/** 批㊶-S1 门2修复：atf_bash 围栏可写根注入（run 绑定处写入——随 run 切换更新；
 *  进程级 env last-write-wins，并发会话互踩局限执行报告如实登记）。 */
export const injectBashRunWorkspace = (runDir: string): void => {
  process.env["ATF_BASH_RUN_WORKSPACE"] = runDir;
};

// ── E3（缺口 D）：confirm 写面 run 落点三级单源（同源复用 preflightFace E2 解析器）──

/** 写面落点解析（config_confirm／publish_confirm 共用）：与只读预检同一三级序
 *  （workspace_path 显式 > 会话工作区事实 > 实例 runsRoot 兜底——resolvePreflightRunDir
 *  同一决定者），差别仅在「目录不存在」：预检只读拒之；本面是建卡/确认写面——显式
 *  **解析不到 run 一律 fail-closed（run_experiment_required，不造目录）**——ADR-0018
 *  「run 必属某个实验，不存在游离 run」；旧实现会在 `<wp>/runs/<run_id>` 建目录，
 *  写侧自己造 legacy 桶（错位桶 bug 的源头）。非绝对路径与 symlink 与预检同拒
 *  （红线：确认值永不落镜像位）。
 *  效果：方案确认快照/pending/段事实/会话绑定与内核 training_prep 读点同棵树。 */
export const resolveConfirmRunDir = (
  deps: ConfirmDeps,
  runId: string,
  workspacePath: string | undefined,
  exec: unknown,
): { ok: true; runDir: string; source: PreflightRunDirSource } | { ok: false; error: string; note: string } => {
  const wp = typeof workspacePath === "string" ? workspacePath.trim() : "";
  const resolved = resolvePreflightRunDir(
    { command: "", timeoutMs: 0, runsRoot: deps.runsRoot, ctx: deps.ctx },
    { runId, apply: false, workspacePath: wp !== "" ? wp : undefined },
    exec,
  );
  if (resolved.ok) return { ok: true, runDir: resolved.runDir, source: resolved.source };
  if (resolved.error === "run_dir_not_found") {
    if (wp !== "" && !isValidRunId(runId)) {
      return { ok: false, error: "run_id_invalid", note: `run_id 形态非法（${runId}）——拒绝在显式落点解析 run 目录` };
    }
    // fail-closed（ADR-0018「run 必属某个实验，不存在游离 run」）：解析不到 run 时
    // **不落任何目录**。旧实现在此处 `<wp>/runs/<run_id>` 建目录，写侧自己造 legacy 桶
    // ——正是「run.json 在 experiments/<exp>/<run>/，webui/ 却落 <ws>/runs/<run>/webui/」
    // 那条 bug 的源头。canonical 档仍带注册工作区根，让已存在的实验树 run 命中（含实例根）。
    const fallback = resolveRunDir(deps.runsRoot, runId, {
      workspace: sessionWorkspaceSlug(exec),
      canonicalRoots: deps.canonicalRoots ?? registeredWorkspaceRoots(),
    });
    if (existsSync(fallback)) return { ok: true, runDir: fallback, source: "instance_runs_root" };
    return {
      ok: false,
      error: "run_experiment_required",
      note: "run 必属某个实验——先经创实验入口建 run（实验树 <workspace>/experiments/<exp>/<run_id>）"
        + "再用同一 run_id 重推；本工具不在 <workspace>/runs 下造游离 run（ADR-0018）",
    };
  }
  return { ok: false, error: resolved.error, note: resolved.note };
};

export const buildConfirmTools = (deps: ConfirmDeps): unknown[] => {
  const { ctx } = deps;
  // 批㊶R前置②：可用卡数机器事实（建卡期一次探测；null＝缺失→建卡时按 machine-facts 停下问）
  const gpuCount = detectAvailableGpuCount(process.env, deps.gpuProbe);
  // A-C3b E11：QLoRA 形态单源＝FIXED_SMART_DEFAULTS（quantization_bit=4 × method=bnb——
  // 确认卡链 L1 固定缺省，卡面无量化键、形态不经卡改）；仅作护栏判据输入，阈值与拒绝面留在内核。
  const qloraActive = FIXED_SMART_DEFAULTS["quantization_bit"] === "4" && FIXED_SMART_DEFAULTS["quantization_method"] === "bnb";

  const configTool = defineTool({
    name: "atf_config_confirm",
    description:
      "本次训练方案确认卡：present 构造/重呈方案卡（overrides）；amend 应用结构化改参（edits）后重呈；用户改参话术由 agent 语义理解转 edits。现值基线：已确认快照＞run 的 IterationConfig 实值＞缺省。确认即落快照 runtime/webui/config-snapshot.json 并自动重触发 training_prep 段刷新 iteration-config（见回执 training_prep_auto，失败按 note 重调）。参数域/TokenBudget/卡位校验由执行体 fail-closed 承接，拒绝回执自带修复指引。",
    parameters: {
      action: { type: "string", required: true, enum: ["present", "amend"], description: "present=构造/重呈卡；amend=应用结构化改参后重呈（edits 键值对象）" },
      run_id: { type: "string", required: true, description: "run 标识（快照与 pending 卡落点）" },
      workspace_path: { type: "string", description: "workspace 根（绝对路径——与 atf_pipeline_stage 的 workspace_path 同值；落点 RunLayout/v3 <workspace_path>/experiments/<exp>/<run_id>（v2 存量 <exp>/runs/<run_id> 只读兼容），未传时按会话工作区事实与实例 runs 根顺次解析——快照/段事实与内核读取同棵树）" },
      overrides: { type: "object", additionalProperties: true, description: "显式覆盖值（present 形态：{learning_rate:\"2e-4\",...}）" },
      edits: { type: "object", additionalProperties: true, description: "amend 结构化改参（用户聊天话术经 agent 语义理解后的键值对象，如 {num_train_epochs:\"4\", learning_rate:\"2e-4\"}）——clamp 校验后随表单卡重呈双确认" },
      recommend: { type: "object", additionalProperties: true, description: "全自动档专属 agent 参数推荐：{epochs:3, learning_rate:\"2e-4\", lora_rank:32, cutoff_len:9000, reason:\"2.8万样本→3 epochs 防欠拟合\"}——越界键被拦截回退，手动档不消费" },
    },
    output: {
      // 声明面（保守）：additionalProperties 保持开放；只声明跨全部 return 路径类型稳定的
      // 顶层键，一律不写 required（多返回路径下无全路径必现字段）。依据＝execute 全部
      // return 逐条核对：失败早退（amend 缺 edits/落点解析/参数域校验/派生失败/护栏/
      // 预算与卡位校验/卡通道失败）均为 {ok:false, run_id, error?, note[, value|max_total_
      // tokens+cutoff_len]}；审批拒绝路径（approvalDeniedResult）为 {error,tool,outcome,note}
      // （无 ok/run_id——不可声明为必有）；成功主链（手动档/全自动档）为 {ok:true, run_id,
      // run_dir, run_dir_source, confirmed, fields, snapshot, training_prep_auto[, auto, tier,
      // sources, recommend_report|recommend, notification][, preflight][, amend]}。
      schema: {
        type: "object",
        additionalProperties: true,
        properties: {
          ok: { type: "boolean", description: "false＝结构化拒绝（error+note 带修复指引）；true＝方案确认已落快照" },
          run_id: { type: "string", description: "run 标识（回显）" },
          error: { type: "string", description: "拒绝码（如 image_min_pixels_fixed、max_total_tokens_exceeds_cutoff、nproc_invalid、global_batch_derive_failed、visible_devices_inconsistency、visible_devices_invalid、recommend_bs_invalid、accum_requires_nproc、nproc_anti_pattern_blocked、token_budget_invariant_violated、form_ask_failed、user_questions_unavailable、run_experiment_required、approval_denied 等——note 里有对应业务语言说明）" },
          note: { type: "string", description: "人读说明与修复指引；成功路径为预检清单/amend 摘要等附注" },
          value: { type: "string", description: "image_min_pixels_fixed 拒绝时用户传入的原值" },
          max_total_tokens: { type: "string", description: "max_total_tokens_exceeds_cutoff 拒绝时的预算值" },
          cutoff_len: { type: "string", description: "max_total_tokens_exceeds_cutoff 拒绝时的截断长度值" },
          run_dir: { type: "string", description: "run 目录绝对路径（成功路径）" },
          run_dir_source: { type: "string", description: "落点解析来源（workspace_path 显式/会话工作区/实例 runs 根）" },
          confirmed: { type: "boolean", description: "true＝确认值已落 config-snapshot.json" },
          auto: { type: "boolean", description: "true＝全自动训练档免审批直接落快照" },
          tier: { type: "string", description: "自动档回执的预设档位名" },
          training_prep_auto: {
            type: "object",
            additionalProperties: true,
            description: "确认后自动重跑 training_prep 段的回执（G5 候裁：措辞避让 flow-verb-lint 模式词，语义不变）：成功 {ok:true,note}；失败 {ok:false,note=重调指引}；pipeline 未装配 {skipped=原因}",
            properties: {
              ok: { type: "boolean" },
              note: { type: "string" },
              skipped: { type: "string" },
            },
          },
          fields: {
            type: "array",
            description: "方案卡全字段现值（成功路径）",
            items: {
              type: "object",
              additionalProperties: true,
              properties: {
                key: { type: "string", description: "配置键名" },
                value: { type: "string", description: "现值（一律字符串化）" },
                tag: { type: "string", enum: ["need_confirm", "from_registry", "default_used", "agent_recommend"], description: "取值来源标记" },
              },
            },
          },
          sources: { type: "object", additionalProperties: true, description: "自动档每键取值来源标注（键=配置键名，值=来源串）" },
          recommend_report: {
            type: "array",
            description: "agent 参数推荐逐键判定（自动档且传了 recommend 时）",
            items: {
              type: "object",
              additionalProperties: true,
              properties: {
                key: { type: "string" },
                accepted: { type: "boolean", description: "true＝采纳推荐；false＝拦截回退基线" },
                terminal: { type: "string", description: "终值（采纳=推荐值原样，拦截=基线建议）" },
                source: { type: "string", description: "来源串（内核 param_sources 文法内）" },
                note: { type: "string", description: "判定说明（采纳=理由摘录，拦截=越界/缺失事实）" },
              },
            },
          },
          recommend: { type: "string", description: "未传 recommend 时的回注（missing_fallback_defaults＝全键回退固定建议）" },
          notification: { type: "string", description: "自动档通报全文（每键取值+来源+拦截/护栏摘要）" },
          snapshot: { type: "string", description: "快照落点相对路径（runtime/webui/config-snapshot.json）" },
          preflight: { type: "string", description: "首跑预检清单附注（预检跑了且有检查项时）" },
          amend: { type: "string", description: "amend 摘要（改了哪些键；含越界拦截回退说明）" },
          tool: { type: "string", description: "审批拒绝路径的工具名（error=approval_denied 时）" },
          outcome: { type: "string", description: "审批拒绝结果（cancelled/rejected/unavailable）" },
        },
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 1) }],
    },
    presentCall: function(args: { action: string; run_id: string }) {
      // pending 态卡面——本次训练方案确认标题（具体 fields 在 execute 中构造后经 content 呈现）
      return {
        card: "generic" as const,
        title: args.action === "amend" ? `参数变更请示（仅改动项）— ${args.run_id}` : `本次训练方案确认 — ${args.run_id}`,
        kind: "other" as const,
      }
    },
    async execute(args: { action: "present" | "amend"; run_id: string; workspace_path?: string; overrides?: Record<string, unknown>; edits?: Record<string, unknown>; recommend?: Record<string, unknown> }, exec: { agent?: unknown; callId?: string; signal?: unknown }) {
      // E3（缺口 D）：run 落点三级单源（workspace_path 显式 > 会话工作区事实 > 实例
      // runsRoot 兜底——preflightFace E2 同一解析器，写面语义见 resolveConfirmRunDir）；
      // 快照/pending/段事实/会话绑定/KPI 全落同一棵树——方案确认值经此与内核读点同源。
      // 参数面先于落点解析（RunLayout/v3 fail-closed 后，run 不存在会先报 run_experiment_required
      // ——坏参数不该被它掩码，故 amend 的 edits 缺失在此先拒）。
      if (args.action === "amend" && Object.keys((args.edits ?? {}) as Record<string, unknown>).length === 0) {
        return asToolValue({ ok: false, run_id: args.run_id, note: AMEND_EDITS_REQUIRED_NOTE });
      }
      const resolvedRun = resolveConfirmRunDir(deps, args.run_id, args.workspace_path, exec);
      if (!resolvedRun.ok) {
        return asToolValue({ ok: false, run_id: args.run_id, error: resolvedRun.error, note: resolvedRun.note });
      }
      const runDir = resolvedRun.runDir;
      const runDirSource = resolvedRun.source;
      // F1（首跑体验批）§二.2：本次训练方案卡之前先出「首跑预检卡」——顺序机制保证：
      // preflight KPI 事实缺席且预检脚本在场时先跑预检（有问题项才出卡：needs_confirm
      // 合并一屏收集；derivable 项卡上可勾选 apply_derivables，经审批卡放行后内核
      // --apply 执行）。全绿只记 KPI 零介入；全自动训练档免阻塞不出卡（清单进返回体）；
      // 脚本缺席/预检失败＝跳过（训练方案链现状零回归——pin 未含脚本过渡态）。预检不
      // 替代各段校验、不阻塞本卡（用户取消预检卡也继续训练方案链）；KPI 首写固定天然
      // 幂等（amend 重呈不重跑预检）。
      let preflightNote: string | undefined;
      if (
        deps.preflight !== undefined &&
        readLaunchKpi(runDir)?.preflight === undefined &&
        preflightScriptAvailable(deps.preflight.command)
      ) {
        const outcome = await runPreflightFlow(deps.preflight, { runId: args.run_id, apply: false, workspacePath: args.workspace_path }, exec, {
          presentCard: !isTrainingAutopilot(ctx, exec),
        });
        if (outcome.ok && outcome.report !== undefined && outcome.report.items.length > 0) {
          preflightNote = [
            outcome.checklist ?? "",
            ...(outcome.decisions !== undefined ? [`预检确认决策（请转后续段参数）：${JSON.stringify(outcome.decisions)}`] : []),
          ].filter((line) => line !== "").join("\n");
        }
      }
      // 现值基线：已确认快照（不重问）→ run 的 IterationConfig 实值（批㉛段2：登记源，确认卡
      // 与 Web 摘要同源——deepspeed 等实值不再落回泛化缺省）→ pending 卡现值 → 缺省
      const snapshotPath = resolveRunFile(runDir, "webui/config-snapshot.json");
      // saveConfigSnapshot 形态＝{schema_version, confirmed}——基线取 confirmed 子对象
      // （批㉛段2 修正：原实现整文件映射，快照确认值从未真正入卡基线）
      const snapshot = (() => {
        if (!existsSync(snapshotPath)) return {} as Record<string, string>;
        try {
          const parsed = JSON.parse(readFileSync(snapshotPath, "utf8")) as { confirmed?: Record<string, string> };
          return parsed.confirmed ?? ({} as Record<string, string>);
        } catch {
          return {} as Record<string, string>;
        }
      })();
      const iterPath = resolveRunFile(runDir, "prep/iteration-config/iteration-config.json");
      let iterTraining: Record<string, string> = {};
      if (existsSync(iterPath)) {
        try {
          const iter = JSON.parse(readFileSync(iterPath, "utf8")) as { training?: Record<string, unknown>; dataset?: Record<string, unknown> };
          if (iter.training !== undefined && iter.training !== null && typeof iter.training === "object") {
            for (const [key, value] of Object.entries(iter.training)) {
              if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") iterTraining[key] = String(value);
            }
          }
          // D92：dataset_keys 内核实算值随 training 段一并展平入 baseline（单源＝IterationConfig
          // dataset 段——baseline→from_registry 通道把实算值带上卡面只读行；占位推导文案退役）
          const datasetKeys = iter.dataset?.["dataset_keys"];
          if (Array.isArray(datasetKeys) && datasetKeys.every((key) => typeof key === "string")) {
            iterTraining["dataset_keys"] = (datasetKeys as string[]).join("、");
          }
        } catch {
          iterTraining = {};
        }
      }
      // 批㊶-P P-1：三层智能缺省组装——
      //   L3 模型建议值（iteration-config 建议）经 harness clamp（epochs/lr/rank/cutoff/像素）；
      //   L2 派生（global_batch=256 目标 → accum 派生；deepspeed 缺省切 ds_z3_offload）；
      //   L1 固定智能缺省（用户不感知——确认卡不展开，落 train.sh 生成面）。
      // 保守缺省（bs1/accum8）仅作建议值缺失时兜底——链路级修正（bl run bs2/accum8/128 被打回
      // bs1/accum1/8 的根因＝实验门 train 段空时 TRAINING_REQUIRED_KEY_DEFAULTS 直落）。
      const L3_CLAMPERS: Record<string, (raw: string | number) => string | number> = {
        learning_rate: clampLearningRate,
        num_train_epochs: clampEpochs,
        lora_rank: clampLoraRank,
        cutoff_len: clampCutoffLen,
        image_max_pixels: clampImageMaxPixels,
      };
      for (const key of Object.keys(iterTraining)) {
        const clamp = L3_CLAMPERS[key];
        const rawValue = iterTraining[key];
        if (clamp !== undefined && rawValue !== undefined) iterTraining[key] = String(clamp(rawValue));
      }
      if (iterTraining["lora_rank"] !== undefined) iterTraining["lora_alpha"] = String(loraAlphaFor(Number(iterTraining["lora_rank"])));
      const baseline = { ...iterTraining, ...snapshot };
      const rawOverrides = (args.overrides ?? {}) as Record<string, unknown>;
      const overrides: Record<string, string> = {};
      for (const [key, value] of Object.entries(rawOverrides)) overrides[key] = String(value);
      // H7b：overrides 路径同样联动 alpha=2×rank（此前只有 iteration 建议值那条路联动）
      if (overrides["lora_rank"] !== undefined) {
        overrides["lora_alpha"] = String(loraAlphaFor(Number(overrides["lora_rank"])));
      }
      // H7a：overrides 也走同一道形状校验（此前 clamp 只作用于 iteration 建议值，
      // 导致 image_min_pixels=802816 与 max_total_tokens>cutoff 能直接进卡）
      if (overrides["image_min_pixels"] !== undefined && overrides["image_min_pixels"].trim() !== "65536") {
        return asToolValue({
          ok: false, error: "image_min_pixels_fixed", run_id: args.run_id,
          value: overrides["image_min_pixels"],
          note: "像素下限固定 65536（数据构造/训练/评估同一像素对），不接受改动；只可改上限（image_max_pixels）",
        });
      }
      if (overrides["max_total_tokens"] !== undefined && overrides["cutoff_len"] !== undefined
        && Number(overrides["max_total_tokens"]) > Number(overrides["cutoff_len"])) {
        return asToolValue({
          ok: false, error: "max_total_tokens_exceeds_cutoff", run_id: args.run_id,
          max_total_tokens: overrides["max_total_tokens"], cutoff_len: overrides["cutoff_len"],
          note: "总预算不得超过单条截断长度（cutoff_len）——两者是上下界关系，请先调 cutoff_len 或压低预算",
        });
      }
      let amendNote: string | undefined;
      let amended: Record<string, string> | undefined;
      // 批㊶-W F5：结构化值域 clamp 表（amend edits 与表单卡提交共用——文字解析链退役，
      // clamp 只认结构化值；负样本构造带 F2 入表）。
      const STRUCTURED_CLAMPERS: Record<string, (raw: string | number) => string | number> = {
        learning_rate: clampLearningRate,
        num_train_epochs: clampEpochs,
        lora_rank: clampLoraRank,
        cutoff_len: clampCutoffLen,
        image_max_pixels: clampImageMaxPixels,
        negative_ratio_target: clampNegativeRatio,
      };
      const clampEdits = (edits: Record<string, string>): string[] => {
        const clampedKeys: string[] = [];
        for (const [key, rawValue] of Object.entries(edits)) {
          const clamp = STRUCTURED_CLAMPERS[key];
          if (clamp === undefined) continue;
          const clamped = String(clamp(rawValue));
          if (clamped !== String(rawValue).trim()) {
            edits[key] = clamped;
            clampedKeys.push(`${key}=${String(rawValue).trim()}→${clamped}`);
          }
        }
        return clampedKeys;
      };
      if (args.action === "amend") {
        // 批㊶-W F5：结构化 amend——edits 键值对象（用户聊天话术经 agent 语义理解后转入）；
        // 自由文本解析链退役（自由文本永不直达生成面）。
        // edits 缺失已在 execute 入口拒（单源：AMEND_EDITS_REQUIRED_NOTE）——此处只用值
        const rawEdits = (args.edits ?? {}) as Record<string, unknown>;
        amended = {};
        for (const [key, value] of Object.entries(rawEdits)) amended[key] = String(value);
        // 改参值一律过确定性护栏（同 L3 clamp 域）——越界回退到域边界＋说明可读（不静默）
        const clampedKeys = clampEdits(amended);
        amendNote = `已提交变更请示：${Object.keys(amended).join(", ")}；其余按现值${clampedKeys.length > 0 ? `；越界拦截回退（域边界）：${clampedKeys.join("、")}` : ""}`;
      }
      // 批㊶R前置②：卡数基线＝机器事实拉满（owner 裁定：训练默认拉满可用卡·训练时长优先）——
      // iteration-config/快照显式值（from_registry）优先保留；用户显式覆盖（overrides/amend）
      // 次之且可低于机器事实（降档仅用户明确要求）；两者皆缺且机器事实缺失＝machine-facts
      // 停下问（不设默认值——指令硬约束）
      // 批㊶-S5 §九：基模型路径基线（默认锚点＝模型库位置下 Qwen3-VL-32B-Instruct——owner 偏置，
      // 卡上可改；模型库未配置则不注入、字段走空缺省需确认）
      if (baseline["base_model_path"] === undefined) {
        const anchor = defaultBaseModelPath(process.env);
        if (anchor !== null) baseline["base_model_path"] = anchor;
      }
      // 批㊶-S5 门2修复①：训练卡数基线取值链——设置面五字段块 train_gpu_baseline ＞
      // 未配置回退探测拉满（gpuCount）＞ 机器事实缺失停下问（§二③语义；确认卡仍逐次可改）
      const settingsBaseline: string | null = ((): string | null => {
        try {
          const raw = openSettingsStore(instanceSettingsPath(process.env)).get().storage.train_gpu_baseline.trim();
          return raw !== "" && Number.isFinite(Number(raw)) && Number(raw) > 0 ? raw : null;
        } catch {
          return null;
        }
      })();
      // —— 训练卡数来源链（owner 2026-10-26：内核已无卡数缺省，harness 也绝不预填 8）——
      // 用户填写 > 确认快照 > 实例配置（设置面训练卡数基线）> 卡位个数 > 待定。
      // 「待定」不写值、不派生 accum（卡面显示「待定（先定卡数）」），由用户给数或给卡位；
      // 机器可用卡数（nvidia-smi）**不再**作为填充来源——它就是过去那个「默认 8」的来源。
      type NprocSource = "user" | "snapshot" | "settings" | "devices" | "none";
      const explicitNproc = overrides["nproc_per_node"] ?? amended?.["nproc_per_node"];
      let nprocSource: NprocSource = "none";
      if (explicitNproc !== undefined && String(explicitNproc).trim() !== "") {
        nprocSource = "user";
      } else if (baseline["nproc_per_node"] !== undefined && String(baseline["nproc_per_node"]).trim() !== "") {
        nprocSource = "snapshot";
      } else {
        // 卡位个数优先于实例配置：卡位是用户在本次卡上声明的运行范围（内核链里「声明卡位个数」
        // 也高于 deploy 绑卡串），实例基线只是操作者给的默认参照，不该盖掉本次声明。
        const deviceCount = visibleDevicesCountOf(overrides["visible_devices"] ?? baseline["visible_devices"] ?? "");
        if (deviceCount !== null && deviceCount > 0) {
          baseline["nproc_per_node"] = String(deviceCount);
          nprocSource = "devices";
        } else if (settingsBaseline !== null) {
          baseline["nproc_per_node"] = settingsBaseline;
          nprocSource = "settings";
        }
      }
      const nprocValueNow = String(explicitNproc ?? baseline["nproc_per_node"] ?? "").trim();
      const nprocNumNow = Number(nprocValueNow);
      const nprocKnown = nprocValueNow !== "" && Number.isFinite(nprocNumNow) && Number.isInteger(nprocNumNow) && nprocNumNow > 0;
      // E4-乙（改动 2）：bs 卡面缺省＝内核缺省分档单源（kernelBsDefaultOf——cutoff<10000→2；
      // 删 `?? 2` 硬编码，与 training_overrides 桥 convention 同源）；注入态标 convention
      // （表单卡 hint 与自动档快照 sources 呈现——「缺省不静默」）。
      const bsConventionInjected = baseline["per_device_train_batch_size"] === undefined;
      if (bsConventionInjected) {
        const cutoffRaw = Number(baseline["cutoff_len"]);
        baseline["per_device_train_batch_size"] = String(kernelBsDefaultOf(Number.isFinite(cutoffRaw) && cutoffRaw > 0 ? cutoffRaw : undefined));
      }
      // L2 派生（bs×nproc 除尽 256 校验——除不尽/矛盾即停点问题串）。
      // 卡数未定时**不派生** accum（否则就是拿假设卡数算出一个假值），卡面转「待定」。
      const bsNum = Number(baseline["per_device_train_batch_size"]);
      if (nprocValueNow !== "" && !nprocKnown) {
        return asToolValue({ ok: false, run_id: args.run_id, error: "nproc_invalid", note: `训练卡数现值（${nprocValueNow}）非正整数——停下核实，不猜测` });
      }
      let accumPending = false;
      if (nprocKnown) {
        const accumDerived = deriveGradAccum(Number.isFinite(bsNum) && bsNum > 0 ? bsNum : kernelBsDefaultOf(undefined), nprocNumNow);
        if ("error" in accumDerived) {
          return asToolValue({ ok: false, run_id: args.run_id, error: "global_batch_derive_failed", note: accumDerived.error });
        }
        // H7g：派生只填空缺——用户显式给了 accum 就不派生（今天实测：卡上 2 落盘 16）
        if (overrides["gradient_accumulation_steps"] === undefined) {
          baseline["gradient_accumulation_steps"] = String(accumDerived.accum);
        }
      } else if (overrides["gradient_accumulation_steps"] === undefined) {
        // 卡数待定：累积既不能派生、也不许用静态缺省顶上（配置键里的旧缺省 8 正是「猜一个值」）。
        // 清成空串，卡面标注「待定（先定卡数）」；用户显式给的 accum 仍保留。
        accumPending = true;
        delete baseline["gradient_accumulation_steps"];
      }
      // P-1c：deepspeed 智能缺省＝ds_z3_offload（显式 > 缺省——iteration-config 显式声明优先）
      if (baseline["deepspeed"] === undefined) baseline["deepspeed"] = SMART_DEEPSPEED_DEFAULT;
      let fields: ConfigConfirmField[] = (() => {
        if (amended === undefined) return buildConfigConfirmFields(overrides, { fromRegistry: Object.keys(baseline).length > 0 ? baseline : undefined });
        // 改参重呈：现值基线保持原三态，仅应答改动项升 need_confirm（值替换）
        const base = buildConfigConfirmFields({}, { fromRegistry: Object.keys(baseline).length > 0 ? baseline : undefined });
        return base.map((field) => (amended[field.key] !== undefined ? { key: field.key, value: String(amended[field.key]), tag: "need_confirm" as const } : field));
      })();
      // 卡数 × 卡位 同源同传（owner 2026-10-26）：两者都给了且个数不等 → 当场拒，
      // 不静默取其一（取哪个都会让「卡面写的」与「实际绑的」对不上）。
      const deviceConsistency = nprocDeviceConsistencyNoteOf(
        String(fields.find((field) => field.key === "visible_devices")?.value ?? ""),
        String(fields.find((field) => field.key === "nproc_per_node")?.value ?? nprocValueNow),
      );
      if (deviceConsistency !== null) {
        return asToolValue({ ok: false, run_id: args.run_id, error: "visible_devices_inconsistency", note: deviceConsistency });
      }
      // 训练自动驾驶分支（预设 atf-training ＋ 权限档 danger-full-access 两轴齐备）：
      // 不调用 requestApproval 阻塞，以智能缺省（L3 clamp 建议＋L2 派生）＋agent 参数推荐
      // （护栏校验）直接落 config-snapshot，卡面内容转为通报（告警行＋alerts.json，含每键
      // 取值＋来源标注）。任一轴缺席＝人工档，行为零变化（判据单源 trainingPreset）。
      const autoTier = isTrainingAutopilot(ctx, exec);
      const recommendReport: RecommendVerdict[] = [];
      const reason = (() => {
        const rawRecommend = (args.recommend ?? {}) as Record<string, unknown>;
        return typeof rawRecommend["reason"] === "string" ? rawRecommend["reason"] : undefined;
      })();
      if (autoTier && args.action !== "amend") {
        const rawRecommend = (args.recommend ?? {}) as Record<string, unknown>;
        const baselineByKey = new Map(fields.map((field) => [field.key, field.value]));
        for (const [key, value] of Object.entries(rawRecommend)) {
          if (key === "reason") continue;
          const baselineValue = baselineByKey.get(key) ?? "";
          const verdict = evalAgentRecommend(key, value, baselineValue, reason, { maxNproc: gpuCount });
          recommendReport.push(verdict);
          if (verdict.accepted) {
            const field = fields.find((f) => f.key === key);
            if (field !== undefined) {
              field.value = verdict.terminal;
              field.tag = "agent_recommend";
            }
            // alpha 随 rank 联动（确定性，非判断）：rank 推荐被采纳 → alpha=2×rank 同标 agent 推荐
            if (key === "lora_rank") {
              const alphaField = fields.find((f) => f.key === "lora_alpha");
              if (alphaField !== undefined) {
                alphaField.value = String(loraAlphaFor(Number(verdict.terminal)));
                alphaField.tag = "agent_recommend";
                recommendReport.push({ key: "lora_alpha", accepted: true, terminal: alphaField.value, source: verdict.source, note: `alpha 随 rank=${verdict.terminal} 联动（2×rank）` });
              }
            }
          }
        }
        // bs 被推荐改动 → accum 重派生（L2 整除校验，除不尽即停点问题串，禁静默取整）
        const bsField = fields.find((f) => f.key === "per_device_train_batch_size");
        const baselineBs = String(baseline["per_device_train_batch_size"] ?? "");
        if (bsField !== undefined && bsField.value !== baselineBs) {
          const bsNumNew = Number(bsField.value);
          if (!Number.isFinite(bsNumNew) || bsNumNew <= 0 || !Number.isInteger(bsNumNew)) {
            return asToolValue({ ok: false, run_id: args.run_id, error: "recommend_bs_invalid", note: `推荐 bs=${bsField.value} 不是正整数——拦截，未落快照` });
          }
          // 卡数未知时不派生（同一纪律：不拿假设卡数算 accum）——要派生就必须先有卡数
          if (!nprocKnown && overrides["gradient_accumulation_steps"] === undefined) {
            return asToolValue({
              ok: false,
              run_id: args.run_id,
              error: "accum_requires_nproc",
              note: "训练卡数还没定（卡面「待定」）——按全局批量推不出梯度累积：请先给训练卡数或给出卡位，或直接给 gradient_accumulation_steps",
            });
          }
          const reDerived = deriveGradAccum(bsNumNew, nprocNumNow);
          if ("error" in reDerived) {
            return asToolValue({ ok: false, run_id: args.run_id, error: "global_batch_derive_failed", note: reDerived.error });
          }
          const accumField = fields.find((f) => f.key === "gradient_accumulation_steps");
          if (accumField !== undefined) {
            accumField.value = String(reDerived.accum);
            accumField.tag = "agent_recommend";
            recommendReport.push({ key: "gradient_accumulation_steps", accepted: true, terminal: String(reDerived.accum), source: "default:harness-smart-defaults", note: `accum 随 bs=${bsField.value} 派生（gb=${reDerived.globalBatch} 不变）` });
          }
        }
      }
      // 批㊶R前置④：反模式拦截（确定性——建卡时；本 fields 即生效配置输入，拦截先于卡面/快照）
      //   A（A-C3b E11）：单卡×任意 deepspeed×bnb_4bit → 非用户显式回退可用卡数＋note；
      //   用户显式（need_confirm）不回退不改值，conflicts 冲突原文标注上卡面/回执，内核拒；
      //   B. 超机器事实上限/非用户显式低配 → 回退拉满（need_confirm＝用户显式降档放行）；
      //   回退后 accum 随卡数重派生（整除校验不过即停点）。
      // 卡数未知（待定）时护栏无输入——跳过（护栏判的是「给了卡数之后的取舍」，不是替用户定卡数）。
      // 卡位来源的卡数是用户声明的卡位个数（真实来源），作回退参照，避免被「拉满偏置」改写。
      // 回退参照（判据单源）：
      //   有主值 = 用户填写／卡位个数／已确认方案（快照/iteration-config 沿用值）——**一律不改写**，
      //     参照传本次值本身（nproc === reference ⇒ 护栏的「低配拉满」支不触发）；
      //   无主值（实例基线／agent 推荐／旧配置）——保留旧回退语义（参照＝实例基线）。
      // 理由：UAT 那刀的根因就是「用户确认了 4 卡、被 8 卡盖掉」；只要已确认值还可能被拉满，
      // 这条路就没真正堵住。
      const nprocHasOwner = nprocSource === "user" || nprocSource === "devices" || nprocSource === "snapshot";
      const guardResult = accumPending
        ? { hits: [], conflicts: [] }
        : guardNprocAntiPatterns(fields, {
            gpuCount,
            baselineNproc: nprocHasOwner ? nprocValueNow : settingsBaseline,
            qlora: qloraActive,
          });
      if ("error" in guardResult) {
        return asToolValue({ ok: false, run_id: args.run_id, error: "nproc_anti_pattern_blocked", note: guardResult.error });
      }
      const guardNotes: string[] = [];
      // A-C3b E11：用户显式冲突标注（不回退）——与回退 note 同走 guardNotes 呈现面
      //（卡面 note/pending 卡/表单卡 detail/审批回执/自动档通报），值保持用户显式原样交内核。
      for (const conflict of guardResult.conflicts) guardNotes.push(conflict.note);
      for (const hit of guardResult.hits) {
        if (hit.key !== "nproc_per_node") continue;
        const nprocField = fields.find((f) => f.key === "nproc_per_node");
        if (nprocField !== undefined) nprocField.value = hit.revertedTo;
        const bsField = fields.find((f) => f.key === "per_device_train_batch_size");
        const bsGuard = Number(bsField?.value ?? String(kernelBsDefaultOf(undefined)));
        const reDerived = deriveGradAccum(Number.isFinite(bsGuard) && bsGuard > 0 ? bsGuard : kernelBsDefaultOf(undefined), Number(hit.revertedTo));
        if ("error" in reDerived) {
          return asToolValue({ ok: false, run_id: args.run_id, error: "global_batch_derive_failed", note: reDerived.error });
        }
        const accumField = fields.find((f) => f.key === "gradient_accumulation_steps");
        if (accumField !== undefined) accumField.value = String(reDerived.accum);
        guardNotes.push(hit.note);
      }
      const title = args.action === "amend" ? `参数变更请示（仅改动项）— run ${args.run_id}` : `本次训练方案确认 — run ${args.run_id}`;
      // 批㊶-W F5：双段式文案（共用 helper——表单卡改值提交，聊天打字路径退役）
      const baseNote = dualStageNote("本次训练方案卡", { amendNote: amendNote });
      const note = guardNotes.length > 0 ? `${baseNote}\n${guardNotes.join("\n")}` : baseNote;
      if (autoTier) {
        // —— 全自动档：免阻塞落快照＋通报呈现（无静默：每键取值＋来源标注可回看） ——
        // 批次 R H1-1：落快照前 TokenBudget 关系终检（fail-closed——两条不变式不成立/不等无理由
        // 即拒，不静默落盘；agent 推荐理由 reason 或 amend 的 token_budget_sync_reason 兼作
        // 不同步理由——推荐改预算与 cutoff 不等须附理由，无理由即拦）。
        const autoBudgetCheck = tokenBudgetCheckOf(fields, String(amended?.["token_budget_sync_reason"] ?? reason ?? ""));
        if (autoBudgetCheck.violations.length > 0) {
          return asToolValue({ ok: false, run_id: args.run_id, error: "token_budget_invariant_violated", note: `${autoBudgetCheck.violations.join("；")}——快照未落盘；同步 cutoff_len 或补理由后重推` });
        }
        // D76：卡位卡前校验（自动档免卡面——落快照前同样 fail-closed，红字业务语言回传）。
        const autoDeviceViolations = visibleDevicesViolationsOf(fields);
        if (autoDeviceViolations.length > 0) {
          return asToolValue({ ok: false, run_id: args.run_id, error: "visible_devices_invalid", note: `${autoDeviceViolations.join("；")}——快照未落盘；请修正卡位或留空（留空＝全部可见卡，走 deploy 缺省）后重推` });
        }
        const sources: Record<string, string> = {};
        for (const field of fields) {
          sources[field.key] =
            field.tag === "agent_recommend"
              ? (recommendReport.find((v) => v.key === field.key && v.accepted)?.source ?? "default:harness-smart-defaults")
              : field.tag === "need_confirm"
                ? "user-specified"
                : field.key === "per_device_train_batch_size" && bsConventionInjected
                  ? "convention:kernel-bs-default" // E4-乙：bs 内核缺省注入态标 convention（快照 sources 呈现）
                  : "default:harness-smart-defaults";
        }
        const confirmed = confirmedSnapshotOf(fields);
        const rejectedNotes = recommendReport.filter((v) => !v.accepted).map((v) => v.note);
        const recommendSummary = args.action === "amend"
          ? `；改参：${Object.keys(amended ?? {}).join(", ") || "（纯确认）"}`
          : recommendReport.length > 0
            ? `；agent 推荐：${recommendReport.map((v) => `${v.key}=${v.terminal}${v.accepted ? "✓" : "✗"}`).join(" ")}${reason !== undefined && reason.trim() !== "" ? `（理由：${reason.replace(/\s+/g, " ").slice(0, 80)}）` : ""}`
            : "；agent 推荐缺失——全键回退固定建议";
        // b5 像素对复用补丁：变更提示＋关系警示进通报（只提示不阻塞——指令 b5 §三）。
        const pixelChangeAuto = pixelPairChangeNoteOf(fields, baseline);
        const pixelViolationAuto = pixelPairViolationNoteOf(fields);
        const notification = `全自动训练档·配置自动确认（免审批，run ${args.run_id}）——${fields.map((f) => `${f.key}=${f.value}[${sources[f.key]}]`).join(" ")}${recommendSummary}${rejectedNotes.length > 0 ? `；拦截：${rejectedNotes.join("；")}` : ""}${guardNotes.length > 0 ? `；卡数护栏：${guardNotes.join("；")}` : ""}${pixelChangeAuto !== undefined ? `；${pixelChangeAuto}` : ""}${pixelViolationAuto !== undefined ? `；${pixelViolationAuto}` : ""}`;
        // 不写 pending 卡（无卡可应答——卡面内容转为通报）；改参走 amend 纯文字（同样免阻塞）
        appendNotification(runDir, { level: "info", kind: "config_auto", reason: notification, since: new Date().toISOString() });
        saveConfigSnapshot(runDir, confirmed, { auto: true, tier: ATF_TRAINING_PRESET, sources });
        // 批㊶Q增补二3：自动档同样确认完成——历史残留 pending 卡（如手动卡后切档）一并清理
        clearPending(runDir);
        // E4-乙（改动 2）：停写 iteration-config——快照是训练参数唯一出口（param_sources
        // 与 training 段由内核 training_prep 段写 user_confirmed(ref=stage:training_overrides)；
        // harness 侧回写面整体退役，applyConfirmedToIterationConfig 随删）。
        appendSegmentFact(runDir, "experiment_setup", "atf_config_confirm"); // D96：段事实键对齐内核段名（原 experiment_config 老键退役）
        const sessionIdAuto = sessionIdOfExec(exec);
        if (sessionIdAuto !== undefined) appendBinding(runDir, sessionIdAuto);
        injectBashRunWorkspace(runDir); // 批㊶-S1 门2修复：围栏可写根随 run 切换更新
        // 三期批 1a：确认即自动重触发 training_prep（T7 时序下移机制）
        const trainingPrepAuto = await autoRetriggerTrainingPrep(deps, ctx, exec, args.run_id, typeof args.workspace_path === "string" ? args.workspace_path : undefined, runDir);
        return asToolValue({
          ok: true,
          run_id: args.run_id,
          // E3：落点与来源透出（三级单源——快照实际落哪棵树可核对）
          run_dir: runDir,
          run_dir_source: runDirSource,
          confirmed: true,
          auto: true,
          training_prep_auto: trainingPrepAuto,
          tier: ATF_TRAINING_PRESET,
          fields,
          sources,
          ...(recommendReport.length > 0 ? { recommend_report: recommendReport } : { recommend: "missing_fallback_defaults" }),
          notification,
          snapshot: "runtime/webui/config-snapshot.json",
          ...(preflightNote !== undefined ? { preflight: preflightNote } : {}),
          ...(amendNote !== undefined ? { amend: amendNote } : {}),
        });
      }
      if (args.recommend !== undefined) {
        // 手动档：recommend 为全自动档专属通道——零消费零行为变化（回归红线），仅如实回注
        return asToolValue({ ok: false, run_id: args.run_id, note: "recommend 为全自动训练档专属（当前会话为权限档）——手动档请用 overrides/edits 结构化改参；档位切换须经界面人工操作" });
      }
      // —— 批㊶-W F5：表单卡双段式（手动档）——
      // 第一段＝DSH 原生问题卡 form intent（vendor patch 0003）：逐键输入框＋现值预填＋clamp
      // 域提示；提交回结构化 key=value selected。第二段＝审批卡 Allow once（账本不变）。
      // Reject → 回表单卡（带上次值）循环；关闭表单卡（ASK_CANCELLED）＝结构化取消。
      const userQuestions = ctx.get("userQuestions") as FormAskService | undefined;
      if (userQuestions === undefined || typeof userQuestions.ask !== "function") {
        return asToolValue({ ok: false, run_id: args.run_id, error: "user_questions_unavailable", note: "DSH user-questions 服务未挂载——表单卡通道不可用（fail-closed；不退纯文字链）" });
      }
      // —— 决策卡（选项形态）先于录入卡 ——
      // owner 2026-10-26：枚举值不再塞进表单输入框让用户手打（原状：多选用量 0、全部枚举当纯文本）。
      // 决策卡只收闭集选择（可多选处开 multiSelect），自由输入走客户端选项组末尾的「其他」；
      // 改参（amend）不带决策卡——用户已给显式 structured edits，重复问是噪声。
      if (args.action !== "amend") {
        const decisions = buildConfigChoiceQuestions(fields, gpuCount);
        if (decisions.questions.length > 0) {
          let decisionAnswers: { answers: ReadonlyArray<{ id: string; selected: ReadonlyArray<string>; custom?: string }> };
          try {
            decisionAnswers = await userQuestions.ask({ questions: decisions.questions, agent: exec.agent, signal: exec.signal });
          } catch (cause) {
            const diagRel = appendAskFailureDiagnostic(runDir, "atf_config_confirm", "config-choice", cause);
            if ((cause as { code?: string }).code === "ASK_CANCELLED") {
              return approvalDeniedResult("atf_config_confirm", "cancelled");
            }
            return asToolValue({ ok: false, run_id: args.run_id, error: "form_ask_failed", note: `决策卡应答失败：${String(cause).slice(0, 200)}（通道诊断已落 run 目录 ${diagRel}）` });
          }
          const chosen = editsFromFormAnswers(decisionAnswers, decisions.picks);
          for (const [key, value] of Object.entries(chosen)) {
            if (value === "") continue;
            const field = fields.find((entry) => entry.key === key);
            if (field === undefined) continue;
            // 用户在决策卡上点选＝当次显式选择（来源标 user-specified，与表单改值同义）
            field.value = value;
            field.tag = "need_confirm";
          }
        }
      }
      // 批次 R H1-1：进卡初始校验态（基线惯例值 9000/9000/12800 恒通过；登记值异常进卡即红字）。
      const initialBudgetViolations = tokenBudgetCheckOf(fields, "").violations;
      // D76：卡位卡前校验态（缺省空恒通过；amend 携 visible_devices 异常值进卡即红字）。
      const initialDeviceViolations = visibleDevicesViolationsOf(fields);
      // b5 像素对复用补丁：进卡关系警示（min<max——只提示不阻塞）。
      const initialPixelViolation = pixelPairViolationNoteOf(fields);
      writePending(runDir, { kind: "config_confirm", run_id: args.run_id, title, fields, note: `${note}\n${tokenBudgetFaceText(fields, initialBudgetViolations)}${initialDeviceViolations.length > 0 ? `\n${initialDeviceViolations.join("\n")}` : ""}${initialPixelViolation !== undefined ? `\n${initialPixelViolation}` : ""}`, at: new Date().toISOString() });
      // TokenBudget 关系校验态（跨轮呈现——violations 非空时表单卡红字重呈，
      // 不进审批卡＝禁用确认；清零后恢复授权链）。卡位校验同机制（D76——红字重呈，
      // 0–7 子集＋个数＝nproc 须成立才放行授权）。
      let budgetViolations: string[] = initialBudgetViolations;
      let deviceViolations: string[] = initialDeviceViolations;
      for (;;) {
        // 批㊶-W 真机修正：typert lossless JSON 拒绝嵌套 undefined（对象键值 undefined
        // 即「not lossless JSON data」）——可选键一律条件 spread，禁显式 undefined 值。
        if (accumPending) {
          const accumFieldPending = fields.find((field) => field.key === "gradient_accumulation_steps");
          if (accumFieldPending !== undefined && accumFieldPending.tag !== "need_confirm") accumFieldPending.value = "";
        }
        const fieldNotes: Record<string, string> = {};
        if (nprocSource !== "none") fieldNotes["nproc_per_node"] = `值来源：${NPROC_SOURCE_LABEL[nprocSource]}`;
        if (accumPending) fieldNotes["gradient_accumulation_steps"] = "待定（先定卡数）";
        const formFields = [
          ...configFormFieldsOf(fields, gpuCount, { collectedByChoices: args.action !== "amend", notes: fieldNotes }),
          // 批次 R H1-1：不同步理由输入行（预算与 cutoff 不等时必填——空即拦确认；
          // 相等时留空。理由是用户输入，不自动生成；不落配置（非配置键）。
          { key: "token_budget_sync_reason", label: "token_budget_sync_reason", value: "", placeholder: "预算与 cutoff 不等时的不同步理由（不等必填；相等留空）——同步请在 cutoff_len 框直接填预算值（用户动作）" },
        ];
        const formDetail = [
          // F1：预检清单首行注入（预检卡在前、本次训练方案卡承接呈现——清单随卡可回看）
          ...(preflightNote !== undefined ? [preflightNote] : []),
          "改参：在输入框改值后提交；不改：直接提交（按现值）。提交后仍需审批卡 Allow once 才生效——表单卡只收改参、不承载授权。",
          // D92：dataset_keys 只读行（输入框已滤——实算值/缺席均如实呈现，不造占位数）
          datasetKeysFaceLineOf(fields),
          ...(amendNote !== undefined ? [amendNote] : []),
          ...(guardNotes.length > 0 ? [`卡数护栏：${guardNotes.join("；")}`] : []),
          tokenBudgetFaceText(fields, budgetViolations),
          // 卡数待定：把「为什么累积是空的」直接说清（不猜 1 也不猜 8）
          ...(accumPending
            ? ["梯度累积：待定（先定卡数）——卡数没定就推不出累积步数（全局批量 ÷（单卡 batch × 卡数））；给卡数或给卡位后自动补齐。"]
            : []),
          // D76：卡位红字行（0–7 子集/不重复/个数＝nproc——业务语言，零内部码）。
          ...(deviceViolations.length > 0 ? deviceViolations : []),
          // b5 像素对复用补丁：像素对关系警示（每轮现算——只提示不阻塞确认链）。
          ...(pixelPairViolationNoteOf(fields) !== undefined ? [pixelPairViolationNoteOf(fields)!] : []),
        ].join("\n");
        let answers: { answers: ReadonlyArray<{ id: string; selected: ReadonlyArray<string> }> };
        try {
          answers = await userQuestions.ask({
            questions: [formAskQuestion({
              id: `config-confirm-${args.run_id}`,
              question: `本次训练方案确认 — ${args.run_id}`,
              header: "训练配置",
              detail: formDetail,
              fields: formFields,
              submitLabel: "确认并继续",
            })],
            agent: exec.agent,
            signal: exec.signal,
          });
        } catch (cause) {
          // A1 伴生缺陷收口：卡通道失败不再零日志——诊断落 run 目录（路径随 note 可定位）
          const diagRel = appendAskFailureDiagnostic(runDir, "atf_config_confirm", `config-confirm-${args.run_id}`, cause);
          if ((cause as { code?: string }).code === "ASK_CANCELLED") {
            return approvalDeniedResult("atf_config_confirm", "cancelled");
          }
          return asToolValue({ ok: false, run_id: args.run_id, error: "form_ask_failed", note: `表单卡应答失败：${String(cause).slice(0, 200)}（通道诊断已落 run 目录 ${diagRel}）` });
        }
        // 结构化 edits（selected key=value——协议零改动的结构化回传面）
        const submitted = editsFromFormAnswers(answers);
        // 与进卡前 fields diff：预填未动的键不算改动（按现值）；必填拦空兜底
        const beforeByKey = new Map(fields.map((f) => [f.key, f.value]));
        const changedEdits: Record<string, string> = {};
        for (const [key, value] of Object.entries(submitted)) {
          if (value === "") continue;
          if (beforeByKey.get(key) !== value) changedEdits[key] = value;
        }
        const clampedKeys = clampEdits(changedEdits);
        // bs/nproc 改动 → accum 随卡数重派生（L2 整除校验——与自动档同语义，防 global batch 破）
        let loopNote = "";
        if (changedEdits["per_device_train_batch_size"] !== undefined || changedEdits["nproc_per_node"] !== undefined) {
          const nprocRaw = changedEdits["nproc_per_node"] ?? fields.find((f) => f.key === "nproc_per_node")?.value;
          const bsRaw = changedEdits["per_device_train_batch_size"] ?? fields.find((f) => f.key === "per_device_train_batch_size")?.value ?? String(kernelBsDefaultOf(undefined));
          const nprocNow = Number(nprocRaw);
          const bsNow = Number(bsRaw);
          if (Number.isFinite(nprocNow) && nprocNow > 0 && Number.isFinite(bsNow) && bsNow > 0) {
            const reDerived = deriveGradAccum(Math.round(bsNow), Math.round(nprocNow));
            if ("error" in reDerived) {
              return asToolValue({ ok: false, run_id: args.run_id, error: "global_batch_derive_failed", note: `改参后 global batch 派生失败（bs=${bsNow}×nproc=${nprocNow}）：${reDerived.error}——请回表单卡调整组合` });
            }
            const accumField = fields.find((f) => f.key === "gradient_accumulation_steps");
            if (accumField !== undefined && changedEdits["gradient_accumulation_steps"] === undefined) {
              changedEdits["gradient_accumulation_steps"] = String(reDerived.accum);
              loopNote = `；accum 随派生更新=${reDerived.accum}（gb=${reDerived.globalBatch} 不变）`;
            }
          }
        }
        for (const [key, value] of Object.entries(changedEdits)) {
          const field = fields.find((f) => f.key === key);
          if (field !== undefined) {
            field.value = value;
            field.tag = "need_confirm";
          }
        }
        if (clampedKeys.length > 0 || loopNote !== "") {
          amendNote = `本轮改参：${Object.keys(changedEdits).join(", ") || "（按现值确认）"}${clampedKeys.length > 0 ? `；越界拦截回退（域边界）：${clampedKeys.join("、")}` : ""}${loopNote}`;
        }
        // b5 像素对复用补丁：max 变更提示（不阻塞——随 amendNote 下一轮 detail/审批卡可见）。
        const pixelChangeNote = pixelPairChangeNoteOf(fields, baseline);
        if (pixelChangeNote !== undefined) {
          amendNote = amendNote !== undefined ? `${amendNote}；${pixelChangeNote}` : pixelChangeNote;
        }
        // 批次 R H1-1：TokenBudget 关系校验（服务端闸——与表单卡 detail 红字同源单源函数）。
        // violations 非空＝禁用确认：不进审批卡，红字重呈表单卡；预算与 cutoff 不等时
        // 同步是用户动作（cutoff_len 框直接填预算值）不自动，不同步须填理由（空即拦）。
        const syncReason = changedEdits["token_budget_sync_reason"] ?? "";
        delete changedEdits["token_budget_sync_reason"];
        budgetViolations = tokenBudgetCheckOf(fields, syncReason).violations;
        // D76：卡位卡前校验（每轮现算——违规红字重呈表单卡，不进审批卡＝禁用确认）。
        deviceViolations = visibleDevicesViolationsOf(fields);
        if (budgetViolations.length > 0 || deviceViolations.length > 0) continue;
        // 第二段＝审批卡（授权唯一落点——Reject 回表单卡循环）；E5 模板四行＋字段表续行
        const verdict = await requestApproval(ctx, exec, "atf_config_confirm",
          buildApprovalReason({
            action: "确认训练配置并落快照",
            target: `（${title}）`,
            effect: "写 run 配置快照（确认值全部键＋TokenBudget 三要素）",
            reversible: "可逆（可改参后重新确认）",
          }) + `\n${renderFields(fields)}\n${tokenBudgetFaceText(fields, [])}\n${note}${amendNote !== undefined ? `\n${amendNote}` : ""}${pixelPairViolationNoteOf(fields) !== undefined ? `\n${pixelPairViolationNoteOf(fields)}` : ""}`);
        if (verdict.ok) break;
        if (verdict.outcome === "rejected") {
          // Reject → 回表单卡（带上次值——fields 已就地更新）
          continue;
        }
        return approvalDeniedResult("atf_config_confirm", verdict.outcome);
      }
      // 确认：全字段按现值落快照（confirmedSnapshotOf 单源——卡位空值不落，D76）
      const confirmed = confirmedSnapshotOf(fields);
      saveConfigSnapshot(runDir, confirmed);
      // 批㊶Q增补二3：确认完成即清 pending 卡（备份改名 .answered——残留则 UI 持续渲染待确认态）
      clearPending(runDir);
      // 批㊶-P P-1a 回写面退役（E4-乙改动 2）：确认快照不再回写 prep/iteration-config——
      // 快照是训练参数唯一出口（红线：停写后 harness 不得再写任何内核产物）；training 段与
      // param_sources 由内核 training_prep 段写（来源 user_confirmed(ref=stage:training_overrides)），
      // prelaunch 报告的「需确认 L1」表由内核侧来源串闭合——harness 侧零代写零后处理。
      // 批㊶-M M-3 段事实轨：实验配置确认成功即登记（experiment_setup 段——D96 键名对齐内核）
      appendSegmentFact(runDir, "experiment_setup", "atf_config_confirm"); // D96：段事实键对齐内核段名（原 experiment_config 老键退役）
      // 批㊶-N N-5：会话绑定
      const sessionIdCfg = sessionIdOfExec(exec);
      if (sessionIdCfg !== undefined) appendBinding(runDir, sessionIdCfg);
      injectBashRunWorkspace(runDir); // 批㊶-S1 门2修复
      // 三期批 1a：确认即自动重触发 training_prep（T7 时序下移机制）
      const trainingPrepAuto = await autoRetriggerTrainingPrep(deps, ctx, exec, args.run_id, typeof args.workspace_path === "string" ? args.workspace_path : undefined, runDir);
      return asToolValue({ ok: true, run_id: args.run_id, run_dir: runDir, run_dir_source: runDirSource, confirmed: true, fields, snapshot: "runtime/webui/config-snapshot.json", training_prep_auto: trainingPrepAuto, ...(preflightNote !== undefined ? { preflight: preflightNote } : {}), ...(amendNote !== undefined ? { amend: amendNote } : {}) });
    },
  });

  const publishTool = defineTool({
    name: "atf_publish_confirm",
    description:
      "发布确认 digest 卡（审批必经）：对候选契约件（contract-candidate）做发布前确认——卡面呈现 artifact digest（sha256 凭据）与发布目标；Allow once＝确认发布凭据。digest 缺失时如实拒绝（不造数）。",
    parameters: {
      run_id: { type: "string", required: true, description: "run 标识" },
      workspace_path: { type: "string", description: "workspace 根（绝对路径——与 atf_pipeline_stage 的 workspace_path 同值；落点 <workspace_path>/runs/<run_id>，未传时按会话工作区事实与实例 runs 根顺次解析）" },
      digest: { type: "string", description: "契约件 sha256 digest（缺省读契约候选的 digest 字段——E8 槽位形态按类读 publish/<doc>/contract-candidate.json；无槽位 legacy 读 run 根）" },
      doc_type: { type: "string", description: "单据类型键（E8 槽位形态）：多类 run 必填——按类逐一确认，不取任一份冒充全部；单类可省（缺省取该类）；无槽位 legacy run 不得传" },
    },
    output: {
      // 声明面（保守）：additionalProperties 开放、零 required。依据 execute 全部 7 条
      // return：落点解析失败（1469）＝{ok:false, run_id, error, note}；槽位未知名（1490/
      // 1522——带 doc_type 与在场 doc_types 清单）；digest 缺失（1511/1539——无 error
      // 码只有 note）；审批拒绝（1563 approvalDeniedResult——无 ok/run_id，故不可
      // required）＝{error, tool, outcome, note}；成功（1573）＝{ok:true, run_id,
      // run_dir, run_dir_source, confirmed, digest, artifact[, doc_type]}（多类合并卡
      // 不带 doc_type 键——账本逐类落账，卡面 doc_types 在 pending 件里）。
      schema: {
        type: "object",
        additionalProperties: true,
        properties: {
          ok: { type: "boolean", description: "false＝结构化拒绝；true＝发布确认已放行并登记 publish 段事实" },
          run_id: { type: "string", description: "run 标识（回显）" },
          error: { type: "string", description: "拒绝码（run_experiment_required/run_id_invalid/doc_slot_unknown/approval_denied 等落点与槽位类）" },
          note: { type: "string", description: "人读说明与修复指引（digest 缺失时＝无可发布凭据，不造数）" },
          doc_type: { type: "string", description: "单类确认的单据类型键（单类卡/显式 doc_type 路径）" },
          doc_types: { type: "array", description: "run 在场的单据类型清单（doc_slot_unknown 时供改参对账）", items: { type: "string" } },
          run_dir: { type: "string", description: "run 目录绝对路径（成功路径）" },
          run_dir_source: { type: "string", description: "落点解析来源（workspace 显式/会话工作区/实例 runs 根）" },
          confirmed: { type: "boolean", description: "true＝契约发布凭据已确认" },
          digest: { type: "string", description: "确认的契约件 sha256 digest（多类合并卡＝逐类 <doc>:<digest> 以 \" | \" 连接）" },
          artifact: { type: "string", description: "契约件相对路径（多类＝逐类路径以 、 连接）" },
          tool: { type: "string", description: "审批拒绝路径的工具名（error=approval_denied 时）" },
          outcome: { type: "string", description: "审批拒绝结果（cancelled/rejected/unavailable）" },
        },
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 1) }],
    },
    async execute(args: { run_id: string; workspace_path?: string; digest?: string; doc_type?: string }, exec: { agent?: unknown; callId?: string; signal?: unknown }) {
      // E3（缺口 D 同源）：run 落点三级单源（config_confirm 同款——契约件读取与段事实同棵树）
      const resolvedRun = resolveConfirmRunDir(deps, args.run_id, args.workspace_path, exec);
      if (!resolvedRun.ok) {
        return asToolValue({ ok: false, run_id: args.run_id, error: resolvedRun.error, note: resolvedRun.note });
      }
      const runDir = resolvedRun.runDir;
      const runDirSource = resolvedRun.source;
      // E8：digest 缺省读取槽位优先（listDocSlots——全仓唯一路径表）。多类必须显式 doc_type
      // 按类出卡（每类一张卡逐一确认），不得取任一份冒充全部；单类缺省取该类；无槽位回退
      // run 根契约候选（legacy 只读）。
      const slots = listDocSlots(runDir);
      const wantedDocType = typeof args.doc_type === "string" ? args.doc_type.trim() : "";
      const slotTypes = slots.map((slot) => slot.doc_type);
      let candidatePath: string;
      let cardDocType: string | null = null;
      let slotCreds: Array<{ slot: { doc_type: string }; digest: string; rel: string }> = [];
      if (slots.length > 0) {
        // D280:确认槽位集——显式 doc_type=单类确认(E8 通路保留);缺省=全部在场类
        // 合并单卡一次确认(各 digest 并列呈现),账本逐类落账(owner 1111 批准方案
        // 「联合轮单卡双 digest」,替代旧「多类须显式 doc_type 逐类确认」)。
        const targetSlots = wantedDocType !== ""
          ? slots.filter((entry) => entry.doc_type === wantedDocType)
          : slots.slice();
        if (wantedDocType !== "" && targetSlots.length === 0) {
          return asToolValue({
            ok: false, run_id: args.run_id, error: "doc_slot_unknown", doc_type: wantedDocType, doc_types: slotTypes,
            note: `run ${args.run_id} 没有「${wantedDocType}」的单据槽位（在场类型：${slotTypes.join("、") || "（无）"}）——按在场类型给出 doc_type`,
          });
        }
        // 逐类 digest 凭据面:显式 digest 仅单类通路接受;缺省通路自动读各类
        // candidate.digest,任一类缺失即拒绝(digest 凭据不缺类,不造数)。
        const built: Array<{ slot: (typeof slots)[number]; digest: string | undefined; rel: string }> = targetSlots.map((slot) => {
          let digest: string | undefined = targetSlots.length === 1 ? args.digest : undefined;
          if (digest === undefined && existsSync(slot.candidate_path)) {
            try {
              const candidate = JSON.parse(readFileSync(slot.candidate_path, "utf8")) as Record<string, unknown>;
              digest = typeof candidate["digest"] === "string" ? (candidate["digest"] as string) : undefined;
            } catch {
              digest = undefined;
            }
          }
          return { slot, digest, rel: `publish/${slot.doc_type}/contract-candidate.json` };
        });
        const missingCreds = built.filter((entry) => entry.digest === undefined);
        if (missingCreds.length > 0) {
          return asToolValue({ ok: false, run_id: args.run_id, note: `契约件 digest 缺失（${missingCreds.map((e) => e.rel).join("、")}）——无可发布凭据，不造数` });
        }
        slotCreds = built.map((entry) => ({ slot: { doc_type: entry.slot.doc_type }, digest: entry.digest as string, rel: entry.rel }));
        cardDocType = slotCreds.length > 1 ? null : (slotCreds[0]?.slot.doc_type ?? null);
      } else {
        // D281:无槽位报错带探测证据(variants 枚举根+legacy 候选存在性)与改法——
        // 不再让 agent 猜布局/手算 digest(1111 轮实锚:报错术语与实际布局脱节,
        // agent 用 sha256sum 绕行)。
        const legacyCandidate = legacyCandidatePath(runDir);
        const evidence = `已探测:槽位类从 <run>/data/variants/<doc>/train.jsonl 在场目录枚举(当前 0 类——构造段产物未落位或布局不符),legacy 候选 ${legacyCandidate}${existsSync(legacyCandidate) ? " 在场" : " 不在场"}`;
        if (wantedDocType !== "") {
          return asToolValue({
            ok: false, run_id: args.run_id, error: "doc_slot_unknown", doc_type: wantedDocType, doc_types: [],
            note: `run ${args.run_id} 无单据槽位（legacy 形态——契约件在 run 根），不接受 doc_type。${evidence}。三条改法:①构造段(candidate_build)完成后再调,槽位类会自动就位;②单类 legacy run 不传 doc_type 直接调;③契约件确已在预期位置时传 digest 显式确认`,
          });
        }
        candidatePath = legacyCandidatePath(runDir);
        // legacy 单条凭据面(run 根契约候选;digest 缺省读文件字段,显式传参收窄)
        let legacyDigest: string | undefined = args.digest;
        if (legacyDigest === undefined && existsSync(candidatePath)) {
          try {
            const candidate = JSON.parse(readFileSync(candidatePath, "utf8")) as Record<string, unknown>;
            legacyDigest = typeof candidate["digest"] === "string" ? (candidate["digest"] as string) : undefined;
          } catch {
            legacyDigest = undefined;
          }
        }
        if (legacyDigest === undefined) {
          return asToolValue({ ok: false, run_id: args.run_id, note: `无契约件 digest（contract-candidate.json 缺失或无 digest 字段）——无可发布凭据，不造数` });
        }
        slotCreds = [{ slot: { doc_type: "" }, digest: legacyDigest, rel: "contract-candidate.json" }];
      }
      const multi = slotCreds.length > 1;
      const candidateRel = multi ? slotCreds.map((e) => e.rel).join("、") : (slotCreds[0]?.rel ?? "contract-candidate.json");
      const candidateDigest = multi ? slotCreds.map((e) => `${e.slot.doc_type}:${e.digest}`).join(" | ") : (slotCreds[0]?.digest ?? "");
      const title = `发布确认（digest 凭据）— run ${args.run_id}${cardDocType !== null ? ` · ${cardDocType}` : multi ? ` · ${slotTypes.join("+")}` : ""}`;
      // D280:确认范围行(预期管理)——单类=此卡后无后续契约确认;多类合并卡=
      // 全部类一次确认(账本逐类落账),操作员对确认粒度有预期,不误判重复弹卡。
      const scopeLine = publishScopeLine(multi, cardDocType, slotTypes, slotCreds.length);
      // 批㊶-U §五：凭据卡退化形式——无可调参数不虚构；卡面 note＝统一说明＋复核通道（聊天重呈）
      const body = multi
        ? `${slotCreds.map((e) => `  ${e.rel}\n  digest: ${e.digest}`).join("\n")}\n${scopeLine}  ${dualStageNote("契约凭据卡", { amendable: false })}`
        : `  artifact: ${candidateRel}\n  digest: ${candidateDigest}\n${scopeLine}  ${dualStageNote("契约凭据卡", { amendable: false })}`;
      writePending(runDir, { kind: "publish_confirm", run_id: args.run_id, title, digest: candidateDigest, ...(cardDocType !== null ? { doc_type: cardDocType } : { doc_types: slotTypes }), at: new Date().toISOString() });
      // E5 模板四行（凭据摘要续行；点按指引由审批卡自身承载）
      const verdict = await requestApproval(ctx, exec, "atf_publish_confirm",
        buildApprovalReason({
          action: "确认契约发布",
          target: `（run ${args.run_id}）`,
          effect: "登记发布段事实（写 run 段记录）",
          reversible: "可逆（可重新走确认）",
        }) + `\n${title}\n${body}`);
      if (!verdict.ok) return approvalDeniedResult("atf_publish_confirm", verdict.outcome);
      // 批㊶Q增补二3：放行完成即清 pending 卡（同确认卡语义）
      clearPending(runDir);
      // 批㊶-M M-3 段事实轨：契约发布确认成功即登记（publish 段）——D280 合并卡
      // 一次确认仍逐类落账（账本粒度不变，仅卡面合并）。
      for (const entry of slotCreds) appendSegmentFact(runDir, "publish", "atf_publish_confirm");
      // 批㊶-N N-5：会话绑定
      const sessionIdPub = sessionIdOfExec(exec);
      if (sessionIdPub !== undefined) appendBinding(runDir, sessionIdPub);
      injectBashRunWorkspace(runDir); // 批㊶-S1 门2修复
      return asToolValue({
        ok: true, run_id: args.run_id, run_dir: runDir, run_dir_source: runDirSource, confirmed: true, digest: candidateDigest,
        artifact: candidateRel, ...(cardDocType !== null ? { doc_type: cardDocType } : {}),
      });
    },
  });

  return [configTool, publishTool];
};


/** D280:契约卡确认范围行(模块级纯函数,vitest 可测)——预期管理:
 * 多类合并卡=全部类一次确认账本逐类落账;单类=此卡后无后续契约确认;
 * legacy=无类型标注。 */
export const publishScopeLine = (
  multi: boolean,
  cardDocType: string | null,
  slotTypes: string[],
  credCount: number,
): string => {
  if (multi) {
    return `  确认范围：全部 ${String(credCount)} 类契约件一次确认（${slotTypes.join("、")}——账本逐类落账）\n`;
  }
  if (cardDocType !== null) {
    return `  确认范围：${cardDocType} 类契约件（本 run 单类，此卡后无后续契约确认）\n`;
  }
  return "  确认范围：(legacy) 契约件\n";
};

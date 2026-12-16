#!/usr/bin/env node
// A6 桥参数 schema 生成化一期(1116 发现 15 桥面/总案⑥):内核 argparse_surface.json
// (D94 契约快照,tools/generate_argparse_surface.py 产物)唯一源 → harness 生成物。
// 一期=参数名/类型/必填面(描述类字段缺口挂二期,候裁动作许可——argparse help 文本
// 不进一期生成物)。描述面(工具 description)仍手写,对账面只对参数结构。
// 内核路径取 ATF_KERNEL_SOURCE(单版本源门同源 env);生成物不入手改,重生成:
//   npm run codegen:stage-params
// 漂移防护:prebuild 断言 git diff --exit-code(内核参数变更未重生成即红)。
//
// 二期(定义单源片 2·C1,2026-12-16):在 STAGE_CLI_PARAMS(CLI 结构面,一期原样)之外
// 新增工具参数组装基面三导出——
//   STAGE_TOOL_PARAM_BASE   52 个工具参数键的结构面(类型/必填/枚举,工具面键序)
//   STAGE_TOOL_LOCAL_KEYS   harness 本地键闭集(排除清单——不透传内核,12 键)
//   STAGE_TOOL_FLAG_BY_PARAM 工具参数键→CLI 旗标映射(含 "n/a" 非透传哨兵,52 条)
// 来源三支:
//   ① 有源键(40):从 CLI 面派生——store_true→boolean、<expr:int>/<expr:float>→number、
//      <expr:Path>→object+additionalProperties:true、store+choices→string+enum、
//      store(type null)→string;非恒等旗标映射三例原样迁移(workspace_path→--workspace、
//      base_model_path→--base-model、visual_plan_only→--visual-sample-plan)。
//   ② 无源/派生不出键:键级类型覆盖表 TYPE_OVERRIDES 显式登记(类型变更改一处)——
//      12 个 harness 本地键类型全在此,加 3 个 CLI type=null 而工具面是 object 的键
//      (visual_readings/unit_bindings/training_overrides)。工具参数面 52 键无一 default
//      键——默认值不进生成物,缺省逻辑在 execute 手写 argv(不在此复制)。
//   ③ stage 枚举:引用 stageOrder 生成物 KERNEL_STAGE_ORDER(enumRef 标记,本生成器
//      不复制第二份段序;pipelineFace 合成时以 PIPELINE_STAGES 同源展开)。
// required 是工具面语义(内核 CLI 面全非必填):REQUIRED_KEYS 显式登记(stage/run_id)。
// 消费面:pipelineFace 合成参数表(生成结构∪手写 description,D318 先例描述手写)、
//   stageParamsWiring/guardFixture 对账与映射收敛(C4)。迁移对账判据=快照 deep-equal
//   (tests/fixtures/stage-tool-params-snapshot.json,改造前基线逐键锚)。
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const kernelRoot = process.env.ATF_KERNEL_SOURCE;
if (!kernelRoot) {
  console.error(
    "ATF_KERNEL_SOURCE 未设置——内核仓根须 env 注入(与单版本源门同源);" +
      "设置后重跑 npm run codegen:stage-params"
  );
  process.exit(2);
}

const surfacePath = resolve(kernelRoot, "tools/argparse_surface.json");
const surfaceText = readFileSync(surfacePath, "utf-8");
const surface = JSON.parse(surfaceText);
const entry = surface.find(
  (e) => typeof e?.script === "string" && e.script.endsWith("walkthrough_pipeline.py"),
);
if (!entry || !Array.isArray(entry.args) || entry.args.length < 20) {
  console.error(`argparse_surface 无 walkthrough_pipeline 条目或参数面异常: ${surfacePath}`);
  process.exit(2);
}
const params = entry.args.map((a) => ({
  option: String(a.option),
  dest: String(a.dest),
  action: String(a.action ?? "store"),
  type: a.type ?? null,
  choices: Array.isArray(a.choices) ? a.choices : null,
  default: a.default === undefined ? null : a.default,
  required: a.required === true,
}));
if (params.length < 20 || !params.some((p) => p.dest === "workspace")) {
  console.error("walkthrough 参数面缺核心参数(workspace)——argparse_surface 过期?");
  process.exit(2);
}

// ── 二期:工具参数组装基面（52 键=40 透传+12 harness 本地键）─────────────────

// 工具面键序（=pipelineFace parameters 对象字面量序,模型面不变量的键序成分;
// 新增参数插到与旧字面量一致的位置,键序漂移即 C3 快照字节比对红）。
const TOOL_KEY_ORDER = [
  "stage", "run_id", "experiment", "workspace_path", "source_root", "contract_candidate",
  "base_model_path", "assemble", "base_model_family", "auto_style_cluster",
  "style_clusters_source", "split_id", "merge_small_clusters", "allow_small_cluster_test",
  "grouping_preset", "grouping_proposal", "grouping_provenance", "grouping_quote",
  "requested_group_count", "grouping_confirm", "grouping_reconfirm", "mode5_random",
  "prompt_material_hint", "mode5_advice_stats", "targeted_advice", "visual_check",
  "visual_readings", "visual_plan_only", "visual_wave_size", "targeted_plan",
  "negative_ratio_target", "pixel_pair_reason", "visible_devices", "max_total_tokens",
  "cutoff_len", "max_model_len", "image_min_pixels", "image_max_pixels", "doc_type",
  "unit_bindings", "field_config", "train_all", "assignment_source", "reuse_experiment_setup",
  "token_provider", "retry_coordinate_pending", "training_overrides", "oversample", "seed",
  "proposal", "eval_config", "env_profile",
];

// 工具参数键→CLI 旗标映射（以 tests/kernelSurface/guardFixture.ts FLAG_BY_PARAM 现值为准
// 逐条迁移,2026-12-16;非恒等三例见上。"n/a"=非透传哨兵——工具面参数但不映射内核旗标。
// 历史登记 targeted_accept/risk_signals 两键不在工具 52 键内,迁移对账后清理不带入;
// 其中 --targeted-accept 内核参数面已退役(pipelineFace :3875 注释)）。
const PARAM_TO_FLAG = {
  stage: "--stage",
  run_id: "--run-id",
  experiment: "--experiment",
  workspace_path: "--workspace",
  source_root: "--source-root",
  contract_candidate: "--contract-candidate",
  base_model_path: "--base-model",
  assemble: "--assemble",
  base_model_family: "--base-model-family",
  auto_style_cluster: "--auto-style-cluster",
  style_clusters_source: "--style-clusters-source",
  split_id: "--split-id",
  merge_small_clusters: "--merge-small-clusters",
  allow_small_cluster_test: "--allow-small-cluster-test",
  grouping_preset: "--grouping-preset",
  grouping_proposal: "--grouping-proposal",
  grouping_provenance: "--grouping-provenance",
  grouping_quote: "--grouping-quote",
  requested_group_count: "--requested-group-count",
  grouping_confirm: "--grouping-confirm",
  grouping_reconfirm: "n/a",
  mode5_random: "--mode5-random",
  prompt_material_hint: "n/a",
  mode5_advice_stats: "--mode5-advice-stats",
  targeted_advice: "--targeted-advice",
  visual_check: "--visual-check",
  visual_readings: "--visual-readings",
  visual_plan_only: "--visual-sample-plan",
  visual_wave_size: "--visual-wave-size",
  targeted_plan: "--targeted-plan",
  negative_ratio_target: "--negative-ratio-target",
  pixel_pair_reason: "--pixel-pair-reason",
  visible_devices: "--visible-devices",
  max_total_tokens: "--max-total-tokens",
  cutoff_len: "--cutoff-len",
  max_model_len: "--max-model-len",
  image_min_pixels: "--image-min-pixels",
  image_max_pixels: "--image-max-pixels",
  doc_type: "--doc-type",
  unit_bindings: "--unit-bindings",
  field_config: "--field-config",
  train_all: "--train-all",
  assignment_source: "--assignment-source",
  reuse_experiment_setup: "--reuse-experiment-setup",
  token_provider: "--token-provider",
  retry_coordinate_pending: "--retry-coordinate-pending",
  training_overrides: "--training-overrides",
  oversample: "n/a",
  seed: "n/a",
  proposal: "n/a",
  eval_config: "n/a",
  env_profile: "n/a",
};

// harness 本地键闭集（排除清单——不透传内核;与 stageParamsWiring 旧 HARNESS_LOCAL_KEYS
// 12 键一致,C4-② 起对账收敛到本生成物）。前 5 键有真实旗标但工具侧本地消费
// （解析/组装后以别的形态下传——如 base_model_path 解析后转 --base-model）,
// 后 7 键无旗标（"n/a" 哨兵）。
const LOCAL_KEYS = [
  "workspace_path",        // 会话工作区根（harness 定位 run 用,不传内核）
  "base_model_path",       // K-E14a 本地目录形态（工具侧解析后转 --base-model）
  "pixel_pair_reason",     // D106 像素对确认话由（工具侧组装进基模型参数面）
  "prompt_material_hint",  // D181 段内路由非透传键
  "visual_plan_only",      // 视觉计划态工具面开关（组合自内核双旗标）
  "requested_group_count", // B3c 用户组数意愿（agent 理解原话后显式传入;工具落 marker）
  "grouping_reconfirm",    // 298 条:分组重选开关（resolveGroupingFace 本地消费）
  "oversample",            // 装配参数:倍率由 harness 应用,不传内核
  "seed",                  // 装配参数:随机种子只记倍率账,不传内核
  "proposal",              // 入口并一:界面侧参数（迭代建议全文,第 17 段）
  "eval_config",           // 入口并一:界面侧参数（评估服务配置路径,第 15 段）
  "env_profile",           // 入口并一:界面侧参数（环境档案名,第 15 段）
];

// 工具面必填键（stage/run_id 两键,与旧 parameters 字面量一致;内核 CLI 面全非必填,
// 这是 harness 工具面语义,显式登记——多登记/漏登记即 C3 快照红）。
const REQUIRED_KEYS = new Set(["stage", "run_id"]);

// 键级类型覆盖表（无源键与派生不出键的类型真值登记;类型变更改一处）。
// 12 个 harness 本地键（CLI 面无源——类型在此登记）:
//   workspace_path/base_model_path/pixel_pair_reason/prompt_material_hint/proposal/
//   eval_config/env_profile=string;visual_plan_only/grouping_reconfirm=boolean;
//   requested_group_count=number;oversample=object+additionalProperties:true;
//   seed=integer（唯一 integer——CLI 面无源,派生规则产不出）。
// 3 个 CLI type=null 而工具面是 object+additionalProperties:true 的键
// （<expr:Path> 派生规则够不着——surface 里这仨 type 是 null）:
//   visual_readings/unit_bindings/training_overrides。
const TYPE_OVERRIDES = {
  workspace_path: { type: "string" },
  base_model_path: { type: "string" },
  pixel_pair_reason: { type: "string" },
  prompt_material_hint: { type: "string" },
  proposal: { type: "string" },
  eval_config: { type: "string" },
  env_profile: { type: "string" },
  visual_plan_only: { type: "boolean" },
  grouping_reconfirm: { type: "boolean" },
  requested_group_count: { type: "number" },
  oversample: { type: "object", additionalProperties: true },
  seed: { type: "integer" },
  visual_readings: { type: "object", additionalProperties: true },
  unit_bindings: { type: "object", additionalProperties: true },
  training_overrides: { type: "object", additionalProperties: true },
};

// CLI 面派生规则（有源键;TYPE_OVERRIDES 登记过的键不走本函数）。
const deriveTypeFromCli = (key, arg) => {
  if (arg.action === "store_true") return { type: "boolean" };
  const t = arg.type;
  if (t === "<expr:int>" || t === "<expr:float>") return { type: "number" };
  if (t === "<expr:Path>") return { type: "object", additionalProperties: true };
  if (typeof t === "string" && t.startsWith("<expr:")) {
    console.error(
      `工具参数 ${key} 的 CLI 类型 ${t} 无派生规则——TYPE_OVERRIDES 显式登记后重跑 codegen`,
    );
    process.exit(2);
  }
  if (Array.isArray(arg.choices) && arg.choices.length > 0) {
    return { type: "string", enum: arg.choices.map((c) => String(c)) };
  }
  return { type: "string" };
};

const buildToolParamBase = (byOption) =>
  TOOL_KEY_ORDER.map((key) => {
    const required = REQUIRED_KEYS.has(key);
    // stage 枚举=段序,单源在 stageOrder 生成物——标记引用,不复制第二份段序
    if (key === "stage") return { key, type: "string", required, enumRef: "KERNEL_STAGE_ORDER" };
    const override = TYPE_OVERRIDES[key];
    if (override !== undefined) {
      return { key, type: override.type, required, ...(override.additionalProperties === true ? { additionalProperties: true } : {}) };
    }
    const flag = PARAM_TO_FLAG[key];
    if (flag === undefined || flag === "n/a") {
      console.error(`工具参数 ${key} 无旗标映射——PARAM_TO_FLAG 补登记后重跑 codegen`);
      process.exit(2);
    }
    const arg = byOption.get(flag);
    if (arg === undefined) {
      console.error(
        `工具参数 ${key} 映射旗标 ${flag} 不在内核 argparse 声明面——内核参数面变更后重对 PARAM_TO_FLAG`,
      );
      process.exit(2);
    }
    const derived = deriveTypeFromCli(key, arg);
    return {
      key,
      type: derived.type,
      required,
      ...(derived.additionalProperties === true ? { additionalProperties: true } : {}),
      ...(derived.enum !== undefined ? { enum: derived.enum } : {}),
    };
  });

// 生成期 fail-closed 对账（登记表自洽——键集/旗标/本地键三面互查,漂移即拒生成）。
const failClosedChecks = (byOption) => {
  const orderSet = new Set(TOOL_KEY_ORDER);
  const flagKeys = Object.keys(PARAM_TO_FLAG);
  if (orderSet.size !== TOOL_KEY_ORDER.length) {
    console.error("TOOL_KEY_ORDER 有重复键——登记表自洽破坏");
    process.exit(2);
  }
  for (const key of flagKeys) {
    if (!orderSet.has(key)) {
      console.error(`PARAM_TO_FLAG 键 ${key} 不在工具 52 键序——历史登记请清理或进键序`);
      process.exit(2);
    }
  }
  if (flagKeys.length !== TOOL_KEY_ORDER.length) {
    console.error(`PARAM_TO_FLAG ${flagKeys.length} 条 ≠ 工具键序 ${TOOL_KEY_ORDER.length} 条——两表须同键集`);
    process.exit(2);
  }
  const localSet = new Set(LOCAL_KEYS);
  if (localSet.size !== LOCAL_KEYS.length) {
    console.error("LOCAL_KEYS 有重复键");
    process.exit(2);
  }
  for (const key of LOCAL_KEYS) {
    if (!orderSet.has(key)) {
      console.error(`LOCAL_KEYS 键 ${key} 不在工具键序`);
      process.exit(2);
    }
    const flag = PARAM_TO_FLAG[key];
    if (flag === undefined) {
      console.error(`本地键 ${key} 缺旗标映射（真实旗标或 "n/a" 哨兵）`);
      process.exit(2);
    }
  }
  // 哨兵与排除清单互锁：每条 "n/a" 都须是登记过的本地键，且条数与本地键的无旗标数一致
  const localNaCount = LOCAL_KEYS.filter((key) => PARAM_TO_FLAG[key] === "n/a").length;
  for (const [key, flag] of Object.entries(PARAM_TO_FLAG)) {
    if (flag === "n/a" && !localSet.has(key)) {
      console.error(`"n/a" 哨兵键 ${key} 不在 LOCAL_KEYS——哨兵与排除清单脱钩`);
      process.exit(2);
    }
  }
  const naCount = Object.values(PARAM_TO_FLAG).filter((f) => f === "n/a").length;
  if (naCount !== localNaCount) {
    console.error(
      `"n/a" 哨兵 ${naCount} 条 ≠ 本地键无旗标数 ${localNaCount}——哨兵与排除清单脱钩`,
    );
    process.exit(2);
  }
  // 未被覆盖表登记的非本地键必须能从 CLI 派生（提前逐键试推,失败即 exit 2）
  for (const key of TOOL_KEY_ORDER) {
    if (key === "stage" || TYPE_OVERRIDES[key] !== undefined || localSet.has(key)) continue;
    const flag = PARAM_TO_FLAG[key];
    if (flag === "n/a") {
      console.error(`透传键 ${key} 哨兵为 "n/a" 却不在 LOCAL_KEYS——排除清单漏登记`);
      process.exit(2);
    }
    const arg = byOption.get(flag);
    if (arg === undefined) {
      console.error(`工具参数 ${key} 映射旗标 ${flag} 不在内核声明面——内核参数面变更后重对 PARAM_TO_FLAG`);
      process.exit(2);
    }
    deriveTypeFromCli(key, arg);
  }
};

const byOption = new Map(params.map((p) => [p.option, p]));
failClosedChecks(byOption);
const toolParamBase = buildToolParamBase(byOption);
const surfaceSha = createHash("sha256").update(surfaceText).digest("hex");

const banner =
  "// 自动生成(A6 桥参数 codegen)——内核 argparse_surface.json 唯一源,请勿手改;\n" +
  "// 重生成: npm run codegen:stage-params (源=ATF_KERNEL_SOURCE/tools/argparse_surface.json)\n" +
  "// 一期=参数名/类型/必填面(结构对账);描述面仍手写(二期,候裁动作许可)。\n" +
  "// 二期(定义单源片 2·C1)=STAGE_TOOL_PARAM_BASE/STAGE_TOOL_LOCAL_KEYS/STAGE_TOOL_FLAG_BY_PARAM\n" +
  `// 三导出(工具参数组装基面);源快照 sha256:${surfaceSha}\n`;
const body = JSON.stringify({ script: entry.script, params });
const toolBaseBody = JSON.stringify(toolParamBase);
const localKeysBody = JSON.stringify(LOCAL_KEYS);
const flagTableBody = JSON.stringify(PARAM_TO_FLAG);
const ts =
  `${banner}` +
  `export interface StageCliParam { option: string; dest: string; action: string; type: string | null; choices: readonly string[] | null; default: unknown; required: boolean; }\n` +
  `export interface StageCliParamsDoc { script: string; params: readonly StageCliParam[]; }
export const STAGE_CLI_PARAMS: StageCliParamsDoc = ${body};
export interface StageToolParamBaseEntry { key: string; type: "string" | "number" | "integer" | "boolean" | "object"; required: boolean; additionalProperties?: true; enum?: readonly string[]; enumRef?: "KERNEL_STAGE_ORDER"; }
export const STAGE_TOOL_PARAM_BASE: readonly StageToolParamBaseEntry[] = ${toolBaseBody};
export const STAGE_TOOL_LOCAL_KEYS: readonly string[] = ${localKeysBody};
export const STAGE_TOOL_FLAG_BY_PARAM: Readonly<Record<string, string>> = ${flagTableBody};\n`;
const js = `${banner}export const STAGE_CLI_PARAMS = ${body};
export const STAGE_TOOL_PARAM_BASE = ${toolBaseBody};
export const STAGE_TOOL_LOCAL_KEYS = ${localKeysBody};
export const STAGE_TOOL_FLAG_BY_PARAM = ${flagTableBody};\n`;

const dir = "src/core/generated";
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/stageParams.ts`, ts, "utf-8");
writeFileSync(`${dir}/stageParams.js`, js, "utf-8");
console.log(
  `stage-params codegen ok: CLI ${params.length} 参数＋工具面 ${toolParamBase.length} 键（本地 ${LOCAL_KEYS.length}）→ ${dir}/stageParams.ts + .js`,
);

/**
 * D94-harness 护栏事实面采集（guard.test.ts 与 guard.negative.test.ts 共享——
 * 测试文件互不 import（防 describe 重放，realPeer fixture 同纪律），采集逻辑单落本件）。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AUTO_STYLE_CLUSTER_VALUES,
  buildPipelineTool,
} from "../../packages/extensions/atf-tools/src/pipelineFace.js";
import { SEGMENT_ORDER } from "@atf/dsh-atf-core";
import { SEGMENT_FACT_BY_KERNEL_STAGE } from "@atf/dsh-atf-core";
import { KERNEL_ERROR_FACE_CODES } from "@atf/dsh-atf-core";
import { CONFIG_CONFIRM_KEYS, READONLY_CONFIG_KEYS } from "@atf/dsh-atf-core";
import type { HarnessSurfaceFacts, SurfaceSnapshot } from "./guard.js";

const WALKTHROUGH = "skills/atf-admit-training-data/scripts/walkthrough_pipeline.py";
const BUILD_EXPERIMENT_SETUP = "skills/atf-admit-training-data/scripts/build_experiment_setup.py";
const GENERATE_ITERATION_CONFIG = "skills/atf-prepare-training/scripts/generate_iteration_config.py";

export const snapshotOf = (): SurfaceSnapshot =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, "../fixtures/kernel/argparse_surface.json"), "utf8"),
  ) as SurfaceSnapshot;

export const pipelineFaceSource = readFileSync(
  join(import.meta.dirname, "../../packages/extensions/atf-tools/src/pipelineFace.ts"),
  "utf8",
);
export const kernelErrorFaceSource = readFileSync(
  join(import.meta.dirname, "../../packages/extensions/atf-core/src/kernelErrorFace.ts"),
  "utf8",
);
/** G5：bridge.contract.yaml 已退役——pin 契约面单源=src/mcp/atfCommand.ts 常量段（守卫改锚）。 */
export const bridgeContractText = readFileSync(
  join(import.meta.dirname, "../../src/mcp/atfCommand.ts"),
  "utf8",
);
const mockSource = readFileSync(
  join(import.meta.dirname, "../fixtures/mock_pipeline_params.mjs"),
  "utf8",
);

/** mock KNOWN 段闭集（fixtures 源码扫描——数组字面量提取）。 */
export const mockKnownStages = (/\bKNOWN = \[([^\]]+)\]/.exec(mockSource)?.[1] ?? "")
  .split(",")
  .map((item) => item.trim().replace(/^"|"$/g, ""))
  .filter((item) => item !== "");

/** humanizeKernelError switch case 键集（源码扫描）。 */
export const errorFaceCaseKeys = [...kernelErrorFaceSource.matchAll(/case "([a-z0-9_]+)":/g)].map(
  (hit) => hit[1] ?? "",
);

/** 工具参数键 → 内核旗标单源映射（参数面护栏的登记表；新增工具参数键必须同步在册）。 */
export const FLAG_BY_PARAM: Readonly<Record<string, string>> = {
  stage: "--stage",
  run_id: "--run-id",
  workspace_path: "--workspace",
  source_root: "--source-root",
  contract_candidate: "--contract-candidate", // D317b 补登（护栏当场修）：contract 段候选信封路径通道
  base_model_path: "--base-model",
  auto_style_cluster: "--auto-style-cluster",
  allow_small_cluster_test: "--allow-small-cluster-test",
  // b20/b21 补登（护栏当场修）：分组候选卡与簇合并开关都是段工具参数，旗标映射此前缺行
  // → kernelSurface 参数面恒定两条违例（工具参数键在册、映射断链）。映射即内核真旗标。
  grouping_proposal: "--grouping-proposal",
  merge_small_clusters: "--merge-small-clusters",
  grouping_preset: "--grouping-preset",
  // T4 放宽：像素下限例外的理由位——**harness 侧账**，从不下传内核（无对应旗标），
  // 故在 PARAM_FACE_WAIVERS 登记为前瞻豁免键（只跳过「旗标落内核声明面」单项对账，
  // 映射完整性与其它对账照旧）。
  pixel_pair_reason: "--pixel-pair-reason",
  // A 面：构造参数通道（内核 --grouping-confirm／--mode5-random／--mode5-advice-stats
  // ／--targeted-advice／--risk-signals；advice 两条为 b25 新增声明面）
  // D163 出处模型：分组出处与用户原话（替代按文件路径猜来路）
  grouping_provenance: "--grouping-provenance",
  grouping_quote: "--grouping-quote",
  // B3c：用户组数意愿（agent 理解原话后显式传入；工具落 run 级 marker，不传内核 argv）
  requested_group_count: "--requested-group-count",
  grouping_confirm: "--grouping-confirm",
  // 298 条：分组重选开关（resolveGroupingFace 本地消费——跳账本继承重出卡，训练已起过即拒）。
  // 不下传内核 argv——非透传哨兵（n/a：不是旗标，不入契约文档段）。
  grouping_reconfirm: "n/a",
  mode5_random: "--mode5-random",
  mode5_advice_stats: "--mode5-advice-stats",
  targeted_advice: "--targeted-advice",
  // D145/D163：重点字段组合计划（T/K/N 由 agent 给）与登记期输入声明
  targeted_plan: "--targeted-plan",
  style_clusters_source: "--style-clusters-source",
  // 看图通道：判读件直传 / 只导出页清单 / 波次容量 / 核查件(label_qc 双通道,D235 工具面)
  visual_readings: "--visual-readings",
  visual_check: "--visual-check",
  visual_plan_only: "--visual-sample-plan",
  visual_wave_size: "--visual-wave-size",
  targeted_accept: "--targeted-accept",
  risk_signals: "--risk-signals",
  negative_ratio_target: "--negative-ratio-target",
  // E3：experiment_setup 预算五参（b8 起三参；预算五参同门窗扩 cutoff_len／max_model_len）
  max_total_tokens: "--max-total-tokens",
  cutoff_len: "--cutoff-len",
  max_model_len: "--max-model-len",
  image_min_pixels: "--image-min-pixels",
  image_max_pixels: "--image-max-pixels",
  // H7h：卡位显式通道（内核 b16 walkthrough --visible-devices；快照随 b17 同批）
  visible_devices: "--visible-devices",
  doc_type: "--doc-type",
  unit_bindings: "--unit-bindings",
  field_config: "--field-config",
  train_all: "--train-all",
  assignment_source: "--assignment-source",
  reuse_experiment_setup: "--reuse-experiment-setup",
  // B2 收口补登记:批㊶-D/--split-id 与 experiment 落座;prompt_material_hint 为
  // 非透传键(D181 段内路由,不映射内核旗标)——guard 侧哨兵跳过声明面对账
  experiment: "--experiment",
  split_id: "--split-id",
  prompt_material_hint: "n/a",
  token_provider: "--token-provider",
  retry_coordinate_pending: "--retry-coordinate-pending",
  // E4-乙（改动 1）＋E5·H1 D139：training_prep 段训练参数单源桥——flag 属内核
  // generate_iteration_config.py 声明面（b9 K1-1），b10 起 walkthrough 段命令接线
  // 并随段 argv 下传（re-pin b10 后快照已含该声明面——豁免同步退役）
  training_overrides: "--training-overrides",
  // E8·H1：training_prep 段装配旗标（内核 b12 walkthrough 声明面 store_true；显式给，
  // 或没带 doc-type 时自动给——与 --doc-type 互斥，显式装配时不下传 doc-type）
  assemble: "--assemble",
  // E8·H2 配套：基模型家族全局参数（内核缺省 qwen3_vl；显式给才追加）
  base_model_family: "--base-model-family",
  // 装配参数（2026-11-29）：倍率由 harness 应用到内核装配的合并数据上、随机种子只记
  // 倍率账——都不下传内核 argv，非透传哨兵 n/a
  oversample: "n/a",
  seed: "n/a",
  // 入口并一（2026-12-04）：按段推进的三个界面侧参数——只在本工具内消费、不落内核
  // argv（proposal 供第 17 段上建议卡与落盘；eval_config/env_profile 供第 15 段接
  // 启动评估执行体），非透传哨兵 n/a（与 prompt_material_hint 同款）
  proposal: "n/a",
  eval_config: "n/a",
  env_profile: "n/a",
};

/** 参数面前瞻豁免集（E5·H1 D139 已退役——空集）：b9 快照无 walkthrough 声明面的
 *  下传旗标曾在此登记（行为面＋映射面双跳过）；re-pin b10 随快照补齐声明面后置空
 *  恢复全对账。集恒空＝无豁免在期（guardParamsFace 的 waivedFlags 派生逻辑保留，
 *  供将来前瞻豁免复用；「快照缺旗标」场景的阴性锚改构造 b9-like 快照——见
 *  guard.negative，禁以 waiver 过关）。 */
export const PARAM_FACE_WAIVERS: ReadonlySet<string> = new Set<string>([
  // harness 自用参数（不落内核 argv，只进回执账）：T4 像素下限例外的理由位。
  "pixel_pair_reason",
  // B3c：组数意愿只落 run 级 marker（runtime/webui/grouping-request.json），不传内核 argv。
  "requested_group_count",
]);

/** 九要素键 → 消费点登记表（「可编辑不消费」禁的正向登记；旗标空串＝脚本级组装消费
 *  ——值经脚本组装进产物文件，非 CLI 参数直收）。新增卡键必须同步在册：消费点参数级
 *  （旗标）优先，仅组装面消费的登记脚本级。 */
export const KEY_CONSUMPTION: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>> = {
  negative_ratio_target: [
    [WALKTHROUGH, "--negative-ratio-target"],
    [BUILD_EXPERIMENT_SETUP, "--negative-ratio-target"],
  ],
  max_total_tokens: [
    [BUILD_EXPERIMENT_SETUP, "--max-total-tokens"],
    [GENERATE_ITERATION_CONFIG, "--token-budget"],
  ],
  cutoff_len: [[GENERATE_ITERATION_CONFIG, "--token-budget"]],
  image_min_pixels: [
    [BUILD_EXPERIMENT_SETUP, "--image-min-pixels"],
    [GENERATE_ITERATION_CONFIG, "--image-min-pixels"],
  ],
  image_max_pixels: [
    [BUILD_EXPERIMENT_SETUP, "--image-max-pixels"],
    [GENERATE_ITERATION_CONFIG, "--image-max-pixels"],
  ],
  visible_devices: [[GENERATE_ITERATION_CONFIG, "--visible-devices"]],
  base_model_path: [
    [WALKTHROUGH, "--base-model"],
    [GENERATE_ITERATION_CONFIG, "--base-model"],
  ],
  num_train_epochs: [[GENERATE_ITERATION_CONFIG, "--epochs"]],
  per_device_train_batch_size: [[GENERATE_ITERATION_CONFIG, ""]],
  gradient_accumulation_steps: [[GENERATE_ITERATION_CONFIG, ""]],
  deepspeed: [[BUILD_EXPERIMENT_SETUP, "--deepspeed"]],
  lora_rank: [[GENERATE_ITERATION_CONFIG, "--lora-rank"]],
  lora_alpha: [[GENERATE_ITERATION_CONFIG, "--lora-alpha"]],
  learning_rate: [[GENERATE_ITERATION_CONFIG, ""]],
  nproc_per_node: [[BUILD_EXPERIMENT_SETUP, "--nproc-per-node"]],
};

interface DshToolLike {
  name: string;
  parameters: Record<string, { properties?: Record<string, unknown> }>;
  execute: (args: unknown, exec: unknown) => Promise<unknown>;
}

const approvalCtx = (): { get(service: string): unknown } => ({
  get: (service: string) =>
    (service === "approval"
      ? { request: async () => "allowed-once" }
      : undefined),
});
const MOCK = join(import.meta.dirname, "../fixtures/mock_pipeline_params.mjs");

/** 行为面采集：atf_pipeline_stage 四段大满贯（register/experiment_setup/family_split/
 *  training_prep——覆盖全部工具参数键），mock 对端回显 argv 拼接为全 token 序列。 */
export const collectArgvTokens = async (): Promise<string[]> => {
  const tool = buildPipelineTool(approvalCtx(), `node ${MOCK}`, 30_000) as unknown as DshToolLike;
  const fakeExec = { agent: undefined, callId: "d94-guard", signal: undefined };
  const tempRoot = mkdtempSync(join(tmpdir(), "d94-guard-"));
  // workspace 前置闸(d94-guard 时代后加):显式 workspace_path 须为已初始化工作区
  // (datasets+splits 任一标记对)——裸 tmp 目录被 workspace_path_invalid 在参数层
  // 拒绝,register/experiment_setup 到不了 spawn,行为面采集缺 token
  mkdirSync(join(tempRoot, "datasets"), { recursive: true });
  mkdirSync(join(tempRoot, "splits"), { recursive: true });
  // register 段参数给了 field_config 路径——工具侧路径校验要求文件在场(D82 无内置资产)
  writeFileSync(join(tempRoot, "field-config.json"), JSON.stringify({
    schema_version: "PromptFieldConfig/v1", document_type: "invoice", document_zh: "发票",
    variant: "goods-flat",
    fields: [{ field_id: "invoice_no", group: "header", zh: "发票号", definition: "diag" }],
    training_excluded_fields: [],
  }), "utf8");
  const calls: Array<Record<string, unknown>> = [
    {
      stage: "register",
      run_id: "d94-register",
      workspace_path: tempRoot,
      source_root: (mkdirSync(join(tempRoot, "src"), { recursive: true }), join(tempRoot, "src")),
      doc_type: "invoice",
      field_config: join(tempRoot, "field-config.json"),
    },
    {
      stage: "experiment_setup",
      run_id: "d94-setup",
      experiment: "d94",
      workspace_path: tempRoot,
      grouping_preset: "A",
      negative_ratio_target: "0.03,0.06",
      max_total_tokens: 9000,
      image_min_pixels: 65536,
      image_max_pixels: 1605632,
      train_all: true,
    },
    {
      stage: "family_split",
      run_id: "d94-split",
      workspace_path: tempRoot,
      auto_style_cluster: "on",
      allow_small_cluster_test: true,
    },
    {
      stage: "training_prep",
      run_id: "d94-prep",
      workspace_path: tempRoot,
      base_model_path: join(tempRoot, "model-dir"),
      // E5·H1 D139：training_overrides 随段 argv 下传（b10 接线）——行为面覆盖
      // --training-overrides token（b9 快照前瞻豁免行使面）
      training_overrides: { lora_rank: 32 },
    },
  ];
  // 不带 doc_type 的 training_prep＝装配：装配之前 harness 先查槽位与已登记单据——给 d94-prep
  // 备一个已登记且有数据的单据槽位，采集才走得到 spawn（否则到不了行为面）
  const prepRunDir = join(tempRoot, "runs", "d94-prep");
  mkdirSync(join(prepRunDir, "prep", "variants", "invoice"), { recursive: true });
  writeFileSync(join(prepRunDir, "prep", "variants", "invoice", "train.jsonl"), '{"row":"invoice-0"}\n');
  writeFileSync(join(prepRunDir, "run.json"), JSON.stringify({
    run_id: "d94-prep", layout_version: "RunLayout/v1", docs: [{ doc_type: "invoice" }],
  }));
  const tokens: string[] = [];
  // D191 字段确认闸适配:setup 段前置落盘确认记录(v3 布局 experiments/<exp>/<run>/webui)
  const setupRunDir = join(tempRoot, "experiments", "d94", "d94-setup");
  mkdirSync(join(setupRunDir, "webui"), { recursive: true });
  writeFileSync(
    join(setupRunDir, "webui", "field-choice.json"),
    JSON.stringify({ schema_version: "FieldChoice/v1", confirmed_fields: ["invoice_no"] }),
  );
  // D173 必分组闸适配:无分组决策在盘时 experiment_setup 被 grouping_candidates_missing
  // 拦(分组是 owner 裁定的必经确认,候选制——mock 链预置已选定分组让行为面采集贯通)
  writeFileSync(
    join(setupRunDir, "webui", "grouping-choice.json"),
    JSON.stringify({
      schema_version: "GroupingChoice/v1",
      candidate_name: "diag-2groups",
      groups: [
        { name: "header", fields: ["invoice_no"] },
        { name: "rest", fields: [] },
      ],
      payload: {},
    }),
  );
  try {
    for (const call of calls) {
      const result = (await tool.execute(call, fakeExec)) as { summary?: { argv?: string[] } };
      tokens.push(...(result.summary?.argv ?? []));
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
  return tokens;
};

export const factsOf = (argvTokens: readonly string[]): HarnessSurfaceFacts & { mockKnownStages: readonly string[] } => ({
  argvTokens,
  toolParamKeys: Object.keys(
    ((buildPipelineTool(approvalCtx(), `node ${MOCK}`, 30_000) as unknown as DshToolLike).parameters as { properties?: Record<string, unknown> }).properties ?? {},
  ),
  flagByParam: FLAG_BY_PARAM,
  /** 参数面前瞻豁免集（E5·H1 D139 已退役——恒空集；b9 未发窗期曾登记
   *  training_overrides，re-pin b10 随快照补齐声明面后置空恢复全对账）。 */
  paramFaceWaivers: PARAM_FACE_WAIVERS,
  pipelineStages: SEGMENT_ORDER,
  segmentFactKeys: Object.keys(SEGMENT_FACT_BY_KERNEL_STAGE),
  autoStyleClusterValues: AUTO_STYLE_CLUSTER_VALUES,
  approvalModeValue: "ui",
  configConfirmKeys: CONFIG_CONFIRM_KEYS.map((entry) => entry.key),
  readonlyConfigKeys: [...READONLY_CONFIG_KEYS],
  keyConsumption: KEY_CONSUMPTION,
  kernelErrorFaceCodes: [...KERNEL_ERROR_FACE_CODES],
  errorFaceCaseKeys,
  kernelScriptRefs: [
    "walkthrough_pipeline.py",
    "build_experiment_setup.py",
    "generate_iteration_config.py",
    "generate_train_launch.py",
  ],
  docContractText: pipelineFaceSource,
  docKernelErrorText: kernelErrorFaceSource,
  bridgeContractText,
  summaryPathTemplateLiteral: pipelineFaceSource,
  mockKnownStages,
});

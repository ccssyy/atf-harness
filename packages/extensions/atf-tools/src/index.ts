/**
 * 批⑱-M1——atf_* 工具投影迁移为 DSH tool 插件（指令 e73b4966）。
 *
 * 形态：DSH Cordis 扩展包（name/inject/Config/apply），仓侧消费 vendor/dsh 协议
 * （@deepseek-ai/dsh-tools 的 defineTool——本仓经 node_modules symlink 消费其构建
 * 产物，vendor 源码零改动）。
 *
 * 逻辑零重写：桥接 6 工具复用 src/agent/atfAgentTools.ts 执行径（参数校验 → 桥接
 * request → canonical 校验 → 结构化 rejected 回填）；文件 4 工具复用
 * src/webui/readOnlyTools.ts 纯函数；审批判定沿 src/core/tools 的 requiresApprovalFor
 * 单源语义。
 *
 * 确认卡（ADR-0022 后）：requiresUserConfirmationOf 判定为真的调用（裁决/治理点/表外
 * 旗标工具）走 DSH user-approval seam 出业务确认卡；chain_advance/只读直通留痕。
 */
import z from "@deepseek-ai/schemastery";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { kernelVersionSync } from "../../../../src/mcp/bridgeCommand.js";
import { resolveMcpDeployment } from "../../../../src/mcp/bridgeCommand.js";
import { checkApprovalLedgerStartup } from "@atf/dsh-atf-core";
import { runBootPreflight, formatPreflightFatal, BOOT_PREFLIGHT_PIPELINE_ENV, BOOT_PREFLIGHT_BRIDGE_ENV } from "../../../../src/core/workspace/bootPreflight.js";
import { setWorkspaceRegistrySource } from "../../../../src/core/workspace/workspaceRegistry.js";
import { setWorkspaceRegistryPort } from "../../../../src/core/workspace/workspaceRegistry.js";
import { resolveInstanceKernelDir, resolveInstancePinRoot } from "../../../../src/core/workspace/instancePin.js";
import { scanLocalModels } from "@atf/dsh-atf-core";
import { registerApprovalExempt } from "./approvalExempt.js";
import { registerCredentialWriteGuard } from "./credentialWriteGuard.js";
import { registerUnattendedQuestionGuard } from "./unattendedGuard.js";
import { asToolValue, renderAsJsonText } from "./schemaTranslate.js";
import { BridgeManager, buildMcpTools } from "./mcpToolFace.js";
import { buildFileTools } from "./fileFace.js";
import { buildPipelineTool } from "./pipelineFace.js";
import { buildPreflightTool, type PreflightDeps } from "./preflightFace.js";
import { buildQuantizeTool } from "./quantizeFace.js";
import { buildConfirmTools } from "./confirmFace.js";
import { buildPrelaunchReportTool } from "./prelaunchFace.js";
import { buildAttachmentsTool } from "./attachmentsFace.js";
import { buildRunTrainingTool, buildEvalTools, buildPublishModelTool, executeTrainingStart, executeEvalStart, executeJointAnalysis, type EvalToolsConfig, type TrainingToolsConfig } from "./trainingFace.js";
import { buildRecordsQueryTool } from "./recordsFace.js";
import { MODEL_TOOL_NAMES } from "./mcpToolFace.js";

/** Cordis 插件名（loader 诊断用）。 */
export const name = "atf-tools";


/** 依赖的 DSH service：tools＝工具注册表（approval 以 ctx.get 可选消费——缺失时敏感工具 fail-closed）。 */
export const inject = ["tools"];

/** 仓根（packages/extensions/atf-tools/src → 上四级）。 */
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

export interface AtfToolsConfig {
  runsRoot: string;
  kernelDir: string;
  execHome: string;
  logDir: string;
  bridgeCommand: string;
  pipelineCommand: string;
  pipelineTimeoutMs: number;
  /** E1b：量化 CLI 超时（Config z.object 缺省 120s——测试面构造字面量可缺省不携带）。 */
  quantizeTimeoutMs?: number;
  /** F1：预检脚本 CLI 超时（缺省同管线 120s）。 */
  preflightTimeoutMs?: number;
  /** 授权豁免声明（训练链工具白名单——显式工具名，overlay 声明，代码零硬编码）。 */
  approvalPolicy?: {
    preset?: string;
    chainTools?: readonly string[];
  };
}

export const Config = z.object({
  runsRoot: z
    .string()
    .default(process.env["ATF_DSH_RUNS_ROOT"] ?? join(repoRoot, "tmp", "webui-runs")),
  kernelDir: z
    .string()
    .default(resolveInstanceKernelDir(process.env, repoRoot)),
  execHome: z
    .string()
    .default(process.env["ATF_DSH_EXEC_HOME"] ?? join(repoRoot, "tmp", "atf-exec-home")),
  bridgeCommand: z
    .string()
    .default(process.env["ATF_DSH_BRIDGE_COMMAND"] ?? `node ${join(repoRoot, "tests", "fixtures", "mock_atf.mjs")}`),
  pipelineCommand: z
    .string()
    .default(process.env["ATF_DSH_PIPELINE_COMMAND"] ?? `node ${join(repoRoot, "tests", "fixtures", "mock_pipeline.mjs")}`),
  pipelineTimeoutMs: z.number().default(120_000),
  quantizeTimeoutMs: z.number().default(120_000),
  preflightTimeoutMs: z.number().default(120_000),
  logDir: z
    .string()
    .default(process.env["ATF_DSH_LOG_DIR"] ?? join(repoRoot, "tmp", "atf-logs")),
  // 授权豁免声明：preset＝声明该链的 Agent 预设；chainTools＝显式工具名清单（禁前缀匹配）。
  // 空缺省＝零训练链豁免（仅 bash/write 类原语义），治理点永不在清单内。
  approvalPolicy: z
    .object({
      preset: z.string(),
      chainTools: z.array(z.string()),
    })
    .default({ preset: "", chainTools: [] }),
});

export async function apply(ctx: any, config: AtfToolsConfig): Promise<void> {
  // 2026-11-23 裁决 A：工作区注册表优先走 vendor `ctx.workspaces`（同步投影），
  // 不再解析 `<DSH_HOME>/storages/workspace.json`。vendor 未挂/测试环境时自动回落文件解析。
  // 工作区源：用 `ctx.inject` 延迟绑定（Cordis 范例见 llm-pi-ai 的
  // `ctx.inject(['settings'], child => ...)`）。**不能用 ctx.get()**——apply 时
  // workspace 插件尚未就绪，get() 恒 undefined（G7 部署实锚：装了 workspace 链
  // 仍报「文件回落」）。inject 的回调在依赖就绪后触发；服务永不出现时回调不
  // 执行，工作区源保持 null（文件回落），与既有行为一致。
  type WorkspaceSource = {
    list(): ReadonlyArray<{ path: string; title?: string }>;
    create?(path: string, title?: string): Promise<{ readonly id: string; readonly path: string; readonly title: string }>;
    rename?(id: string, title: string): Promise<unknown>;
  };
  const bindWorkspaceSource = (workspaces: WorkspaceSource): void => {
    if (typeof workspaces.list !== "function") {
      console.warn("[atf-tools] 工作区源：workspaceRegistry 形态异常（无 list）——保持文件回落");
      return;
    }
    setWorkspaceRegistrySource(workspaces);
    console.log(`[atf-tools] 工作区源：vendor workspaceRegistry（${String(workspaces.list().length)} 个）`);
  };
  const injectable = ctx as {
    inject?: (names: readonly string[], callback: (child: { workspaceRegistry?: WorkspaceSource }) => void) => void;
  };
  if (typeof injectable.inject === "function") {
    injectable.inject(["workspaceRegistry"], (child) => {
      const workspaces = child.workspaceRegistry;
      if (workspaces === undefined) {
        console.warn("[atf-tools] 工作区源：workspaceRegistry 就绪但为空——保持文件回落");
        return;
      }
      bindWorkspaceSource(workspaces);
      // 同一服务兼作注册端口：ensureDefaultWorkspace 的登记/title 迁移走 vendor API
      // （create 幂等 / rename 改 title），不再手写 storages/workspace.json。
      const createFn = workspaces.create;
      const renameFn = workspaces.rename;
      if (typeof createFn === "function") {
        setWorkspaceRegistryPort({
          create: (path: string, title?: string) => createFn.call(workspaces, path, title),
          ...(typeof renameFn === "function"
            ? { rename: (id: string, title: string) => renameFn.call(workspaces, id, title) }
            : {}),
        });
      } else {
        console.warn("[atf-tools] 工作区注册端口：vendor 无 create——保持文件写入");
      }
      console.log("[atf-tools] 工作区注册端口：vendor（ensureDefaultWorkspace 走 create/rename）");
    });
  } else {
    console.warn("[atf-tools] 工作区源：ctx.inject 不可用——保持文件回落");
  }

  console.log(`[atf-tools] apply()——注册 atf_* 工具集（桥接 ${MODEL_TOOL_NAMES.length} 件·含工作区治理两件 create_experiment/rebind_workspace；runsRoot=${config.runsRoot}）`);
  // 批㊶-W：boot 环境预检分级自愈（§五/§6.3——L1 产品写权限内自动补＋留痕；L2 系统级
  // fail-fast 给可复制命令。先于账本校验与工具装配：env 补齐影响后续全部取值链；
  // L1 补齐写 preflightEnv 局部束（不写 process.env——并发实例同进程装配互踩面收敛）。
  // 批㊶-ISO-2 S1：实例 pin 根单源（resolveInstancePinRoot——env 显式＞兼容回退共享态）；
  // 预检做 worktree 实锚校验＋回退留痕（「pin 路径：回退共享态」随 notes 行进 boot 日志）。
  const instancePin = resolveInstancePinRoot(process.env, repoRoot);
  const preflight = runBootPreflight(process.env, {}, config.kernelDir, { root: instancePin.root, explicit: instancePin.source === "env" });
  console.log(`[atf-preflight] 预检完成：L1 自愈 ${preflight.autoFixed.length} 项／L2 fatal ${preflight.fatal.length} 项／观察 ${preflight.notes.length} 项`);
  for (const note of preflight.notes) console.log(`[atf-preflight] ${note}`);
  const preflightEnv: Record<string, string> = {};
  for (const fix of preflight.autoFixed) {
    preflightEnv[fix.key] = fix.value;
    console.log(`[atf-preflight] L1 ${fix.note}`);
  }
  if (preflight.fatal.length > 0) {
    throw new Error(`[atf-preflight] L2 环境缺失（fail-fast——不静默降级）：\n${formatPreflightFatal(preflight.fatal)}`);
  }
  // 批㊶-W F4/L1 自愈联动：Config 在模块加载期固化 env 缺省——preflight 注入晚于固化，
  // 命令面取值链＝preflight L1 束 ＞ env ＞ Config 固化值（mock 缺省＝测试注入路径）。
  const pipelineCommand = preflightEnv[BOOT_PREFLIGHT_PIPELINE_ENV] ?? process.env[BOOT_PREFLIGHT_PIPELINE_ENV] ?? config.pipelineCommand;
  const bridgeCommand = preflightEnv[BOOT_PREFLIGHT_BRIDGE_ENV] ?? process.env[BOOT_PREFLIGHT_BRIDGE_ENV] ?? config.bridgeCommand;
  // 批㊶Q增补三 段1②：放行账本启动校验（fail-fast）——env 显式配置而目录不可写即拒绝启动；
  // env 与 $HOME 推导不一致 → 启动即告警（两路径明示，杜绝静默分轴——10-08 在册债 cr_r2 三连败实锚）。
  const ledgerCheck = checkApprovalLedgerStartup(process.env);
  if (!ledgerCheck.dirWritable) {
    throw new Error(`[atf-tools] 放行账本目录不可写（fail-fast）：${ledgerCheck.message}`);
  }
  if (ledgerCheck.mismatch) {
    console.warn(`[atf-tools] ⚠ ${ledgerCheck.message}`);
  } else {
    console.log(`[atf-tools] ${ledgerCheck.message}`);
  }
  // （M2 时序注记：loader.create 动态行会触发 atf-ui 双 mount——已移除；atf-ui 行由 profile patch 静态装配。）
  // G5：MCP 对端装配单源（atf-tools/src/mcp/mcpDeploy.ts）——ATF_DSH_BRIDGE_COMMAND 语义
  // 变更为「启动内核 MCP server」（缺省派生 python3 -m agentic_training_flow.mcp＋PYTHONPATH
  // 子进程私有 env）；缺席保留 mock（夹具 G5 起双协议：首帧 initialize → MCP）。boot 版本行
  // 降 describe 交叉核对（同步握手探针随旧桥 atf.version 退役；实载版本=首连后连接器
  // version 属性〔serverInfo〕——候裁项记录）。
  const deployment = resolveMcpDeployment({ commandValue: bridgeCommand, kernelDir: config.kernelDir, env: process.env });
  const describeTag = kernelVersionSync(deployment.mode === "real" ? config.kernelDir : null);
  const bridgeLine = deployment.mode === "real"
    ? `real（MCP stdio：${deployment.argv.join(" ")}${deployment.childEnv["PYTHONPATH"] !== undefined ? ` ｜ PYTHONPATH=${deployment.childEnv["PYTHONPATH"]}` : ""}）内核 ${describeTag ?? "版本未知（describe 不可用；实载版本=首连后 serverInfo）"}`
    : `mock（${deployment.argv.join(" ")}——设 ATF_DSH_BRIDGE_COMMAND 切真内核 MCP）`;
  console.log(`[atf-tools] MCP 对端: ${bridgeLine}`);
  console.log(`[atf-tools] 管线对端: ${pipelineCommand}${process.env[BOOT_PREFLIGHT_PIPELINE_ENV] !== undefined ? "（env 真命令——F4）" : "（mock 缺省——设 ATF_DSH_PIPELINE_COMMAND 切真管线）"}`);
  const manager = new BridgeManager(deployment.argv, repoRoot, deployment.childEnv);
  // 桥接管理器：每次 apply 新建一条，下方 buildMcpTools 装配的桥接工具面共享同一连接
  // （run 绑定走 manager.bindRun）。旧实现经模块级槽把它暴露给子任务 plugin
  // （@atf/dsh-atf-subagent）共享连接——槽已随该插件退役删除，现无第二个消费方。

  // 批㊶R前置 状态面：本机模型清单（启动扫描一次——boot 日志投影＋atf_run_training 描述注入；
  // 根＝env ATF_MODEL_ROOT（实例层注入）；未配置/缺席如实空清单不猜测）
  const modelInventory = scanLocalModels(process.env);
  console.log(`[atf-tools] 本机模型清单：${modelInventory.models.length} 个（${modelInventory.root}${modelInventory.error !== undefined ? `｜${modelInventory.error}` : ""}）${modelInventory.models.length > 0 ? `：${modelInventory.models.join("、")}` : ""}`);

  // 批㊶-F-H 项 1：bash/write 类审批豁免 answerer（择案 A——waterfall 头部 prepend；
  // 高危治理点 atf_* 全体不进类仍走人工面板；详见 approvalExempt.ts 头注）
  // D90：全自动档的问题面守卫（与上一条对称——审批免在 approval/request，提问免在
  // user-questions/request；两者都只对全自动档生效，其余档位原生面板照旧）
  if (registerUnattendedQuestionGuard(ctx)) {
    console.log("[atf-tools] 全自动档提问守卫已挂（user-questions/request waterfall 头部；仅全自动档交回模型自决，其它档位问题卡照弹）");
  }
  if (registerApprovalExempt(ctx, config.approvalPolicy)) {
    const chain = config.approvalPolicy?.chainTools ?? [];
    console.log(`[atf-tools] 直通留痕器已挂（approval/request waterfall 头部，ADR-0022；bash/write 恒留痕；训练链 ${chain.length} 件直通留痕；atf_* 契约工具 next() 走业务确认卡）`);
  }
  // P-修8：凭据禁写守卫（tools/pre-execute 头部）——webui 凭据目录只由 harness 写，
  // write/edit 对它的调用在执行前拦下（模型伪造不了 decided_by=user_confirmed）。
  if (registerCredentialWriteGuard(ctx)) {
    console.log("[atf-tools] 凭据禁写守卫已挂（tools/pre-execute 头部；write/edit 对 webui 目录恒拒——用户凭据只能经裁决确认卡落账）");
  }

  for (const tool of await buildMcpTools(ctx, manager, { runsRoot: config.runsRoot, kernelDir: config.kernelDir, execHome: config.execHome })) ctx.tools.register(tool);
  // D81-B 会话作用域隔离：run 面读具缺省只看当前会话归属工作区；跨任务 scope 走审批
  // （approvalFace 既有 seam——ctx 注入是审批服务唯一可达路径）。
  for (const tool of buildFileTools(config.runsRoot, { ctx })) ctx.tools.register(tool);
  // 入口并一（P-修8）：训练/评估配置提到按段推进注册之前声明（原在下方 buildRunTrainingTool
  // 前），装配处把抽出的三个执行体经 deps 注入——注入的是函数闭包，调用时才取配置
  // （实现方案第三节 harness 仓第 1 条的惰性注入形态）。
  const trainCfg: TrainingToolsConfig = { runsRoot: config.runsRoot, logDir: config.logDir, kernelDir: config.kernelDir, ctx, models: { root: modelInventory.root, names: modelInventory.models }, bindRun: (runId) => manager.bindRun(runId) };
  const evalCfg: EvalToolsConfig = { runsRoot: config.runsRoot, logDir: config.logDir, kernelDir: config.kernelDir, bindRun: (runId) => manager.bindRun(runId) };
  ctx.tools.register(buildPipelineTool(ctx, pipelineCommand, config.pipelineTimeoutMs, {
    startTraining: (args, exec) => executeTrainingStart(ctx, trainCfg, args, exec),
    startEvaluation: (args, exec) => executeEvalStart(ctx, evalCfg, args, exec),
    runJointAnalysis: (args, exec) => executeJointAnalysis(evalCfg, args, exec),
  }));
  // F1（首跑体验批）：训练链入口预检——内核 tools/training_preflight.py 单源（kernelDir
  // 消费链）；pin 未含脚本时工具如实报 preflight_script_missing（不 mock 不猜），env
  // ATF_DSH_PREFLIGHT_COMMAND 可注入替代命令（测试/过渡态）。前置卡装配同源一份
  // （confirmTools——本次训练方案卡前先出预检卡）。
  const preflightDeps: PreflightDeps = {
    command: process.env["ATF_DSH_PREFLIGHT_COMMAND"] ?? `python3 ${join(config.kernelDir, "tools", "training_preflight.py")}`,
    // E3 补（执行中实锚）：--apply 的坐标整批重试＝resize 探针加载 transformers＋
    // 逐张处理（50 张实测超 120s）——120s 超时会把已完成预算落盘的 apply 中途杀掉，
    // 返回超时失败诱发产品内 agent scratch 自救（红线形态）；提至 10 分钟。
    timeoutMs: config.preflightTimeoutMs ?? 600_000,
    runsRoot: config.runsRoot,
    ctx,
  };
  ctx.tools.register(buildPreflightTool(preflightDeps));
  // E1b：坐标量化工具面——内核 CLI 单源（<kernelDir>/tools/quantize_annotations.py）。
  // B5：ATF 白名单机制已退役（改由 vendor fs-sandbox/workspace 绑定），roots 传空
  // ＝不做自造路径守卫；内核脚本自身仍是唯一执行者。
  ctx.tools.register(buildQuantizeTool(ctx, { roots: [], command: `python3 ${join(config.kernelDir, "tools", "quantize_annotations.py")}`, timeoutMs: config.quantizeTimeoutMs }));
  for (const tool of buildConfirmTools({ runsRoot: config.runsRoot, ctx, preflight: preflightDeps, pipeline: { command: pipelineCommand, timeoutMs: config.pipelineTimeoutMs } })) ctx.tools.register(tool);
  // E4-乙（改动 4）：训练启动前报告只读生成/回读（免审批——材料不是闸；内核件
  // build_prelaunch_report.py 单源，param_sources 来源校验归内核不复制）
  ctx.tools.register(buildPrelaunchReportTool(ctx, { kernelDir: config.kernelDir, timeoutMs: 120_000 }));
  console.log("[atf-tools] atf_prelaunch_report 已挂载");
  // T2：素材装配结果的呈现与修订入口（数据整理面免审批——判断权在内核，呈现与转达在会话面；
  // 两档只改呈现：非完全授权弹选项卡、完全授权一行汇报＋落 analysis/attachments-report.md）
  ctx.tools.register(buildAttachmentsTool(ctx, { kernelDir: config.kernelDir, timeoutMs: 120_000 }));
  console.log("[atf-tools] atf_attachments_assembly 已挂载");
  ctx.tools.register(buildRunTrainingTool(ctx, trainCfg));
  // P-修9：atf_analyze_badcases 不再注册给模型（整工具退役——builder 与导出保留：
  // 既有用例从 builder 取工具直接测；按段推进第 16 段经注入的 executeJointAnalysis 调）。
  const [evaluateTool] = buildEvalTools(ctx, evalCfg);
  ctx.tools.register(evaluateTool);
  ctx.tools.register(buildPublishModelTool(ctx, { runsRoot: config.runsRoot }));
  ctx.tools.register(buildRecordsQueryTool(ctx, { runsRoot: config.runsRoot, currentRunWorkspace: () => process.env["ATF_BASH_RUN_WORKSPACE"] ?? null }));
  console.log("[atf-tools] atf_publish_model＋atf_records_query 已挂载");

  // 批㊶-K 项 3：档位可见性只读工具（当前档＋部署默认档＋全部可选档两维度——
  // 零切换路径：档位/审批面变更须经界面人工操作；文案产品口径）
  // ADR-0022：atf_permission_status（档位可见性只读工具）随审批拦截退役删除。

}

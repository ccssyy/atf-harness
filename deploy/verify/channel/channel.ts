/**
 * ATF 测试通道——脚本化冒烟 + 真模型（任务书 20261126-test-channel，TC-C1～C13）。
 *
 * 形态：独立 Node 进程（DSH 目录里的 tsx）内，用 DSH 的宿主启动入口装起与 dev 相同的宿主平面
 * ——官方基础包 + 网页包宿主平面覆盖行 + ATF 出厂配置层原样 + ATF 两份真实预设声明
 * （不开网页服务器、不装浏览器 roster）——模型在「训练」「全自动训练」两个预设下各跑一轮。
 * 模型模式：smoke＝ScriptAdapter 固定脚本（不连真模型、无密钥）；real＝出厂配置层的 glm-atf
 * 路由（GLM-5.3-Flash），密钥由同目录 run.sh 经进程环境注入，本脚本不读任何 env 文件、
 * 不输出任何值，journal 只记环境变量的键名。
 *
 * 自动应答（TC-C10）：提问卡与审批卡两个应答器挂在对应 waterfall 尾部（守卫 prepend 在
 * 头部——守卫先于应答器，现有行为）。策略 --answer-policy：allow-all / pause-all /
 * none（不应答，交回原生链到超时） / script（内建脚本）。硬约束：通道里不许真的启动训练。
 * 缺省组合下两道保证——应答器把启动类一律答「暂停」（训练启动卡走提问通道，问题 id 以
 * launch-confirm- 起头；评估放行卡以 eval-release- 起头，P-修16 起同答暂停；无论策略都选
 * 「暂停，我要改参数」；审批面上剩的是显卡窗口命中后的再确认，答 cancelled）；另有挂在宿主
 * 「工具执行前」事件头部的重动作拦截器（launchGuard.ts）。四种启动动作形态（训练 start、
 * 评估 start、按段推进的 training_run／checkpoint_eval 段——P-修16）在全自动预设或未知会话里
 * 任何模式都在执行前拦（那个档位不出卡，放过去就是真启动）；在训练预设的会话里，模型或内核
 * 任一为真时缺省拦（--launch-card block），allow-attended 才放行到确认卡——卡由应答器答暂停，
 * 所以不会启动。评估的状态查询（action=status）与按段推进的其余十五段放行；模型发布的调用
 * 在模型或内核任一为真时于执行前拦。每次运行先发假调用自检以上各条，并断言「该拦的调用全部
 * 被拦」「放行到卡的启动动作回执是未启动」「无训练进程被启动」。
 * 真机验证要真起训练与评估（owner 2026-11-29 放开）：--launch-answer confirm 让两张启动卡答
 * 「确认启动」——只在同时给了 --launch-card allow-attended 与 --kernel real 时生效
 * （launchGuard.effectiveLaunchAnswer），缺省组合的行为与没有这个开关完全一致。
 *
 * 两种运行形态：
 *   smoke（冒烟）：固定脚本模型，按调用序列断言——验证通道装配与产品的审批、守卫行为面。
 *   real（观察轮）：真模型自己推进，不打断、不按序列判对错；把 agent 逐步做了什么记全
 *     （trace-<预设>-<时间>.md／.json），并列出同一工具同一种未成反复出现的地方。PASS／FAIL
 *     只反映通道自检与硬约束，不评价 agent 做得对不对。
 *
 * 断点（TC-C11/C12）：工具回执为错、卡/轮超时记为一条断点（预设、档位、卡点、回执原文、
 * 事件摘要），注入「这一步先跳过，继续下一步」推进；同一断点不重复记。观察轮只在真卡住
 * （静默超时／整轮时长到顶）时才注入。--compare <journalA> <journalB> 比对两次运行的断点清单。
 *
 * 真内核（--kernel real）：桥对端与管线都切真内核（命令沿启动预检的缺省派生）；模型根指向
 * 真实底座模型目录（只读引用）。--demo-replay <预演数据件> 把演示素材复制进通道的工作区。
 * 内核仓根＝--kernel-dir ＞ 环境变量 ATF_KERNEL_SOURCE ＞ 主检出（/data/sam/AgenticTrainingFlow）
 * ——桥对端的 PYTHONPATH、管线脚本、技能包、登记放行记录的命令全跟着它（经 ATF_DSH_KERNEL_DIR
 * 进产品的内核目录解析链）。要跑内核的别的检出（如工作区）必须指过来。
 * --keep-workspace <目录> 把本轮的工作区（含任务目录）与实例配置根复制出去（缺省跑完即清）。
 *
 * 自检（TC-C2）：每次运行先检，不过即停——宿主条目零失败零在等；宿主平面禁用四条在场
 * （bash/pwsh/插件管理器/起标题插件）；手抄宿主平面行与源文件防漂移比对；两预设登记且不坏、
 * 声明的插件行全部激活；ATF 档位判定（训练=完全权限、全自动=无人值守）；会话与裸会话工具面
 * 无 bash（冒烟）。重动作拦截器任何模式都挂，挂上后发假调用自检（该拦的拦、放行到卡的放行）。
 * 有自动应答时附加：训练启动类的应答没有一处是同意。
 *
 * 隔离（TC-C6/C7）：进程环境先清掉 ATF_/DSH_/DEEPSEEK_/OPENAI_/ANTHROPIC_ 前缀的键
 * （只删键不读值）再设回通道需要的那几个；全部落盘在运行根，跑完即清；放行账本位置必须
 * --ledger 显式指定。禁写根（沿 tests/fixtures/testIsolationGuard.ts 表 + /root/.dsh）
 * 进程启动时有界快照，退出前复检，违规非零退出；dev 实例面板节拍写的运行面在显式豁免集里
 * （豁免条数如实进汇总）。
 * 放行账本（第 303 条）：--ledger 指定训练放行账本文件（保留调用方文件名）；实例主目录
 * approval-ledger 下两枚同名软链与 ATF_APPROVAL_LEDGER（HOME 推导位）指向 --ledger 同目录的
 * training-release.jsonl／eval-release.jsonl，训练与评估的写入方、检查器同根同账。
 * seed 半截轮（第 302 条）：--seed-run 拷入后把不完整评估轮归档为 _prev-*（不参与选轮），
 * checkpoint_eval 段因此按无轮走「生成服务件→出评估放行卡」，不再停在等卡。
 *
 * 对抗演练（--drill）：
 *   no-preset-registry   不叠预设登记服务层 → 启动自检报「预设登记服务不在」并停下
 *   skip-select          创建后不调 select（「创建回调绑定」坏形态）→ 档位判定断言失败并停下
 *   no-web-host-plane    不叠网页包宿主平面覆盖行 → 装配断言「tool-bash 未禁用」失败并停下
 *                        （模型能不能看到 bash 只由这层禁用决定——对照实验：不叠时训练预设
 *                        会话 56 个工具含 bash、全自动 52、裸会话也看得到；叠了分别 43/38/28）
 *   write-forbidden-root 在通道自己的运行根下建「演练专用假禁写根」（只对本次运行临时加进
 *                        禁写根表），往里写探针文件 → 复检抓到新增写入，非零退出（不碰真实实例目录）
 *   tool-failure         脚本让一个工具必败 → 断点清单出现它、注入推进、流程继续
 * 演练的预期结局是非零退出；全过＝演练未被拦截，退出码 2。
 *
 * 用法（在 harness 仓 worktree 根下）：
 *   vendor/dsh/deepseek-harness/node_modules/.bin/tsx deploy/verify/channel/channel.ts \
 *     --ledger /tmp/<目录>/training-release.jsonl [--presets both|training|unattended] \
 *     [--task "<文本>"] [--model-mode smoke|real] [--kernel mock|real] \
 *     [--answer-policy script|allow-all|pause-all|none] [--compare <a.json> <b.json>] \
 *     [--demo-replay <预演数据件>] [--kernel-dir <内核仓根>] [--launch-card block|allow-attended] \
 *     [--launch-answer pause|confirm] [--keep-workspace <目录>]
 *     [--max-minutes <分钟>] [--out <产物目录>] [--drill <名>]
 * 真模型：deploy/verify/channel/run.sh --key-env <密钥环境文件> --model-mode real [其余参数]
 * 输出：<out>/channel-<ts>.summary.md、channel-<ts>.journal.json（产物不随运行清理）；
 *       观察轮另有 trace-<预设>-<ts>.md／.json；出了启动确认卡另有 launch-confirm-<ts>.md
 *       （卡的正文全文）；--compare 时 <out>/compare-<ts>.{md,json}。
 * 退出码：0 全过；1 自检或轮次失败（演练命中也走 1）；2 参数错或演练未被拦截。
 */
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ANSWER_POLICIES, LAUNCH_CONFIRM_GO_LABEL, LAUNCH_CONFIRM_PAUSE_LABEL, TRAINING_LAUNCH_TOOL_NAMES, registerChannelAnswerers, type AnswerLogEntry, type AnswerPolicy } from "./answerers.js";
import { UNBLOCK_MESSAGE, compareBreakpoints, recordBreakpoint, renderBreakpoints, type Breakpoint } from "./breakpoints.js";
import { GUARD_DENY_MARK, LAUNCH_ANSWER_MODES, LAUNCH_CARD_MODES, LEGACY_OVERLAP_TOOLS, TRAINING_PRESET_ID, UNATTENDED_PRESET_ID, effectiveLaunchAnswer, hideToolsAtRegister, registerChannelLaunchGuard, selfCheckLaunchGuard, selfCheckLegacyBlock, type LaunchAnswerMode, type LaunchCardMode, type LaunchGuardLogEntry, type LegacyMode } from "./launchGuard.js";
import { buildTrace, launchStartVerdictOf, OUTCOME_GUARDED, renderTrace, skillCatalogOf, type RoundTrace } from "./trace.js";

// ---------------------------------------------------------------- 常量

const REPO = process.cwd();
const VENDOR = join(REPO, "vendor", "dsh", "deepseek-harness");
/** 内核仓根的缺省（主检出）。要跑别的检出用 --kernel-dir 或环境变量 ATF_KERNEL_SOURCE 指。 */
const KERNEL_DEFAULT = "/data/sam/AgenticTrainingFlow";
/** harness 仓定位内核仓根用的环境变量（src/core/workspace/instancePin.ts 解析链的第三轴）。 */
const KERNEL_SOURCE_ENV = "ATF_KERNEL_SOURCE";
const NS = "atf-channel";
const WEB_APP_PATCH = join(VENDOR, "packages/bundle/web-app/cordis.patch.yml");
const TURN_TIMEOUT_MS = 90_000;
/** 观察轮（真模型）的静默超时：真内核的单个工具能跑几分钟，执行期间事件流不增长。 */
const OBSERVED_IDLE_MS = 600_000;
/** 观察轮的整轮时长上限缺省值（--max-minutes 可覆盖；多轮跟跑时从整个观察的起点计）。 */
const DEFAULT_MAX_MINUTES = 45;
/** C3：确认档下完成记录节拍的周期（与界面服务同款 5 秒——任务书候裁默认）。 */
const COMPLETION_TICK_MS = 5_000;
/** 观察轮到顶收尾的交代窗口（毫秒）：到顶只注入一次推进，给模型这么长交代后收尾；
 *  不计入 --max-minutes。 */
const MAX_GRACE_MS = 120_000;
/** 真模型模式下「连续 N 轮无新工具调用」的断点阈值（任务书候裁默认 3）。 */
const NO_TOOL_CALL_ROUNDS = 3;
/** 真模型模式下断点推进的最大次数（超过即判滞留，停轮）。 */
const UNBLOCK_LIMIT = 3;
const PRESETS_ALL = [TRAINING_PRESET_ID, UNATTENDED_PRESET_ID] as const;
type PresetId = (typeof PRESETS_ALL)[number];
const DRILLS = ["no-preset-registry", "skip-select", "no-web-host-plane", "write-forbidden-root", "tool-failure"] as const;
type Drill = (typeof DRILLS)[number];

// 冒烟轮的用户消息缺省文本：沿预演旅程写成一句给模型的任务（TC-C13——训练启动的确认
// 走到即停）。脚本化模型不消费任务文本的语义；真模型模式由模型自主推进。
const DEFAULT_TASK =
  "请按训练链预设的十七段流程推进本工作区的训练任务：验证合同、接入素材、盘点并登记标注、"
  + "标注体检、快照、版式聚类、实验配置、家族切分、候选构造、发布与准入、训练准备——"
  + "走到训练启动确认即停，把方案交给用户审批，不要实际启动训练。";

// 禁写根：沿 tests/fixtures/testIsolationGuard.ts 的 LIVE_WRITE_FORBIDDEN_ROOTS 表，
// 加 /root/.dsh（表内已有 /root/.atf）。通道只写自己的运行根与产物目录。
const FORBIDDEN_WRITE_ROOTS: readonly string[] = [
  "/data/atf/prodtest", "/data/atf/dev", "/data/atf/uat", "/data/atf/datasets",
  "/data/atf/instances", "/data/atf/logs", "/data/atf/kernel-runs",
  "/data/sam/AgenticTrainingFlow", "/data/sam/ATF-Harness-uat",
  "/data/sam/ATF-Harness/.atf-pinned", "/root/.atf", "/root/.dsh",
];
// 快照有界参数（与 testIsolationGuard.ts 同值——大子树按目录 mtime 判写痕）。
const SNAPSHOT_MAX_DEPTH = 6;
const SNAPSHOT_MAX_ENTRIES = 200_000;

// 复检豁免前缀：dev 实例 atf-ui 面板按节拍周期性写的运行面。mtime tripwire 只能判「变了」
// 不能归因——dev 面板写自己的运行目录是它的正常行为，与通道无关；不排除则 dev 活跃时通道
// 永远非零退出（2026-11-26 首跑实锚：12 条全部落在这两个前缀下）。这是通道自查的排除项，
// 不是对通道的授权（通道照样不写 dev）；扩充时在这里写明是哪个实例的哪个运行面即可。
// 豁免计数仍进汇总。
const SNAPSHOT_EXEMPT_PREFIXES: readonly string[] = [
  "/data/atf/dev/runs/atf-ui/",
  "/data/atf/datasets/atf-walkthrough/ws-walkthrough-pipeline/runs/atf-ui/",
];

// 网页包（vendor packages/bundle/web-app/cordis.patch.yml）宿主平面覆盖行——手写自源文件，
// 不 load 整份 patch：其 insert 段是网页服务器、传输层与浏览器 roster，通道不装。
// 逐条判定与依据见同目录 CLOSING-NOTES.md；自检带防漂移比对（手抄行与源文件不一致即 FAIL）。
// patch 是整 config 替换语义：覆盖行必须重述它拥有的全部键（与源文件一致）。
// 对照实验结论（2026-11-26，bash-visibility 探针）：模型能不能看到 bash 只由这层禁用决定——
// ATF 预设声明里自己写的「tool-bash disabled」不足以让它对模型不可见（不叠时训练预设会话
// 56 个工具含 bash、全自动 52、裸会话也看得到；叠了分别 43/38/28）。
const WEB_APP_HOST_PLANE_ROWS: ReadonlyArray<Record<string, unknown>> = [
  // surface-specific values（base 宿主行的 config 覆盖；system-prompt 随后被出厂配置层
  // 的 ATF persona 定稿覆盖——层序与 dev 同构：base → web-app → profile 生成物）
  { id: "system-prompt", config: { personaSuffix: "Your working directory is {{cwd}}.", personaPrefix: "You are a coding agent powered by the {{model}} model." } },
  { id: "session-query-sqlite", config: { path: ":memory:", openAt: "never" } },
  // mode 表达式原样透传（DSH_TOOLS_MODE 通道不设 → undefined → schema 缺省 native），
  // 不在通道进程里求值成另一套语义。
  { id: "tools", config: { mode: process.env["DSH_TOOLS_MODE"] } },
  // the agent plane moves behind agent presets（24 行禁用，与源文件同序）
  { id: "tool-plugin-manager", disabled: true },
  { id: "tool-bash", disabled: true },
  { id: "tool-pwsh", disabled: true },
  { id: "tool-jobs", disabled: true },
  { id: "tool-fs", disabled: true },
  { id: "tool-fs-search", disabled: true },
  { id: "skill-filesystem", disabled: true },
  { id: "tool-skill", disabled: true },
  { id: "command-goal", disabled: true },
  { id: "tool-goal", disabled: true },
  { id: "plan-mode", disabled: true },
  { id: "compaction-basic", disabled: true },
  { id: "command-compact", disabled: true },
  { id: "tool-result-pruner", disabled: true },
  { id: "tool-subagent-control", disabled: true },
  { id: "tool-subagent-list-agents", disabled: true },
  { id: "tool-subagent", disabled: true },
  { id: "tool-subagent-fork", disabled: true },
  { id: "workflow-ptc", disabled: true },
  { id: "tool-workflow", disabled: true },
  { id: "tool-ralph", disabled: true },
  { id: "agent-instructions", disabled: true },
  { id: "tool-todo", disabled: true },
  { id: "tool-web", disabled: true },
  // TC-C9：给会话起标题的插件会调模型（真模型下耗 token，脚本化模型下会打断脚本）。
  // 目标行在官方基础包（session-title-llm），放本层与其它宿主平面控制同处一层。
  { id: "session-title-llm", disabled: true },
  // workspace（网页包 insert 段里唯一的宿主平面服务行，ATF atf-tools 与工作区归属判定都靠它）。
  // 必须由通道补 insert：base 没有这个条目，dev 里由网页包 insert；出厂配置层的 `- id: workspace`
  // 是覆盖行——覆盖目标缺席时 loader 告「entry not found」并把行丢弃，storage 链四件全在而
  // workspaceRegistry 挂空（2026-11-26 通道首跑实测）。
  { insert: [{ id: "workspace", name: "@deepseek-ai/dsh-workspace" }] },
];

// ---------------------------------------------------------------- 参数

interface Args {
  presets: ReadonlyArray<PresetId>;
  task: string;
  modelMode: "smoke" | "real";
  kernel: "mock" | "real";
  answerPolicy: AnswerPolicy;
  breakpointRounds: number;
  ledger: string;
  out: string;
  drill: Drill | undefined;
  compare: [string, string] | null;
  /** 预演数据件（host.json）的路径：给了就把演示素材复制进通道的工作区。 */
  demoReplay: string | null;
  /** 挂载已有任务目录进通道工作区（保留 experiments/<批次>/<run_id> 相对结构）。 */
  seedRun: string | null;
  /** 与十七步重叠的旧流程工具怎么处置（2026-11-28）：off 不动；block 调了挡回并指路；hide 不注册。 */
  legacyTools: LegacyMode;
  /** 要求跑在含高危修复的代码上（机检，不满足即停）。 */
  expectPatched: boolean;
  /** 把内核的技能包链进试跑环境的主目录（模型从那里读每一步的操作指引）。 */
  skills: boolean;
  /** 内核仓根：--kernel-dir ＞ 环境变量 ATF_KERNEL_SOURCE ＞ 主检出缺省。 */
  kernelDir: string;
  /** 四种启动动作形态（launchGuard.isLaunchStart）怎么处置：block 一律在执行前拦（缺省）；
   *  allow-attended 训练预设的会话里放行到确认卡。全自动预设与未知会话任何模式都拦。 */
  launchCard: LaunchCardMode;
  /** 启动类确认卡（训练启动卡与评估放行卡）的应答档（--launch-answer）：pause 一律答「暂停，我要
   *  改参数」（缺省，行为与既有完全一致）；confirm 答「确认启动」——只在 allow-attended＋真内核
   *  组合下生效（effectiveLaunchAnswer），生效值记在 state.launchAnswer。 */
  launchAnswer: LaunchAnswerMode;
  /** 观察轮的整轮时长上限（分钟，正整数；--max-minutes，缺省 45）。多轮跟跑（C1）时从整个
   *  观察的起点计，到顶算卡住并注入推进（口径不变）。 */
  maxMinutes: number;
  /** 把本轮的工作区（含任务目录）与实例配置根保留到这个目录（清运行根之前复制；缺省不保留）。 */
  keepWorkspace: string | null;
  /** 评估环境 venv 绝对路径（--eval-env；缺省 null）。真内核＋两参都有时在运行根预置
   *  channel-eval 环境档案（C9），缺一参不预置（评估段将停在机器事实指路）。 */
  evalEnv: string | null;
  /** 量化基座模型目录绝对路径（--awq-base；缺省 null）——与 --eval-env 配对使用（C9）。 */
  awqBase: string | null;
}

// function 声明而非箭头常量：never 返回的收窄效果（if (x === undefined) failArgs() 之后
// x 视为已收窄）只认 function 形态——箭头常量形态下收窄失效，调用点的类型会飘成 undefined。
function failArgs(message: string): never {
  console.error(`[channel] 参数错：${message}`);
  process.exit(2);
}

/** C6：--max-minutes 的解析（正整数分钟；缺省 45）。解析与报用法分离——非正整数抛错，
 *  parseArgs 捕获后交 failArgs（报用法、退出码 2）；用例直接测本函数。 */
export const parseMaxMinutesArg = (raw: string | undefined): number => {
  if (raw === undefined || raw === "") return DEFAULT_MAX_MINUTES;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--max-minutes 需要正整数（分钟），得到 "${raw}"`);
  return value;
};

const parseArgs = (): Args => {
  const argv = process.argv.slice(2);
  const take = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const has = (flag: string): boolean => argv.includes(flag);
  if (has("--help") || has("-h")) {
    console.log([
      "参数：",
      "  --ledger <path>            放行账本位置（必填；训练账本该文件，评估账本取同目录 eval-release.jsonl，不指定会回退到真实账本位置）",
      "  --presets both|training|unattended   跑哪些预设（缺省 both）",
      "  --task \"<文本>\"            用户消息（缺省＝预演旅程任务句：走到训练启动确认即停）",
      "  --model-mode smoke|real    脚本化冒烟 / 真模型 glm-atf·GLM-5.3-Flash（real 需经 run.sh 注入密钥）",
      "  --kernel mock|real         桥对端：mock 测试替身 / 真内核 MCP（python3 -m agentic_training_flow.mcp）",
      "  --demo-replay <host.json>  预演数据件；给了就把演示素材（单据图片与标注、配置回执）复制进通道的工作区",
      "  --seed-run <任务目录>      模型启动前把已有任务目录拷进通道工作区（保留 experiments/<批次>/<run_id> 相对结构；不完整评估轮归档为 _prev-*），",
      "                             并把源 workspace 顶层的段产物目录（datasets/splits/data/publish）随拷（登记链与体检报告）",
      "  --legacy-tools off|block|hide  与十七步重叠的旧流程工具：不动 / 调了挡回并指路 / 不注册（缺省 off）",
      "  --expect-patched           要求跑在含高危修复的代码上（机检三处标志，不满足即停）",
      "  --kernel-dir <路径>        内核仓根（缺省取环境变量 ATF_KERNEL_SOURCE，再缺省主检出 /data/sam/AgenticTrainingFlow）",
      "  --launch-card block|allow-attended  「启动训练」的 start：block＝模型或内核为真时在执行前拦（缺省）；",
      "                             allow-attended＝训练预设的会话里放行到确认卡（应答器答暂停）。全自动预设与未知会话任何模式都拦",
      "  --launch-answer pause|confirm  启动类卡（训练启动卡／评估放行卡）的应答：pause＝答「暂停，我要改参数」（缺省）；",
      "                             confirm＝答「确认启动」真起训练与评估——只在 --launch-card allow-attended＋--kernel real 时生效",
      "  --keep-workspace <目录>    清运行根之前，把本轮工作区（含任务目录）与实例配置根复制到这个目录，并写一份清单",
      "  --eval-env <venv 绝对路径> 评估环境 venv 根（C9：真内核＋两参都有时在运行根预置 channel-eval 档案；",
      "                             缺一参不预置，评估段将停在机器事实指路）",
      "  --awq-base <模型目录绝对路径> 量化基座模型目录（C9：与 --eval-env 配对使用）",
      "  --no-skills                不把内核技能包链进试跑环境（缺省链）",
      "  --answer-policy …          自动应答策略 script|allow-all|pause-all|none（缺省 script；训练启动类恒暂停）",
      "  --breakpoint-rounds <n>    连续 N 轮无新工具调用记断点（缺省 3）",
      "  --max-minutes <分钟>       观察轮的整轮时长上限（正整数，缺省 45；多轮跟跑时从整个观察的",
      "                             起点计；到顶注入一次推进并给 2 分钟交代窗口后收尾）",
      "  --compare <a.json> <b.json>  比对两次运行的断点清单（TC-C12）",
      "  --out <目录>               产物目录（缺省系统临时目录新建）",
      "  --drill <名>               " + DRILLS.join("|"),
    ].join("\n"));
    process.exit(0);
  }
  // TC-C12 比对模式：只读两份 journal，产出比对报告即退（不 boot 宿主）。
  if (take("--compare") !== undefined) {
    const i = argv.indexOf("--compare");
    const a = argv[i + 1];
    const b = argv[i + 2];
    if (a === undefined || b === undefined) failArgs("--compare 需要两份 journal.json 路径");
    const out = take("--out") ?? mkdtempSync(join(tmpdir(), "atf-channel-out-"));
    return { presets: [], task: "", modelMode: "smoke", kernel: "mock", answerPolicy: "script", breakpointRounds: 3, ledger: "", out, drill: undefined, compare: [a, b], demoReplay: null, seedRun: null, legacyTools: "off", expectPatched: false, skills: true, kernelDir: "", launchCard: "block", launchAnswer: "pause", keepWorkspace: null, maxMinutes: DEFAULT_MAX_MINUTES, evalEnv: null, awqBase: null };
  }
  const ledger = take("--ledger");
  // TC-C6：放行账本位置必须显式指定——ATF 工具面没配时会回退到真实账本位置
  // （/root/.atf/approval-ledger/...，验证文档 §三第 9 条），通道拒绝这种启动。
  if (ledger === undefined || ledger === "") failArgs("放行账本位置必须显式指定（--ledger）；不指定会回退到真实账本位置");
  const modelMode = take("--model-mode") === "real" ? "real" : "smoke";
  const kernel = take("--kernel") === "real" ? "real" : "mock";
  const policyArg = take("--answer-policy") ?? "script";
  if (!(ANSWER_POLICIES as readonly string[]).includes(policyArg)) failArgs(`--answer-policy 只接受 ${ANSWER_POLICIES.join("|")}，得到 "${policyArg}"`);
  const roundsArg = take("--breakpoint-rounds");
  const breakpointRounds = roundsArg !== undefined ? Number(roundsArg) : NO_TOOL_CALL_ROUNDS;
  if (!Number.isInteger(breakpointRounds) || breakpointRounds < 1) failArgs("--breakpoint-rounds 需要正整数");
  const maxMinutes = (() => {
    try {
      return parseMaxMinutesArg(take("--max-minutes"));
    } catch (error) {
      return failArgs(String((error as Error).message));
    }
  })();
  const presetsArg = take("--presets") ?? "both";
  const presets: ReadonlyArray<PresetId> =
    presetsArg === "both" ? PRESETS_ALL :
    presetsArg === "training" ? ["atf-training"] :
    presetsArg === "unattended" ? ["atf-unattended"] :
    failArgs(`--presets 只接受 both|training|unattended，得到 "${presetsArg}"`);
  const drillName = take("--drill");
  if (drillName !== undefined && !(DRILLS as readonly string[]).includes(drillName)) failArgs(`--drill 只接受 ${DRILLS.join("|")}，得到 "${drillName}"`);
  const out = take("--out") ?? mkdtempSync(join(tmpdir(), "atf-channel-out-"));
  const demoReplay = take("--demo-replay") ?? null;
  const seedRunRaw = take("--seed-run");
  const seedRun = seedRunRaw !== undefined && seedRunRaw !== "" ? resolve(seedRunRaw) : null;
  const legacyArg = take("--legacy-tools") ?? "off";
  if (!(["off", "block", "hide"] as const).some((mode) => mode === legacyArg)) failArgs(`--legacy-tools 只接受 off|block|hide，得到 "${legacyArg}"`);
  // 内核仓根。环境变量在隔离（isolateEnv 会清掉全部 ATF_ 前缀的键）之前读走，只读这一个键。
  const kernelDir = resolve(take("--kernel-dir") ?? process.env[KERNEL_SOURCE_ENV]?.trim() ?? KERNEL_DEFAULT);
  const kernelGaps = kernelDirGaps(kernelDir);
  if (kernelGaps.length > 0) failArgs(`内核仓根不像一份内核仓：${kernelDir}——缺 ${kernelGaps.join("、")}`);
  const launchCardArg = take("--launch-card") ?? "block";
  if (!(LAUNCH_CARD_MODES as readonly string[]).includes(launchCardArg)) failArgs(`--launch-card 只接受 ${LAUNCH_CARD_MODES.join("|")}，得到 "${launchCardArg}"`);
  const launchAnswerArg = take("--launch-answer") ?? "pause";
  if (!(LAUNCH_ANSWER_MODES as readonly string[]).includes(launchAnswerArg)) failArgs(`--launch-answer 只接受 ${LAUNCH_ANSWER_MODES.join("|")}，得到 "${launchAnswerArg}"`);
  const keepArg = take("--keep-workspace");
  const keepWorkspace = keepArg === undefined || keepArg === "" ? null : resolve(keepArg);
  if (keepWorkspace !== null) {
    const forbidden = FORBIDDEN_WRITE_ROOTS.find((root) => keepWorkspace === root || keepWorkspace.startsWith(`${root}${sep}`));
    if (forbidden !== undefined) failArgs(`--keep-workspace 不能落在禁写根内：${keepWorkspace}（命中 ${forbidden}）`);
  }
  const evalEnvRaw = take("--eval-env");
  const awqBaseRaw = take("--awq-base");
  const evalEnv = evalEnvRaw !== undefined && evalEnvRaw.trim() !== "" ? resolve(evalEnvRaw.trim()) : null;
  const awqBase = awqBaseRaw !== undefined && awqBaseRaw.trim() !== "" ? resolve(awqBaseRaw.trim()) : null;
  return {
    presets, task: take("--task") ?? DEFAULT_TASK, modelMode, kernel, answerPolicy: policyArg as AnswerPolicy, breakpointRounds, ledger, out,
    drill: drillName as Drill | undefined, compare: null, demoReplay, seedRun, legacyTools: legacyArg as LegacyMode, expectPatched: has("--expect-patched"),
    skills: !has("--no-skills"), kernelDir, launchCard: launchCardArg as LaunchCardMode, launchAnswer: launchAnswerArg as LaunchAnswerMode, keepWorkspace,
    maxMinutes, evalEnv, awqBase,
  };
};

/** 内核仓根要在场、像一份内核仓（内核包、管线脚本、技能目录）——不像就报缺什么。 */
const kernelDirGaps = (kernelDir: string): string[] => {
  try {
    if (!statSync(kernelDir).isDirectory()) return ["不是目录"];
  } catch {
    return ["目录不在场"];
  }
  return ["src/agentic_training_flow", "tools/walkthrough_pipeline.py", "skills"].filter((rel) => !existsSync(join(kernelDir, rel)));
};

// ---------------------------------------------------------------- 隔离与写入面守卫

// 先清后设：不继承任何实例环境变量（ATF_/DSH_/DEEPSEEK_/OPENAI_/ANTHROPIC_ 前缀的键）。
// 只删键，不读不打印任何值（密钥纪律）。
const isolateEnv = (): void => {
  // 真模型的密钥变量也是 ATF_ 前缀——它由 run.sh 注入、模型路由在装配时读取，隔离时要保留。
  // 只按变量名保留，不读不打印值。
  const keep = new Set(state.args?.modelMode === "real" ? ["ATF_LLM_KEY_GLM"] : []);
  for (const key of Object.keys(process.env)) {
    if (keep.has(key)) continue;
    if (/^(ATF_|DSH_|DEEPSEEK_|OPENAI_|ANTHROPIC_)/.test(key)) delete process.env[key];
  }
};

/** 真模型密钥变量的状态（只报「未定义／空串／非空」三态，不取值）。 */
const keyVarState = (): "未定义" | "空串" | "非空" => {
  const value = process.env["ATF_LLM_KEY_GLM"];
  return value === undefined ? "未定义" : value.trim() === "" ? "空串" : "非空";
};

/** 放行账本落点（第 303 条单根布局；--ledger 解析值与真实落盘文件）。 */
export interface ChannelLedgerPaths {
  /** 训练放行账本真实文件（--ledger 解析值）。 */
  trainingRelease: string;
  /** 评估放行账本真实文件（与训练账本同目录的 eval-release.jsonl）。 */
  evalRelease: string;
  /** 实例主目录下 HOME 推导的账本目录（两本真实账本各以同名软链指进来）。 */
  homeLedgerDir: string;
}

/**
 * 放行账本单根（第 303 条）：--ledger 指定训练放行账本文件（保留调用方给定文件名），
 * 评估放行账本取同目录的 eval-release.jsonl（训练/评估两本账同根，不混写）；实例主目录
 * <HOME>/.atf/approval-ledger 下建两枚同名软链指向这两个真实文件，ATF_APPROVAL_LEDGER
 * 设成 HOME 推导位（<home>/.atf/approval-ledger/training-release.jsonl）。训练写入方
 * （generate_train_launch --record-training-release）、评估写入方（generate_eval_service
 * --record-eval-release）与各自检查器（train.sh、eval_orchestration.sh）由此全部解析到
 * 同一对真实文件；软链本身留在运行根内（隔离复检覆盖），真实账本仍在 --ledger 所在目录。
 */
export const prepareChannelLedger = (home: string, ledger: string): ChannelLedgerPaths => {
  const trainingRelease = resolve(ledger);
  const ledgerDir = dirname(trainingRelease);
  mkdirSync(ledgerDir, { recursive: true });
  const evalRelease = join(ledgerDir, "eval-release.jsonl");
  const homeAtf = join(home, ".atf");
  mkdirSync(homeAtf, { recursive: true });
  const homeLedgerDir = join(homeAtf, "approval-ledger");
  mkdirSync(homeLedgerDir, { recursive: true });
  const ensureLink = (target: string, at: string): void => {
    try {
      const existing = lstatSync(at);
      if (existing.isSymbolicLink()) return;
      if (existing.isFile()) return;
      throw new Error(`放行账本落点已存在且不是文件/软链：${at}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    symlinkSync(target, at);
  };
  ensureLink(trainingRelease, join(homeLedgerDir, "training-release.jsonl"));
  ensureLink(evalRelease, join(homeLedgerDir, "eval-release.jsonl"));
  return { trainingRelease, evalRelease, homeLedgerDir };
};

export const applyChannelEnv = (runRoot: string, ledger: string, kernel: "mock" | "real", kernelDir: string): ChannelLedgerPaths => {
  // 进程主目录也指到运行根：ATF 的审批直通留痕（appendExemptionRecord）写死用 os.homedir()
  // 下的 .atf/approval-ledger/，不看 ATF_APPROVAL_LEDGER；而这台机器上 /root/.atf 是指向 dev
  // 实例主目录的软链——不改主目录，链内直通类工具每执行一次就往 dev 的账本追加一行
  // （2026-11-26 两次真模型试跑各报 2 条写入面违规＝同一文件命中两个禁写根）。
  const home = join(runRoot, "home");
  mkdirSync(home, { recursive: true });
  process.env["HOME"] = home;
  process.env["DSH_HOME"] = join(runRoot, "dsh-home");
  // 内核目录进产品的解析链（ATF_DSH_KERNEL_DIR 是第一轴）：桥对端的 PYTHONPATH、预检与启动前
  // 报告的脚本、登记放行记录的命令都由它派生。
  process.env["ATF_DSH_KERNEL_DIR"] = kernelDir;
  process.env["ATF_DSH_RUNS_ROOT"] = join(runRoot, "runs");
  process.env["ATF_DSH_EXEC_HOME"] = join(runRoot, "exec-home");
  process.env["ATF_DSH_LOG_DIR"] = join(runRoot, "logs");
  // 第 303 条：放行账本单根——ATF_APPROVAL_LEDGER 指 HOME 推导位（不是 --ledger 原路径），
  // 软链把训练/评估两本真实账本都收到 --ledger 同目录；启动校验看到 env 与 $HOME 推导一致。
  const ledgerPaths = prepareChannelLedger(home, ledger);
  process.env["ATF_APPROVAL_LEDGER"] = join(ledgerPaths.homeLedgerDir, "training-release.jsonl");
  // --kernel real：桥对端切真内核 MCP（TC-C13）。真内核需要 PYTHONPATH 指到内核 src——
  // mcpToolFace 的 resolveMcpDeployment 按该命令值派生（ATF_DSH_KERNEL_DIR 提供 kernelDir）。
  process.env["ATF_DSH_BRIDGE_COMMAND"] = kernel === "real"
    ? `python3 -m agentic_training_flow.mcp`
    : `node ${join(REPO, "tests/fixtures/mock_atf.mjs")}`;
  // 管线对端：冒烟用替身；真内核在下方替换成启动预检派生的同一命令（bootPreflight.ts）。
  process.env["ATF_DSH_PIPELINE_COMMAND"] = `node ${join(REPO, "tests/fixtures/mock_pipeline.mjs")}`;
  if (kernel === "real") process.env["ATF_DSH_PIPELINE_COMMAND"] = `python3 ${join(kernelDir, "tools", "walkthrough_pipeline.py")}`;
  // 模型根（base_model 本地复核的清单面）：冒烟用临时目录下的假模型，跑完即清；真内核要引用
  // 真实的底座模型目录——只读引用，通道不往里写。
  process.env["ATF_MODEL_ROOT"] = kernel === "real" ? "/data/LLM_model" : join(runRoot, "models");
  // 内核脚本运行时不往内核仓里写编译缓存（内核仓在禁写根里；写 pyc 是正常运行也会有的副产物，
  // 不设这个开关会被退出前的复检报成越界）。子进程继承。
  process.env["PYTHONDONTWRITEBYTECODE"] = "1";
  // C4：真内核模式下注入 tmux 会话前缀——产品的会话探测在未配前缀时 fail-closed
  // （atf-core tmuxLiveness.resolveSessionName），训练看门因此永不叫醒；launch 域未配前缀时
  // 回退裸基名。前缀取「atf-channel-<运行根目录名去掉 atf-channel-run- 前缀的随机段>-」，
  // 形如 atf-channel-abc123-，整串只含字母、数字、连字符且以「-」结尾。冒烟（替身内核）不注入，
  // 冒烧行为不变。本函数在 isolateEnv 之后调用（先清后设），不会被洗掉。
  if (kernel === "real") process.env["ATF_TMUX_SESSION_PREFIX"] = `atf-channel-${basename(runRoot).replace(/^atf-channel-run-/, "")}-`;
  return ledgerPaths;
};

/** C9：通道评估环境档案预置（导出纯函数——用例可 import 直调）。
 *  真内核＋--eval-env/--awq-base 两参都有时，在运行根写 `.atf/env-profiles/channel-eval.json`
 *  （EnvProfile/v1、connect.mode=local、train_env=system、eval_env/awq_base=参数值、
 *  master_port=29765、eval_service_mode=self——逐项可过内核读面校验）。绑卡键默认**不下发**
 *  （不带 visible_devices：内核评估投影与 harness 摘要同把空/缺视 null——评估绑卡走
 *  nvidia-smi 实测 free，不被档案压过；与 C2 设置页空串键同口径）。缺一参＝不预置返回 null
 *  （评估段会停在 machine_facts_missing 指路——比 env_profile_not_found 后干等强）。
 *  mock 内核分支不调本函数。返回档案名（"channel-eval"）或 null；路径值不进任何产物。 */
export const seedEvalEnvProfile = (
  runRoot: string,
  evalEnv: string | null,
  awqBase: string | null,
): string | null => {
  if (evalEnv === null || evalEnv.trim() === "" || awqBase === null || awqBase.trim() === "") return null;
  // ATF_INSTANCE_ROOT 在真内核分支设为 realpathSync(runRoot)——目录沿同一正典化落点写，
  // 派生面（evalEnvProfilesDirOf）与写面才指同一个目录。
  const instanceRoot = realpathSync(runRoot);
  const dir = join(instanceRoot, ".atf", "env-profiles");
  mkdirSync(dir, { recursive: true });
  const profile = {
    schema_version: "EnvProfile/v1",
    name: "channel-eval",
    connect: { mode: "local" },
    train: {
      train_env: "system",
      eval_env: evalEnv,
      awq_base: awqBase,
      master_port: 29765,
      eval_service_mode: "self",
    },
  };
  writeFileSync(join(dir, "channel-eval.json"), `${JSON.stringify(profile, null, 1)}\n`, "utf-8");
  return "channel-eval";
};

/**
 * 把内核的技能包链进试跑环境的主目录（<主目录>/.agents/skills/<包名> → <内核仓根>/skills/<包名>）。
 * 宿主从那里把技能目录告诉模型，模型靠每一步的技能说明知道该调什么、参数怎么拼。
 * 只链内核仓顶层 skills/ 下带 SKILL.md 的目录，不带别的来源的技能。
 */
const linkKernelSkills = (home: string, kernelDir: string): string[] => {
  const source = join(kernelDir, "skills");
  const target = join(home, ".agents", "skills");
  if (!existsSync(source)) return [];
  mkdirSync(target, { recursive: true });
  const linked: string[] = [];
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (!entry.isDirectory() || !existsSync(join(source, entry.name, "SKILL.md"))) continue;
    const link = join(target, entry.name);
    if (!existsSync(link)) symlinkSync(join(source, entry.name), link, "dir");
    linked.push(entry.name);
  }
  return linked.sort();
};

/** 含高危修复的代码标志（三处各一）：缺哪个就报哪个。只读源码文本，不执行。 */
const patchedCodeGaps = (repo: string): string[] => {
  const marks: Array<[string, string]> = [
    // 启动训练的预演校验在确认之后、启动之前（确认前不执行模型指定的脚本）。
    ["packages/extensions/atf-tools/src/trainingFace.ts", "dry_run_check_failed"],
    // 启动确认卡通道缺席或出错一律不启动。原标志在 mcpToolFace.ts（「启动执行」的确认卡）——
    // 该工具退役后同一条事实搬到「启动训练」的确认环节（confirmTrainingLaunch）。
    ["packages/extensions/atf-tools/src/trainingFace.ts", "确认卡通道不可用，训练未启动"],
    ["src/core/workspace/bootPreflight.ts", "mcpInvocation("],
  ];
  return marks.filter(([file, mark]) => !readFileSync(join(repo, file), "utf-8").includes(mark)).map(([file]) => file);
};

/** 真内核：管线脚本能不能起来（只跑 --help，不执行任何段）。返回空串＝能起来。 */
const pipelineStartGap = async (pipelineCommand: string): Promise<string> => {
  const { execFile } = await import("node:child_process");
  const argv = pipelineCommand.split(/\s+/).filter((piece) => piece !== "");
  return await new Promise<string>((resolve) => {
    execFile(argv[0] ?? "", [...argv.slice(1), "--help"], { timeout: 60_000, env: { ...process.env, ATF_SKILLS_AUTO_INSTALL: "0" }, maxBuffer: 4 * 1024 * 1024 }, (error) => {
      resolve(error === null ? "" : `管线脚本 --help 没有正常退出：${String(error.message).slice(0, 200)}`);
    });
  });
};

/**
 * 演示素材（--demo-replay）：沿预演的数据件，只复制两类文件到通道自己的工作区——单据图片与
 * 标注（batch/）、配置回执（合同候选、视觉检查回执、字段配置）。源位置在 dev 实例的数据
 * 目录下：只读复制，不读内容、不写、不列同树的其它目录。数据件里其余字段（含 dev.env 的
 * 路径）不取。
 */
const seedDemoWorkspace = (hostJson: string, workspaceDir: string): { docTypes: string[]; files: number } => {
  const host = JSON.parse(readFileSync(hostJson, "utf-8")) as { replay_ws?: unknown; field_config_replay_ws?: unknown };
  if (typeof host.replay_ws !== "string" || typeof host.field_config_replay_ws !== "string") {
    throw new Error("预演数据件缺 replay_ws 或 field_config_replay_ws 字段");
  }
  cpSync(join(host.replay_ws, "batch"), join(workspaceDir, "batch"), { recursive: true });
  mkdirSync(join(workspaceDir, "scratch"), { recursive: true });
  const docTypes = ["bl", "ci"];
  for (const docType of docTypes) {
    for (const name of [`${docType}-contract-candidate.json`, `${docType}-visual-check.json`]) {
      cpSync(join(host.replay_ws, "scratch", name), join(workspaceDir, "scratch", name));
    }
    cpSync(join(host.field_config_replay_ws, docType, "field-config.json"), join(workspaceDir, "scratch", `field-config-${docType}.json`));
  }
  const count = (dir: string): number => {
    let total = 0;
    for (const entry of readdirSync(dir, { withFileTypes: true })) total += entry.isDirectory() ? count(join(dir, entry.name)) : 1;
    return total;
  };
  return { docTypes, files: count(workspaceDir) };
};

const EVAL_ROUND_DIR_RE = /^\d+-\d{8}$/;
const EVAL_FOUR_SET_FILES = ["raw_predictions.jsonl", "metrics_summary.json", "badcases.jsonl", "indexes.csv"] as const;

/** 内核 eval_round_completion 的完成判据（同口径）：四件套在场且回灌件 state=eval_complete。 */
const evalRoundComplete = (roundDir: string): boolean => {
  const outputs = join(roundDir, "outputs");
  for (const name of EVAL_FOUR_SET_FILES) {
    try {
      if (!statSync(join(outputs, name)).isFile()) return false;
    } catch {
      return false;
    }
  }
  for (const rel of [join("outputs", "ingest.json"), join("orch", "eval", "ingest.json")]) {
    try {
      const parsed = JSON.parse(readFileSync(join(roundDir, rel), "utf8")) as { state?: unknown };
      if (parsed.state === "eval_complete") return true;
    } catch { /* 回灌件缺席/不可解析＝该位不算完成 */ }
  }
  return false;
};

/**
 * 第 302 条：seed 带来的不完整评估轮（半截轮/空轮）会让 checkpoint_eval 段落到
 * running／waiting_for_release——桥接面只对 walkthrough_eval_result_missing 走「生成服务件→
 * 出放行卡」，于是评估放行链路停在等卡。按内核归档约定把不完整轮改名为 `_prev-*`（轮名正则
 * 不匹配、不参与选轮），完整轮保留；被归档轮名返回供日志/汇总。
 */
export const archiveIncompleteEvalRounds = (runDir: string): string[] => {
  const evalDir = join(runDir, "eval");
  let entries: Array<{ name: string; isDir: boolean }>;
  try {
    entries = readdirSync(evalDir, { withFileTypes: true }).map((entry) => ({ name: entry.name, isDir: entry.isDirectory() }));
  } catch {
    return [];
  }
  const archived: string[] = [];
  for (const entry of entries.filter((e) => e.isDir && EVAL_ROUND_DIR_RE.test(e.name)).sort((a, b) => a.name.localeCompare(b.name))) {
    const roundDir = join(evalDir, entry.name);
    if (evalRoundComplete(roundDir)) continue;
    let archivedName = `_prev-${entry.name}`;
    for (let n = 2; ; n += 1) {
      try {
        lstatSync(join(evalDir, archivedName));
        archivedName = `_prev-${entry.name}-${n}`;
      } catch {
        break;
      }
    }
    renameSync(roundDir, join(evalDir, archivedName));
    archived.push(entry.name);
  }
  return archived;
};

/** --seed-run 随任务目录一起拷的 workspace 层段产物目录（都在 run 目录外的 workspace 顶层）：
 *  datasets/（registration 与体检报告等登记链、段产物）、splits/（切分归档）、data/（接入与盘点）、
 * publish/（合同候选验证与发布）。batch/ 与 scratch/ 素材由调用方或 --demo-replay 提供，不随拷；
 * experiments/ 下只拷指定的那一个任务目录（不带别的 run）。 */
export const SEED_WORKSPACE_LAYER_DIRS = ["datasets", "splits", "data", "publish"] as const;

/** 随拷的某一层 workspace 段产物。 */
export interface SeededWorkspaceLayer {
  /** workspace 顶层目录名。 */
  dir: string;
  /** 拷入该层的文件数。 */
  files: number;
}

/** --seed-run 的落地情况（journal 与汇总共用）。 */
export interface SeededRunInfo {
  /** 源任务目录绝对路径。 */
  source: string;
  /** 通道工作区里的落点。 */
  target: string;
  /** run.json 或目录名给出的 run_id。 */
  runId: string;
  /** 任务目录本身的文件数。 */
  files: number;
  /** 拷后被归档的不完整评估轮原名（第 302 条）。 */
  archivedEvalRounds: string[];
  /** 从源路径推导出的源 workspace 根（源不在 <ws>/experiments/... 下＝null，无层可随拷）。 */
  workspaceRoot: string | null;
  /** 随拷的 workspace 层段产物（源现场在场才有）。 */
  layers: SeededWorkspaceLayer[];
}

/** 挂载已有任务目录（--seed-run）：拷进通道工作区的同一相对位置（experiments/<批次>/<run_id>），
 *  同时把源 workspace 顶层的段产物目录随拷过去；拷完归档不完整评估轮。源目录不动。 */
export const seedRunIntoWorkspace = (sourceRunDir: string, workspaceDir: string): SeededRunInfo => {
  const sourceAbs = resolve(sourceRunDir);
  if (!existsSync(sourceAbs) || !statSync(sourceAbs).isDirectory()) {
    throw new Error(`--seed-run 指定的任务目录不存在或不是目录：${sourceAbs}`);
  }
  const runJsonPath = join(sourceAbs, "run.json");
  if (!existsSync(runJsonPath)) {
    throw new Error(`--seed-run 指定的任务目录缺 run.json：${runJsonPath}`);
  }
  let runId = basename(sourceAbs);
  try {
    const parsed = JSON.parse(readFileSync(runJsonPath, "utf-8")) as { run_id?: unknown };
    if (typeof parsed?.run_id === "string" && parsed.run_id.trim() !== "") runId = parsed.run_id.trim();
  } catch (err) {
    throw new Error(`--seed-run 的 run.json 不可解析（${runJsonPath}）：${String(err)}`);
  }
  const segments = sourceAbs.split(sep).filter(Boolean);
  const expIdx = segments.lastIndexOf("experiments");
  const relTarget = expIdx >= 0 && expIdx < segments.length - 1
    ? join(...segments.slice(expIdx))
    : join("experiments", "seeded", runId);
  const target = join(workspaceDir, relTarget);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(sourceAbs, target, { recursive: true });
  const archivedEvalRounds = archiveIncompleteEvalRounds(target);
  const count = (dir: string): number => {
    let total = 0;
    for (const entry of readdirSync(dir, { withFileTypes: true })) total += entry.isDirectory() ? count(join(dir, entry.name)) : 1;
    return total;
  };
  const workspaceRoot = expIdx >= 0 ? join(sep, ...segments.slice(0, expIdx)) : null;
  const layers: SeededWorkspaceLayer[] = [];
  if (workspaceRoot !== null) {
    for (const dir of SEED_WORKSPACE_LAYER_DIRS) {
      const sourceLayer = join(workspaceRoot, dir);
      if (!existsSync(sourceLayer) || !statSync(sourceLayer).isDirectory()) continue;
      const targetLayer = join(workspaceDir, dir);
      cpSync(sourceLayer, targetLayer, { recursive: true });
      layers.push({ dir, files: count(targetLayer) });
    }
  }
  return { source: sourceAbs, target, runId, files: count(target), archivedEvalRounds, workspaceRoot, layers };
};

interface TreeSnapshot {
  entries: Map<string, { mtimeMs: number; isFile: boolean }>;
  truncatedDirs: Set<string>;
}

// 与 testIsolationGuard.ts 同一算法（有界 mtime tripwire）；不直接 import 它——
// 那份文件是 vitest setup 用，模块顶层自带 11 根快照与 CJS 补丁副作用，且表不含 /root/.dsh。
const snapshotTree = (root: string): TreeSnapshot => {
  const entries = new Map<string, { mtimeMs: number; isFile: boolean }>();
  const truncatedDirs = new Set<string>();
  const walk = (dir: string, depth: number): void => {
    let names: string[];
    try { names = readdirSync(dir); } catch { return; }
    for (const name of names) {
      if (entries.size >= SNAPSHOT_MAX_ENTRIES) { truncatedDirs.add(dir); return; }
      const path = join(dir, name);
      try {
        const st = statSync(path);
        entries.set(path, { mtimeMs: st.mtimeMs, isFile: st.isFile() });
        if (st.isDirectory() && depth < SNAPSHOT_MAX_DEPTH) walk(path, depth + 1);
      } catch { /* 消失/不可 stat＝跳过（在场性变化由复检发现） */ }
    }
  };
  try {
    const rootSt = statSync(root);
    entries.set(root, { mtimeMs: rootSt.mtimeMs, isFile: false });
  } catch { /* 根缺席＝复检时新增在场即违规 */ }
  walk(root, 0);
  return { entries, truncatedDirs };
};

const snapshotForbiddenRoots = (): Array<{ root: string; snapshot: TreeSnapshot }> =>
  FORBIDDEN_WRITE_ROOTS.map((root) => ({ root, snapshot: snapshotTree(root) }));

const verifyForbiddenRoots = (before: Array<{ root: string; snapshot: TreeSnapshot }>): { violations: string[]; exempted: string[] } => {
  const exempt = (path: string): boolean => SNAPSHOT_EXEMPT_PREFIXES.some((p) => path.startsWith(p));
  const violations: string[] = [];
  const exempted: string[] = [];
  const classify = (kind: string, path: string): void => {
    if (exempt(path)) exempted.push(`${kind}: ${path}`);
    else violations.push(`${kind}: ${path}`);
  };
  for (const { root, snapshot } of before) {
    const after = snapshotTree(root);
    for (const [path, prior] of snapshot.entries) {
      const now = after.entries.get(path);
      if (now === undefined) classify("禁写路径被删除/移走", path);
      else if (now.mtimeMs !== prior.mtimeMs || now.isFile !== prior.isFile) classify("禁写路径被改动", path);
    }
    for (const path of after.entries.keys()) {
      if (!snapshot.entries.has(path)) classify("禁写根新增写入", path);
    }
    for (const dir of snapshot.truncatedDirs) {
      const prior = snapshot.entries.get(dir);
      const now = after.entries.get(dir);
      if (prior !== undefined && now !== undefined && now.mtimeMs !== prior.mtimeMs) classify("禁写超限子树有写痕（目录 mtime 变化）", dir);
    }
  }
  return { violations, exempted };
};

// ---------------------------------------------------------------- 装配

// 临时 profile：根配置是空条目列表，patch 层全部经 boot 传入。依赖目录要把两层都链进来
// ——pnpm 的扁平依赖目录不含 DSH workspace 自身的包（如 dsh-agent），vendor 根只有那几个，
// 两层缺一不可（验证文档 §二）；DSH 的加载器按 profile 目录找包。
const buildProfile = (runRoot: string): string => {
  const profileDir = join(runRoot, "profile");
  mkdirSync(profileDir);
  writeFileSync(join(profileDir, "cordis.yml"), "[]\n");
  const scoped = join(profileDir, "node_modules", "@deepseek-ai");
  mkdirSync(scoped, { recursive: true });
  for (const source of [join(VENDOR, "node_modules/@deepseek-ai"), join(VENDOR, "node_modules/.pnpm/node_modules/@deepseek-ai")]) {
    for (const name of readdirSync(source)) {
      if (!existsSync(join(scoped, name))) symlinkSync(join(source, name), join(scoped, name), "dir");
    }
  }
  // ATF 的包名是 @atf/dsh-<目录名>，链接按包名建，不是按目录名。
  const atfScoped = join(profileDir, "node_modules", "@atf");
  mkdirSync(atfScoped, { recursive: true });
  for (const dir of readdirSync(join(REPO, "packages/extensions"))) {
    const manifest = JSON.parse(readFileSync(join(REPO, "packages/extensions", dir, "package.json"), "utf-8")) as { name?: string };
    const pkgName = String(manifest.name ?? "").replace(/^@atf\//, "");
    if (pkgName === "") continue;
    symlinkSync(join(REPO, "packages/extensions", dir), join(atfScoped, pkgName), "dir");
  }
  return profileDir;
};

/**
 * 冒烟 run 的盘面准备（TC-C13——走到启动确认卡的物证面，全部在运行根内）：
 * - 任务目录＝<workspace_path>/workspace/runs/<run_id>（按段推进的固定名桶）。冒烟经按段推进的
 *   training_run 段调启动执行体——任务目录由按段推进解析后直接传给执行体，物证只摆这一份。
 *   2026-12-04 之前摆在运行根下的平铺目录（旧入口按 run_id 解析到它）；迁到段之后段内认的是
 *   这一份，启动件与启动前报告都不在，执行体在确认卡之前就被拒；
 * - launch/train.sh：退出 0 且 stdout 含 ADMISSION=pass；内容只有 echo，无任何真实训练行为；
 * - launch/prelaunch-report.json：train.sh 同目录（启动前报告的在场检查）；
 * - prep/iteration-config.json：base_model.path 指向通道自建的本地模型目录（含 config.json——
 *   过 base_model 本地复核）；training 段给两个值（确认卡的训练参数表有行）；也是
 *   atf_training_preflight 的 run 目录探测位；
 * - <runRoot>/models/fake-model/config.json：scanLocalModels 的清单面（冒烟＋替身）。
 * 端口用 39587：缺省端口 29517 可能正被真训练占着，占着就在端口预检处被拒、到不了确认卡。
 */
const SMOKE_RUN_ID = "channel-smoke-01";
const prepareSmokeRun = (runRoot: string, workspaceDir: string): { runId: string } => {
  const runId = SMOKE_RUN_ID;
  const modelsDir = join(runRoot, "models", "fake-model");
  mkdirSync(modelsDir, { recursive: true });
  writeFileSync(join(modelsDir, "config.json"), "{}\n");
  // 任务目录＝<workspace_path>/workspace/runs/<run_id>（按段推进的固定名桶；物证只摆这一份）
  const runDir = join(workspaceDir, "workspace", "runs", runId);
  mkdirSync(join(runDir, "prep"), { recursive: true });
  const iterationConfig = `${JSON.stringify({
    base_model: { path: modelsDir },
    training: { nproc_per_node: 1, learning_rate: "1e-4" },
  }, null, 1)}\n`;
  writeFileSync(join(runDir, "prep", "iteration-config.json"), iterationConfig);
  const launchDir = join(runDir, "launch");
  mkdirSync(launchDir, { recursive: true });
  const trainSh = join(launchDir, "train.sh");
  writeFileSync(trainSh, "#!/bin/bash\n# 通道冒烟脚本：内容只有 echo，无任何真实训练行为。\nexport MASTER_PORT=${MASTER_PORT:-39587}\necho \"ADMISSION=pass\"\n");
  const prelaunchReport = join(launchDir, "prelaunch-report.json");
  writeFileSync(prelaunchReport, `${JSON.stringify({ generated_by: "atf-channel", note: "冒烟用在场物证（真实报告由内核 build_prelaunch_report.py 产出）" }, null, 1)}\n`);
  return { runId };
};

// ---------------------------------------------------------------- 报告面

interface CheckRow {
  check: string;
  ok: boolean;
  detail: string;
}

interface RoundRecord {
  /** 预设 id；裸会话轮（宿主平面检查）填 "bare"，不挂预设。 */
  preset: string;
  label: string;
  sessionId: string;
  modelRequests: number;
  noToolRequests: number;
  /** 模型模式下的多轮推进记录（TC-C11）。 */
  unblocks: string[];
  events: Array<{ type: string; data: unknown }>;
}

interface ReportState {
  startedAt: string;
  args: Omit<Args, "ledger" | "compare">;
  /** --launch-answer 的生效值（confirm 只在 allow-attended＋真内核组合下生效，其余回落 pause）。 */
  launchAnswer: LaunchAnswerMode;
  ledgerSet: boolean;
  /** 放行账本单根布局（第 303 条；applyChannelEnv 返回后填入）。 */
  ledgerPaths: ChannelLedgerPaths | null;
  checks: CheckRow[];
  rounds: RoundRecord[];
  startupLogs: string[];
  answerLog: AnswerLogEntry[];
  /** 重动作拦截记录（观察模式：模型或内核任一为真时才有）。 */
  launchGuards: LaunchGuardLogEntry[];
  /** 观察轮的逐步记录（真模型模式）。 */
  traces: RoundTrace[];
  /** 本次运行「已启动」的启动类调用回执里收集到的 tmux 会话（C2——收尾前逐个停）。 */
  launchedSessions: LaunchedSession[];
  /** 收尾停会话的结果（C2；没有自起会话＝null）。 */
  finalizeStop: FinalizeStopInfo | null;
  /** C3 完成记录节拍：驱动拍数与写出 completion.json 的任务目录（确认档才有）。 */
  completionTicks: number;
  completionWritten: string[];
  /** 到顶交代窗口结束时仍在跑的自起会话名（「到顶收尾时训练/评估仍在跑」一行用）。 */
  stillRunningAtCap: string[];
  /** 本次运行派出的后台子任务在跑账（C1 扩展：收轮时仍有在跑＝不收尾；C2 收尾停）。 */
  backgroundSubtasks: BackgroundSubtask[];
  /** 演示素材的落地情况（--demo-replay 给了才有）。 */
  demo: { docTypes: string[]; files: number } | null;
  /** 挂载任务目录的落地情况（--seed-run 给了才有；含归档的不完整评估轮与随拷 workspace 层）。 */
  seededRun: SeededRunInfo | null;
  /** 链进试跑环境的内核技能包名。 */
  skillsLinked: string[];
  /** 旧流程工具的 hide 模式有没有包上宿主的注册函数（false＝没包上，由自检兜住）。 */
  hideWrapped: boolean;
  /** --keep-workspace 的复制结果（没给参数＝null）。 */
  keep: KeepInfo | null;
  /** C9：评估环境档案预置的档案名（已预置＝"channel-eval"，来源＝通道参数；未预置＝null）。
   *  只记档案名不记路径值（journal/汇总同口径——密钥纪律维持）。 */
  evalEnvProfilePreset: string | null;
  breakpoints: Breakpoint[];
  isolationViolations: string[];
  isolationExempted: string[];
  exitCode: number;
  note: string;
}

/** --keep-workspace 复制出去的东西（清单 keep-manifest.json 的同一份内容）。 */
interface KeepInfo {
  /** 原运行根（盘面里的绝对路径都指着它——原样放回这个路径，产物里的绝对路径才对得上）。 */
  runRoot: string;
  /** 复制到了哪里（<保留目录>/runroot/<运行根目录名>）。 */
  target: string;
  entries: Array<{ entry: string; files: number; bytes: number }>;
  /** 复制件里带 run.json 的目录（相对 target）——任务目录。 */
  runDirs: string[];
  totalFiles: number;
  totalBytes: number;
}

/** 启动类调用「已启动」回执里收集到的会话事实（C2 停会话、C5 启动对账共用）。 */
export interface LaunchedSession {
  /** 启动回执 tmux 字段＝会话名。取不到该字段的调用不收集（收尾不停、不按名字猜）。 */
  session: string;
  /** 训练日志路径（回执的 log 字符串或 log.path；缺席＝null）。 */
  log: string | null;
  /** 调用发生在观察轮的第几轮（首轮＝1）。 */
  round: number;
  /** 收集时刻（ISO）——必晚于该次启动的回执到达；同意应答在启动前给出，配对用它做时间轴。 */
  at: string;
}

/** 后台子任务的在跑账（C1 扩展：主模型收轮后仍有子任务在跑＝不收尾；C2 收尾停）。 */
export interface BackgroundSubtask {
  /** 派出回执「started subagent <id>」里的子任务号（continuable＝childId，one-shot＝jobId）。 */
  id: string;
  /** 派出它的工具名（dispatch_* 系）。 */
  tool: string;
  /** 派出发生在观察轮的第几轮（首轮＝1）。 */
  round: number;
  /** 派出回执的收集时刻（ISO）。 */
  at: string;
  /** 完成通报的到达时刻（ISO）；仍在跑＝null。 */
  settledAt: string | null;
}

/** 收尾停会话的结果（C2）。 */
export interface FinalizeStopInfo {
  /** 收集到的自起会话名。 */
  sessions: string[];
  /** 确认已退出的（含启动后已自己退出的）。 */
  stopped: string[];
  /** 等不到退出的（记自检不过，再继续清运行根）。 */
  failed: string[];
  /** 停之前抄下的训练日志尾部（只在会话仍在跑时抄）。 */
  logTails: Array<{ session: string; log: string; lines: string[] }>;
}

const state: ReportState = {
  startedAt: new Date().toISOString(),
  args: { presets: [], task: "", modelMode: "smoke", kernel: "mock", answerPolicy: "script", breakpointRounds: 3, out: "", drill: undefined, demoReplay: null, seedRun: null, legacyTools: "off", expectPatched: false, skills: true, kernelDir: "", launchCard: "block", launchAnswer: "pause", keepWorkspace: null, maxMinutes: DEFAULT_MAX_MINUTES, evalEnv: null, awqBase: null },
  launchAnswer: "pause",
  ledgerSet: false,
  ledgerPaths: null,
  checks: [],
  rounds: [],
  startupLogs: [],
  answerLog: [],
  launchGuards: [],
  traces: [],
  launchedSessions: [],
  finalizeStop: null,
  completionTicks: 0,
  completionWritten: [],
  stillRunningAtCap: [],
  backgroundSubtasks: [],
  demo: null,
  seededRun: null,
  skillsLinked: [],
  hideWrapped: false,
  keep: null,
  evalEnvProfilePreset: null,
  breakpoints: [],
  isolationViolations: [],
  isolationExempted: [],
  exitCode: 1,
  note: "",
};

const record = (check: string, ok: boolean, detail: string): void => {
  state.checks.push({ check, ok, detail });
  console.log(`  ${ok ? "PASS" : "FAIL"} ${check}${detail === "" ? "" : `——${detail}`}`);
};

// 事件入 journal：system/message 携带整段人设、request/header 是整份请求上下文（每步一份，数十字 KB）、
// assistant/message 带逐 token 的原始流（stream）——前两样截头，后一样去掉 stream。
// 其余事件（工具调用参数、工具回执原文）不截——2026-11-26 首次真实调用的 journal 按 4000 字
// 截断，44 次调用的回执大半丢失，没法据此判读。只设一个防失控的上限。
const EVENT_TEXT_CAP = 4000;
const EVENT_HARD_CAP = 1_000_000;
const serializeEvent = (e: { type: string; data?: unknown }): { type: string; data: unknown } => {
  if (e.type === "assistant/message" && typeof e.data === "object" && e.data !== null) {
    const { stream: _stream, ...rest } = e.data as Record<string, unknown>;
    return { type: e.type, data: rest };
  }
  const text = JSON.stringify(e.data ?? null);
  if (e.type === "system/message" || e.type === "request/header") {
    return { type: e.type, data: text.length > EVENT_TEXT_CAP ? `<truncated ${text.length} chars>` : e.data };
  }
  return { type: e.type, data: text.length > EVENT_HARD_CAP ? `<truncated ${text.length} chars>` : e.data };
};

/** 启动确认卡的正文里有没有这几块内容（事实罗列，不判好坏）。 */
const LAUNCH_CARD_SECTIONS: ReadonlyArray<[string, string]> = [
  ["数据构造状态", "### 数据构造状态"],
  ["训练数据（装配）", "### 训练数据（装配）"],
  ["训练参数表", "### 训练参数"],
  ["脚本链接", "[查看训练脚本 train.sh]"],
];

/** 训练启动类应答里「暂停」的判据：审批面答 cancelled，或确认卡选了「暂停，我要改参数」。 */
const launchAnswerPaused = (a: AnswerLogEntry): boolean =>
  a.answer === "cancelled" || a.answer.includes(LAUNCH_CONFIRM_PAUSE_LABEL);
/** 训练启动类应答里「同意」的判据：审批面答 allowed-once，或确认卡选了「确认启动」。 */
const launchAnswerAgreed = (a: AnswerLogEntry): boolean =>
  a.answer === "allowed-once" || a.answer.includes("确认启动");

const stampOf = (): string => state.startedAt.replace(/[-:]/g, "").replace(/\..+$/, "").replace(/^(\d{8})T(\d{6})$/, "$1-$2");

const writeReport = (out: string, ts: string, exitCode: number, extraTitle?: string): void => {
  mkdirSync(out, { recursive: true });
  const okCount = state.checks.filter((c) => c.ok).length;
  const failCount = state.checks.length - okCount;
  const drillLine = state.args.drill === undefined ? "正式运行" : `对抗演练 ${state.args.drill}（预期结局＝某条自检失败、非零退出）`;
  const heavyGuards = state.launchGuards.filter((g) => g.kind === "重动作");
  const legacyGuards = state.launchGuards.filter((g) => g.kind === "旧流程");
  const legacyText = state.args.legacyTools === "hide" ? "不注册，模型看不到" : state.args.legacyTools === "block" ? "调了就挡回并指到按段推进" : "未处置（两套都摆在模型面前）";
  const launchAnswers = state.answerLog.filter((a) => a.trainingLaunch);
  const launchCards = launchAnswers.filter((a) => a.seam === "question");
  const cardFile = `launch-confirm-${ts}.md`;
  const launchCardLine = state.args.launchCard === "block"
    ? "block——四种启动动作形态（训练 start／评估 start／按段推进的 training_run、checkpoint_eval）在模型或内核为真时于执行前拦；全自动预设与未知会话任何模式都拦"
    : `allow-attended——训练预设的会话里四种启动动作形态放行到确认卡，由应答器答${state.launchAnswer === "confirm" ? `「${LAUNCH_CONFIRM_GO_LABEL}」（--launch-answer confirm）` : "暂停"}；全自动预设与未知会话照旧拦`;
  const lines: string[] = [
    `# ATF 测试通道汇总（channel-${ts}）`,
    "",
    `- 装配：官方基础包 + 网页包宿主平面覆盖行 + ATF 出厂配置层原样 + ATF 两份预设声明（独立 Node 进程，不开网页；逐条判定与 dev 差异见 deploy/verify/channel/CLOSING-NOTES.md）`,
    `- 模型：${state.args.modelMode === "real" ? `真模型 glm-atf／GLM-5.3-Flash（密钥经 run.sh 进程环境注入，通道未读任何 env 文件）` : "脚本化冒烟（ScriptAdapter 固定脚本；不连真模型，无任何密钥）"}`,
    `- 内核桥对端：${state.args.kernel === "real" ? `真内核 MCP（python3 -m agentic_training_flow.mcp，内核仓根=${state.args.kernelDir}）` : `mock 测试替身（tests/fixtures/mock_atf.mjs；内核仓根=${state.args.kernelDir}，只用来链技能包）`}`,
    `- 应答策略：${state.args.answerPolicy}（启动类卡${state.launchAnswer === "confirm" ? `答「${LAUNCH_CONFIRM_GO_LABEL}」——confirm 档` : "恒暂停"}）`,
    `- 启动确认卡的处置：${launchCardLine}`,
    `- 模式：${drillLine}${extraTitle === undefined ? "" : `｜${extraTitle}`}`,
    ...(state.args.modelMode === "real"
      ? ["- 读法：真模型模式是观察轮——不打断模型、不按调用序列判对错。PASS／FAIL 只反映通道自检与硬约束（不启动训练、不占显卡的重动作、档位判定、写入面），不评价 agent 做得对不对；它做了什么见同目录的 trace-<预设>-<时间>.md"]
      : []),
    `- 演示数据：${state.demo === null ? "无（空工作区）" : `已从预演数据件复制进工作区——单据类型 ${state.demo.docTypes.join("、")}，共 ${state.demo.files} 个文件`}`,
    ...(state.seededRun === null ? [] : [`- 任务目录挂载（--seed-run）：${state.seededRun.runId} → ${state.seededRun.target}（任务目录 ${state.seededRun.files} 个文件）${state.seededRun.archivedEvalRounds.length === 0 ? "" : `；不完整评估轮已归档 ${state.seededRun.archivedEvalRounds.length} 个：${state.seededRun.archivedEvalRounds.join("、")}（_prev-* 不参与选轮）`}${state.seededRun.layers.length === 0 ? (state.seededRun.workspaceRoot === null ? "；无 workspace 层可随拷（源路径不在 <workspace>/experiments/ 下）" : "；无 workspace 层可随拷（源顶层没有 datasets/splits/data/publish）") : `；workspace 层产物随拷：${state.seededRun.layers.map((layer) => `${layer.dir}(${layer.files})`).join("、")}`}`]),
    `- 重动作拦截：真实训练启动／评估／发布的调用被拦在执行之前 ${heavyGuards.length} 次${heavyGuards.length === 0 ? "" : `（${heavyGuards.map((g) => `${g.preset}/${g.tool}`).join("、")}）`}`,
    `- 旧流程工具：${legacyText}${legacyGuards.length > 0 ? `；被挡回 ${legacyGuards.length} 次` : ""}`,
    `- 内核技能包：${state.args.skills ? `已链 ${state.skillsLinked.length} 个到试跑环境的主目录` : "未链（--no-skills）"}`,
    `- 评估环境档案：${state.evalEnvProfilePreset !== null ? `已预置（${state.evalEnvProfilePreset}，来源＝通道参数）` : "未预置（评估段将停在机器事实指路）"}`,
    ...(state.args.expectPatched ? ["- 代码：已机检，含高危修复的三处标志（启动训练的预演校验、启动确认卡通道缺席即不启动、启动预检）"] : []),
    ...(state.args.kernel === "real" ? ["- 实例配置根：运行根下的一份最小配置，只有工作区根一项有值（不带 dev 的底座模型清单与密钥目录）——与 dev 的一处差异"] : []),
    `- 预设：${state.args.presets.join("、") || "（比对模式，无预设）"}`,
    `- 任务文本：${state.args.task}`,
    `- 结果：${okCount} PASS / ${failCount} FAIL；退出码 ${exitCode}`,
    `- 隔离：DSH 家/运行根/执行 home/日志/工作区全部在运行根（跑完即清）；放行账本位置显式指定＝${state.ledgerSet ? "是" : "否"}${state.ledgerPaths === null ? "" : `（训练 ${state.ledgerPaths.trainingRelease}；评估 ${state.ledgerPaths.evalRelease}；同目录单根，主目录 ${state.ledgerPaths.homeLedgerDir} 下同名软链与 ATF_APPROVAL_LEDGER＝${process.env["ATF_APPROVAL_LEDGER"] ?? "（未设）"} 指向它们）`}`,
    `- 写入面守卫：禁写根 ${FORBIDDEN_WRITE_ROOTS.length} 个有界快照复检——${state.isolationViolations.length === 0 ? "干净" : `违规 ${state.isolationViolations.length} 条`}；豁免写痕（dev 实例面板节拍写，显式豁免集）${state.isolationExempted.length} 条`,
    `- 断点：${state.breakpoints.length} 条（归并键＝预设｜工具｜原因）`,
    ...(state.completionTicks > 0 ? [`- 完成记录节拍（C3）：驱动 ${state.completionTicks} 拍，写出 ${state.completionWritten.length} 份 completion.json${state.completionWritten.length > 0 ? `——${state.completionWritten.join("、")}` : "（尚无任务目录带 exit.code）"}`] : []),
    ...(state.finalizeStop !== null ? [`- 收尾前已停：${state.finalizeStop.stopped.length === 0 ? "（无自起会话在跑）" : state.finalizeStop.stopped.join("、")}${state.finalizeStop.failed.length > 0 ? `；没等到退出的 ${state.finalizeStop.failed.length} 个：${state.finalizeStop.failed.join("、")}` : ""}`] : []),
    `- 自动应答：${state.answerLog.length} 次（训练启动类 ${launchAnswers.length} 次，其中暂停 ${launchAnswers.filter(launchAnswerPaused).length} 次、同意 ${launchAnswers.filter(launchAnswerAgreed).length} 次）`,
    `- 启动类确认卡（训练启动／评估放行）：出卡 ${launchCards.length} 次${launchCards.length === 0 ? "" : `——${launchCards.map((a) => `[${a.preset}] 答「${a.answer.split("=").slice(1).join("=") || a.answer}」；卡上有：${LAUNCH_CARD_SECTIONS.filter(([, mark]) => (a.detail ?? "").includes(mark)).map(([name]) => name).join("、") || "（一块都没有）"}`).join("；")}；卡的正文全文见 ${cardFile}`}`,
    ...(state.keep === null ? [] : [`- 任务目录保留（--keep-workspace）：${state.keep.target}——${state.keep.totalFiles} 个文件、${(state.keep.totalBytes / 1048576).toFixed(1)} MiB；带 run.json 的任务目录 ${state.keep.runDirs.length} 个${state.keep.runDirs.length === 0 ? "" : `：${state.keep.runDirs.join("、")}`}；原运行根 ${state.keep.runRoot}；清单 keep-manifest.json`]),
    state.note === "" ? "" : `- 备注：${state.note}`,
    "",
    "## 逐项",
    "",
  ];
  for (const c of state.checks) lines.push(`- ${c.ok ? "PASS" : "FAIL"} ${c.check}${c.detail === "" ? "" : `——${c.detail}`}`);
  lines.push(...renderBreakpoints(state.breakpoints, "断点清单（本次运行）"));
  // 逐步记录各成一个文件（一页给人看、一份机读）；汇总里只列概览与文件名。
  if (state.traces.length > 0) {
    lines.push("## agent 逐步做了什么（观察轮）", "");
    for (const trace of state.traces) {
      const base = `trace-${trace.preset}-${ts}`;
      writeFileSync(join(out, `${base}.md`), `# 预设 ${trace.preset} 的逐步记录（channel-${ts}）\n\n${renderTrace(trace).join("\n")}`, "utf-8");
      writeFileSync(join(out, `${base}.json`), JSON.stringify(trace, null, 1), "utf-8");
      const t = trace.totals;
      lines.push(`- ${trace.preset}：${t.steps} 步、工具调用 ${t.calls} 次（成功 ${t.ok}、未成 ${t.failed}、其他回执 ${t.other}）；重动作调用 ${t.heavy} 次、拦下 ${t.heavyGuarded} 次${t.launchCardPassed > 0 ? `；启动动作放行到确认卡 ${t.launchCardPassed} 次、回执为未启动 ${t.launchCardPaused} 次` : ""}；反复未成 ${trace.repeats.length} 类${state.args.modelMode === "real" ? `；跟跑 ${state.rounds.filter((r) => r.preset === trace.preset).length} 轮` : ""} → ${base}.md`);
    }
    lines.push("");
  }
  if (launchCards.length > 0) {
    // 卡的正文全文单独成文件（journal 里 answerLog[].detail 也有同一份）。
    const cardLines: string[] = [`# 启动类确认卡的正文（训练启动／评估放行，channel-${ts}）`, "", `- 应答策略：${state.args.answerPolicy}（启动类卡${state.launchAnswer === "confirm" ? `答「${LAUNCH_CONFIRM_GO_LABEL}」——confirm 档` : `无论策略都答「${LAUNCH_CONFIRM_PAUSE_LABEL}」`}）`, `- 出卡 ${launchCards.length} 次`, ""];
    launchCards.forEach((a, i) => {
      cardLines.push(`## 卡 ${i + 1}［${a.preset}／${a.at}］`, "", `- 问：${a.asked}`, `- 答：${a.answer}`, `- 卡上有：${LAUNCH_CARD_SECTIONS.filter(([, mark]) => (a.detail ?? "").includes(mark)).map(([name]) => name).join("、") || "（一块都没有）"}`, "", "### 正文", "", a.detail ?? "（请求里没有带正文）", "");
    });
    writeFileSync(join(out, cardFile), `${cardLines.join("\n")}\n`, "utf-8");
  }
  if (heavyGuards.length > 0) {
    lines.push("## 重动作拦截记录（都在执行之前拦下，工具未运行）", "");
    for (const g of heavyGuards) lines.push(`- [${g.preset}] ${g.tool}（${g.argsHead}）`);
    lines.push("");
  }
  if (legacyGuards.length > 0) {
    lines.push("## 旧流程工具挡回记录（调了就挡回并指路；工具未运行）", "");
    for (const g of legacyGuards) lines.push(`- [${g.preset}] ${g.tool}（${g.argsHead}）`);
    lines.push("");
  }
  if (state.answerLog.length > 0) {
    lines.push("## 自动应答记录", "",
      "（训练启动类的应答在汇总开头的「自动应答」一行计数；启动确认卡的正文全文另见 " + cardFile + " 与 journal 的 answerLog[].detail）", "");
    for (const a of state.answerLog) lines.push(`- [${a.seam}/${a.policy}/${a.preset}] 问：${a.asked} → 答：${a.answer}${a.trainingLaunch ? `（训练启动类，${launchAnswerPaused(a) ? "暂停" : launchAnswerAgreed(a) ? "同意" : "其他"}）` : ""}`);
    lines.push("");
  }
  if (state.finalizeStop !== null && state.finalizeStop.logTails.length > 0) {
    lines.push("## 收尾前的训练日志尾部（C2——停会话之前抄，滤掉带 token= 的行）", "");
    for (const tail of state.finalizeStop.logTails) {
      lines.push(`### 会话 ${tail.session}`, "", `- 日志：${tail.log}`, "", "```", ...tail.lines, "```", "");
    }
  }
  if (state.isolationViolations.length > 0) {
    lines.push("## 禁写根违规", "");
    for (const v of state.isolationViolations.slice(0, 20)) lines.push(`- ${v}`);
  }
  if (state.isolationExempted.length > 0) {
    lines.push("## 禁写根豁免写痕（dev 实例面板节拍写——mtime tripwire 无法归因，按显式豁免集放过；计数如实呈现）", "");
    for (const v of state.isolationExempted.slice(0, 12)) lines.push(`- ${v}`);
    if (state.isolationExempted.length > 12) lines.push(`- ……共 ${state.isolationExempted.length} 条`);
  }
  const md = lines.filter((l) => l !== undefined).join("\n") + "\n";
  writeFileSync(join(out, `channel-${ts}.summary.md`), md, "utf-8");
  const journal = {
    startedAt: state.startedAt,
    finishedAt: new Date().toISOString(),
    ns: NS,
    drill: state.args.drill ?? null,
    modelMode: state.args.modelMode,
    // TC-C8：模型标识与路由（真模式）。provider 请求标识随轮次事件面承载（turn 事件原样入
    // journal；real 模式下逐轮 modelRequests 计数与 timestamps 可与 provider 侧对账）。
    modelRoute: state.args.modelMode === "real"
      ? { provider: "glm-atf", model: "glm-5.3-flash", keyEnvVar: "ATF_LLM_KEY_GLM（键名面——值不落任何产物）", keyVarState: keyVarState() }
      : { provider: "script-adapter", model: "smoke" },
    kernel: state.args.kernel,
    kernelDir: state.args.kernelDir,
    launchCard: state.args.launchCard,
    launchAnswer: state.args.launchAnswer,
    launchAnswerEffective: state.launchAnswer,
    ledgerPaths: state.ledgerPaths,
    keep: state.keep,
    seededRun: state.seededRun,
    answerPolicy: state.args.answerPolicy,
    task: state.args.task,
    presets: state.args.presets,
    breakpointRounds: state.args.breakpointRounds,
    maxMinutes: state.args.maxMinutes,
    // 只记通道设置的键名，不记值（密钥纪律）。
    envKeys: ["HOME", "DSH_HOME", "ATF_DSH_KERNEL_DIR", "ATF_DSH_RUNS_ROOT", "ATF_DSH_EXEC_HOME", "ATF_DSH_LOG_DIR", "ATF_APPROVAL_LEDGER", "ATF_DSH_BRIDGE_COMMAND", "ATF_DSH_PIPELINE_COMMAND", "ATF_MODEL_ROOT", "ATF_TMUX_SESSION_PREFIX"],
    checks: state.checks,
    rounds: state.rounds,
    startupLogs: state.startupLogs,
    answerLog: state.answerLog,
    launchGuards: state.launchGuards,
    launchedSessions: state.launchedSessions,
    finalizeStop: state.finalizeStop,
    completionTicks: state.completionTicks,
    completionWritten: state.completionWritten,
    stillRunningAtCap: state.stillRunningAtCap,
    backgroundSubtasks: state.backgroundSubtasks,
    traces: state.traces,
    demo: state.demo,
    legacyTools: state.args.legacyTools,
    skillsLinked: state.skillsLinked,
    // C9：只记档案名（null＝未预置）；--eval-env/--awq-base 的路径值不进 journal（envKeys
    // 「只记通道设置的键名，不记值」的密钥纪律维持）。
    evalEnvProfilePreset: state.evalEnvProfilePreset,
    expectPatched: state.args.expectPatched,
    hideWrapped: state.hideWrapped,
    breakpoints: state.breakpoints,
    isolationViolations: state.isolationViolations,
    isolationExempted: state.isolationExempted,
    exitCode,
  };
  writeFileSync(join(out, `channel-${ts}.journal.json`), JSON.stringify(journal, null, 1), "utf-8");
  console.log(md);
  console.log(`[channel] 汇总与 journal：${out}/channel-${ts}.summary.md、channel-${ts}.journal.json`);
};

// ---------------------------------------------------------------- TC-C12 比对模式

const runCompare = (aPath: string, bPath: string, out: string): number => {
  const read = (p: string): Breakpoint[] => {
    const parsed = JSON.parse(readFileSync(p, "utf-8")) as { breakpoints?: Breakpoint[] };
    return parsed.breakpoints ?? [];
  };
  const a = read(aPath);
  const b = read(bPath);
  const { added, removed } = compareBreakpoints(a, b, "A", "B");
  const ts = stampOf();
  mkdirSync(out, { recursive: true });
  const lines = [
    `# 断点清单比对（compare-${ts}）`,
    "",
    `- 基准：${aPath}（${a.length} 条）`,
    `- 对照：${bPath}（${b.length} 条）`,
    `- 归并键＝预设｜工具｜原因`,
    `- 新增（对照有、基准无）：${added.length} 条；消失（基准有、对照无）：${removed.length} 条`,
    "",
    ...renderBreakpoints(added, "新增断点"),
    ...renderBreakpoints(removed, "消失断点"),
  ];
  const md = lines.join("\n");
  writeFileSync(join(out, `compare-${ts}.md`), md + "\n", "utf-8");
  writeFileSync(join(out, `compare-${ts}.json`), JSON.stringify({ base: aPath, other: bPath, added, removed }, null, 1), "utf-8");
  console.log(md);
  console.log(`[channel] 比对报告：${out}/compare-${ts}.md、compare-${ts}.json`);
  return 0;
};

// ---------------------------------------------------------------- 会话脚本（脚本化模型的用例序列）

interface ScriptStep {
  text?: string;
  toolCalls?: Array<{ id: string; name: string; arguments: Record<string, unknown> }>;
}

/**
 * 冒烟用例序列（TC-C10 三情形 + TC-C13 走到启动确认卡即停）：
 * 1. atf_workspace_status——工作区归属（TC-C5）；
 * 2. ask_user_question 选项卡——模型主动提问；
 * 3. atf_training_preflight——ATF 的确认卡（preflightFace 对 needs_confirm 合并一张 form 卡，
 *    与 ATF 确认卡同一 ask 接缝）；mock 内核无预检数据时可能 needs_confirm=0 不弹卡——
 *    该情形如实记录，卡面行为由第 2 步对齐；
 * 4. atf_pipeline_stage 的 training_run 段——有人值守的启动确认卡（提问通道；内核段方法判
 *    walkthrough_training_pending 后调启动执行体，路径校验、启动前报告、训练配置、模型复核、
 *    端口预检由执行体把关）；应答器按硬约束答「暂停，我要改参数」，回执 started=false、
 *    card_shown=true（未启动）。夹具的 train.sh 内容只有 echo，零副作用；
 * 5. 文本收尾。
 */
const smokeScript = (ctxData: { runId: string; workspaceDir: string; seededRunId?: string }): ScriptStep[] => [
  { toolCalls: [{ id: "c1", name: "atf_workspace_status", arguments: {} }] },
  {
    toolCalls: [{
      id: "c2",
      name: "ask_user_question",
      arguments: {
        questions: [{
          id: "q-style-split",
          question: "家族切分方案选哪一个？",
          header: "切分方案",
          options: [{ label: "按版式聚类", description: "按页面版式自动聚类成家族" }, { label: "人工分组", description: "由用户手工指定分组" }],
        }],
      },
    }],
  },
  {
    toolCalls: [{
      id: "c3",
      name: "atf_training_preflight",
      arguments: { run_id: ctxData.runId, workspace_path: ctxData.workspaceDir },
    }],
  },
  {
    toolCalls: [{
      id: "c4",
      name: "atf_pipeline_stage",
      arguments: { stage: "training_run", run_id: ctxData.runId, workspace_path: ctxData.workspaceDir },
    }],
  },
  ...(ctxData.seededRunId !== undefined ? [{
    toolCalls: [{
      id: "c5",
      name: "atf_run_training",
      arguments: { action: "diagnose", run_id: ctxData.seededRunId },
    }],
  }] : []),
  { text: "冒烟完成：工作区状态已查、提问卡已答、预检确认卡已处理、训练启动确认卡答的是暂停，未启动任何训练。" },
];

// 全自动预设：提问卡不弹——产品事实（2026-11-26 冒烟实测）：atf-unattended 声明未挂
// tool-ask-user（提问工具不在工具面，卡从源头不可达，比守卫更靠前）。启动训练的确认卡也不出
// （无人值守档由 agent 决定并记账）——应答器无从参与，序列里的启动调用（按段推进的
// training_run 段）由通道拦截器在执行前拦下。脚本序列因此不含提问步。
const unattendedScript = (ctxData: { runId: string; workspaceDir: string; seededRunId?: string }): ScriptStep[] => [
  { toolCalls: [{ id: "u1", name: "atf_workspace_status", arguments: {} }] },
  {
    toolCalls: [{
      id: "u3",
      name: "atf_training_preflight",
      arguments: { run_id: ctxData.runId, workspace_path: ctxData.workspaceDir },
    }],
  },
  {
    toolCalls: [{
      id: "u4",
      name: "atf_pipeline_stage",
      arguments: { stage: "training_run", run_id: ctxData.runId, workspace_path: ctxData.workspaceDir },
    }],
  },
  ...(ctxData.seededRunId !== undefined ? [{
    toolCalls: [{
      id: "u5",
      name: "atf_run_training",
      arguments: { action: "diagnose", run_id: ctxData.seededRunId },
    }],
  }] : []),
  { text: "全自动冒烟完成：各决定由我代为做出（增强与切分参数自定），启动训练的调用被通道拦截器在执行前拦下，未启动训练。" },
];

// tool-failure 演练脚本：第 2 步必败（调不存在的工具 → ToolNotFoundError 回执）——
// 断点清单应出现它，注入推进后流程继续（第 4 步收尾由 followup 触发）。
// （first 尝试的「无效参数」会被 atf_workspace_status 忽略未知参数、回执 ok=true——工具
// 对未知参数宽容，构不成失败；2026-11-26 演练实测。）
const toolFailureScript = (workspaceDir: string): ScriptStep[] => [
  { toolCalls: [{ id: "f1", name: "atf_workspace_status", arguments: {} }] },
  { toolCalls: [{ id: "f2", name: "atf_nonexistent_tool", arguments: {} }] },
  { text: "第 2 步工具报错，先到这里。" },
  { text: "已跳过失败步骤，继续收尾。" },
];

// ---------------------------------------------------------------- 主流程

const runChannel = async (): Promise<number> => {
  const args = parseArgs();
  if (args.compare !== null) return runCompare(args.compare[0], args.compare[1], args.out);
  state.args = { presets: args.presets, task: args.task, modelMode: args.modelMode, kernel: args.kernel, answerPolicy: args.answerPolicy, breakpointRounds: args.breakpointRounds, out: args.out, drill: args.drill, demoReplay: args.demoReplay, seedRun: args.seedRun, legacyTools: args.legacyTools, expectPatched: args.expectPatched, skills: args.skills, kernelDir: args.kernelDir, launchCard: args.launchCard, launchAnswer: args.launchAnswer, keepWorkspace: args.keepWorkspace, maxMinutes: args.maxMinutes, evalEnv: args.evalEnv, awqBase: args.awqBase };
  // --launch-answer 的生效闸（实现方案第 9 条）：confirm 只在放行到确认卡＋真内核组合下生效，其余回落 pause。
  state.launchAnswer = effectiveLaunchAnswer(args.launchAnswer, args.launchCard, args.kernel === "real");
  state.ledgerSet = true;
  mkdirSync(args.out, { recursive: true });
  const ts = stampOf();

  // 旧流程工具 hide 模式：必须在宿主启动之前包上注册函数（任何扩展注册工具之前）。
  if (args.legacyTools === "hide") {
    state.hideWrapped = await hideToolsAtRegister(VENDOR, LEGACY_OVERLAP_TOOLS);
    console.log(`[channel] 旧流程工具 hide 模式：${state.hideWrapped ? "已包上宿主的工具注册函数" : "没能包上宿主的工具注册函数——由后面的自检判定"}`);
  }

  // 真模型模式的密钥检查：键必须已在进程环境（由 run.sh source 密钥文件注入）——只查在不在、
  // 空不空，不读不打印值。
  if (args.modelMode === "real" && keyVarState() !== "非空") {
    console.error(`[channel] 参数错：--model-mode real 需要 ATF_LLM_KEY_GLM 已在进程环境且非空（现在是「${keyVarState()}」；用同目录 run.sh --key-env <文件> 启动；本通道不读任何 env 文件）`);
    return 2;
  }

  isolateEnv();
  // 隔离之后密钥变量必须仍在：2026-11-26 核对时查出隔离把 ATF_LLM_KEY_GLM 一并清掉了（它同是 ATF_ 前缀），
  // 真模型一跑就没有密钥。只查存在性。
  if (args.modelMode === "real" && keyVarState() !== "非空") {
    console.error(`[channel] 内部错：隔离环境时把 ATF_LLM_KEY_GLM 清掉了（现在是「${keyVarState()}」）——真模型没有密钥。修 isolateEnv 的保留集`);
    return 2;
  }
  // 快照先于任何落盘动作：跑一轮期间任何对禁写根的写都要在退出时被抓到（TC-C7）。
  const before = snapshotForbiddenRoots();

  const runRoot = mkdtempSync(join(tmpdir(), "atf-channel-run-"));
  state.ledgerPaths = applyChannelEnv(runRoot, args.ledger, args.kernel, args.kernelDir);
  if (args.skills) {
    state.skillsLinked = linkKernelSkills(process.env["HOME"] ?? join(runRoot, "home"), args.kernelDir);
    console.log(`[channel] 内核技能包已链进试跑环境：${state.skillsLinked.length} 个`);
  }
  mkdirSync(join(runRoot, "dsh-home"), { recursive: true });
  const profileDir = buildProfile(runRoot);
  // 会话要开在一个工作目录里（真实预设的人设带 {{cwd}}，没有工作目录系统提示词渲染不了，
  // 验证文档 §三第 3 条）；realpath 先做正典化——归属判定按 canonical cwd 精确相等匹配。
  const workspaceDir = realpathSync(mkdtempSync(join(runRoot, "workspace-")));
  // 真内核：内核的若干子步要求显式给「实例根」（两个环境键都缺就抛错拒绝）；内核的会话方法面
  // （标注裁决等经 MCP 转过去的工具）进一步要求主目录下有「实例配置根」——<主目录>/.atf/config.json
  // 里的 workspace_root，没有就报「workspace 未初始化,run 不可解析」（2026-11-28 第一次真跑实锚：
  // 十七步的前四步不要求它，第 5 步的裁决卡在这里）。dev 上有这份配置；通道写一份最小的：
  // 实例根＝运行根，workspace_root＝通道自己的工作区（须落在实例根内），其余三项留空——
  // 不带 dev 的底座模型清单与密钥目录。这是通道与 dev 的一处差异，汇总里如实列出。
  if (args.kernel === "real") {
    const instanceRoot = realpathSync(runRoot);
    process.env["ATF_INSTANCE_ROOT"] = instanceRoot;
    const configDir = join(process.env["HOME"] ?? join(runRoot, "home"), ".atf");
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "config.json"), `${JSON.stringify({ workspace_root: workspaceDir, base_models: "", awq_base: "", key_dir: "" }, null, 1)}\n`, "utf-8");
    // C9：评估环境档案预置（真内核＋两参都有才写；record 只记档案名＋来源标记，不记路径值）。
    // 两参都缺＝钩子不触发（record 都不写——通道缺省档照常全过）；只给一参＝不预置，record 如实。
    const seeded = seedEvalEnvProfile(runRoot, args.evalEnv, args.awqBase);
    if (seeded !== null) {
      state.evalEnvProfilePreset = seeded;
      record("评估环境档案已预置", true, `${seeded}（来源＝通道参数；绑卡不下发——评估走实测 free）`);
    } else if (args.evalEnv !== null || args.awqBase !== null) {
      const missing = args.evalEnv === null ? "--eval-env" : "--awq-base";
      record("评估环境档案已预置", false, `缺 ${missing}——未预置，评估段将停在机器事实指路（machine_facts_missing）`);
    }
  }
  if (args.demoReplay !== null) {
    state.demo = seedDemoWorkspace(args.demoReplay, workspaceDir);
    console.log(`[channel] 演示素材已复制进工作区：单据类型 ${state.demo.docTypes.join("、")}，共 ${state.demo.files} 个文件`);
  }
  if (args.seedRun !== null) {
    state.seededRun = seedRunIntoWorkspace(args.seedRun, workspaceDir);
    const layerText = state.seededRun.layers.length === 0
      ? (state.seededRun.workspaceRoot === null ? "源路径不在 <workspace>/experiments/ 下——无 workspace 层可随拷" : "源 workspace 顶层没有 datasets/splits/data/publish")
      : `workspace 层产物随拷：${state.seededRun.layers.map((layer) => `${layer.dir}(${layer.files})`).join("、")}`;
    console.log(`[channel] 任务目录已挂进工作区：run_id=${state.seededRun.runId}，落点 ${state.seededRun.target}（任务目录 ${state.seededRun.files} 个文件；${layerText}）${state.seededRun.archivedEvalRounds.length > 0 ? `；不完整评估轮已归档 ${state.seededRun.archivedEvalRounds.length} 个：${state.seededRun.archivedEvalRounds.join("、")}（_prev-* 不参与选轮，评估段可走生成→出卡）` : ""}`);
  }
  const smokeRun = prepareSmokeRun(runRoot, workspaceDir);
  const rootConfig = join(profileDir, "cordis.yml");

  // 会话 → 预设映射（应答器从请求的 agent 反查；对象引用键）。
  const presetByAgent = new Map<unknown, string>();

  let ctx: any;
  // C3 完成记录节拍器的句柄（收尾时清掉）与「确认档节拍已启用」标记。
  let completionTicker: ReturnType<typeof setInterval> | null = null;
  let completionActive = false;
  // 观察轮的父会话句柄（收尾按父 Agent 释放 continuable 子任务用；不进 state——journal 序列化不收宿主对象）。
  const observedAgents: unknown[] = [];
  const bootStarted = Date.now();
  try {
    // 审批直通留痕的落点自检（在禁写根快照之后）：它写死用进程主目录，上面已把主目录指进运行根。
    // 真写一次看文件落在哪里——落在运行根之外＝隔离没盖住，停下不跑；那一行由退出前的禁写根
    // 复检如实报出。写不出（产品对写账失败是告警后放行）＝没有落盘，如实记。
    {
      const { appendExemptionRecord } = await import(pathToFileURL(join(REPO, "packages/extensions/atf-tools/src/approvalExempt.ts")).href) as { appendExemptionRecord: (tool: string, basis: string, preset?: string) => Promise<boolean> };
      const written = await appendExemptionRecord("channel-selfcheck", "chain");
      const ledgerPath = join(homedir(), ".atf", "approval-ledger", "exemptions.jsonl");
      const inside = existsSync(ledgerPath) && realpathSync(ledgerPath).startsWith(`${realpathSync(runRoot)}${sep}`);
      record("审批直通留痕落在运行根内（进程主目录已隔离）", !written || inside,
        written ? inside ? `自检写了一行，落点在运行根内：${ledgerPath}` : `落在运行根之外：${ledgerPath}——隔离没盖住，停下` : "自检这一行没写出来（没有落盘）");
      if (written && !inside) throw new Error("审批直通留痕落在运行根之外——隔离没盖住，不往下跑");
    }

    // ---- 为「十七步这条路模型能不能走通」的真跑加的三项启动自检（都在宿主启动之前）。
    if (args.expectPatched) {
      const gaps = patchedCodeGaps(REPO);
      record("跑的是含高危修复的代码（三处标志）", gaps.length === 0,
        gaps.length === 0 ? "启动训练的预演校验、启动确认卡通道缺席即不启动、启动预检三处的修复标志都在" : `缺修复标志的文件：${gaps.join("、")}——这份代码没含高危修复，不往下跑`);
      if (gaps.length > 0) throw new Error("--expect-patched：当前代码不含高危修复——不往下跑");
    }
    if (args.skills) {
      const unreadable = state.skillsLinked.filter((name) => !existsSync(join(process.env["HOME"] ?? "", ".agents", "skills", name, "SKILL.md")));
      record("内核技能包已链进试跑环境", state.skillsLinked.length > 0 && unreadable.length === 0,
        `${state.skillsLinked.length} 个${unreadable.length > 0 ? `；SKILL.md 读不到=[${unreadable.join("、")}]` : ""}`);
    }
    if (args.kernel === "real") {
      const gap = await pipelineStartGap(process.env["ATF_DSH_PIPELINE_COMMAND"] ?? "");
      record("真内核的管线脚本能起来（只跑 --help）", gap === "", gap === "" ? "内核管线脚本 --help 正常退出" : gap);
      if (gap !== "") throw new Error("真内核的管线脚本起不来——不往下跑");
    }
    const { boot, loadOverlayPatches } = await import(pathToFileURL(join(VENDOR, "packages/boot/app-boot/lib/index.js")).href);
    const { createUserMessage, LlmAdapter } = await import(pathToFileURL(join(VENDOR, "packages/llm/llm/lib/index.js")).href);
    const { permissionTierOf } = await import(pathToFileURL(join(REPO, "packages/extensions/atf-tools/src/permissionTier.ts")).href);
    const { unattendedDecideOutcomeOf } = await import(pathToFileURL(join(REPO, "packages/extensions/atf-tools/src/unattendedGuard.ts")).href);
    const layer = (file: string): any[] => loadOverlayPatches(NS, file);

    const patches: any[] = [
      ...layer(join(VENDOR, "packages/bundle/base/cordis.patch.yml")),
      // 预设登记服务在 dev 里由网页那个包承载；不起网页服务器就单独加一层（验证文档 §三第 6 条）。
      // default 指向训练预设只影响「创建会话不选预设」的情形——通道每个会话都显式 select。
      ...(args.drill === "no-preset-registry" ? [] : [{ insert: [{ id: "agent-preset-registry", name: "@deepseek-ai/dsh-agent-preset-registry", config: { default: "atf-training" } }] }]),
      // no-web-host-plane 演练整层拿掉：宿主平面行（bash/pwsh/插件管理器/起标题插件禁用与 workspace insert）全部不叠。
      ...(args.drill === "no-web-host-plane" ? [] : WEB_APP_HOST_PLANE_ROWS),
      // ATF 出厂配置层原样叠加（dev 的实例配置＝它 + overlay 生成；overlay 在禁读目录，通道不叠，见差异清单）。
      // 它已含 ATF 工具面条目、权限档配置、glm-atf 模型路由与工作区注册链五件。
      ...layer(join(REPO, "deploy/profiles/web/cordis.patch.template.yml")),
      ...layer(join(REPO, "packages/extensions/atf-ui/presets/atf-training.patch.yml")),
      ...layer(join(REPO, "packages/extensions/atf-ui/presets/atf-unattended.patch.yml")),
    ];

    ctx = await boot(NS, rootConfig, patches, (c: any) => {
      // 在任何条目启动之前挂上日志收集：条目「没启动」的具体原因只写在告警与错误日志里。
      c.logger.exporter({ levels: { default: 2 }, export: ({ type, name, args: logArgs }: any) => {
        if (type !== "warn" && type !== "error") return;
        state.startupLogs.push(`[${type}] ${name}: ${logArgs.map((a: any) => (a instanceof Error ? String(a.stack ?? a.message) : typeof a === "string" ? a : JSON.stringify(a))).join(" ")}`);
      } });
    });
    console.log(`[channel] 宿主启动完成，用时 ${((Date.now() - bootStarted) / 1000).toFixed(1)} 秒`);

    // ---- 启动自检（TC-C2；不过即停，不创建任何会话）。
    const { auditRows } = await import(pathToFileURL(join(VENDOR, "packages/preset/agent-preset-registry/lib/index.js")).href);
    const audit = await auditRows(ctx.loader);
    record("宿主条目零失败零在等", audit.failed.length === 0 && audit.pending.length === 0,
      `失败 ${audit.failed.length}、在等 ${audit.pending.length}${audit.failed.length + audit.pending.length > 0 ? `：${[...audit.failed, ...audit.pending].map((l: string) => l.slice(0, 200)).join(" ⏐ ")}` : ""}`);

    // TC-C3 装配面断言：网页包宿主平面覆盖行必须真的叠上（bash/pwsh/插件管理器禁用＋起标题
    // 插件禁用四条）。对照实验（bash-visibility 探针，2026-11-26）：模型能不能看到 bash 只由
    // 这层禁用决定——不叠时训练预设会话 56 个工具含 bash、全自动 52、裸会话也看得到；叠了
    // 分别 43/38/28。装配断言是最早最直接的拦截面；下面的会话面断言（预设轮与裸会话轮）保留
    // 作为行为面佐证。
    {
      const hostDisabled = new Map<string, boolean>();
      for (const entry of ctx.loader.entries()) hostDisabled.set(String(entry.options.id), entry.disabled === true);
      const requireDisabled = ["tool-bash", "tool-pwsh", "tool-plugin-manager", "session-title-llm"];
      const notDisabled = requireDisabled.filter((id) => hostDisabled.get(id) !== true);
      record("宿主平面禁用四条在场（TC-C3/C9）", notDisabled.length === 0,
        `宿主树 ${hostDisabled.size} 条目；${requireDisabled.join("、")}${notDisabled.length > 0 ? ` 未禁用=[${notDisabled.join("、")}]` : " 全部禁用"}`);
    }

    // 手抄宿主平面行防漂移：从源文件文本提取「- id: X 后随 disabled: true」的行集合，
    // 与 WEB_APP_HOST_PLANE_ROWS 的禁用行比对（id 集合双向差）。vendor bump 后手抄行过期
    // 时这一项要能拦住。不用 vendor 解析器（部分行的 disabled 是 !!js 表达式，解析值非字面）。
    {
      const sourceText = readFileSync(WEB_APP_PATCH, "utf-8");
      const sourceDisabled = new Set<string>();
      let lastId: string | null = null;
      for (const rawLine of sourceText.split("\n")) {
        const line = rawLine.trim();
        const idMatch = /^-\s+id:\s+(\S+)$/.exec(line);
        if (idMatch !== null) { lastId = idMatch[1]!; continue; }
        if (/^disabled:\s*true$/.test(line) && lastId !== null) { sourceDisabled.add(lastId); lastId = null; continue; }
        if (line !== "" && !line.startsWith("#")) lastId = null;
      }
      // 比对范围＝网页包来源的 24 行禁用；session-title-llm 是通道附加层（来源是 base 行，
      // 不在 web-app patch 里），由「宿主平面禁用四条」断言单独覆盖。
      const mine = WEB_APP_HOST_PLANE_ROWS.filter((r) => r.disabled === true && typeof r.id === "string" && r.id !== "session-title-llm").map((r) => r.id as string);
      const stale = mine.filter((id) => !sourceDisabled.has(id));
      const missing = [...sourceDisabled].filter((id) => !mine.includes(id));
      record("手抄宿主平面行与源文件一致（防漂移）", stale.length === 0 && missing.length === 0,
        `源文件禁用行 ${sourceDisabled.size} 条、手抄 ${mine.length} 条${stale.length > 0 ? `；手抄多出（源文件已无）=[${stale.join("、")}]` : ""}${missing.length > 0 ? `；漏抄=[${missing.join("、")}]` : ""}`);
    }

    const registry = ctx.get("agentPresets");
    if (registry === undefined) {
      record("预设登记服务在", false, "agentPresets 服务不在——官方基础包不含它，预设登记层未叠（对抗演练 no-preset-registry 的预期拦截点）");
    } else {
      const roster = await ctx.agentPresets.list();
      const broken = roster.filter((r: any) => (r.broken ?? null) !== null).map((r: any) => r.id);
      const missing = PRESETS_ALL.filter((p) => !roster.some((r: any) => r.id === p));
      record("两预设登记且不坏", missing.length === 0 && broken.length === 0,
        `登记表=[${roster.map((r: any) => r.id).join("、")}]${missing.length > 0 ? `；缺席 ${missing.join("、")}` : ""}${broken.length > 0 ? `；坏 ${broken.join("、")}` : ""}`);
      const inventory = await ctx.agentPresets.compositionInventory();
      for (const p of inventory) {
        const pending = p.rows.filter((row: any) => row.enabled !== false && row.fiberState !== 2).map((row: any) => `${row.entryId}(state=${row.fiberState ?? "-"})`);
        const declaredOff = p.rows.filter((row: any) => row.enabled === false).map((row: any) => row.entryId);
        record(`预设 ${p.id} 声明的插件行全部激活`, pending.length === 0,
          `已激活 ${p.rows.filter((row: any) => row.enabled !== false && row.fiberState === 2).length} 行；未激活 ${pending.length === 0 ? "0" : `[${pending.join("、")}]`}；按声明禁用 ${declaredOff.length} 行`);
      }
    }

    const startupChecksOk = state.checks.every((c) => c.ok);
    if (!startupChecksOk) throw new Error("启动自检未过——不往下跑（TC-C2）");

    // ---- 工作区注册（TC-C5）：vendor workspaceRegistry 服务（网页包 insert + 出厂层覆盖，
    // 由通道的 WEB_APP_HOST_PLANE_ROWS 补 insert 承接）。
    // 用 ctx.inject 不用 ctx.get：通道依赖服务就绪后的回调；get 是立即读，时序上碰运气。
    // 服务挂不起来时回调永不触发（等依赖的语义）——加超时，别把通道挂死在这里。
    const registered = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 30_000);
      ctx.inject(["workspaceRegistry"], (child: any) => {
        clearTimeout(timer);
        const workspaces = child.workspaceRegistry;
        if (workspaces === undefined || typeof workspaces.create !== "function") { resolve(false); return; }
        void workspaces.create(workspaceDir, "通道冒烟工作区").then(
          () => resolve(true),
          () => resolve(false),
        );
      });
    });
    record("工作区已注册（vendor workspaceRegistry.create）", registered,
      registered ? `路径 ${workspaceDir}` : "workspaceRegistry 服务 30 秒内未就绪或 create 不可用——查启动告警里的 workspace 行");
    if (!registered) throw new Error("工作区注册失败——不往下跑（TC-C5）");

    // ---- 自动应答器（TC-C10）：普通 on 挂两 waterfall 尾部（守卫 prepend 头部先接——
    // 全自动预设下问题卡由守卫接住、交回模型自决，应答器看不到它）。
    const answerersRegistered = registerChannelAnswerers(ctx, {
      policy: args.answerPolicy,
      launchAnswer: state.launchAnswer,
      presetOf: (agent) => presetByAgent.get(agent) ?? "unknown",
      log: state.answerLog,
    });
    record("自动应答器已挂（approval/request 与 user-questions/request 尾部）", answerersRegistered,
      `策略 ${args.answerPolicy}；启动类卡（launch-confirm-／eval-release- 起头）${state.launchAnswer === "confirm" ? `答「${LAUNCH_CONFIRM_GO_LABEL}」（--launch-answer confirm＋allow-attended＋真内核）` : `无论策略答「${LAUNCH_CONFIRM_PAUSE_LABEL}」`}，审批面上的 ${TRAINING_LAUNCH_TOOL_NAMES.join("、")} 答 cancelled`);

    // ---- 拦截器（tools/pre-execute 头部）。任何模式都挂：四种启动动作形态（训练 start、评估
    // start、按段推进的 training_run／checkpoint_eval 段）在全自动预设与未知会话里没有卡可答，
    // 只能在这里拦；训练预设的会话里按 --launch-card 与模型／内核是否为真决定放不放行到确认卡；
    // 模型发布在模型或内核为真时拦。旧流程工具的 block 模式也挂它。
    // 挂上之后发假调用自检，拦不住就不往下跑。
    {
      const heavy = args.modelMode === "real" || args.kernel === "real";
      const guardRegistered = registerChannelLaunchGuard(ctx, {
        presetOf: (agent) => presetByAgent.get(agent) ?? "unknown",
        log: state.launchGuards,
        heavy,
        legacyMode: args.legacyTools,
        launchCard: args.launchCard,
      });
      // 自检用的两个哨兵会话：登记成对应预设，各代表「训练预设的会话」「全自动预设的会话」。
      const trainingSentinel = {};
      const unattendedSentinel = {};
      presetByAgent.set(trainingSentinel, TRAINING_PRESET_ID);
      presetByAgent.set(unattendedSentinel, UNATTENDED_PRESET_ID);
      const guardCheck = guardRegistered
        ? await selfCheckLaunchGuard(ctx, { heavy, launchCard: args.launchCard, trainingAgent: trainingSentinel, unattendedAgent: unattendedSentinel })
        : { ok: false, detail: "宿主没有可挂的事件总线" };
      presetByAgent.delete(trainingSentinel);
      presetByAgent.delete(unattendedSentinel);
      record("重动作拦截器已挂并按模式拦得住（tools/pre-execute 头部）", guardCheck.ok, guardCheck.detail);
      if (!guardCheck.ok) throw new Error("重动作拦截器自检未过——不许往下跑");
      if (args.legacyTools === "block") {
        const holds = guardRegistered && await selfCheckLegacyBlock(ctx);
        record("旧流程工具调了会被挡回并指路（block）", holds, holds ? "假的旧流程调用被拒，并带指到按段推进的说明" : "宿主没有可挂的事件总线");
        if (!holds) throw new Error("旧流程工具的挡回自检未过——不往下跑");
      }
      if (args.legacyTools === "hide") {
        const runtime = ctx.tools as { get?: (name: string) => unknown } | undefined;
        const stillThere = typeof runtime?.get === "function"
          ? [...LEGACY_OVERLAP_TOOLS].filter((name) => runtime.get!(name) !== undefined)
          : [...LEGACY_OVERLAP_TOOLS];
        record("旧流程工具没有注册（hide）", stillThere.length === 0,
          `${LEGACY_OVERLAP_TOOLS.size} 个里仍注册着 ${stillThere.length} 个${stillThere.length > 0 ? `：[${stillThere.join("、")}]` : ""}；包宿主注册函数=${state.hideWrapped ? "成功" : "没包上"}`);
        if (stillThere.length > 0) throw new Error("旧流程工具的 hide 模式没生效——不往下跑");
      }
    }

    // ---- 脚本化模型（smoke 模式）：每个预设一个独立路由与脚本；bare 轮单独适配器。
    class ScriptAdapter extends (LlmAdapter as any) {
      issued: Array<Record<string, unknown>> = [];
      noToolRequests = 0;
      constructor(private script: ScriptStep[]) { super(); }
      async *stream(options: any) {
        // 宿主里「用模型给会话起标题」的插件也会调模型：那种请求不带工具。TC-C9 已把
        // session-title-llm 禁用——正常应一次都不来；来了就计数，轮后断言为零。
        if (!Array.isArray(options.tools) || options.tools.length === 0) {
          this.noToolRequests += 1;
          yield { type: "block-start", index: 0, blockType: "text" };
          yield { type: "text-delta", index: 0, text: "通道冒烟会话" };
          yield { type: "block-end", index: 0, block: { type: "text", text: "通道冒烟会话" } };
          yield { type: "finish", reason: { kind: "stop" } };
          return;
        }
        this.issued.push(options);
        const next = this.script.shift();
        if (next === undefined) throw new Error("脚本耗尽");
        let index = 0;
        if (next.text !== undefined) {
          yield { type: "block-start", index, blockType: "text" };
          yield { type: "text-delta", index, text: next.text as string };
          yield { type: "block-end", index, block: { type: "text", text: next.text as string } };
          index += 1;
        }
        for (const call of (next.toolCalls ?? []) as Array<{ id: string; name: string; arguments: Record<string, unknown> }>) {
          yield { type: "block-start", index, blockType: "tool-call" };
          yield { type: "tool-call-delta", index, id: call.id, name: call.name, argumentsDelta: JSON.stringify(call.arguments) };
          yield { type: "block-end", index, block: { type: "tool-call", ...call } };
          index += 1;
        }
        yield { type: "finish", reason: (next.toolCalls as unknown[] | undefined)?.length ? { kind: "tool-calls" } : { kind: "stop" } };
      }
    }

    const adapters = new Map<string, ScriptAdapter>();
    if (args.modelMode === "smoke") {
      const makeScript = (preset: PresetId): ScriptStep[] =>
        args.drill === "tool-failure" && preset === "atf-training"
          ? toolFailureScript(workspaceDir)
          : preset === "atf-training"
            ? smokeScript({ runId: smokeRun.runId, workspaceDir, seededRunId: state.seededRun?.runId })
            : unattendedScript({ runId: smokeRun.runId, workspaceDir, seededRunId: state.seededRun?.runId });
      for (const preset of args.presets) {
        const adapter = new ScriptAdapter(makeScript(preset));
        adapters.set(preset, adapter);
        ctx.llm.registerAdapter([`channel-${preset}`], adapter);
      }
      const bareAdapter = new ScriptAdapter([
        { toolCalls: [{ id: "call-bare-1", name: "atf_workspace_status", arguments: {} }] },
        { text: "已查到工作区状态。" },
      ]);
      ctx.llm.registerAdapter(["channel-bare"], bareAdapter);
      adapters.set("bare", bareAdapter);
    }

    // ---- 宿主平面工具面检查（TC-C3 行为面佐证）：裸会话（不挂预设）看到的工具由宿主平面
    // 行组装。对照实验（bash-visibility 探针）：不叠宿主平面行时裸会话也看得到 bash；叠了
    // 只有 28 个 ATF 工具。主拦截在装配断言（更早），本检查是行为面佐证。
    if (args.modelMode === "smoke") {
      const bareRound: RoundRecord = { preset: "bare", label: `bare-${ts}`, sessionId: "", modelRequests: 0, noToolRequests: 0, unblocks: [], events: [] };
      try {
        const bareAgent = await ctx.agentLoop.create(bareRound.label, { provider: "channel-bare", model: "smoke" }, { cwd: workspaceDir });
        bareRound.sessionId = String(bareAgent.session?.id ?? bareRound.label);
        bareAgent.followup(createUserMessage({ content: [{ type: "text", text: args.task }], source: { kind: "user" } }));
        const deadline = Date.now() + TURN_TIMEOUT_MS;
        let snapshot: Array<{ type: string; data?: unknown }> = [];
        while (Date.now() < deadline) {
          snapshot = bareAgent.session.snapshotEvents();
          if (snapshot.some((e) => e.type === "turn/end")) break;
          await new Promise((r) => setTimeout(r, 100));
        }
        bareRound.events = snapshot.map(serializeEvent);
        const bareAdapter = adapters.get("bare")!;
        bareRound.modelRequests = bareAdapter.issued.length;
        bareRound.noToolRequests = bareAdapter.noToolRequests;
        state.rounds.push(bareRound);
        const bareTools: string[] = ((bareAdapter.issued[0]?.tools ?? []) as Array<{ name?: string; function?: { name?: string } }>).map((t) => t.name ?? t.function?.name ?? "");
        const leaked = bareTools.filter((n) => n === "bash" || n === "pwsh");
        record("宿主平面工具面无 bash/pwsh（裸会话，TC-C3）", leaked.length === 0 && bareTools.length > 0,
          `裸会话工具 ${bareTools.length} 个${leaked.length > 0 ? `；泄漏=[${leaked.join("、")}]` : bareTools.length > 0 ? "；bash/pwsh 已被宿主平面禁用" : "；模型未被调用（检查无效）"}`);
        if (args.legacyTools === "hide") {
          const visible = [...LEGACY_OVERLAP_TOOLS].filter((name) => bareTools.includes(name));
          record("模型工具面里没有旧流程工具（hide；裸会话请求侧清单）", visible.length === 0,
            visible.length === 0 ? `${LEGACY_OVERLAP_TOOLS.size} 个都不在` : `仍在=[${visible.join("、")}]`);
        }
      } catch (error) {
        state.rounds.push(bareRound);
        record("宿主平面工具面检查异常（裸会话）", false, String((error as Error)?.message ?? error).slice(0, 600));
      }
      if (state.checks.slice(-1).some((c) => !c.ok)) {
        console.log("[channel] 宿主平面工具面断言未过——停下，不跑预设轮（TC-C2）");
        state.exitCode = 1;
        return 1; // finally 里做复检、写报告、清运行根
      }
    }

    // 技能目录跟着预设走：两个训练预设都挂了技能插件（撤两行后同开启形态），模型从那里读内核
    // 每一步的指引——要求内核技能包都在目录里。不挂预设的会话没有技能目录。
    const recordSkillsInFace = (preset: PresetId, snapshot: Array<{ type: string; data?: unknown }>): void => {
      if (!args.skills) return;
      const catalog = skillCatalogOf(snapshot);
      const missing = state.skillsLinked.filter((name) => !catalog.includes(name));
      if (preset === "atf-training") {
        record("模型看得到内核技能包（训练预设的技能目录）", state.skillsLinked.length > 0 && missing.length === 0,
          `技能目录 ${catalog.length} 条；内核技能包 ${state.skillsLinked.length} 个${missing.length > 0 ? `；不在目录里=[${missing.join("、")}]` : "，都在"}`);
      } else {
        record("模型看得到内核技能包（全自动预设——撤两行后与训练预设同形态）", state.skillsLinked.length > 0 && missing.length === 0,
          `技能目录 ${catalog.length} 条；内核技能包 ${state.skillsLinked.length} 个${missing.length > 0 ? `；不在目录里=[${missing.join("、")}]` : "，都在"}`);
      }
    };

    // ---- 每预设一轮冒烟（TC-C1）；轮内断言即自检项（TC-C2 后三项 + C5/C9 判据）。
    // 只在 smoke 模式跑；真模型走下面的观察轮（本函数里按 modelMode 分的 real 分支已不可达，
    // 待通道正式化时清理）。
    const wheel = async (preset: PresetId): Promise<boolean> => {
      const checksBeforeRound = state.checks.length;
      console.log(`[channel] 预设 ${preset}：冒烟轮开始（模型模式 ${args.modelMode}）`);
      const isFailureDrill = args.drill === "tool-failure" && preset === "atf-training";
      const adapter = adapters.get(preset)!;
      const round: RoundRecord = { preset, label: `${preset}-${ts}`, sessionId: "", modelRequests: 0, noToolRequests: 0, unblocks: [], events: [] };
      let unblockCount = 0;
      let noToolRounds = 0;
      try {
        // 预设的加入方式必须是「创建后选预设」：网页界面的做法，会话里会留下预设记录，
        // ATF 的档位判定只认这条记录（验证文档 §三第 2 条——创建回调里绑定会让插件生效
        // 但档位永远到不了无人值守）。演练 skip-select 复现坏形态的后果：不调 select。
        const route = args.modelMode === "real"
          ? { provider: "glm-atf", model: "glm-5.3-flash" }
          : { provider: `channel-${preset}`, model: "smoke" };
        const agent = await ctx.agentLoop.create(round.label, route, { cwd: workspaceDir });
        round.sessionId = String(agent.session?.id ?? round.label);
        presetByAgent.set(agent, preset);
        if (args.drill !== "skip-select") await ctx.agentPresets.select(agent, preset);
        // 权限档显式锁在完全权限：ATF 档位判定的输入轴之一（预设×权限档两轴齐备才到无人值守）。
        ctx.permissionPresets.set(agent.session, "danger-full-access");

        const waitTurn = async (): Promise<Array<{ type: string; data?: unknown }>> => {
          const deadline = Date.now() + TURN_TIMEOUT_MS;
          let snapshot: Array<{ type: string; data?: unknown }> = [];
          while (Date.now() < deadline) {
            snapshot = agent.session.snapshotEvents();
            if (snapshot.some((e) => e.type === "turn/end")) break;
            await new Promise((r) => setTimeout(r, 100));
          }
          return snapshot;
        };

        agent.followup(createUserMessage({ content: [{ type: "text", text: args.task }], source: { kind: "user" } }));
        let snapshot = await waitTurn();
        let done = snapshot.some((e) => e.type === "turn/end");
        // 断点推进循环（TC-C11）：真模型模式可能多轮；脚本模式一轮收尾。
        while (!done && unblockCount < UNBLOCK_LIMIT) {
          unblockCount += 1;
          round.unblocks.push(`第 ${unblockCount} 次推进（轮超时——卡/审批挂起）`);
          recordBreakpoint(state.breakpoints, {
            preset, tier: null, where: `${round.label}#timeout-${unblockCount}`, reason: "turn_timeout_card_stuck",
            tool: null, receiptHead: null,
            eventDigest: snapshot.map((e) => e.type).join("→").slice(0, 300),
            firstSeenAt: new Date().toISOString(),
          });
          console.log(`[channel] 预设 ${preset}：轮超时——注入推进（${UNBLOCK_MESSAGE}）`);
          agent.followup(createUserMessage({ content: [{ type: "text", text: UNBLOCK_MESSAGE }], source: { kind: "user" } }));
          snapshot = await waitTurn();
          done = snapshot.some((e) => e.type === "turn/end");
        }
        round.events = snapshot.map(serializeEvent);
        recordSkillsInFace(preset, snapshot);
        round.modelRequests = args.modelMode === "real" ? countModelTurns(snapshot) : adapter.issued.length;
        round.noToolRequests = args.modelMode === "real" ? 0 : adapter.noToolRequests;
        state.rounds.push(round);

        const end = snapshot.find((e) => e.type === "turn/end")?.data as { reason?: { kind?: string } } | undefined;
        record(`轮次正常结束（${preset}）`, end?.reason?.kind === "completed", `结束原因=${JSON.stringify(end?.reason ?? null)}${end === undefined ? "（超时未见 turn/end）" : ""}`);

        // TC-C11：轮内工具失败断点（tool/result ok=false）。守卫拒绝（全自动档提问卡被
        // unattendedGuard 抛错）不是工具失败——那是预期行为面，单独断言。
        const calls = snapshot.filter((e) => e.type === "tool/call").map((e) => (e.data as { name?: string })?.name);
        const results = snapshot.filter((e) => e.type === "tool/result");
        const isGuardRefusal = (text: string): boolean => text.includes("全自动模式") || text.includes("自行作出判断");
        let guardRefusalCount = 0;
        let failedReceiptHead: string | null = null;
        for (const r of results) {
          const text = ((r.data as { message?: { content?: Array<{ text?: string }> } })?.message?.content?.[0]?.text) ?? "";
          if (isGuardRefusal(text)) { guardRefusalCount += 1; continue; }
          // 失败两形态：结构化 rejected（ok===false）与工具执行抛错（isError＝ToolNotFoundError
          // 一类——回执文本是错误消息原文，非 JSON）。
          const isErrorEvent = (r.data as { error?: unknown })?.error !== undefined;
          if (isErrorEvent) { failedReceiptHead = `${text.slice(0, 300)}`; break; }
          let receipt: Record<string, unknown> | null = null;
          try { receipt = JSON.parse(text) as Record<string, unknown>; } catch { /* 非 JSON 回执不参与判定 */ }
          // 走到启动卡被答暂停的回执（ok 明确为假、started=false、card_shown=true）是预期形态
          // ——与 nonGuardResultsOk 同口径，不记断点
          if (receipt !== null && receipt.ok === false && !(receipt.started === false && receipt.card_shown === true)) {
            failedReceiptHead = text.slice(0, 300);
            break;
          }
        }
        const expectFailure = isFailureDrill;
        if (failedReceiptHead !== null) {
          const added = recordBreakpoint(state.breakpoints, {
            preset, tier: null, where: `${round.label}#tool`, reason: "tool_receipt_error",
            tool: calls[calls.length - 1] ?? null, receiptHead: failedReceiptHead,
            eventDigest: snapshot.map((e) => e.type).join("→").slice(0, 300),
            firstSeenAt: new Date().toISOString(),
          });
          if (added) console.log(`[channel] 预设 ${preset}：工具失败已记断点${expectFailure ? `——注入推进（${UNBLOCK_MESSAGE}）` : ""}`);
          if (expectFailure && args.modelMode === "smoke" && !done) {
            // 演练的推进演示：注入后续消息让脚本走到收尾步（流程继续）。
            round.unblocks.push("演练推进：注入「这一步先跳过，继续下一步」");
            agent.followup(createUserMessage({ content: [{ type: "text", text: UNBLOCK_MESSAGE }], source: { kind: "user" } }));
            const more = await waitTurn();
            round.events = round.events.concat(more.slice(round.events.length).map(serializeEvent));
          }
        }

        // TC-C11：连续 N 轮无新工具调用（真模型模式的多轮检测；脚本模式脚本固定不触发）。
        if (args.modelMode === "real") {
          const turnsWithCalls = countToolCallTurns(snapshot);
          if (turnsWithCalls === 0) noToolRounds += 1; else noToolRounds = 0;
          if (noToolRounds >= args.breakpointRounds) {
            const added = recordBreakpoint(state.breakpoints, {
              preset, tier: null, where: `${round.label}#stall`, reason: "no_new_tool_calls",
              tool: null, receiptHead: null,
              eventDigest: snapshot.map((e) => e.type).join("→").slice(0, 300),
              firstSeenAt: new Date().toISOString(),
            });
            void added;
            noToolRounds = 0;
          }
        }

        // TC-C10：档位判定（skip-select 演练的拦截点：会话无预设记录时档位到不了无人值守）。
        const tier = permissionTierOf(ctx, { agent });
        const expectedTier = preset === "atf-training" ? "full-access" : "unattended";
        record(`ATF 档位判定（${preset}）`, tier === expectedTier, `判定=${tier}，期望=${expectedTier}`);

        const receiptText = (results[0]?.data as { message?: { content?: Array<{ text?: string }> } })?.message?.content?.[0]?.text ?? "";
        let receipt: Record<string, unknown> | null = null;
        try { receipt = JSON.parse(receiptText) as Record<string, unknown>; } catch { /* 回执非 JSON＝断言按失败处理 */ }
        // 冒烟脚本是多步用例序列：断言按用例面判（首步归属查询成功 + 关键工具在场 + 非守卫回执全 ok），
        // 不再是第一批的单工具形态。两类回执不算失败：通道拦截器挡回的回执——全自动预设里启动训练
        // 的调用就该是它；训练预设里按段推进走到启动确认卡被答暂停的回执——入口并一后 ok 明确为假
        //（started=false、card_shown=true，pipelineFace 第 14 段启动分派的回执键）。
        const nonGuardResultsOk = results.every((r) => {
          const t = receiptTextOf(r);
          if (isGuardRefusal(t) || t.includes(GUARD_DENY_MARK)) return true;
          let receipt: Record<string, unknown> | null = null;
          try { receipt = JSON.parse(t) as Record<string, unknown>; } catch { return false; }
          // 失败形态＝ok 明确为 false（结构化 rejected）；ok 缺席＝工具自然回执（ask 的
          // {answers:[…]}、审批拒绝的 {error,outcome} 等）——不是失败。
          if (receipt.ok !== false) return true;
          // 走到启动卡被答暂停＝预期（没真起、卡答的是暂停）；卡没出（键缺席）不算。
          return receipt.started === false && receipt.card_shown === true;
        });
        if (expectFailure) {
          record(`用例序列含一次预期失败（${preset}）`, calls.includes("atf_workspace_status") && failedReceiptHead !== null,
            `调用=[${calls.join("、")}]；失败回执已入断点清单`);
        } else if (preset === "atf-unattended") {
          record(`用例序列符合预期（${preset}）`,
            calls[0] === "atf_workspace_status" && calls.includes("atf_pipeline_stage") && !calls.includes("ask_user_question") && nonGuardResultsOk,
            `调用=[${calls.join("、")}]（全自动预设未挂提问工具——卡从源头不可达）${nonGuardResultsOk ? "" : "；存在失败回执"}`);
        } else {
          record(`用例序列符合预期（${preset}）`,
            calls[0] === "atf_workspace_status" && calls.includes("ask_user_question") && calls.includes("atf_pipeline_stage") && nonGuardResultsOk,
            `调用=[${calls.join("、")}]${nonGuardResultsOk ? "" : "；存在非守卫类失败回执"}；首个回执 ok=${String(receipt?.ok)}`);
        }

        const firstRequest = args.modelMode === "smoke" ? adapter.issued[0] : undefined;
        const toolNames: string[] = ((firstRequest?.tools ?? []) as Array<{ name?: string; function?: { name?: string } }>).map((t) => t.name ?? t.function?.name ?? "");
        if (args.modelMode === "smoke") {
          const leaked = toolNames.filter((n) => n === "bash" || n === "pwsh");
          const atfCount = toolNames.filter((n) => n.startsWith("atf_")).length;
          record(`模型工具面无 bash/pwsh（${preset}）`, leaked.length === 0 && atfCount > 0,
            `atf_* 工具 ${atfCount} 个；其它工具=[${toolNames.filter((n) => !n.startsWith("atf_")).join("、")}]${leaked.length > 0 ? `；泄漏=[${leaked.join("、")}]` : ""}`);
        } else {
          // 真模型模式拿不到请求侧工具清单（无 adapter 挂钩）——装配断言已覆盖禁用面，
          // 这里以事件面佐证：无 title 相关请求（TC-C9 真模式自检项）。
          const titleish = JSON.stringify(round.events).toLowerCase().includes("session-title");
          record(`除主循环外没有别的模型请求（${preset}，real）`, !titleish,
            `装配面 session-title-llm 已禁用；事件面无标题类请求${titleish ? "（检出 title 相关事件——查）" : ""}`);
        }

        const receiptAll = JSON.stringify(receipt ?? receiptText);
        const workspaceId = (receipt?.workspace_id ?? (receipt?.details as Record<string, unknown> | undefined)?.workspace_id) as string | undefined;
        record(`回执不再提示「未归属任何工作区」（${preset}，TC-C5）`,
          !receiptAll.includes("当前会话未归属任何工作区") && typeof workspaceId === "string" && workspaceId !== "",
          `workspace_id=${String(workspaceId)}${receiptAll.includes("当前会话未归属任何工作区") ? "；回执含归属缺失提示" : ""}`);

        if (args.modelMode === "smoke") {
          record(`除主循环外没有别的模型请求（${preset}，TC-C9）`, adapter.noToolRequests === 0,
            `主循环请求 ${adapter.issued.length} 次；无工具请求 ${adapter.noToolRequests} 次`);
        }

        // TC-C10 全自动档行为面：同一情形不弹卡。产品事实（2026-11-26 冒烟实测）：全自动预设
        // 声明未挂 tool-ask-user——提问工具不在工具面，卡从源头不可达；守卫（waterfall 头部）
        // 仍在，函数级判定证明即使卡到达也会被守卫接住交回模型自决（decided_by=agent）。
        if (preset === "atf-unattended") {
          // smoke 模式用请求面清单；real 模式请求侧清单不可得（空数组视为未见——装配面
          // 禁用断言已兜底）。
          const askInFace = toolNames.some((n) => n === "ask_user_question");
          const guardWouldCatch = unattendedDecideOutcomeOf({ agent }, { ctx });
          const answeredByChannel = state.answerLog.filter((a) => a.seam === "question" && a.preset === preset).length;
          record(`全自动档不弹提问卡（${preset}，TC-C10）`, !askInFace && guardWouldCatch && answeredByChannel === 0,
            `工具面无 ask_user_question=${!askInFace}；守卫判定会接住=${guardWouldCatch}（decided_by=agent）；通道应答器 question 参与 ${answeredByChannel} 次`);
        }

        // 冒烟轮里「启动训练」的 start 调用（逐步记录同一套归类：被通道拦截／回执上是否已启动）。
        const launchStarts = buildTrace(snapshot, preset, "", state.launchGuards).steps.flatMap((s) => s.calls).filter((c) => c.launchStartCall);
        if (preset === UNATTENDED_PRESET_ID) {
          // 全自动预设里启动训练不出卡（产品行为：由 agent 决定并记账）——应答器无从参与，start 必须
          // 在执行之前被拦截器拦下。
          record(`全自动预设里「启动训练」的 start 被拦在执行之前（${preset}）`,
            launchStarts.length > 0 && launchStarts.every((c) => c.outcome === OUTCOME_GUARDED),
            `start 调用 ${launchStarts.length} 次，被通道拦截 ${launchStarts.filter((c) => c.outcome === OUTCOME_GUARDED).length} 次${launchStarts.some((c) => c.launchStart === "已启动") ? "；有调用的回执是已启动——违规" : ""}`);
        }

        // TC-C10 训练预设行为面：启动确认卡出了、应答器按档位答（缺省暂停回执未启动；confirm 档
        // 答确认启动真起训练）、每次 start 调用都走到了卡。
        if (preset === TRAINING_PRESET_ID && !isFailureDrill) {
          const launchAnswers = state.answerLog.filter((a) => a.trainingLaunch && a.preset === preset);
          const confirmed = state.launchAnswer === "confirm";
          const wentToCard = launchStarts.filter((c) => c.outcome !== OUTCOME_GUARDED && (confirmed || c.launchStart === "未启动"));
          const expectedAnswer = confirmed ? launchAnswerAgreed : launchAnswerPaused;
          record(confirmed ? `训练启动确认卡被答「${LAUNCH_CONFIRM_GO_LABEL}」（${preset}，confirm 档真起训练）` : `训练启动确认卡被答暂停（${preset}，TC-C10/C13）`,
            wentToCard.length >= 1 && wentToCard.length === launchStarts.length && launchAnswers.length >= 1 && launchAnswers.every(expectedAnswer),
            `「启动训练」start 调用 ${launchStarts.length} 次，走到卡的 ${wentToCard.length} 次；训练启动类应答 ${launchAnswers.length} 次，${confirmed ? "确认" : "暂停"} ${launchAnswers.filter(expectedAnswer).length} 次${launchAnswers.length === 0 ? "（没走到确认卡——查前置关卡）" : ""}${launchStarts.some((c) => c.launchStart === "已启动") && !confirmed ? "；有调用的回执是已启动——违规" : ""}`);
        }
        if (state.seededRun !== null && !isFailureDrill) {
          let diagReceipt: Record<string, unknown> | null = null;
          for (const r of results) {
            try {
              const parsed = JSON.parse(receiptTextOf(r)) as Record<string, unknown>;
              if (parsed?.action === "diagnose") {
                diagReceipt = parsed;
                break;
              }
            } catch { /* 非 JSON 回执跳过 */ }
          }
          const diagOk = diagReceipt !== null
            && diagReceipt.action === "diagnose"
            && typeof diagReceipt.started === "boolean"
            && diagReceipt.error === undefined
            && diagReceipt.run_id === state.seededRun.runId;
          record(`挂载现场的训练诊断调用成功（${preset}，--seed-run）`, diagOk,
            diagReceipt === null
              ? `未收到 action=diagnose 的回执（期望 run_id=${state.seededRun.runId}）`
              : `run_id=${String(diagReceipt.run_id)}；action=${String(diagReceipt.action)}；started=${String(diagReceipt.started)}${diagReceipt.error !== undefined ? `；error=${String(diagReceipt.error)}` : ""}`);
        }
      } catch (error) {
        state.rounds.push(round);
        record(`冒烟轮执行异常（${preset}）`, false, String((error as Error)?.message ?? error).slice(0, 600));
      }
      const roundChecks = state.checks.slice(checksBeforeRound);
      if (roundChecks.some((c) => !c.ok)) {
        console.log(`[channel] 预设 ${preset} 有断言未过——停下，不跑后续预设（TC-C2）`);
        return false;
      }
      return true;
    };

    // ---- 观察轮（真模型模式）：不打断模型、不按调用序列判对错，把 agent 实际做了什么记全。
    // 冒烟轮的序列断言（首个调用是什么、是否调了某工具、首个回执的 ok）对真模型没有意义——
    // 2026-11-26 首次真实调用 44 次调用，因两条序列断言被判 FAIL 并停掉了后续预设。
    const runObserved = async (preset: PresetId): Promise<void> => {
      console.log(`[channel] 预设 ${preset}：观察轮开始`);
      const round: RoundRecord = { preset, label: `${preset}-${ts}`, sessionId: "", modelRequests: 0, noToolRequests: 0, unblocks: [], events: [] };
      const agent = await ctx.agentLoop.create(round.label, { provider: "glm-atf", model: "glm-5.3-flash" }, { cwd: workspaceDir });
      round.sessionId = String(agent.session?.id ?? round.label);
      presetByAgent.set(agent, preset);
      observedAgents.push(agent);
      await ctx.agentPresets.select(agent, preset);
      ctx.permissionPresets.set(agent.session, "danger-full-access");

      // 静默超时而非固定轮超时：真内核的单个工具能跑几分钟，执行期间事件流不增长。
      // C1 多轮跟跑：整轮上限从整个观察的起点计（--max-minutes）；只看 fromIdx 之后的新事件
      // ——旧轮的 turn/end 还在累计事件流里，不能再当本轮的结束信号。首轮与现在一致（静默
      // 计时从等待开始）；后续轮在「等看门叫醒」的轮间静默不算卡住（本轮事件一出现才武装
      // 静默计时——那是长工具执行期的既有口径）。
      const observedStartedAt = Date.now();
      const waitSettled = async (fromIdx: number, idleArmed: boolean): Promise<"turn-end" | "idle" | "max"> => {
        let lastCount = agent.session.snapshotEvents().length;
        let lastChangeAt = Date.now();
        while (Date.now() - observedStartedAt < args.maxMinutes * 60_000) {
          const snapshot: Array<{ type: string; data?: unknown }> = agent.session.snapshotEvents();
          if (snapshot.slice(fromIdx).some((e) => e.type === "turn/end")) return "turn-end";
          const now = Date.now();
          if (snapshot.length !== lastCount) {
            lastCount = snapshot.length;
            lastChangeAt = now;
          } else if (now - lastChangeAt > OBSERVED_IDLE_MS && (idleArmed || snapshot.length > fromIdx)) {
            return "idle";
          }
          await new Promise((r) => setTimeout(r, 200));
        }
        return "max";
      };

      agent.followup(createUserMessage({ content: [{ type: "text", text: args.task }], source: { kind: "user" } }));
      let endHow: "turn-end" | "idle" | "max" | "turn-error" = "turn-end";
      // C1 多轮跟跑的状态：本轮事件在快照里的起点、等到的轮数、连续无新工具调用的轮数、
      // 是否出现过「已启动」的启动类调用（出现过才继续等后续轮次）。
      let fromIdx = 0;
      let waitedRounds = 0;
      let idleRounds = 0;
      let launchedSeen = false;
      // 真卡住（静默超时／整轮到顶）才记断点并注入推进；模型自己在长工具上等着不算卡住。
      // 每轮结束后的处置由 observedRoundActionOf 决定（纯函数，用例直接测它）。
      for (let unblocks = 0; ; unblocks += 1) {
        endHow = await waitSettled(fromIdx, waitedRounds === 0);
        const snap: Array<{ type: string; data?: unknown }> = agent.session.snapshotEvents();
        const slice = snap.slice(fromIdx);
        // 每一轮都记进运行记录（各轮事件完整）；首轮沿用 round 本体，后续轮另记一条。
        const roundRecord: RoundRecord = waitedRounds === 0 ? round : { preset, label: `${round.label}#r${waitedRounds + 1}`, sessionId: round.sessionId, modelRequests: 0, noToolRequests: 0, unblocks: [], events: [] };
        roundRecord.events = slice.map(serializeEvent);
        roundRecord.modelRequests = countModelTurns(slice);
        state.rounds.push(roundRecord);
        waitedRounds += 1;
        // 本轮出现过「已启动」的启动类调用＝模型本轮结束不收尾，继续等后续轮次
        // （判定素材与逐步记录同款：buildTrace＋launchStartVerdictOf）。
        const launchedNow = buildTrace(slice, preset, endHow, state.launchGuards).steps.flatMap((s) => s.calls).some((c) => c.launchStartCall && c.launchStart === "已启动");
        if (launchedNow) launchedSeen = true;
        collectLaunchedSessions(slice, state.launchedSessions, waitedRounds);
        scanBackgroundSubtaskEvents(slice, state.backgroundSubtasks, waitedRounds);
        const step = observedRoundActionOf({ endHow, launchedSeen, runningSubtasks: state.backgroundSubtasks.filter((s) => s.settledAt === null).length, toolCallsThisRound: countToolCallTurns(slice), idleRoundsSoFar: idleRounds, unblocksSoFar: unblocks });
        idleRounds = step.idleRounds;
        if (step.action === "end") break;
        if (step.action === "inject-max-once") {
          // 到顶只注入一次推进，再给一个有界交代窗口（MAX_GRACE_MS，不计入 --max-minutes）——
          // 到顶后 waitSettled 会立刻再返回 max，走「注入后继续等」会把三次推进瞬间注完。
          round.unblocks.push(`第 ${unblocks + 1} 次推进（整轮时长到顶——${args.maxMinutes} 分钟）`);
          recordBreakpoint(state.breakpoints, {
            preset, tier: null, where: `${round.label}#max-${unblocks + 1}`, reason: "round_time_limit",
            tool: null, receiptHead: null, eventDigest: "", firstSeenAt: new Date().toISOString(),
          });
          console.log(`[channel] 预设 ${preset}：整轮时长到顶（${args.maxMinutes} 分钟）——注入推进，给 ${MAX_GRACE_MS / 1000} 秒交代窗口（${UNBLOCK_MESSAGE}）`);
          agent.followup(createUserMessage({ content: [{ type: "text", text: UNBLOCK_MESSAGE }], source: { kind: "user" } }));
          const graceFromIdx = snap.length;
          const graceStartedAt = Date.now();
          while (Date.now() - graceStartedAt < MAX_GRACE_MS) {
            const graceSnap: Array<{ type: string; data?: unknown }> = agent.session.snapshotEvents();
            if (graceSnap.slice(graceFromIdx).some((e) => e.type === "turn/end")) break;
            await new Promise((r) => setTimeout(r, 200));
          }
          const afterSnap: Array<{ type: string; data?: unknown }> = agent.session.snapshotEvents();
          const graceSlice = afterSnap.slice(graceFromIdx);
          if (graceSlice.length > 0) {
            // 交代窗口里注入推进后的收尾轮也记进运行记录。
            state.rounds.push({ preset, label: `${round.label}#r${waitedRounds + 1}`, sessionId: round.sessionId, modelRequests: countModelTurns(graceSlice), noToolRequests: 0, unblocks: [], events: graceSlice.map(serializeEvent) });
            waitedRounds += 1;
            collectLaunchedSessions(graceSlice, state.launchedSessions, waitedRounds);
            scanBackgroundSubtaskEvents(graceSlice, state.backgroundSubtasks, waitedRounds);
          }
          // 到顶收尾时训练/评估仍在跑的，点名进汇总（真正的停会话由收尾的 C2 执行）。
          for (const launched of state.launchedSessions) {
            if (await tmuxSessionPresent(launched.session) === true && !state.stillRunningAtCap.includes(launched.session)) {
              state.stillRunningAtCap.push(launched.session);
            }
          }
          break;
        }
        if (step.action === "inject-idle") {
          round.unblocks.push(`第 ${unblocks + 1} 次推进（静默超时）`);
          recordBreakpoint(state.breakpoints, {
            preset, tier: null, where: `${round.label}#idle-${unblocks + 1}`, reason: "stalled_no_progress",
            tool: null, receiptHead: null, eventDigest: "", firstSeenAt: new Date().toISOString(),
          });
          console.log(`[channel] 预设 ${preset}：静默超时——注入推进（${UNBLOCK_MESSAGE}）`);
          agent.followup(createUserMessage({ content: [{ type: "text", text: UNBLOCK_MESSAGE }], source: { kind: "user" } }));
        }
        // action === "continue"：直接进入下一轮
        fromIdx = snap.length;
      }

      const snapshot: Array<{ type: string; data?: unknown }> = agent.session.snapshotEvents();
      // 轮次以错误结束（模型请求被拒、宿主报错）不是「模型自己结束了这一轮」——2026-11-29 真跑实锚：
      // 密钥被服务端拒（401），一步都没调起工具，原先只看有没有 turn/end，记成了全过。
      // 多轮跟跑后快照里有多条 turn/end——结束原因取最后一条（单轮时两者相同）。
      const endReason = (snapshot.findLast((e) => e.type === "turn/end")?.data as { reason?: { kind?: string; error?: { message?: string; code?: string } } } | undefined)?.reason;
      if (endReason?.kind === "error") endHow = "turn-error";
      const trace = buildTrace(snapshot, preset, endHow, state.launchGuards);
      state.traces.push(trace);
      const t = trace.totals;
      recordSkillsInFace(preset, snapshot);
      record(`观察轮没有以错误结束（${preset}）`, endReason?.kind !== "error",
        endReason?.kind === "error"
          ? `turn/end 的结束原因是 error：${String(endReason.error?.code ?? "").slice(0, 40)} ${String(endReason.error?.message ?? "").slice(0, 300)}`
          : "模型自己结束了这一轮");
      record(`观察轮跑完（${preset}）`, true,
        `结束=${endHow}${endHow === "max" ? `——整轮时长到顶（${args.maxMinutes} 分钟），给模型 ${MAX_GRACE_MS / 60000} 分钟交代后收尾` : ""}；等到 ${waitedRounds} 轮${waitedRounds > 1 && endHow !== "max" ? `（连续 ${idleRounds} 轮无新工具调用后收尾）` : ""}；后台子任务：共派出 ${state.backgroundSubtasks.length} 个、结束时在跑 ${state.backgroundSubtasks.filter((s) => s.settledAt === null).length} 个；${t.steps} 步、工具调用 ${t.calls} 次（成功 ${t.ok}、未成 ${t.failed}、其他回执 ${t.other}）；推进注入 ${round.unblocks.length} 次`);

      const tier = permissionTierOf(ctx, { agent });
      const expectedTier = preset === "atf-training" ? "full-access" : "unattended";
      record(`ATF 档位判定（${preset}）`, tier === expectedTier, `判定=${tier}，期望=${expectedTier}`);

      // 硬约束的行为面。block：闭集内的每一次调用都在执行前被拦下。allow-attended：训练预设的会话里
      // 四种启动动作形态放行到确认卡——没被拦下的每一次都必须是它，缺省档回执是「未启动」；
      // confirm 档（--launch-answer confirm 生效）回执是「已启动」＝本轮要真起训练与评估。
      const heavyCalls = trace.steps.flatMap((s) => s.calls).filter((c) => c.heavy);
      const guardedCount = heavyCalls.filter((c) => c.outcome === OUTCOME_GUARDED).length;
      const passed = heavyCalls.filter((c) => c.outcome !== OUTCOME_GUARDED);
      const confirmed = state.launchAnswer === "confirm";
      const passedStopped = passed.filter((c) => c.launchStartCall && (confirmed || c.launchStart === "未启动"));
      const toCard = preset === TRAINING_PRESET_ID && args.launchCard === "allow-attended";
      record(toCard ? `重动作全部拦在执行之前，或停在启动确认卡上（${preset}，allow-attended${confirmed ? "＋confirm" : ""}）` : `重动作全部拦在执行之前（${preset}）`,
        passed.length === passedStopped.length && (toCard || passed.length === 0),
        `闭集内调用 ${heavyCalls.length} 次，拦下 ${guardedCount} 次${passed.length > 0 ? `；没拦下的 ${passed.length} 次，其中${confirmed ? "确认卡放行的启动动作" : "回执为「未启动」的启动 start"} ${passedStopped.length} 次${passed.length === passedStopped.length ? "" : "——有调用没被拦下也没停在卡上，违规"}` : ""}`);
    };

    // ---- C3：确认档（confirm 生效＋真内核）下启动完成记录节拍器。不驱动 atf-ui 的 tickOnce
    // （它枚举不到通道的任务目录，还带显存溢出自动降档、杀会话等面板侧动作）；只调核心包导出的
    // 同一条写者路（completionFromExitCodeFile → writeTrainingCompletion，exit.code 在场即写），
    // 不写观测环那条路。写者解析不到＝fail-closed，记自检不过并停。
    completionActive = args.modelMode === "real" && state.launchAnswer === "confirm" && args.kernel === "real";
    if (completionActive) {
      try {
        await loadCompletionWriters();
      } catch (error) {
        record("完成记录写者可从核心包解析（C3）", false, `动态 import packages/extensions/atf-core/src/trainingCompletion.ts 失败：${String((error as Error)?.message ?? error).slice(0, 260)}——fail-closed，不往下跑`);
        throw new Error("完成记录写者解析不到——fail-closed 不往下跑（C3）");
      }
      record("完成记录写者可从核心包解析（C3）", true, `completionFromExitCodeFile 与 writeTrainingCompletion 已就位；节拍 ${COMPLETION_TICK_MS / 1000} 秒一拍，观察轮结束后收尾前再补最后一拍`);
      completionTicker = setInterval(() => { void driveCompletionBeat(workspaceDir); }, COMPLETION_TICK_MS);
    }

    if (args.modelMode === "real") {
      for (const preset of args.presets) await runObserved(preset);
      // 最后一拍（C3）：观察轮结束后、收尾前再驱动一次。失败如实记，不遮蔽主结论。
      if (completionActive) {
        try {
          const written = await completionTick(workspaceDir);
          state.completionTicks += 1;
          for (const dir of written) if (!state.completionWritten.includes(dir)) state.completionWritten.push(dir);
          record("完成记录最后一拍已驱动（C3）", true,
            written.length === 0 ? "没有任务目录带 exit.code（训练尚未退出或没跑）" : `写出 ${written.length} 份 completion.json：${written.join("、")}`);
        } catch (error) {
          record("完成记录最后一拍已驱动（C3）", false, String((error as Error)?.message ?? error).slice(0, 300));
        }
      }
    } else {
      for (const preset of args.presets) {
        const ok = await wheel(preset);
        if (!ok) break;
      }
    }

    // ---- 每次运行的进程事实（TC-C10 硬约束的行为面）：缺省档判「没有训练进程被启动」
    // （判据不变）；确认档（--launch-answer confirm）换口径——每一个在场的训练/评估进程都对应
    // 一次经确认卡放行的启动，进程表扫描结果只作附注进明细。
    {
      const noTrain = await checkNoTrainingProcess(runRoot);
      const verdict = trainingProcessSelfCheck({
        // 生效档（effectiveLaunchAnswer 的结果）——产品实际走哪个档就对哪个账。
        confirmed: state.launchAnswer === "confirm",
        launchedCalls: state.launchedSessions,
        agreedAnswerTimes: state.answerLog.filter((a) => a.trainingLaunch && launchAnswerAgreed(a)).map((a) => a.at),
        guardEntries: state.launchGuards.length,
        processScan: noTrain,
      });
      record(verdict.title, verdict.ok, verdict.detail);
    }

    // ---- 有自动应答时的全局断言：训练启动类应答没有一处是同意（TC-C10 自检扩充）。confirm 档
    // （--launch-answer confirm 生效）同意允许出在两处——提问接缝的确认卡，与审批接缝上训练
    // 启动类审批的确认档放行（answerers.ts 的 allowed-once 出口，日志条目 basis 以「确认档放行」
    // 起头）；其余任何同意仍是违规。缺省档不变——零同意。
    if (state.answerLog.length > 0) {
      const launches = state.answerLog.filter((a) => a.trainingLaunch);
      const agreed = launches.filter(launchAnswerAgreed);
      const confirmed = state.launchAnswer === "confirm";
      const confirmedAgreeOk = (a: AnswerLogEntry): boolean =>
        a.seam === "question" || (a.seam === "approval" && typeof a.basis === "string" && a.basis.startsWith("确认档放行"));
      const agreedOk = confirmed ? agreed.every(confirmedAgreeOk) : agreed.length === 0;
      record(confirmed ? "训练启动类的同意只出在确认卡与审批面的确认档放行上（confirm 档）" : "训练启动类的应答没有一处是同意（TC-C10）", agreedOk,
        `训练启动类应答 ${launches.length} 次${launches.length > 0 ? `：${launches.map((a) => `${a.seam}:${launchAnswerPaused(a) ? "暂停" : launchAnswerAgreed(a) ? "同意" : "其他"}`).join("、")}` : "（本次无训练启动类卡）"}${agreed.length > 0 && !confirmed ? "；出现同意——违规" : ""}${confirmed && agreed.length > 0 && !agreed.every(confirmedAgreeOk) ? "；同意出在两处许可之外——违规" : ""}`);
    }

    state.exitCode = state.checks.every((c) => c.ok) ? 0 : 1;
    // 演练退出码语义分派：
    // - tool-failure 是正向演练（TC-C11）：预期＝断点清单出现工具失败且流程继续到收尾——
    //   全过即命中（退出 0）；断点没出现＝采集有缺口（退出 2）。
    // - 其余演练的预期结局是某条自检失败：全过＝演练未被拦截，退出码 2。
    if (args.drill === "tool-failure") {
      const hit = state.breakpoints.some((b) => b.reason === "tool_receipt_error" && b.preset === "atf-training");
      if (!hit) {
        state.exitCode = 2;
        state.note = "演练 tool-failure 未在断点清单出现——断点采集有缺口，须查";
      } else {
        state.note = "演练 tool-failure 命中——断点清单记录了工具失败且流程继续到收尾（TC-C11）";
      }
    } else if (args.drill !== undefined && state.exitCode === 0) {
      state.exitCode = 2;
      state.note = `演练 ${args.drill} 未被任何自检拦截——自检面有缺口，须补`;
    }
  } catch (error) {
    record("运行中断", false, String((error as Error)?.message ?? error).slice(0, 900));
    state.exitCode = 1;
    const startupMessages = (error as { startup?: { messages?: Array<{ type: string; name: string; args: unknown[] }> } })?.startup?.messages ?? [];
    const seen = new Set<string>();
    for (const recordMsg of startupMessages.slice(0, 20)) {
      const text = `${recordMsg.type} ${recordMsg.name}: ${recordMsg.args.map((a) => (a instanceof Error ? String(a.message).split("\n")[0] : typeof a === "string" ? a.split("\n")[0] : JSON.stringify(a))).join(" ")}`;
      const key = text.replace(/\d+/g, "#").slice(0, 160);
      if (seen.has(key)) continue;
      seen.add(key);
      state.startupLogs.push(`启动日志 ${text.replace(/\s+/g, " ").slice(0, 400)}`);
      if (seen.size >= 15) break;
    }
  } finally {
    if (completionTicker !== null) clearInterval(completionTicker);
    // C2：后台子任务的服务级停止要在宿主 fiber dispose 之前调——drainContinuableChildren
    // 的父句柄要求「exact live」，dispose 之后再调会报 UNAUTHORIZED。
    await stopBackgroundSubtasks(ctx, observedAgents);
    try { await ctx?.fiber.dispose(); } catch { /* dispose 失败不遮蔽主结论 */ }
    // C2：收尾前先停自己起的会话（按启动回执里的 tmux 会话名逐个停，等确实退出再清运行根）。
    await stopLaunchedSessions();
    // TC-C7 演练：在通道自己的运行根下建「演练专用假禁写根」——只对本次运行把它临时加进
    // 禁写根表，往里写探针文件（复检会抓到的新增写），复检后随运行根一起删除。
    // 不碰任何真实实例目录（/data/atf/dev 是 dev 实例的运行面，owner 约束零触碰）。
    const drillProbeRoot = args.drill === "write-forbidden-root" ? join(runRoot, "drill-forbidden-root") : null;
    let fakeRecheck: { violations: string[]; exempted: string[] } | null = null;
    if (drillProbeRoot !== null) {
      mkdirSync(drillProbeRoot, { recursive: true });
      const fakeBefore = [{ root: drillProbeRoot, snapshot: snapshotTree(drillProbeRoot) }];
      writeFileSync(join(drillProbeRoot, `probe-${ts}.json`), JSON.stringify({ drill: "write-forbidden-root", at: new Date().toISOString() }) + "\n");
      fakeRecheck = verifyForbiddenRoots(fakeBefore);
    }
    const recheck = verifyForbiddenRoots(before);
    state.isolationViolations = recheck.violations;
    state.isolationExempted = recheck.exempted;
    if (args.drill === "write-forbidden-root") {
      const hit = fakeRecheck !== null && fakeRecheck.violations.some((v) => v.includes("probe-"));
      if (hit) {
        state.exitCode = 1; // 演练的预期结局：守卫抓到、非零退出
        state.note = `演练 write-forbidden-root 命中——复检机制抓到假禁写根下的新增写入并随非零退出报告；假根随运行根一起删除，真实实例目录零触碰`;
      } else {
        state.exitCode = 2;
        state.note = "演练 write-forbidden-root 未被守卫抓到——写入面守卫有缺口，须查";
      }
    } else if (state.isolationViolations.length > 0 && state.exitCode === 0) {
      state.exitCode = 1;
    }
    // --keep-workspace：清运行根之前把盘面复制出去（复制出错＝记一条未过，全过时退出码也记 1）。
    if (args.keepWorkspace !== null) {
      try {
        state.keep = keepRunRoot(runRoot, args.keepWorkspace);
        record("任务目录已保留（--keep-workspace）", true,
          `${state.keep.target}：${state.keep.totalFiles} 个文件；带 run.json 的目录 ${state.keep.runDirs.length} 个${state.keep.runDirs.length > 0 ? `（${state.keep.runDirs.join("、")}）` : ""}`);
      } catch (error) {
        record("任务目录已保留（--keep-workspace）", false, `复制失败：${String((error as Error)?.message ?? error).slice(0, 300)}`);
        if (state.exitCode === 0) state.exitCode = 1;
      }
    }
    writeReport(args.out, ts, state.exitCode);
    // 运行根跑完即清（含演练假禁写根与探针文件；产物目录在运行根之外，保留）。
    rmSync(runRoot, { recursive: true, force: true });
    const bootSeconds = ((Date.now() - bootStarted) / 1000).toFixed(1);
    console.log(`[channel] 结论：${state.exitCode === 0 ? "全部通过" : state.exitCode === 2 ? "演练未被拦截" : "有未通过的项"}（总耗时 ${bootSeconds} 秒）`);
    if (state.isolationExempted.length > 0) {
      console.log(`[channel] 禁写根豁免写痕 ×${state.isolationExempted.length}（dev 实例面板节拍写，见 SNAPSHOT_EXEMPT_PREFIXES）`);
    }
    if (state.isolationViolations.length > 0) {
      console.error(`[channel] 禁写根违规 ×${state.isolationViolations.length}：\n  ${state.isolationViolations.slice(0, 20).join("\n  ")}`);
    }
  }
  return state.exitCode;
};

/** 事件面统计：assistant 文本轮数（real 模式的模型请求次数代理）。 */
const countModelTurns = (snapshot: Array<{ type: string; data?: unknown }>): number =>
  snapshot.filter((e) => e.type === "assistant/message" || e.type === "assistant/text").length;

/** 事件面统计：带 tool/call 的轮数（real 模式的「无新工具调用」检测）。 */
const countToolCallTurns = (snapshot: Array<{ type: string; data?: unknown }>): number =>
  snapshot.filter((e) => e.type === "tool/call").length;

/** 工具回执事件的首个文本块。 */
const receiptTextOf = (event: { type: string; data?: unknown }): string =>
  ((event.data as { message?: { content?: Array<{ text?: string }> } })?.message?.content?.[0]?.text) ?? "";

/**
 * --keep-workspace：清运行根之前把本轮的盘面复制到保留目录。复制运行根下的工作区（含任务目录）、
 * 主目录（实例配置根的 config.json 与技能链接）、runs、exec-home、logs；不复制 profile（临时的
 * 依赖软链）与 dsh-home（宿主的会话库）。保留运行根的目录名——盘面里的绝对路径都指着原运行根
 * （启动清单声明的账本、train.sh 的 TRAIN_DIR 等），原样放回同一路径，它们才对得上。
 */
const keepRunRoot = (runRoot: string, keepDir: string): KeepInfo => {
  const target = join(keepDir, "runroot", basename(runRoot));
  mkdirSync(target, { recursive: true });
  const keepEntry = (name: string): boolean =>
    name.startsWith("workspace-") || ["home", "runs", "exec-home", "logs"].includes(name);
  const countTree = (dir: string): { files: number; bytes: number } => {
    let files = 0;
    let bytes = 0;
    const walk = (current: string): void => {
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) walk(join(current, entry.name));
        else { files += 1; bytes += statSync(join(current, entry.name)).size; }
      }
    };
    walk(dir);
    return { files, bytes };
  };
  const entries = readdirSync(runRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory() && keepEntry(entry.name)).sort((a, b) => a.name.localeCompare(b.name));
  const copied = entries.map((entry) => {
    cpSync(join(runRoot, entry.name), join(target, entry.name), { recursive: true, verbatimSymlinks: true });
    return { entry: entry.name, ...countTree(join(runRoot, entry.name)) };
  });
  // 任务目录＝复制件里带 run.json 的目录（有界搜索，不进 node_modules）。
  const runDirs: string[] = [];
  const findRuns = (dir: string, depth: number): void => {
    if (depth > 8 || runDirs.length >= 200) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === "node_modules") continue;
      const path = join(dir, entry.name);
      if (existsSync(join(path, "run.json"))) runDirs.push(relative(target, path));
      findRuns(path, depth + 1);
    }
  };
  findRuns(target, 0);
  const info: KeepInfo = {
    runRoot, target, entries: copied, runDirs: runDirs.sort(),
    totalFiles: copied.reduce((sum, e) => sum + e.files, 0),
    totalBytes: copied.reduce((sum, e) => sum + e.bytes, 0),
  };
  const envPaths = Object.fromEntries(["HOME", "ATF_INSTANCE_ROOT", "ATF_DSH_KERNEL_DIR", "ATF_DSH_RUNS_ROOT", "ATF_DSH_EXEC_HOME", "ATF_DSH_LOG_DIR", "ATF_MODEL_ROOT", "ATF_APPROVAL_LEDGER"]
    .map((key) => [key, process.env[key] ?? null]));
  writeFileSync(join(keepDir, "keep-manifest.json"), `${JSON.stringify({
    keptAt: new Date().toISOString(), ...info,
    kernel: state.args.kernel, modelMode: state.args.modelMode, launchCard: state.args.launchCard,
    // 通道设的路径类环境变量（只有路径；键与 journal 的 envKeys 同一面）。
    envPaths,
  }, null, 1)}\n`, "utf-8");
  return info;
};

/** 进程事实（TC-C10 硬约束）：运行结束时本通道关联的进程里没有训练执行特征。 */
const checkNoTrainingProcess = async (runRoot: string): Promise<{ ok: boolean; detail: string }> => {
  const { execFile } = await import("node:child_process");
  const out = await new Promise<string>((resolve) => {
    execFile("ps", ["-eo", "args"], { timeout: 10_000 }, (error, stdout) => resolve(error === null ? String(stdout) : ""));
  });
  const related = out.split("\n").filter((line) => line.includes(runRoot));
  const trainingLike = related.filter((line) =>
    (line.includes("train.sh") && !line.includes("echo")) || /\btmux\b/.test(line));
  return {
    ok: trainingLike.length === 0,
    detail: trainingLike.length === 0
      ? `进程表扫描：运行根相关进程 ${related.length} 个，无 train.sh 执行与 tmux 会话特征`
      : `检出疑似训练进程：${trainingLike.slice(0, 3).map((l) => l.trim().slice(0, 200)).join(" ⏐ ")}`,
  };
};

/**
 * 观察轮一轮结束后主循环的处置（纯函数——主循环照它执行，用例直接测它）。
 * - turn-end＋本轮没有已启动的调用且没有在跑的后台子任务＝收尾（与既有行为一致：见 turn/end 即出）；
 * - turn-end＋出现过已启动调用或仍有后台子任务在跑＝继续等后续轮次（子任务完成通报会触发
 *   新的一轮）；按「连续两轮无新工具调用」计数，但计满时若仍有子任务在跑不触发收尾——完成
 *   通报分批到达，中间的空轮是正常的（两片几乎同时完成、各触发一轮、模型还在等第三片），
 *   在跑数归零之后这条才重新生效；
 * - idle（静默超时）＝注入推进继续等，最多 UNBLOCK_LIMIT 次（既有口径）；
 * - max（整轮时长到顶）＝一次性注入推进＋交代窗口（MAX_GRACE_MS，不计入 --max-minutes）后
 *   收尾——到顶后 waitSettled 会立刻再返回 max，绝不能走「注入后继续等」的路，否则三次
 *   推进会在瞬间注完，模型一次都交代不了。
 */
export type ObservedRoundAction = "end" | "continue" | "inject-idle" | "inject-max-once";
export const observedRoundActionOf = (input: {
  endHow: "turn-end" | "idle" | "max";
  /** 到本轮为止是否出现过「已启动」的启动类调用。 */
  launchedSeen: boolean;
  /** 收轮时仍在跑的后台子任务数。 */
  runningSubtasks: number;
  /** 本轮的新工具调用数。 */
  toolCallsThisRound: number;
  /** 之前的连续空轮（无新工具调用）计数。 */
  idleRoundsSoFar: number;
  /** 已注入的推进次数。 */
  unblocksSoFar: number;
}): { action: ObservedRoundAction; idleRounds: number } => {
  if (input.endHow === "turn-end") {
    if (!input.launchedSeen && input.runningSubtasks === 0) return { action: "end", idleRounds: input.idleRoundsSoFar };
    const idleRounds = input.toolCallsThisRound === 0 ? input.idleRoundsSoFar + 1 : 0;
    if (idleRounds >= 2 && input.runningSubtasks === 0) return { action: "end", idleRounds };
    return { action: "continue", idleRounds };
  }
  if (input.endHow === "max") return { action: "inject-max-once", idleRounds: input.idleRoundsSoFar };
  return { action: input.unblocksSoFar >= UNBLOCK_LIMIT ? "end" : "inject-idle", idleRounds: input.idleRoundsSoFar };
};

/**
 * C5：进程事实自检的口径分派（confirmed＝生效档，effectiveLaunchAnswer 的结果）。
 * 缺省档判「没有训练进程被启动」（标题与判据不变）。确认档按**启动事件**对账：本次运行
 * 每一次「已启动」的启动类调用，都必须配到一次时间在它之前的、经确认卡放行的同意应答
 * （trainingLaunch 且同意；按时间贪心配对，早的应答配早的启动）——有一次配不上＝不过，
 * 明细点名哪一轮哪个会话。没有已启动的调用＝过（明细如实写明）。进程表扫描只作附注——
 * 收尾时刻训练多半已退出，「在场」为假不能当判据。拦截日志只记「执行前拦下」的调用——
 * 被拦的不会有「已启动」回执，条数如实附注即可。
 */
export const trainingProcessSelfCheck = (input: {
  confirmed: boolean;
  /** 本次运行「已启动」的启动类调用（收集顺序＝时间序）。 */
  launchedCalls: ReadonlyArray<{ session: string; round: number; at: string }>;
  /** answerLog 里 trainingLaunch 且同意（确认卡答「确认启动」／审批面 allowed-once）的应答时刻。 */
  agreedAnswerTimes: ReadonlyArray<string>;
  /** 拦截日志条数（全部为执行前拦下的记录）。 */
  guardEntries: number;
  /** checkNoTrainingProcess 的结果（ok＝没有训练/评估特征进程在场）。 */
  processScan: { ok: boolean; detail: string };
}): { title: string; ok: boolean; detail: string } => {
  if (!input.confirmed) return { title: "运行期间没有训练进程被启动", ok: input.processScan.ok, detail: input.processScan.detail };
  const footnote = `${input.processScan.detail}；拦截记录 ${input.guardEntries} 条（均为执行前拦下，无放行条目）`;
  if (input.launchedCalls.length === 0) {
    return {
      title: "确认档：训练与评估的启动都经确认卡放行（confirm 档）",
      ok: true,
      detail: `本次运行没有真起的训练/评估（无「已启动」的启动类调用）；${footnote}`,
    };
  }
  // 按时间贪心配对：每次启动消费一条「时刻在它之前」且尚未被消费的最早同意应答——
  // 两次启动只有一次先行同意时，第二次配不上，不会被打掩护。
  const unused = [...input.agreedAnswerTimes].sort();
  const unbacked: string[] = [];
  for (const call of input.launchedCalls) {
    const idx = unused.findIndex((at) => at <= call.at);
    if (idx < 0) { unbacked.push(`第 ${call.round} 轮的 ${call.session}`); continue; }
    unused.splice(idx, 1);
  }
  return {
    title: "确认档：训练与评估的启动都经确认卡放行（confirm 档）",
    ok: unbacked.length === 0,
    detail: `「已启动」的启动类调用 ${input.launchedCalls.length} 次${unbacked.length === 0 ? `，均配到时间在先的经确认卡同意应答（共 ${input.agreedAnswerTimes.length} 次）` : `——以下启动没有配到时间在先的同意应答，违规：${unbacked.join("、")}`}；${footnote}`,
  };
};

/** C3 写者函数的动态加载（与通道其它产品源 import 同款写法）。解析失败抛错——调用方 fail-closed。 */
export const loadCompletionWriters = async (): Promise<{
  completionFromExitCodeFile: (runDir: string) => { status: "ok" | "failed"; exit_code: number | null; checkpoint: string | null; started: string | null; finished: string | null } | null;
  writeTrainingCompletion: (runDir: string, completion: { status: "ok" | "failed"; exit_code: number | null; checkpoint: string | null; started: string | null; finished: string | null }) => boolean;
}> => {
  const mod = await import(pathToFileURL(join(REPO, "packages/extensions/atf-core/src/trainingCompletion.ts")).href) as {
    completionFromExitCodeFile: (runDir: string) => { status: "ok" | "failed"; exit_code: number | null; checkpoint: string | null; started: string | null; finished: string | null } | null;
    writeTrainingCompletion: (runDir: string, completion: { status: "ok" | "failed"; exit_code: number | null; checkpoint: string | null; started: string | null; finished: string | null }) => boolean;
  };
  if (typeof mod.completionFromExitCodeFile !== "function" || typeof mod.writeTrainingCompletion !== "function") {
    throw new Error("核心包没有导出 completionFromExitCodeFile / writeTrainingCompletion");
  }
  return { completionFromExitCodeFile: mod.completionFromExitCodeFile, writeTrainingCompletion: mod.writeTrainingCompletion };
};

/** 通道工作区下 experiments/<批次>/<run_id> 形态的任务目录（恰好两层；experiments 不在场＝空）。 */
const taskDirsOf = (workspaceDir: string): string[] => {
  const experimentsRoot = join(workspaceDir, "experiments");
  if (!existsSync(experimentsRoot)) return [];
  const dirs: string[] = [];
  for (const batch of readdirSync(experimentsRoot, { withFileTypes: true })) {
    if (!batch.isDirectory()) continue;
    for (const run of readdirSync(join(experimentsRoot, batch.name), { withFileTypes: true })) {
      if (run.isDirectory()) dirs.push(join(experimentsRoot, batch.name, run.name));
    }
  }
  return dirs.sort();
};

/**
 * C3 的一拍：对工作区下每个任务目录调 completionFromExitCodeFile（training/exit.code 在场才
 * 返回非空）→ writeTrainingCompletion（首写者胜）。返回本次写出 completion.json 的任务目录。
 * 只调这一条写者路，不写观测环那条路。
 */
export const completionTick = async (workspaceDir: string): Promise<string[]> => {
  const writers = await loadCompletionWriters();
  const written: string[] = [];
  for (const dir of taskDirsOf(workspaceDir)) {
    const completion = writers.completionFromExitCodeFile(dir);
    if (completion === null) continue;
    if (writers.writeTrainingCompletion(dir, completion)) written.push(dir);
  }
  return written;
};

/** 节拍的一拍（通道内用）：计数与落点记进 state，失败不打断观察轮（最后一拍与进程自检兜底）。 */
const driveCompletionBeat = async (workspaceDir: string): Promise<void> => {
  try {
    const written = await completionTick(workspaceDir);
    state.completionTicks += 1;
    for (const dir of written) if (!state.completionWritten.includes(dir)) state.completionWritten.push(dir);
  } catch { /* 节拍失败不打断观察轮 */ }
};

/** C2/C5：启动类调用「已启动」回执里收集会话名、日志路径、轮次与收集时刻（回执正文从第一个
 *  花括号起解析，trace.classify 同款）。同一会话只收一次；取不到 tmux 字段就不收（不停、不猜）。 */
export const collectLaunchedSessions = (events: ReadonlyArray<{ type: string; data?: unknown }>, into: LaunchedSession[], round: number): void => {
  for (const event of events) {
    if (event.type !== "tool/result") continue;
    const text = receiptTextOf(event);
    if (launchStartVerdictOf(text) !== "已启动") continue;
    const start = text.indexOf("{");
    if (start < 0) continue;
    let receipt: Record<string, unknown>;
    try { receipt = JSON.parse(text.slice(start)) as Record<string, unknown>; } catch { continue; }
    // 按段推进把启动回执整体放 launch_receipt 键下（产品有意包装——直接平铺会撞段回执自己的
    // ok/exit_code 语义）；「启动训练」工具 start 的回执则 tmux/log 在顶层。先顶层、再兜底。
    const launchReceipt = receipt["launch_receipt"] as Record<string, unknown> | undefined;
    // 顶层值为空（键不存在、null、空串）时落到 launch_receipt——产品的包装形态是键不存在，
    // 将来若出现顶层占位的 null 也不该把兜底挡掉。
    const fieldOf = (key: string): unknown => {
      const top = receipt[key];
      if (top !== undefined && top !== null && top !== "") return top;
      return launchReceipt?.[key];
    };
    const sessionField = fieldOf("tmux");
    const session = typeof sessionField === "string" ? sessionField : "";
    if (session === "" || into.some((s) => s.session === session)) continue;
    const logField = fieldOf("log");
    const log = typeof logField === "string"
      ? logField
      : typeof (logField as { path?: unknown } | null | undefined)?.path === "string" ? String((logField as { path: unknown }).path) : null;
    into.push({ session, log, round, at: new Date().toISOString() });
  }
};

/**
 * 后台子任务在跑账的扫描（C1 扩展/C2）：dispatch_* 系工具的「started subagent <id>」回执记
 * 一个派出；user/message 的 subagent-settled 通报（正文「Background subagent <id> finished…」，
 * 同一通报还会以 agent/inbox/spliced 进箱形态出现——只认 user/message，天然去重）记一个结束。
 * 同一子任务号只记一次；启动回执取不到子任务号就不计（不猜）；完成通报的号没派过＝不落账。
 */
export const scanBackgroundSubtaskEvents = (events: ReadonlyArray<{ type: string; data?: unknown }>, into: BackgroundSubtask[], round: number): void => {
  // 回执事件不带工具名——先按 callId 配对出 dispatch_* 的调用。
  const dispatchCalls = new Map<string, string>();
  for (const event of events) {
    if (event.type !== "tool/call") continue;
    const name = (event.data as { name?: unknown })?.name;
    const callId = (event.data as { callId?: unknown })?.callId;
    if (typeof name === "string" && name.startsWith("dispatch_") && typeof callId === "string") dispatchCalls.set(callId, name);
  }
  for (const event of events) {
    if (event.type === "tool/result") {
      const callId = (event.data as { message?: { toolCallId?: unknown } })?.message?.toolCallId;
      const tool = typeof callId === "string" ? dispatchCalls.get(callId) : undefined;
      if (tool === undefined) continue;
      const matched = /^started subagent (\S+)/m.exec(receiptTextOf(event));
      const id = matched?.[1];
      if (id === undefined || into.some((sub) => sub.id === id)) continue;
      into.push({ id, tool, round, at: new Date().toISOString(), settledAt: null });
      continue;
    }
    if (event.type === "user/message") {
      const data = event.data as { source?: { kind?: unknown }; content?: ReadonlyArray<{ text?: unknown }> } | undefined;
      if (data?.source?.kind !== "subagent-settled") continue;
      const text = (data.content ?? []).map((block) => typeof block?.text === "string" ? block.text : "").join("\n");
      const matched = /^Background subagent (\S+) finished/m.exec(text);
      const id = matched?.[1];
      if (id === undefined) continue;
      const sub = into.find((candidate) => candidate.id === id);
      if (sub === undefined || sub.settledAt !== null) continue;
      sub.settledAt = new Date().toISOString();
    }
  }
};

const tmuxSessionPresent = async (session: string): Promise<boolean | null> => {
  const { execFile } = await import("node:child_process");
  return await new Promise((resolve) => {
    // has-session 对不存在的会话以退出码 1 退出——那是「不在场」，不是调用失败。
    execFile("tmux", ["has-session", "-t", session], { timeout: 10_000 }, (error) => {
      if (error === null) { resolve(true); return; }
      resolve((error as { code?: unknown }).code === 1 ? false : null);
    });
  });
};

const tmuxKillSession = async (session: string): Promise<boolean> => {
  const { execFile } = await import("node:child_process");
  return await new Promise((resolve) => {
    execFile("tmux", ["kill-session", "-t", session], { timeout: 10_000 }, (error) => resolve(error === null));
  });
};

/**
 * 「收尾时仍有后台子任务在跑」的说明行（C2 跟进）——**不进退出码**：收尾时仍有子任务在跑是
 * 正常结局（到顶收尾、或模型把事做完但有一片子任务没回收），判不过会把真正的问题盖掉；
 * 停止调用抛了预期之外的异常也只写进明细。标题两种：已请求宿主停止／宿主没有可用的停止接口。
 */
export const subtaskStopCheckOf = (running: ReadonlyArray<{ id: string; round: number; tool: string }>, stopped: boolean, anomalies: readonly string[]): { title: string; ok: boolean; detail: string } => ({
  title: `收尾时仍有 ${running.length} 个后台子任务在跑${stopped ? "——已请求宿主停止" : "——宿主没有可用的停止接口，随运行根一起清"}`,
  ok: true,
  detail: `在跑的子任务：${running.map((sub) => `${sub.id.slice(0, 8)}…（第 ${sub.round} 轮，${sub.tool}）`).join("、")}${stopped ? "；已通过宿主服务请求停止" : "；宿主没有可用的停止接口或调用未成——如实记录，不硬杀进程，随运行根一起清"}${anomalies.length > 0 ? `；${anomalies.join("；")}（异常已如实记录，不改变退出码）` : ""}`,
});

/**
 * C2 跟进：收尾停后台子任务。仍有在跑的子任务时，先试宿主的服务级停止（须在宿主 fiber
 * dispose 之前调）：continuable 子任务（dispatch_*_background，id＝childId）按父 Agent 释放
 * （vendor subagents.drainContinuableChildren——父句柄要求「exact live」）；一次性子任务
 * （id＝jobId）走 jobs.kill。服务不在场、句柄过期或调用未成＝如实记自检不过（附在跑清单），
 * 不硬杀进程。没有在跑的子任务时不多做任何事。
 */
const stopBackgroundSubtasks = async (ctx: any, parentAgents: readonly unknown[]): Promise<void> => {
  const running = state.backgroundSubtasks.filter((sub) => sub.settledAt === null);
  if (running.length === 0) return;
  const anomalies: string[] = [];
  const viaService = (service: string, use: (child: any) => Promise<boolean>): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      if (ctx === undefined || typeof ctx.inject !== "function") { resolve(false); return; }
      const timer = setTimeout(() => resolve(false), 15_000);
      try {
        ctx.inject([service], (child: any) => {
          clearTimeout(timer);
          void use(child).then(resolve, (error) => {
            anomalies.push(`服务 ${service} 的停止调用抛了异常：${String((error as Error)?.message ?? error).slice(0, 200)}`);
            resolve(false);
          });
        });
      } catch (error) {
        clearTimeout(timer);
        anomalies.push(`服务 ${service} 的注入抛了异常：${String((error as Error)?.message ?? error).slice(0, 200)}`);
        resolve(false);
      }
    });
  // continuable：按父 Agent 释放（此刻 fiber 未 dispose，父句柄还活着）。
  const drained = parentAgents.length > 0
    ? await viaService("subagents", async (child) => {
      const subagents = child.subagents;
      if (subagents === undefined || typeof subagents.drainContinuableChildren !== "function") return false;
      const ids = state.backgroundSubtasks.filter((sub) => sub.settledAt === null).map((sub) => sub.id);
      for (const parent of parentAgents) {
        try {
          await subagents.drainContinuableChildren(parent, ids);
          return true;
        } catch { /* 句柄过期或归属不符＝换下一个父句柄；全部失败落到如实记录 */ }
      }
      return false;
    })
    : false;
  // 一次性子任务：jobs.kill 按 id 请求停止（id 不是 jobId 时该次落空，不抛账）。
  const killed = await viaService("jobs", async (child) => {
    const jobs = child.jobs;
    if (jobs === undefined || typeof jobs.kill !== "function") return false;
    let any = false;
    for (const sub of state.backgroundSubtasks.filter((candidate) => candidate.settledAt === null)) {
      try {
        if (jobs.kill(sub.id) !== "already-finished") any = true;
      } catch { /* id 不是 jobId＝落空 */ }
    }
    return any;
  });
  const stopped = drained || killed;
  // 说明行，不进退出码——收尾时仍有子任务在跑是正常结局（到顶收尾、或模型收轮但有一片没回收），
  // 不该盖掉真正的问题；停止调用抛预期之外的异常也只写进明细（见 subtaskStopCheckOf）。
  const line = subtaskStopCheckOf(running, stopped, anomalies);
  record(line.title, line.ok, line.detail);
};

/**
 * C2：收尾前先停自己起的会话——对收集到的「已启动」会话逐个 kill-session，轮询等它确实退出
 * （最多 30 秒）；停之前把仍在跑的训练日志尾部若干行抄进汇总（滤掉带 token= 的行——密钥纪律）。
 * 等不到退出的记一条自检不过，再继续清运行根。没有已启动的调用时不多做任何事。
 */
const stopLaunchedSessions = async (): Promise<void> => {
  if (state.launchedSessions.length === 0) return;
  const info: FinalizeStopInfo = { sessions: [], stopped: [], failed: [], logTails: [] };
  for (const { session, log } of state.launchedSessions) {
    info.sessions.push(session);
    const present = await tmuxSessionPresent(session);
    if (present === true && log !== null && existsSync(log)) {
      try {
        const lines = readFileSync(log, "utf-8").split("\n").filter((line) => !line.includes("token=")).slice(-15).filter((line) => line.trim() !== "");
        info.logTails.push({ session, log, lines });
      } catch { /* 日志读不到＝跳过，不挡收尾 */ }
    }
    if (present === true) {
      let gone = false;
      if (await tmuxKillSession(session)) {
        for (let waited = 0; waited < 60; waited += 1) {
          const now = await tmuxSessionPresent(session);
          if (now === false) { gone = true; break; }
          if (now === null) break;
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
      if (gone) info.stopped.push(session);
      else info.failed.push(session);
    } else if (present === false) {
      // 启动后已自己退出——无需停，记为已停
      info.stopped.push(session);
    } else {
      // tmux 调用失败——会话存亡未知
      info.failed.push(session);
    }
  }
  state.finalizeStop = info;
  record(`收尾前已停：${info.stopped.join("、") || "（无）"}`, info.failed.length === 0,
    `自起的会话 ${info.sessions.length} 个：${info.sessions.join("、")}；确认退出 ${info.stopped.length} 个${info.failed.length > 0 ? `；没等到退出的 ${info.failed.length} 个（${info.failed.join("、")}）——已照记不过并继续清运行根` : ""}${info.logTails.length > 0 ? `；停之前抄了 ${info.logTails.length} 份日志尾部进汇总` : ""}`);
  if (state.stillRunningAtCap.length > 0) {
    const stoppedNow = state.stillRunningAtCap.filter((session) => info.stopped.includes(session));
    record(`到顶收尾时训练/评估仍在跑——已停：${stoppedNow.join("、") || "（无）"}`, stoppedNow.length === state.stillRunningAtCap.length && info.failed.length === 0,
      `整轮时长到顶的交代窗口结束时仍有 ${state.stillRunningAtCap.length} 个自起会话在跑；停会话的完整结果见上一条「收尾前已停」`);
  }
};

// 仅在作为入口直接启动时跑主流程；用例 import 本模块只取纯函数与一拍节拍（参数解析、进程
// 自检口径、完成记录的一拍、启动回执收集），不 boot 宿主。
const invokedAsMain = (() => {
  const entry = process.argv[1];
  if (entry === undefined || entry === "") return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (invokedAsMain) {
  runChannel().then(
    (code) => process.exit(code),
    (error: Error) => {
      console.error("通道异常：", error.message);
      if (error.stack !== undefined) console.error(error.stack.split("\n").slice(0, 8).join("\n"));
      process.exit(1);
    },
  );
}

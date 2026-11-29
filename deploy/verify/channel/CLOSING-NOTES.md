# 测试通道·收口记录（TC-C3 网页包宿主平面逐条判定 + TC-C4 与 dev 的差异清单）

日期：2026-11-26（第二批复核更新）。工作区：`.worktrees/test-channel`（分支 `work/20261126-test-channel`）。
依据：任务书 `docs/task-briefs/20261126-test-channel.md` TC-C3、TC-C4；验证文档 `docs/audit/ATF_测试通道可行性验证_20261126.md`。

源文件：`vendor/dsh/deepseek-harness/packages/bundle/web-app/cordis.patch.yml`（只读，经软链）。
通道的手写子集：`channel.ts` 的 `WEB_APP_HOST_PLANE_ROWS`（自检带防漂移比对——手抄行与源文件的禁用集合双向差，vendor bump 后过期即 FAIL 并指出差异）。

## 与 dev 的差异（2026-11-26 晚至 2026-11-28 追加；接在下文 TC-C4 差异清单之后）

| 差异 | 说明 |
|---|---|
| 确认卡与提问卡由自动应答器回答 | 策略可配；训练启动类恒暂停。回答的不是用户本人 |
| 审批留痕、实例设置等落在运行根的主目录 | dev 的落在 dev 的实例目录。通道把进程主目录指到运行根，并在启动时自检留痕的落点 |
| 技能目录只含内核的 13 个技能包 | dev 上模型还看得到 75 个通用编码技能；dev 上那 13 个内核技能的链接是悬空的（2026-11-15 起分发副本目录不在工作树里） |
| 真内核模式下实例根是运行根下的空目录 | 内核子步读不到 dev 的实例配置（底座模型清单等） |
| 内核脚本运行不写编译缓存 | 通道设了 `PYTHONDONTWRITEBYTECODE=1`；dev 上会写 |
| 旧流程工具可被隐藏或挡回 | 只在试跑里生效，产品未改 |
| 工作区 | 通道现行源码在 `.worktrees/p0-minimal`（随高危修复），试跑跑在修过的代码上；`.worktrees/test-channel` 是同版副本 |

## 一、判定准则

网页包配置的注释自带判据：「a host row that injects a service is the criterion for host-plane ownership」——注入服务、在会话存在前解析的行属宿主平面；网页服务器、传输层（Typert gateway、webserver、client-*）与浏览器 roster（ui-*、dsh.client 行）依赖网页服务器与浏览器界面，不属通道要装的宿主平面。
另有一条结构性事实：配置里「the agent plane moves behind agent presets」的禁用段，作用是把 base 宿主平面行关掉、让预设声明在预设 realm 挂回同名行——它与「会话走预设」这一形态配套（dev 与通道都是这个形态），因此整段属于通道应叠的宿主平面覆盖。

## 二、逐条判定（按源文件出现顺序）

### 覆盖行（顶层 `- id:`）

| 行 | 判定 | 依据 |
|---|---|---|
| `system-prompt` | 叠 | base 有同名宿主行；覆盖的是宿主级系统提示词服务，不依赖网页。通道层序与 dev 同构（base → web-app → 出厂配置层），本行随后被出厂配置层的 ATF persona 定稿覆盖，最终生效值与 dev 一致 |
| `session-query-sqlite` | 叠 | base 有同名宿主行；全文检索索引 `:memory:` + `openAt: never`，不依赖网页，与 dev 同值，且避免通道落盘索引 |
| `tools` | 叠 | base 有同名宿主行（工具注册表本体）。`mode` 表达式原样透传（`DSH_TOOLS_MODE` 通道不设 → undefined → schema 缺省 native），与 dev 未设该 env 时同值 |
| 禁用段 24 行（`tool-plugin-manager`、`tool-bash`、`tool-pwsh`、`tool-jobs`、`tool-fs`、`tool-fs-search`、`skill-filesystem`、`tool-skill`、`command-goal`、`tool-goal`、`plan-mode`、`compaction-basic`、`command-compact`、`tool-result-pruner`、`tool-subagent-control`、`tool-subagent-list-agents`、`tool-subagent`、`tool-subagent-fork`、`workflow-ptc`、`tool-workflow`、`tool-ralph`、`agent-instructions`、`tool-todo`、`tool-web`） | 叠 | 全部是 base 宿主平面行的禁用覆盖，不依赖网页，必须整段叠。**事实（2026-11-26 bash-visibility 对照实验，探针 `bash-visibility-probe.mts`）：模型能不能看到 bash 只由这层禁用决定**——不叠时训练预设会话看到 56 个工具（含 bash）、全自动预设会话 52 个（含 bash）、裸会话也看得到；叠了分别 43/38/28（裸会话只剩 28 个 ATF 工具）。ATF 预设声明里自己写的「tool-bash disabled」不足以让 bash 对模型不可见，不叠即与 dev 行为不一致。其中 `tool-bash`/`tool-pwsh`/`tool-plugin-manager` 是任务书点名的三条（全局 bash 禁用即来自这段） |

### insert 段（约 60 行）——整段不叠

依据：源文件注释明示该段是「web-only host rows, the transport layer, and the browser roster」——网页服务器（`webserver`、`web-runtime`、`web-startup`）、传输层（`connection`、`modules`、`client-hmr`、`api-remotes`、`cordis-host-runner`/`cordis-client-runner`）、浏览器 roster（`ui-*`、`dsh.client` 行）与网页宿主行（遥测 `desktop-product-telemetry`/`product-analytics`、控制器 `session-controller`/`job-controller`/`workspace-controller`/`account-controller`/`settings-controller`/`terminal-controller`/`workspace-files`、界面支撑 `message-feedback`/`session-log-download`/`open-in-app`/`ui-open-in-app`/`directory-picker`/`plugin-inventory`/`session-reference`/`file-reference-local`/`file-upload`/`office-to-pdf`/`workspace-changes`/`subagent-model-selection-settings`/`ui-settings-*` 等）。通道不开网页、不装浏览器面，这些行依赖网页服务器或浏览器界面。

其中三个特殊行的去向（不是丢弃，是换承接面）：

| 行 | 去向 | 依据 |
|---|---|---|
| `agent-preset-registry` | 通道单独一层承接（同包 `@deepseek-ai/dsh-agent-preset-registry`；`default: atf-training`） | dev 里该服务由网页包承载；不起网页就要单独加（验证文档 §三第 6 条）。default 值差异见差异清单第 3 条 |
| `workspace`（`@deepseek-ai/dsh-workspace`） | 通道按源文件补 insert（同包同名，无 config）；其 `static inject = ['storageDomain','sessionPersistence']` 的依赖由 base 的 storage 链提供 | 宿主平面服务：ATF atf-tools 经 `ctx.inject(['workspaceRegistry'])` 消费，会话归属判定靠它。**不能指望出厂配置层承接**——模板里的 `- id: workspace` 是覆盖行，覆盖目标缺席时 loader 告「entry not found」并把行丢弃（2026-11-26 通道首跑实测：storage/storageDomain/sessionPersistence 三服务全在而 workspaceRegistry 挂空）；dev 里它挂得起来是因为网页包先 insert 了这一行 |
| `session-stats`/`session-turn-outline` | 不叠 | 投影注册表本体是 base 行（投影键 sessionStats/turnOutline 的注册在 base）；网页这两行只是投影的界面消费者 |

## 三、与 dev 的差异清单（TC-C4）

dev 的装配＝官方基础包 + 网页包 bundle + profile 生成物（`deploy/profiles/web/generate.py`：出厂配置层模板 + 实例 overlay 合成）。通道的装配＝官方基础包 + 网页包宿主平面覆盖行（手写子集）+ 出厂配置层原样 + ATF 两份预设声明。

1. **实例 overlay：未核对。** dev 的实例 overlay 在 `deploy/instances/`（禁读目录），通道未读、未叠。dev 实例与纯出厂配置层之间的差异（env 值、凭据引用、业务 provider 选择、白名单附加集 `ATF_V1_FILE_TOOL_ROOTS` 等）全部记「未核对」。
2. **网页包 insert 段不叠**：dev 有网页界面与传输层；通道无。影响面＝ui-*、controllers、遥测等网页面服务，不触及宿主平面与工具面。
3. **agent-preset-registry 的 default**：dev 由网页包承载且 `default: standard`；通道独立层且 `default: atf-training`。只影响「创建会话不选预设」的情形——通道每个会话都显式 `select`。
4. **预设 roster**：通道只有 ATF 两份预设声明（`atf-training`、`atf-unattended`）；dev 另有网页包 `presets/` 下的官方预设（standard 等），通道不叠那批声明。
5. **workspace 行的装配路径不同**：dev＝网页包 insert + 出厂层覆盖；通道＝网页包宿主平面子集里的 insert + 出厂层覆盖。同一服务同一包，最终行一致（出厂层无 config 覆盖）。
6. **`tools` 行的 `DSH_TOOLS_MODE`**：通道不设（native）；dev 实例是否设置随实例 env，未核对。
7. **模型**：dev 真模型（出厂层 `glm-atf` 路由，GLM-5.3-Flash）；通道 smoke 模式脚本化冒烟（ScriptAdapter 固定脚本），`llm-pi-ai` 覆盖行随出厂层叠上但无密钥、不联网（`apiKeyEnv` 只是声明）；real 模式与 dev 同路由同模型，密钥经 `run.sh` 进程环境注入（与 dev 实例启动同一机制）。
8. **会话创建**：dev 由网页界面创建（创建时带预设）；通道 `agentLoop.create` 后 `ctx.agentPresets.select()`——网页界面的同款做法，会话里留下同一条预设记录（验证文档 §三第 2 条）。
9. **工作区**：dev 用户经 WebUI 添加工作区；通道在临时目录建目录并经 vendor `workspaceRegistry.create` 注册。同一服务、同一 API。
10. **`session-title-llm` 禁用**：通道多叠一条禁用（TC-C9——真模型下它耗 token、脚本化模型下它会打断脚本）；dev 不禁，属 dev 正常行为。
11. **出厂配置层在通道里的无目标覆盖**：`preset-standard`（目标在通道不叠的网页包 presets/）与 `ui-settings-general`（目标在通道不装的浏览器 roster）找不到覆盖目标 → loader 各出一条告警（通道首跑实测就是这两条 + workspace 未补 insert 时的第三条）。非失败（验证文档 §一第 5 条实证：叠出厂层只多告警，均为网页界面条目的覆盖找不到目标）。
12. **通道独有层**：`session-title-llm` 禁用（见第 10 条）+ workspace insert（见第 5 条）。

## 四、与 dev 一致性的验证锚

- 模型工具面无 `bash`/`pwsh`：装配断言（宿主树 `entry.disabled`，最早最直接——`no-web-host-plane` 演练实测拦得住）＋会话面佐证（预设轮与裸会话轮的模型请求工具清单，对照实验的两侧数值可复现）
- 档位判定：训练=`full-access`、全自动=`unattended`（ATF 自己的 `permissionTierOf`，与 dev 同一判定源）
- 工作区归属：`atf_workspace_status` 回执带 `workspace_id`（ATF 自己的 `resolveSessionWorkspace` 两通道判定）

## 五、更正记录（2026-11-26 第二批复核）

- 本文件首版（以及 channel.ts 注释与第一批报告）把「不叠禁用段时工具面与 dev 不一致」归因于「base 宿主行与预设行同 id 双挂」，并把 `no-web-host-plane` 首跑未拦截归因于「ATF 预设声明在预设 realm 自己禁了 tool-bash，会话面抓不住」。**归因错误**。bash-visibility 对照实验（探针工作区 `tests/probes/standalone/bash-visibility-probe.mts`）证明：bash 可见性只由网页包宿主平面 24 行禁用决定，ATF 预设声明自身的 tool-bash disabled 不足以让 bash 对模型不可见。通道首跑时演练未拦截是当时 drill 分支（`WEB_APP_HOST_PLANE_ROWS` 无条件叠入）与断言实现的问题，第二批已修，实测拦截。

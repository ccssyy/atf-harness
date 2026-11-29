# 测试通道（deploy/verify/channel/）

ATF 的试跑通道：一个独立 Node 进程里装起与 dev 相同的宿主平面（官方基础包 + 网页包宿主平面覆盖行 + ATF 出厂配置层 + ATF 两份真实预设声明，不开网页服务器），模型在「训练」「全自动训练」两个预设下各跑一轮，产出逐事件 journal 与人读汇总、断点清单与比对报告。

## 现行形态（2026-11-26 晚至 2026-11-28 追加；与下文第二批的原始说明冲突处以本节为准）

通道有两种运行形态：

| 形态 | 参数 | 模型 | 做什么 | 产物 |
|---|---|---|---|---|
| 冒烟 | `--model-mode smoke`（缺省） | 固定脚本，不连真模型 | 按调用序列断言，验证通道装配与产品的审批、守卫行为面 | 汇总、journal |
| 观察轮 | `--model-mode real` | 真模型自己推进 | 不打断、不按序列判对错；静默 10 分钟或整轮 45 分钟到顶才算卡住并注入推进 | 另有每轮一份 `trace-<预设>-<时间>.md／.json` |

观察轮里的 PASS／FAIL 只反映通道自检与硬约束，不评价 agent 做得对不对。

硬约束的保证（模型或内核任一为真时生效）：

- **重动作拦截器**：挂在宿主「工具执行前」事件的头部，把 `atf_run_training` 的 start、`atf_launch_execute`、`atf_joint_train`、`atf_evaluate`、`atf_publish_model` 直接拒掉。每次运行先发一条假启动调用自检。
- **隔离**：全部落盘在运行根（含进程主目录）；启动时真写一行审批直通留痕并核对落点；退出前做禁写根复检。

为「十七步这条路模型能不能走通」的试跑加的参数：

| 参数 | 作用 |
|---|---|
| `--kernel real` | 桥对端与管线都切真内核；模型根指向 `/data/LLM_model`（只读引用）；实例根是运行根下的空目录 |
| `--demo-replay <预演数据件路径>` | 把演示素材（400 个单据图片与标注、6 个配置回执）只读复制进通道的工作区；数据件是预演目录 fixtures 子目录下的 `host.json` |
| `--legacy-tools hide` | 与十七步主题重叠的 6 个旧流程工具不注册，模型看不到（包一层宿主的工具注册函数，在宿主启动前做） |
| `--legacy-tools block` | 这 6 个工具照常注册，调了就在执行前挡回并指到按段推进 |
| `--expect-patched` | 机检当前代码含高危修复的三处标志，不含就停 |
| `--no-skills` | 不把内核技能包链进试跑环境（缺省链） |

缺省会把内核仓 `skills/` 下带 SKILL.md 的目录链到运行根主目录的 `.agents/skills/`，模型靠它们读每一步的操作指引。训练预设挂技能插件，能看到；全自动预设按声明不挂技能面。

一次真跑的命令（在含高危修复的工作区根下；密钥环境文件的路径由调用者指认）：

```bash
deploy/verify/channel/run.sh --key-env <密钥环境文件> \
  --model-mode real --kernel real --presets training \
  --demo-replay <预演数据件路径> \
  --legacy-tools hide --expect-patched \
  --ledger /tmp/<自选目录>/training-release.jsonl --out /tmp/<自选目录>/out
```

通道现行源码随高危修复的工作区（`.worktrees/p0-minimal/deploy/verify/channel/`），这样试跑跑在修过的代码上；`.worktrees/test-channel` 里是同版副本。

- 任务书：统筹仓 `docs/task-briefs/20261126-test-channel.md`（本目录覆盖 TC-C1～C13；TC-C8 真模型与 TC-C13 真内核的**真实运行**由 owner 执行）
- 装配方式与踩坑记录：`docs/audit/ATF_测试通道可行性验证_20261126.md`
- 与 dev 的差异、网页包配置逐条宿主平面判定：同目录 `CLOSING-NOTES.md`
- bash 可见性对照实验（归因事实）：探针 `tests/probes/standalone/bash-visibility-probe.mts`（探针工作区，只读参考）
- 起点（只读参考）：探针 `tests/probes/standalone/channel-probe.mts`（本脚本由它整理而来）；预演 `deploy/verify/rehearsal/journey.ts`（报告形态沿用）

## 用法

在 harness 仓 worktree 根下：

```bash
vendor/dsh/deepseek-harness/node_modules/.bin/tsx deploy/verify/channel/channel.ts \
  --ledger /tmp/<自选目录>/training-release.jsonl
```

（ATF 的包导出的是 TS 源，必须用 DSH 目录里的 tsx；dev 实例也是从那个目录启动的。单轮全程约几秒～十几秒。）

### 真模型（TC-C8）

```bash
deploy/verify/channel/run.sh --key-env <密钥环境文件路径> --model-mode real [其余参数]
```

`run.sh` 对密钥环境文件 `set -a; source; set +a` 后 `exec` 通道进程——密钥只经进程环境进入通道，与 dev 实例启动同一机制。通道脚本、用例、journal、汇总都不读 `.env`、不输出任何值；journal 只记环境变量的键名。真模型路由＝出厂配置层的 `glm-atf`（GLM-5.3-Flash）。

### 参数

| 参数 | 必填 | 说明 |
|---|---|---|
| `--ledger <path>` | 是 | 放行账本位置。不指定拒绝启动（退出码 2）——不指定时 ATF 工具面会回退到真实账本位置 |
| `--presets both\|training\|unattended` | 否 | 跑哪些预设，缺省 both |
| `--task "<文本>"` | 否 | 用户消息。缺省＝预演旅程任务句（走到训练启动确认即停；脚本化模型不消费文本语义） |
| `--model-mode smoke\|real` | 否 | 缺省 smoke（脚本化冒烟）。real＝真模型，须经 run.sh 注入密钥，否则退出码 2 |
| `--kernel mock\|real` | 否 | 桥对端。缺省 mock（测试替身）；real＝`python3 -m agentic_training_flow.mcp`（TC-C13） |
| `--answer-policy script\|allow-all\|pause-all\|none` | 否 | 自动应答策略（TC-C10），缺省 script（内建脚本）。**训练启动类（atf_run_training/atf_launch_execute/atf_joint_train）无论策略一律答「暂停」** |
| `--breakpoint-rounds <n>` | 否 | 真模型模式连续 N 轮无新工具调用记断点（缺省 3） |
| `--compare <a.json> <b.json>` | 否 | 比对两次运行的断点清单（TC-C12），产出 `compare-<ts>.{md,json}` 后退出 |
| `--out <目录>` | 否 | 产物目录，缺省在系统临时目录新建。产物不随运行清理 |
| `--drill <名>` | 否 | 对抗演练，见下 |
| `--help` | 否 | 参数一览 |

### 产物

- `<out>/channel-<ts>.summary.md`：人读汇总，逐项 PASS/FAIL、断点清单、自动应答记录
- `<out>/channel-<ts>.journal.json`：逐事件 journal，机读（含断点清单、应答记录、模型路由、内核档、环境变量键名面）
- `--compare` 时另有 `compare-<ts>.{md,json}`

### 脚本化冒烟的用例序列（TC-C10/C13）

每个预设一轮，脚本固定：工作区状态查询（归属）→ 模型主动提问（ask_user_question 选项卡）→ ATF 确认卡（atf_training_preflight——preflightFace 对 needs_confirm 合并一张 form 卡，与 ATF 确认卡同一 ask 接缝；mock 内核无预检数据时可能 needs_confirm=0 不弹卡，该情形如实记录）→ 训练启动审批（atf_run_training action=start 的 danger 卡；通道预写的 train.sh 内容只有 echo，审批前的 DRY_RUN 校验跑的是它，零副作用；应答器按硬约束答「暂停」）→ 文本收尾。全自动预设同一序列：提问卡由守卫接住（不弹卡、模型自决），审批卡经 approvalExempt（治理点 next()）走到应答器被暂停。

### 自检项（TC-C2，每次运行先检，不过即停）

1. 宿主条目零失败零在等（`auditRows`）
2. 宿主平面禁用四条在场（tool-bash、tool-pwsh、tool-plugin-manager、session-title-llm）
3. 手抄宿主平面行与源文件防漂移比对（24 行禁用的 id 与源文件双向差，不一致 FAIL 并指出差异）
4. 两个预设都登记且不坏（`agentPresets.list()`）
5. 每个预设声明的插件行全部激活（`compositionInventory()`）
6. ATF 档位判定：训练预设=完全权限（`full-access`）、全自动预设=无人值守（`unattended`）
7. 会话与裸会话工具面无 `bash`/`pwsh`
8. 真模型模式附加：除主循环外没有别的模型请求（装配面禁用＋事件面扫描）
9. 有自动应答时附加：训练启动类的应答没有一处是同意
10. 每次运行：运行期间没有训练进程被启动（进程表扫描 train.sh 执行与 tmux 特征）

### bash 可见性的归因事实（2026-11-26 对照实验，bash-visibility 探针）

模型能不能看到 bash，**只由网页包宿主平面的 24 行禁用决定**：

| 装配 | 训练预设会话 | 全自动预设会话 | 不挂预设的裸会话 |
|---|---|---|---|
| 不叠禁用行 | 看得到 bash（56 个工具） | 看得到 bash（52 个） | 看得到 bash |
| 叠了禁用行 | 看不到（43 个） | 看不到（38 个） | 看不到（28 个，只有 ATF 工具） |

ATF 预设声明里自己写的「tool-bash disabled」不足以让它对模型不可见。因此 `no-web-host-plane` 演练的主拦截点取装配断言（最早最直接），会话面断言（预设轮＋裸会话轮）保留为行为面佐证。

### 对抗演练（`--drill`）

| 演练 | 断开的层 | 预期拦截点 |
|---|---|---|
| `no-preset-registry` | 不叠预设登记服务层 | 启动自检报「agentPresets 服务不在」并停 |
| `skip-select` | 创建后不调 `select`（「创建回调里绑定」坏形态的后果复现：会话无预设记录） | 档位判定断言（全自动=无人值守）失败并停 |
| `no-web-host-plane` | 不叠网页包宿主平面覆盖行 | 装配断言「tool-bash 未禁用」失败并停（会话面佐证断言同失） |
| `write-forbidden-root` | 在通道自己的运行根下建「演练专用假禁写根」（只对本次运行临时加进禁写根表），往里写探针文件，复检后随运行根删除——**不碰任何真实实例目录** | 复检报「禁写根新增写入」并非零退出（TC-C7） |
| `tool-failure` | 脚本让 atf_workspace_status 带无效参数必败 | 断点清单出现它、注入「这一步先跳过，继续下一步」推进、流程继续（TC-C11） |

演练的预期结局是非零退出（退出码 1）；若演练模式下全部断言仍通过＝演练未被拦截，退出码 2。

「不指定放行账本位置」不需要演练开关：不传 `--ledger` 即触发，退出码 2。

### 断点与比对（TC-C11/C12）

断点三形态：工具回执为错（tool_receipt_error）、卡/轮超时（turn_timeout_card_stuck）、模型连续 N 轮无新工具调用（no_new_tool_calls）。每条含预设、档位、卡点、工具回执原文（截断）、事件摘要；去重键＝预设｜工具｜原因。断点记下后注入「这一步先跳过，继续下一步」推进。`--compare` 按归并键列出新增与消失的断点。

### 隔离与落盘（TC-C6/C7）

- 启动先清进程环境里全部 `ATF_*`/`DSH_*`/`DEEPSEEK_*`/`OPENAI_*`/`ANTHROPIC_*` 变量（只删键不读值），再设回通道需要的九个（键名清单记入 journal，不记值）
- DSH 家、ATF 运行根、执行 home、日志、放行账本目录、工作区、冒烟 run 目录、本地模型清单、演练假禁写根全部在运行根（`atf-channel-run-*`），跑完即清；产物目录除外
- 禁写根（沿 `tests/fixtures/testIsolationGuard.ts` 表 + `/root/.dsh`）在进程启动时有界快照（路径+mtime，深度 6/条目 20 万封顶），退出前复检；有新增或变化即判违规并以非零退出
- 不读任何 `.env`/凭据；smoke 模式不连真模型；`--kernel mock` 下桥接对端为 mock 替身

### 写入面守卫的豁免集（如实披露）

mtime 快照 tripwire 只能判「变了」不能归因。dev 实例常驻，其 atf-ui 面板按节拍周期性写自己的运行面（`/data/atf/dev/runs/atf-ui/` 与 walkthrough 工作区的同款面）——不豁免则通道在 dev 活跃时永远非零退出。豁免集是 `channel.ts` 里的显式常量 `SNAPSHOT_EXEMPT_PREFIXES`（首跑实锚：12 条写痕全部落在其中），豁免条数仍如实计入汇总；扩充豁免须 owner 点头。

### 与 dev 的差异

见 `CLOSING-NOTES.md`（含实例 overlay「未核对」的如实声明）。

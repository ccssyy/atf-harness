# 测试通道（deploy/verify/channel/）

ATF 的试跑通道：一个独立 Node 进程里装起与 dev 相同的宿主平面（官方基础包 + 网页包宿主平面覆盖行 + ATF 出厂配置层 + ATF 两份真实预设声明，不开网页服务器），模型在「训练」「全自动训练」两个预设下各跑一轮，产出逐事件 journal 与人读汇总、断点清单与比对报告。

## 现行形态（2026-11-26 晚至 2026-11-28 追加；与下文第二批的原始说明冲突处以本节为准）

通道有两种运行形态：

| 形态 | 参数 | 模型 | 做什么 | 产物 |
|---|---|---|---|---|
| 冒烟 | `--model-mode smoke`（缺省） | 固定脚本，不连真模型 | 按调用序列断言，验证通道装配与产品的审批、守卫行为面 | 汇总、journal |
| 观察轮 | `--model-mode real` | 真模型自己推进 | 不打断、不按序列判对错；静默 10 分钟（最多注入三次推进）或整轮上限（`--max-minutes`，缺省 45 分钟）到顶才算卡住——到顶只注入一次推进并给 2 分钟交代窗口后收尾；本轮出现过「已启动」的启动类调用时继续等后续轮次（多轮跟跑，见下） | 另有每轮一份 `trace-<预设>-<时间>.md／.json` |

观察轮里的 PASS／FAIL 只反映通道自检与硬约束，不评价 agent 做得对不对。

硬约束的保证（模型或内核任一为真时生效）：

- **重动作拦截器**：挂在宿主「工具执行前」事件的头部。四种启动动作形态——「启动训练」（`atf_run_training`）start、评估（`atf_evaluate`）start、按段推进（`atf_pipeline_stage`）的训练启动段（`training_run`）与评估段（`checkpoint_eval`）——与模型发布的调用在执行之前直接拒掉。四种形态有一处例外，见 `--launch-card`；评估的 `action=status` 与按段推进的其余十五段是状态查询／非启动段，放行。每次运行先发假调用自检（未知会话拦、全自动预设拦、状态查询与其余段放行、发布按模式、训练预设放行到卡）。
- **应答器**：训练启动卡（问题 id 以 `launch-confirm-` 起头）与评估放行卡（`eval-release-` 起头）走提问通道，通道对它们无论策略都答「暂停，我要改参数」（`--launch-answer confirm` 生效时答「确认启动」，见下）；建议卡（`iteration-proposal-` 起头）不是启动类，走通用逻辑缺省选第一项（采纳）；审批面上剩的显卡窗口再确认缺省档任何策略都答 cancelled，`--launch-answer confirm` 生效时也放行一次（allowed-once）——与确认卡同走真起路径。卡的正文全文落 `<out>/launch-confirm-<ts>.md`。
- **隔离**：全部落盘在运行根（含进程主目录）；启动时真写一行审批直通留痕并核对落点；退出前做禁写根复检。

「启动训练」并成一个执行体之后，模型面上能启动训练的入口是按段推进（`atf_pipeline_stage`）的 `training_run` 段；`atf_run_training`、`atf_evaluate` 只剩状态查询与诊断动作。无人值守档（全自动预设＋完全权限）不出确认卡、由 agent 决定并记账——应答器无从参与，所以那一档的启动调用在**任何模式**下都被拦截器拦。

为「十七步这条路模型能不能走通」的试跑加的参数：

| 参数 | 作用 |
|---|---|
| `--kernel real` | 桥对端与管线都切真内核；模型根指向 `/data/LLM_model`（只读引用）；实例根是运行根下的空目录 |
| `--demo-replay <预演数据件路径>` | 把演示素材（400 个单据图片与标注、6 个配置回执）只读复制进通道的工作区；数据件是预演目录 fixtures 子目录下的 `host.json` |
| `--seed-run <任务目录>` | 模型启动前，把已有任务目录（含 `run.json`）拷进通道的工作区，保留 `experiments/<批次>/<run_id>` 相对结构；同时把源 workspace 顶层的段产物目录 `datasets/`（登记链 `registration.json` 与体检报告等）、`splits/`、`data/`、`publish/` 随拷过去（`experiments/` 下只拷该任务目录，`batch/`、`scratch/` 素材仍由 `--demo-replay` 或调用方提供）；源路径不在 `<workspace>/experiments/` 下时只拷任务目录并在日志／汇总如实记「无 workspace 层可随拷」。拷后把不完整评估轮（四件套/回灌件缺、轮名 `<N>-<日期>`）按内核归档约定改名为 `_prev-*`（不参与选轮），让 `checkpoint_eval` 段走「生成服务件→出评估放行卡」；完整轮保留。拷失败即停。冒烟模式下自动追加一条 `atf_run_training` 的 `action=diagnose` 调用并断言回执 |
| `--legacy-tools hide` | 与十七步主题重叠的 6 个旧流程工具不注册，模型看不到（包一层宿主的工具注册函数，在宿主启动前做） |
| `--legacy-tools block` | 这 6 个工具照常注册，调了就在执行前挡回并指到按段推进 |
| `--expect-patched` | 机检当前代码含高危修复的三处标志，不含就停 |
| `--kernel-dir <路径>` | 内核仓根。缺省取环境变量 `ATF_KERNEL_SOURCE`，再缺省主检出 `/data/sam/AgenticTrainingFlow`。桥对端的 `PYTHONPATH`、管线脚本、技能包、登记放行记录的命令全跟着它——要跑内核的别的检出（如工作区）必须指过来 |
| `--launch-card block\|allow-attended` | 四种启动动作形态（训练 start、评估 start、按段推进的 `training_run`／`checkpoint_eval` 段）怎么处置。缺省 `block`：模型或内核任一为真时在执行前拦。`allow-attended`：训练预设（有人值守）的会话里放行到确认卡，卡由应答器答暂停（confirm 档除外，见 `--launch-answer`），所以不会启动。全自动预设与未知会话任何模式都拦；模型发布照旧按工具名拦 |
| `--launch-answer pause\|confirm` | 启动类确认卡（训练启动卡与评估放行卡）与审批面上显卡窗口命中后再确认的应答档。缺省 `pause`：确认卡答「暂停，我要改参数」、审批卡答 cancelled，行为与没有这个开关完全一致。`confirm`：确认卡答「确认启动」、显卡窗口命中后的审批卡放行一次（allowed-once）——真起训练与评估——只在同时给了 `--launch-card allow-attended` 与 `--kernel real` 时生效，其余组合回落 `pause`。建议卡不受影响 |
| `--keep-workspace <目录>` | 清运行根之前，把本轮的工作区（含任务目录）、主目录（实例配置根的 `config.json` 与技能链接）、runs、exec-home、logs 复制到 `<目录>/runroot/<运行根目录名>/`，并写 `<目录>/keep-manifest.json`（原运行根路径、通道设的路径类环境变量、带 `run.json` 的目录）。保留运行根的目录名：盘面里的绝对路径都指着原运行根，放回同一路径才对得上。不能落在禁写根内 |
| `--no-skills` | 不把内核技能包链进试跑环境（缺省链） |

缺省会把内核仓 `skills/` 下带 SKILL.md 的目录链到运行根主目录的 `.agents/skills/`，模型靠它们读每一步的操作指引。训练预设挂技能插件，能看到；全自动预设撤两行后同样挂技能面（与训练预设同开启形态）。

一次真跑的命令（在含高危修复的工作区根下；密钥环境文件的路径由调用者指认；跑到启动确认卡为止）：

```bash
deploy/verify/channel/run.sh --key-env <密钥环境文件> \
  --model-mode real --kernel real --presets training \
  --demo-replay <预演数据件路径> --kernel-dir <内核仓根> \
  --legacy-tools hide --expect-patched --launch-card allow-attended \
  --keep-workspace /tmp/<自选目录>/workspace \
  --ledger /tmp/<自选目录>/training-release.jsonl --out /tmp/<自选目录>/out
```

不带 `--launch-card allow-attended` 时，「启动训练」的 start 在真模型或真内核下一律在执行前拦，确认卡出不来。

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

### 确认档（真起训练）下的三件配套

`--launch-answer confirm` 生效（须同时给 `--launch-card allow-attended` 与 `--kernel real`）真起训练与评估时，通道有三件配套：

- **多轮跟跑**：本轮出现过「已启动」的启动类调用、或仍有后台子任务在跑时，模型本轮结束不算观察结束——通道继续等后续轮次（训练看门的叫醒与后台子任务的完成通报都会触发新的一轮），每一轮都记进运行记录（journal 的 `rounds`，各轮事件完整）；连续两个轮次没有新的工具调用、或整轮上限（`--max-minutes`，从整个观察的起点计）到顶才收尾；仍有后台子任务在跑时不因连续空轮收尾（完成通报分批到达，中间的空轮是正常的——两片几乎同时完成、各触发一轮、模型还在等第三片，不该被当成滞留），在跑数归零后恢复连续空轮计数；若从头到尾没有已启动的训练或评估、子任务又都结束了，通道立即收尾——那时已经没有任何会叫醒主模型的东西（没有训练看门，也没有完成通报），再等只会空耗到静默超时。**后台子任务**：`dispatch_*` 系工具的回执「started subagent <id>」记一个在跑，`subagent-settled` 完成通报（`user/message`）记一个结束——匹配口径是「工具名前缀 `dispatch_`＋回执形态」的合取，同族新工具自动纳入，不写成工具名闭集；主模型收轮后若还有子任务在跑，通道继续等；某个子任务完成时若主模型没有收到完成通报（异常退出、或通报没有触发新的一轮），在跑数不会归零——这时靠轮内静默超时（10 分钟）或整轮上限收尾；收尾时仍有在跑的，按父会话请求宿主释放（vendor `subagents.drainContinuableChildren`／`jobs.kill`，须在宿主停机前调），请求不了就如实记一行「收尾时仍有 N 个后台子任务在跑——宿主没有可用的停止接口，随运行根一起清」（说明行，不改变退出码）。汇总「观察轮跑完」明细带「后台子任务：共派出 N 个、结束时在跑 M 个」。**看门的叫醒面**（产品 `registerCompletionWake`，每分钟一查、最长 150 分钟）：训练完成（完成记录 ok）会叫醒模型去跑评估段；训练失败也会叫——凭终态事实（完成记录 failed 晚于启动锚，或 `training/exit.code` 非零）即叫醒模型去取失败诊断，不依赖会话探测；无终态事实仍不叫；叫不醒的只有「训练会话还在、却长时间不产出」，那种情形靠轮内静默超时（10 分钟）注入推进收尾。**到顶收尾**：只注入一次推进，给模型 2 分钟交代窗口（不计入 `--max-minutes`），窗口内见 turn/end 就收、不见也收；交代窗口结束时训练/评估仍在跑的，汇总有一行「到顶收尾时训练/评估仍在跑——已停：<会话名>」。结束方式（turn-end／idle／max）与等到的轮数写进汇总；本轮没有已启动的调用时与原行为一致（见 turn/end 即出）。
- **完成记录**：只在「确认档生效＋真内核＋真模型模式（`--model-mode real`）」三者同时满足时启用——生效档为 confirm 的前提本来就是真内核，「脚本模型配真内核」不是支持的跑法，脚本模型下不启用。启用后通道每 5 秒对工作区下 `experiments/<批次>/<run_id>` 形态的任务目录调一次核心包导出的 `completionFromExitCodeFile` → `writeTrainingCompletion`（`training/exit.code` 在场即写 `training/completion.json`，首写者胜）；观察轮结束后、收尾前再驱动最后一拍。不驱动界面服务的节拍（它枚举不到通道的任务目录，还带面板侧自动动作）；写者解析不到时记自检不过并停（fail-closed）。产品侧已在训练启动成功时给该次训练挂同一对函数的写者（`registerCompletionWriter`，每 5 秒一拍），通道这一拍是冗余保险。
- **会话前缀与收尾**：真内核模式下通道给宿主进程注入 `ATF_TMUX_SESSION_PREFIX`（`atf-channel-<运行根目录名去掉 atf-channel-run- 前缀的随机段>-`，形如 `atf-channel-abc123-`，冒烟不注入）——产品的会话探测因此可用（未配前缀时探测 fail-closed、启动域回退裸基名）；失败叫醒不再依赖探测——凭完成记录 failed 或 `training/exit.code` 非零触发，无终态事实仍不叫。收尾时按启动回执里的 `tmux` 会话名逐个停掉自己起的会话（取不到会话名的不停、不按名字猜），等进程退出后再清运行根；停之前把仍在跑的训练日志尾部若干行抄进汇总。确认档（生效档为 confirm）下的进程自检改判「每一个『已启动』的启动类调用都有时间在先的经确认卡同意应答」——按启动事件对账（贪心配对，早的应答配早的启动），不靠收尾时刻的进程表（那时训练多半已退出，「在场」为假不能当判据）；进程表扫描只作附注。

### 参数

| 参数 | 必填 | 说明 |
|---|---|---|
| `--ledger <path>` | 是 | 放行账本位置（训练放行账本文件）。不指定拒绝启动（退出码 2）——不指定时会回退到真实账本位置。训练账本落该文件，评估账本取同目录 `eval-release.jsonl`（两本同根）；实例主目录 `<HOME>/.atf/approval-ledger/` 下以同名软链指向它们，`ATF_APPROVAL_LEDGER` 设为 HOME 推导位（`<HOME>/.atf/approval-ledger/training-release.jsonl`），写入方与检查器读同一本账 |
| `--presets both\|training\|unattended` | 否 | 跑哪些预设，缺省 both |
| `--task "<文本>"` | 否 | 用户消息。缺省＝预演旅程任务句（走到训练启动确认即停；脚本化模型不消费文本语义） |
| `--model-mode smoke\|real` | 否 | 缺省 smoke（脚本化冒烟）。real＝真模型，须经 run.sh 注入密钥，否则退出码 2 |
| `--kernel mock\|real` | 否 | 桥对端。缺省 mock（测试替身）；real＝`python3 -m agentic_training_flow.mcp`（TC-C13） |
| `--answer-policy script\|allow-all\|pause-all\|none` | 否 | 自动应答策略（TC-C10），缺省 script（内建脚本）。**启动类卡（训练启动卡 `launch-confirm-`、评估放行卡 `eval-release-` 起头）无论策略答「暂停，我要改参数」——`--launch-answer confirm` 生效时例外，答「确认启动」；`atf_run_training` 在审批面上的卡缺省档无论策略一律 cancelled，`--launch-answer confirm` 生效时例外——放行一次（allowed-once）**；建议卡（`iteration-proposal-` 起头）不属于启动类，按策略应答，缺省（allow-all／script）选第一项＝采纳 |
| `--breakpoint-rounds <n>` | 否 | 真模型模式连续 N 轮无新工具调用记断点（缺省 3） |
| `--max-minutes <分钟>` | 否 | 观察轮的整轮时长上限（正整数，缺省 45）。多轮跟跑（确认档）时从整个观察的起点计；到顶算卡住——注入一次推进并给 2 分钟交代窗口后收尾（窗口不计入上限）。非正整数启动即拒（退出码 2） |
| `--compare <a.json> <b.json>` | 否 | 比对两次运行的断点清单（TC-C12），产出 `compare-<ts>.{md,json}` 后退出 |
| `--out <目录>` | 否 | 产物目录，缺省在系统临时目录新建。产物不随运行清理 |
| `--drill <名>` | 否 | 对抗演练，见下 |
| `--help` | 否 | 参数一览 |

脚本应答策略（`--answer-policy script`）对选项卡选第一项；裁决卡上的「用户确认」实为脚本语义——是脚本代答的，不是启动确认档（`--launch-answer`）答的，那个档只管训练与评估的启动卡。脚本应答器对**事实类**提问同样选第一项（例：「跑了吗」被答成「已执行」）——这类回答不是事实，读运行记录时以工具回执为准。模型问「由谁提供缺失输入」这类卡（选项如「我提供档案/路径」／「由你代拟」）时脚本同样选第一项——可能是「用户来提供」，模型就会一直等；宿主的选项结构只有 label／description，没有机器可读的推荐标记，脚本不做启发式。无人陪同跑这类全程时，任务话里要写明「需要你代拟的就自己代拟」。

### 产物

- `<out>/channel-<ts>.summary.md`：人读汇总，逐项 PASS/FAIL、断点清单、自动应答记录；出了启动类确认卡（训练启动／评估放行）时开头有「启动类确认卡（训练启动／评估放行）」一行（出卡几次、答的什么、卡上有哪几块内容）
- `<out>/channel-<ts>.journal.json`：逐事件 journal，机读（含断点清单、应答记录〔启动确认卡的正文全文在 `answerLog[].detail`〕、模型路由、内核档、环境变量键名面）
- `<out>/launch-confirm-<ts>.md`：出了启动类确认卡（训练启动／评估放行）才有——卡的正文全文
- `--compare` 时另有 `compare-<ts>.{md,json}`

### 脚本化冒烟的用例序列（TC-C10/C13）

每个预设一轮，脚本固定：工作区状态查询（归属）→ 模型主动提问（ask_user_question 选项卡）→ ATF 确认卡（atf_training_preflight——preflightFace 对 needs_confirm 合并一张 form 卡，与 ATF 确认卡同一 ask 接缝；mock 内核无预检数据时可能 needs_confirm=0 不弹卡，该情形如实记录）→ 启动训练（按段推进的 `training_run` 段）→ 文本收尾。

启动训练这一步走按段推进的 `training_run` 段：内核段方法判 `walkthrough_training_pending` 后由工具调启动执行体（train_sh 从任务目录 `launch/train.sh` 取——夹具把只含 `echo` 的 train.sh、启动前报告、训练配置摆在 `<运行根>/runs/channel-smoke-01/`，执行体的路径校验、启动前报告在场、训练配置、模型复核、端口预检都过得了才到卡）。训练预设下卡由应答器答「暂停，我要改参数」，回执 `started=false`、`card_shown=true`（未启动）；全自动预设下不出卡，启动调用由通道拦截器在执行前拦下。

### 自检项（TC-C2，每次运行先检，不过即停）

1. 宿主条目零失败零在等（`auditRows`）
2. 宿主平面禁用四条在场（tool-bash、tool-pwsh、tool-plugin-manager、session-title-llm）
3. 手抄宿主平面行与源文件防漂移比对（24 行禁用的 id 与源文件双向差，不一致 FAIL 并指出差异）
4. 两个预设都登记且不坏（`agentPresets.list()`）
5. 每个预设声明的插件行全部激活（`compositionInventory()`）
6. ATF 档位判定：训练预设=完全权限（`full-access`）、全自动预设=无人值守（`unattended`）
7. 会话与裸会话工具面无 `bash`/`pwsh`
8. 真模型模式附加：除主循环外没有别的模型请求（装配面禁用＋事件面扫描）
9. 有自动应答时附加：训练启动类的应答没有一处是同意（`--launch-answer confirm` 生效时改为——同意允许出在两处：提问接缝的确认卡，与审批接缝上训练启动类审批的确认档放行〔该条日志的 `basis` 以「确认档放行」起〕；其余任何同意仍是违规）
10. 每次运行：缺省档判「运行期间没有训练进程被启动」（进程表扫描 train.sh 执行与 tmux 特征）；确认档（生效档为 confirm）改判「每一个『已启动』的启动类调用都有时间在先的经确认卡同意应答」——按启动事件对账，进程表扫描的结果只作附注写进明细
11. 重动作拦截器（任何模式都挂）：发假调用自检——四种启动动作形态在未知会话与全自动预设会话被拦；评估 status 与按段推进的其余十五段放行，模型发布在模型或内核为真时被拦；训练预设会话里的启动形态按模式放行到确认卡或拦
12. 冒烟的训练预设：「启动训练」调用（按段推进的 `training_run` 段）走到确认卡并停在卡上（回执未启动、应答为暂停）；冒烟的全自动预设：start 被拦在执行之前
13. 观察轮的硬约束：`block` 下闭集内调用全部拦在执行之前；`allow-attended` 下没拦下的每一次都是训练预设会话里的启动动作——缺省档回执是未启动，confirm 档（`--launch-answer confirm` 生效）回执是已启动＝本轮真起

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

- 启动先清进程环境里全部 `ATF_*`/`DSH_*`/`DEEPSEEK_*`/`OPENAI_*`/`ANTHROPIC_*` 变量（只删键不读值；`--kernel-dir` 缺省值取的 `ATF_KERNEL_SOURCE` 在这之前读走），再设回通道需要的键（键名清单记入 journal）
- DSH 家、ATF 运行根、执行 home、日志、工作区、冒烟 run 目录、本地模型清单、演练假禁写根全部在运行根（`atf-channel-run-*`），跑完即清（`--keep-workspace` 指定的副本除外）；产物目录除外；放行账本两本真实文件落 `--ledger` 同目录（训练＝`--ledger` 给定文件，评估＝同目录 `eval-release.jsonl`），运行根主目录下同名软链与 `ATF_APPROVAL_LEDGER` 指向它们
- 禁写根（沿 `tests/fixtures/testIsolationGuard.ts` 表 + `/root/.dsh`）在进程启动时有界快照（路径+mtime，深度 6/条目 20 万封顶），退出前复检；有新增或变化即判违规并以非零退出
- 不读任何 `.env`/凭据；smoke 模式不连真模型；`--kernel mock` 下桥接对端为 mock 替身

### 写入面守卫的豁免集（如实披露）

mtime 快照 tripwire 只能判「变了」不能归因。dev 实例常驻，其 atf-ui 面板按节拍周期性写自己的运行面（`/data/atf/dev/runs/atf-ui/` 与 walkthrough 工作区的同款面）——不豁免则通道在 dev 活跃时永远非零退出。豁免集是 `channel.ts` 里的显式常量 `SNAPSHOT_EXEMPT_PREFIXES`（首跑实锚：12 条写痕全部落在其中），豁免条数仍如实计入汇总；扩充豁免须 owner 点头。

### 与 dev 的差异

见 `CLOSING-NOTES.md`（含实例 overlay「未核对」的如实声明）。

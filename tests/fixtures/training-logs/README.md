# 真实训练日志夹具

三份原样的训练 stdout 日志，取自 2026-11-29 训练启动片的真机证据（统筹仓 `docs/audit/probes/20261129-training-launch/stage2-launch/`），只改了文件名。给「训练失败诊断」的日志截取与回放用例当输入。

| 文件 | 来源目录 | 卡数 | 结局 | 行数／字节 |
|---|---|---|---|---|
| `crash-1card-default-deepspeed.train-stdout.log` | `c1-unattended/` | 1 | 启动约 89 秒后自行崩溃（缺省 DeepSpeed 配置；`pin_memory` → `CUDA error: invalid argument`） | 515／89,393 |
| `crash-2cards-default-deepspeed.train-stdout.log` | `c2-guarded/` | 2 | 启动约 64 秒后自行崩溃（同上） | 595／98,331 |
| `ok-4cards.train-stdout.log` | `c4-full-access/` | 4 | 进了训练循环，有 loss；5 分钟后被停 | 691／109,736 |
| `oom-1card-batch16.train-stdout.log` | 统筹仓 `docs/audit/probes/20261202-training-failure-diagnosis/real-sample/run2-after-fix/train-stdout.log` | 1 | `ds_z2_offload_config.json`、批大小 16，第一次前向就显存不够（`torch.OutOfMemoryError: CUDA out of memory. Tried to allocate 31.69 GiB`，第 715 行）；2026-12-02 真机样本 | 749／112,119 |

要点：

- 崩溃日志里**没有**框架打印全部参数的那一段——DeepSpeed 打印参数发生在初始化引擎时，1、2 卡正是在那一步中途崩的；日志头部是分词器与图像处理器的配置。
- `ok-4cards` 第 603 行是 DeepSpeed 打印自己的配置 `comet=CometConfig(api_key=None, …)`；密钥形态扫描用 `api_key=[A-Za-z0-9]+` 会把 `None` 的前两个字母当成值而误报，不是密钥。
- 显卡 0–2 号当时被别的容器占着，这三次用的是 3–6 号。

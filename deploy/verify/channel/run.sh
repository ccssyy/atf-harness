#!/usr/bin/env bash
# ATF 测试通道启动器（TC-C8）——真模型模式下密钥的注入面。
#
# 用法：run.sh --key-env <密钥环境文件路径> [通道参数…]
#   通道参数原样透传给 channel.ts（--model-mode real 等，见同目录 README.md）。
#
# 机制：`set -a; source 该文件; set +a` 后 exec 通道进程——密钥只经进程环境进入通道，
# 与 dev 实例启动是同一机制。本脚本与通道脚本都不读、不打印任何密钥值；journal 只记
# 环境变量的键名。密钥环境文件的路径由调用者指认，本脚本不搜索任何默认位置。
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
TSX="$REPO/vendor/dsh/deepseek-harness/node_modules/.bin/tsx"

KEY_ENV=""
ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --key-env)
      [ $# -ge 2 ] || { echo "[run.sh] 参数错：--key-env 需要一个路径" >&2; exit 2; }
      KEY_ENV="$2"
      shift 2
      ;;
    --help|-h)
      echo "用法：run.sh --key-env <密钥环境文件路径> [通道参数…]"
      echo "  通道参数透传给 channel.ts（--model-mode real --kernel mock|real --answer-policy … --help）"
      exit 0
      ;;
    *)
      ARGS+=("$1")
      shift
      ;;
  esac
done

if [ -z "$KEY_ENV" ]; then
  echo "[run.sh] 参数错：--key-env <密钥环境文件路径> 必填（真模型模式的密钥注入面）" >&2
  exit 2
fi
if [ ! -f "$KEY_ENV" ]; then
  echo "[run.sh] 密钥环境文件不存在：$KEY_ENV" >&2
  exit 2
fi

set -a
# 密钥文件由调用者指认；source 只把键值放进环境，本脚本不回显任何内容。
# shellcheck disable=SC1090
. "$KEY_ENV"
set +a

exec "$TSX" "$HERE/channel.ts" "${ARGS[@]}"

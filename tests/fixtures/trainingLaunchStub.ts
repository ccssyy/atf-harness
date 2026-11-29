/**
 * 训练启动的替身件（「训练启动并成一个执行体」起，start 路径比原先多两道：有人值守出
 * 启动确认卡〔提问通道〕；启动前经内核命令登记放行记录）。
 *
 *  - writeStubKernel：替身内核——登记命令的参数与回执同真内核
 *    generate_train_launch.py --record-training-release 的口径，把参数与决定方追加成一行
 *    JSON 到放行账本。真内核的 --decided-by 由内核分支另行加，单元级用例不依赖它。
 *  - launchConfirmCtx：有人值守档下对启动确认卡应答的 ctx（档位两轴缺席＝guarded 档）。
 *
 * 账本落点（替身口径）：显式 --approval-ledger ＞ env ATF_APPROVAL_LEDGER ＞ 替身内核目录下
 * 的 approval-ledger/。替身不回落 HOME——测试进程的 HOME 漂移时也不会往真实账本写。
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const STUB_KERNEL_SCRIPT = `#!/usr/bin/env python3
"""替身内核：登记放行记录（参数与回执同真内核 generate_train_launch.py --record-training-release）。"""
import argparse
import hashlib
import json
import os
import pathlib
import sys
from datetime import datetime, timezone

parser = argparse.ArgumentParser()
parser.add_argument("--record-training-release", action="store_true")
parser.add_argument("--config", required=True)
parser.add_argument("--decided-by", default="user", choices=["user", "agent"])
parser.add_argument("--note", default="")
parser.add_argument("--approval-ledger", default=None)
args = parser.parse_args()

ledger = pathlib.Path(
    args.approval_ledger
    or os.environ.get("ATF_APPROVAL_LEDGER")
    or pathlib.Path(__file__).resolve().parents[3] / "approval-ledger" / "training-release.jsonl"
)
config = json.loads(pathlib.Path(args.config).read_text(encoding="utf-8"))
core = json.loads(json.dumps(config))
if isinstance(core.get("generated"), dict):
    core["generated"].pop("at", None)
subject = hashlib.sha256(
    json.dumps(
        {
            "action": "training_release",
            "run_id": (config.get("output") or {}).get("run_name") or "",
            "config_core": core,
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
).hexdigest()
ledger.parent.mkdir(parents=True, exist_ok=True)
if ledger.is_file() and f'"subject_sha256":"{subject}"' in ledger.read_text(encoding="utf-8"):
    print(json.dumps({"ledger": str(ledger), "result": "already_recorded", "subject_sha256": subject}))
    sys.exit(0)
record = {
    "schema_version": "ApprovalRecord/v1",
    "gate": "training_release",
    "subject_sha256": subject,
    "decision": "approved",
    "decided_by": args.decided_by,
    "note": args.note,
    "decided_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
}
with ledger.open("a", encoding="utf-8") as fh:
    fh.write(json.dumps(record, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\\n")
print(json.dumps({"ledger": str(ledger), "result": "recorded", "subject_sha256": subject}))
`;

/** 在 root 下落一份替身内核（每次调用各写各的——用例之间账本互不相干）。返回账本落点
 *  （清单未声明账本、env 也未设时替身写到这里）与登记命令脚本路径（要让它失败的用例覆写它）。 */
export const writeStubKernel = (root: string): { kernelDir: string; ledger: string; script: string } => {
  const kernelDir = join(root, "stub-kernel");
  const scriptsDir = join(kernelDir, "skills", "atf-prepare-training", "scripts");
  mkdirSync(scriptsDir, { recursive: true });
  const script = join(scriptsDir, "generate_train_launch.py");
  writeFileSync(script, STUB_KERNEL_SCRIPT, "utf8");
  return { kernelDir, ledger: join(kernelDir, "approval-ledger", "training-release.jsonl"), script };
};

/** 给任务目录备好可装配的盘面：训练准备不带单据类型即装配，装配之前 harness 先查单据槽位与
 *  已登记单据是否一致——每类一个槽位 ＋run.json 的布局版本与已登记单据清单。
 *  layout：v2（缺省，与多数既有用例的夹具同形——槽位在 prep/variants、快照等在旧名目录）或
 *  v3（真内核的任务目录形态——槽位在 data/variants、清单在 run.json 明示 RunLayout/v3）。
 *  rows＝每类行数（缺省 pl 一类一行，行内容＝{"row":"<doc>-<序号>"}）；返回任务目录。 */
export const seedAssemblableRun = (
  runDir: string,
  rows: Readonly<Record<string, number>> = { pl: 1 },
  layout: "v2" | "v3" = "v2",
): string => {
  const docTypes = Object.keys(rows).sort();
  const variants = layout === "v3" ? "data/variants" : "prep/variants";
  for (const doc of docTypes) {
    mkdirSync(join(runDir, variants, doc), { recursive: true });
    writeFileSync(
      join(runDir, variants, doc, "train.jsonl"),
      Array.from({ length: rows[doc] ?? 0 }, (_, i) => JSON.stringify({ row: `${doc}-${i}` })).join("\n") + "\n",
    );
  }
  writeFileSync(join(runDir, "run.json"), `${JSON.stringify({
    run_id: basename(runDir),
    layout_version: layout === "v3" ? "RunLayout/v3" : "RunLayout/v1",
    docs: docTypes.map((doc) => ({ doc_type: doc, registered_at: "2026-11-29T00:00:00+00:00" })),
  }, null, 1)}\n`);
  return runDir;
};

/** 在工作区根 ws 下给 run_id 备好可装配的任务目录（<ws>/runs/<run_id>）；返回 ws——直接当
 *  workspace_path 传给训练准备。 */
export const withAssemblableRun = (
  ws: string,
  runId: string,
  rows?: Readonly<Record<string, number>>,
  layout: "v2" | "v3" = "v2",
): string => {
  seedAssemblableRun(join(ws, "runs", runId), rows, layout);
  return ws;
};

/** 放行账本里的记录行（文件不在＝空数组）。 */
export const readReleaseLedger = (ledger: string): Array<Record<string, unknown>> => {
  try {
    return readFileSync(ledger, "utf8").split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  } catch {
    return [];
  }
};

export interface StubAskQuestion {
  id: string;
  question?: string;
  detail?: string;
  options?: ReadonlyArray<{ label?: string }>;
}

export interface LaunchConfirmCtxOptions {
  /** 对启动确认卡的应答（缺省「确认启动」）。 */
  answer?: string;
  /** 每次提问的回调（调用方计数、取卡面正文）。 */
  onAsk?: (questions: ReadonlyArray<StubAskQuestion>) => void;
  /** 审批服务的应答（显卡窗口再确认等仍走审批通道；缺省 allowed-once）。 */
  approvalOutcome?: string;
}

/** 有人值守（guarded 档）下对启动确认卡应答的 ctx：提问通道按 answer 应答，审批通道按
 *  approvalOutcome 应答。只给「启动训练」的 start 路径用——其余工具照旧各自构造 ctx。 */
export const launchConfirmCtx = (opts: LaunchConfirmCtxOptions = {}): { get(service: string): unknown } => {
  const answer = opts.answer ?? "确认启动";
  return {
    get: (service: string) => {
      if (service === "userQuestions") {
        return {
          ask: async ({ questions }: { questions: ReadonlyArray<StubAskQuestion> }) => {
            opts.onAsk?.(questions);
            return { answers: questions.map((question) => ({ id: question.id, selected: [answer], custom: "" })) };
          },
        };
      }
      if (service === "approval") {
        return { request: async () => opts.approvalOutcome ?? "allowed-once" };
      }
      return undefined;
    },
  };
};

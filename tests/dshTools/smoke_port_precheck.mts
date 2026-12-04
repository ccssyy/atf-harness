/** 批⑳dot3 修复 3 真实环境冒烟：端口占用→卡面提示→清理→启动 全链（mock train.sh，零真实训练）。
 *  入口并一（2026-12-04）重写：start 已抽成导出执行体 executeTrainingStart（工具入口的 start
 *  动作退役），冒烟直调执行体。原稿两处断链一并修复：只有审批替身没有卡替身（确认卡走
 *  userQuestions——卡面文案到不了手、链在确认处就 fail-closed）；cfg 缺 kernelDir（类型检查
 *  的既有错误即源于此）——本稿卡面经 userQuestions 替身原样回显，登记放行记录走替身内核
 *  writeStubKernel，tmux 会话经 ATF_TMUX_SESSION_PREFIX 落独立命名域（生产会话零触碰）；
 *  train.sh 用长驻替身（进料行＋sleep 保活——秒退脚本探活判 dead，起不动）。
 *  运行：node --import ./vendor/dsh/deepseek-harness/node_modules/tsx/dist/esm/index.mjs tests/dshTools/smoke_port_precheck.mts（仓内无 tsx 依赖——走 vendor tsx，同 smoke_eval_chain 的跑法）
 *  D112 训练互斥守卫：真训练在跑时本冒烟的端口清理链会杀真训练进程——held 即 SKIP
 *  （强制跑须显式 ATF_SMOKE_IGNORE_TRAINING_LOCK=1，自担误杀风险）。 */
import { execSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executeTrainingStart, probePortOccupant } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { releaseSubjectShaOf, resolveLaunchSessionName, trainingSessionBase } from "@atf/dsh-atf-core";
import { detectLiveTraining } from "../fixtures/trainingLock.js";
import { writeStubKernel } from "../fixtures/trainingLaunchStub.js";

const lock = detectLiveTraining();
if (lock.held && process.env["ATF_SMOKE_IGNORE_TRAINING_LOCK"] !== "1") {
  console.log(`SMOKE SKIP（D112 训练锁 held——真训练在跑：${lock.anchors.slice(0, 3).join("；")}）；强制跑须 ATF_SMOKE_IGNORE_TRAINING_LOCK=1`);
  process.exit(0);
}

// 批㊶-K：GPU 排队直启旁路（冒烟不等待真实窗口）；探活窗口 3s（长驻夹具 feed→settle 全程 ≤3s）。
process.env["ATF_GPU_POLL_MS"] = "0";
process.env["ATF_TRAIN_STARTUP_PROBE_MS"] = "3000";
// tmux 命名域隔离（同 tests/fixtures/tmuxTestSocket.ts 的双 env——不直接 import 它，那份
// fixture 带 vitest 的 afterAll，脱 vitest 的 tsx 进程加载不了）。
const socketName = `atf-test-smoke-${process.pid.toString(36)}`;
process.env["ATF_TMUX_TEST_SOCKET"] = socketName;
process.env["ATF_TMUX_SESSION_PREFIX"] = `${socketName}-`;

const PORT = 39_517;
const RUN_ID = "smoke-dot3";
const root = mkdtempSync(join(tmpdir(), "dot3-smoke-"));
const steps: string[] = [];
const log = (m: string) => { steps.push(`[${new Date().toISOString().slice(11, 19)}] ${m}`); console.log(m); };

/** 按命名域前缀逐会话清理（禁 kill-server——主 server 承载生产会话）。 */
const killPrefixedSessions = (): void => {
  let names: string[] = [];
  try {
    names = execSync(`tmux list-sessions -F "#{session_name}"`, { encoding: "utf8" })
      .split("\n")
      .filter((name) => name.startsWith(`${socketName}-`));
  } catch { return; /* 无 server/无会话＝已净 */ }
  for (const name of names) {
    try { execSync(`tmux kill-session -t ${name} 2>/dev/null`); } catch { /* 已不在＝净 */ }
  }
};

// —— 夹具（照 trainingFace.test.ts 端口残留全链用例同款）：长驻替身 train.sh（进料行＋sleep
// 保活供探活 feed_ok；真跑遍查放行账本落标记）、prelaunch 报告、模型复核夹具（iteration-config
// 指向本地假模型目录、TRAIN_CMD 与配置同值过方案对账）、登记放行走替身内核账本。──
const launchDir = join(root, "launch");
const runDir = join(root, RUN_ID);
mkdirSync(launchDir, { recursive: true });
mkdirSync(join(runDir, "prep"), { recursive: true });
const marker = join(launchDir, "release-marker.txt");
const kernel = writeStubKernel(root);
const ledger = kernel.ledger;
const modelDir = join(root, "models", "fake-model");
mkdirSync(modelDir, { recursive: true });
writeFileSync(join(modelDir, "config.json"), "{}\n");
const configPath = join(runDir, "prep", "iteration-config.json");
writeFileSync(configPath, `${JSON.stringify({
  base_model: { path: modelDir },
  training: { learning_rate: "1e-4", num_train_epochs: 3 },
}, null, 1)}\n`);
// 指纹口径与登记对拍同单（releaseSubjectShaOf 收 Buffer——与用例夹具同款读法）
const subject = await releaseSubjectShaOf(readFileSync(configPath));
const trainSh = join(launchDir, "train.sh");
writeFileSync(trainSh, [
  "#!/bin/bash",
  `export MASTER_PORT=\${MASTER_PORT:-${String(PORT)}}`,
  `RELEASE_SUBJECT='${subject}'`,
  `export ATF_APPROVAL_LEDGER='${ledger}'`,
  `echo 'SHA=pass entries=1'`,
  `echo 'ADMISSION=pass keys=1'`,
  `TRAIN_CMD=( '--learning_rate' '1e-4' '--num_train_epochs' '3' )`,
  `if [ "\${DRY_RUN:-0}" = "1" ]; then exit 0; fi`,
  `if grep -q '"subject_sha256": *"'"\${RELEASE_SUBJECT}"'"' "\${ATF_APPROVAL_LEDGER}" 2>/dev/null; then echo recorded > '${marker}'; else echo missing > '${marker}'; fi`,
  `sleep 20`,
].join("\n") + "\n");
writeFileSync(join(launchDir, "prelaunch-report.md"), "# 训练前报告\n");

// ① 残留态占用者（cmdline 含 torchrun 特征）
const stubPath = join(root, "torchrun-residue-stub.js");
writeFileSync(stubPath, `require('net').createServer().listen(${PORT},'0.0.0.0',()=>console.log('hold'));\nsetInterval(()=>{},1000);\n`);
const stub = spawn(process.execPath, [stubPath], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));

// 确认卡替身：原样回显卡面 detail（端口冲突附注续在正文后面）；审批替身照记（有人值守
// 的启动链应当零审批请求——卡面即确认）。
let cardDetail = "";
const ctx = {
  get: (s: string) => {
    if (s === "userQuestions") {
      return {
        ask: async ({ questions }: { questions: ReadonlyArray<{ id: string; detail?: string }> }) => {
          cardDetail = String(questions[0]?.detail ?? "");
          log(`卡面呈现（${String(questions[0]?.id)}）:\n${cardDetail.replaceAll("\n", "\n  ")}`);
          return { answers: questions.map((question) => ({ id: question.id, selected: ["确认启动"], custom: "" })) };
        },
      };
    }
    if (s === "approval") {
      return { request: async (req: { reason: string }) => { log(`审批请求（不应出现）: ${String(req.reason.split("\n")[0] ?? "")}`); return "allowed-once"; } };
    }
    return undefined;
  },
};

// ② 占用探针：占用者身份与残留判定（撞前知道）
const before = await probePortOccupant(PORT);
log(`占用探针: pid=${before?.pid} residueLike=${String(before?.residueLike)} cmdline=${(before?.cmdline ?? "").slice(0, 80)}`);

// ③ 完整链（直调执行体）：端口预检（残留态）→ 确认卡（含端口冲突附注）→ 登记放行 →
//    清理占用者 → tmux 启动 → 探活
const result = (await executeTrainingStart(ctx, { runsRoot: root, logDir: root, kernelDir: kernel.kernelDir, ctx }, { train_sh: trainSh, run_id: RUN_ID }, { callId: "smoke" })).receipt;
log(`启动结果: ${JSON.stringify(result)}`);

// ④ 端口归零核验（占用者已被清理链 SIGTERM）
await new Promise((r) => setTimeout(r, 800));
const after = await probePortOccupant(PORT);
log(`启动后端口: ${after === null ? "空闲（残留占用者已被清理）" : JSON.stringify(after)}`);

const ok = result["started"] === true
  && before?.residueLike === true
  && cardDetail.includes("[确认清理并重试]");
log(ok ? "SMOKE PASS（占用→卡面提示→清理→启动）" : `SMOKE FAIL（steps=${JSON.stringify(steps)}）`);
// 收尾：杀训练会话（替身 sleep 20 长驻——不留 tmux 会话）、清命名域、杀占用者替身、删临时目录
try { execSync(`tmux kill-session -t ${resolveLaunchSessionName(trainingSessionBase(RUN_ID))} 2>/dev/null`); } catch { /* 已不在＝净 */ }
killPrefixedSessions();
stub.kill("SIGKILL");
rmSync(root, { recursive: true, force: true });
process.exit(ok ? 0 : 1);

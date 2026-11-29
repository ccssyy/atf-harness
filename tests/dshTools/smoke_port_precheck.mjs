/** 批⑳dot3 修复 3 真实环境冒烟：占用→卡面提示→清理→成功 全链（mock train.sh，零真实训练）。
 *  2026-11-29 起启动训练多出几道前置，本冒烟照实备齐：有人值守出启动确认卡（提问通道应答
 *  「确认启动」）；启动前报告与训练配置在场；确认之后经内核命令登记放行记录——内核仓根取
 *  ATF_KERNEL_SOURCE，账本落到临时目录（启动清单声明与 env 两处同值，不碰真实账本）。
 *  运行（在工作区根；tsx 取 vendor 的那份，仓内没有裸装的）：
 *    ATF_KERNEL_SOURCE=<内核仓根> node --import ./vendor/dsh/deepseek-harness/node_modules/tsx/dist/esm/index.mjs tests/dshTools/smoke_port_precheck.mjs
 *  退出码：0＝PASS 或训练锁 held 而 SKIP；1＝FAIL；2＝缺 ATF_KERNEL_SOURCE                    */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { buildRunTrainingTool, probePortOccupant } from "../../packages/extensions/atf-tools/src/trainingFace.js";
// D112 训练互斥守卫：真训练在跑时本冒烟的端口清理链会杀真训练进程——held 即 SKIP
// （强制跑须显式 ATF_SMOKE_IGNORE_TRAINING_LOCK=1，自担误杀风险）
import { detectLiveTraining } from "../fixtures/trainingLock.js";
const lock = detectLiveTraining();
if (lock.held && process.env["ATF_SMOKE_IGNORE_TRAINING_LOCK"] !== "1") {
    console.log(`SMOKE SKIP（D112 训练锁 held——真训练在跑：${lock.anchors.slice(0, 3).join("；")}）；强制跑须 ATF_SMOKE_IGNORE_TRAINING_LOCK=1`);
    process.exit(0);
}
const kernelDir = process.env["ATF_KERNEL_SOURCE"];
if (!kernelDir) {
    console.error("缺 ATF_KERNEL_SOURCE（内核仓根——登记放行记录的命令在 <内核仓根>/skills/atf-prepare-training/scripts/）");
    process.exit(2);
}
const PORT = 39_517;
const RUN_ID = "smoke-dot3";
const root = mkdtempSync(join(tmpdir(), "dot3-smoke-"));
const steps = [];
const log = (m) => { steps.push(`[${new Date().toISOString().slice(11, 19)}] ${m}`); console.log(m); };
// 任务目录：训练配置＋假模型目录（start 面复核 base_model.path）＋启动件目录（启动脚本、启动前报告、启动清单）
const runDir = join(root, RUN_ID);
const launchDir = join(runDir, "launch");
const ledger = join(root, "approval-ledger", "training-release.jsonl");
// 账本两处同值：启动清单声明（「启动训练」据此传 --approval-ledger）＋ env（清单读不到时内核按 env 解析）
process.env["ATF_APPROVAL_LEDGER"] = ledger;
const modelDir = join(root, "models", "fake-model");
mkdirSync(join(modelDir), { recursive: true });
writeFileSync(join(modelDir, "config.json"), "{}\n");
mkdirSync(join(runDir, "config", "iteration-config"), { recursive: true });
writeFileSync(join(runDir, "config", "iteration-config", "iteration-config.json"), `${JSON.stringify({
    schema_version: "IterationConfig/v1",
    base_model: { path: modelDir },
    output: { run_name: RUN_ID },
    training: { learning_rate: "1e-4", num_train_epochs: 3, per_device_train_batch_size: 2, nproc_per_node: 1 },
}, null, 1)}\n`);
mkdirSync(launchDir, { recursive: true });
const trainSh = join(launchDir, "train.sh");
// TRAIN_CMD 与训练配置同值——方案确认值对账通过后才到确认卡；DRY_RUN=1 那一遍也要打出 ADMISSION=pass
writeFileSync(trainSh, [
    "#!/bin/bash",
    `export MASTER_PORT=\${MASTER_PORT:-${PORT}}`,
    "export NPROC_PER_NODE=1",
    `TRAIN_DIR='${launchDir}'`,
    "TRAIN_CMD=( '--learning_rate' '1e-4' '--num_train_epochs' '3' '--per_device_train_batch_size' '2' )",
    "echo 'SHA=pass entries=1'",
    "echo 'ADMISSION=pass keys=1'",
    "exit 0",
].join("\n") + "\n");
writeFileSync(join(launchDir, "prelaunch-report.md"), "# 训练前报告\n");
writeFileSync(join(launchDir, "launch_manifest.json"), `${JSON.stringify({ approval_ledger: ledger }, null, 1)}\n`);
// ① 残留态占用者（cmdline 含 torchrun 特征）
const stubPath = join(root, "torchrun-residue-stub.js");
writeFileSync(stubPath, `require('net').createServer().listen(${PORT},'0.0.0.0',()=>console.log('hold'));\nsetInterval(()=>{},1000);\n`);
const stub = spawn(process.execPath, [stubPath], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const noApproval = { get: () => undefined };
let confirmAsks = 0;
const allowedCtx = {
    get: (s) => s === "approval"
        ? { request: async (req) => { log(`审批卡呈现: ${req.reason.split("\n").slice(-1)[0]}`); return "allowed-once"; } }
        : s === "userQuestions"
            // 有人值守：启动确认卡出一次，应答「确认启动」（端口冲突文案拼在卡面正文里）
            ? { ask: async ({ questions }) => {
                confirmAsks += questions.length;
                for (const q of questions) log(`确认卡呈现: ${q.header}｜${q.question}｜选项 ${(q.options ?? []).map((o) => o.label).join(" / ")}｜正文含端口冲突=${String(q.detail ?? "").includes(String(PORT))}`);
                return { answers: questions.map((q) => ({ id: q.id, selected: ["确认启动"], custom: "" })) };
            } }
            : undefined,
};
const tool = buildRunTrainingTool(allowedCtx, { runsRoot: root, logDir: root, kernelDir, ctx: allowedCtx, canonicalRoots: [] });
// ② 无审批（模拟拒答）→ 结构化拒绝仍在（fail-closed 先行验证）——实际走 allowed 链
const before = await probePortOccupant(PORT);
log(`占用探针: pid=${before?.pid} residueLike=${before?.residueLike} cmdline=${(before?.cmdline ?? "").slice(0, 80)}`);
// ③ 完整链：启动确认卡（含端口冲突文案）→ DRY_RUN 校验 → 登记放行记录 → 清理 → tmux 启动 mock
process.env["ATF_GPU_POLL_MS"] = "0"; // 批㊶-K：GPU 排队直启旁路（冒烟不等待真实窗口）
const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: RUN_ID }, { callId: "smoke" });
log(`启动结果: ${JSON.stringify(result)}`);
// ④ 端口归零核验
await new Promise((r) => setTimeout(r, 800));
const after = await probePortOccupant(PORT);
log(`启动后端口: ${after === null ? "空闲（mock 秒退）" : JSON.stringify(after)}`);
const recorded = existsSync(ledger) && readFileSync(ledger, "utf8").split("\n").filter((line) => line.trim() !== "")
    .some((line) => { try { return JSON.parse(line)["decided_by"] === "user"; } catch { return false; } });
log(`放行记录落在临时账本: ${recorded}（${ledger}）`);
const ok = result["started"] === true && before?.residueLike === true && confirmAsks === 1 && recorded;
log(ok ? "SMOKE PASS（占用→确认卡提示→登记放行记录→清理→成功）" : "SMOKE FAIL");
stub.kill("SIGKILL");
rmSync(root, { recursive: true, force: true });
process.exit(ok ? 0 : 1);

/**
 * 通道侧第 302/303 条定向用例（任务书 20261219-channel-side-302-304 件 1）。
 *
 * 302：--seed-run 带来的不完整评估轮归档为 _prev-*（内核轮名正则不匹配、不参与选轮），
 *      checkpoint_eval 段因此落 walkthrough_eval_result_missing → 桥接面走生成服务件→
 *      出评估放行卡；完整轮保留，源目录不动。
 * 303：放行账本单根——--ledger 定训练账本文件，评估账本取同目录 eval-release.jsonl；
 *      主目录 approval-ledger 下同名软链 + ATF_APPROVAL_LEDGER（HOME 推导位）使写入方与
 *      检查器（训练/评估两闸）都落到同一对真实文件上；启动校验不报双轴。
 */
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyChannelEnv, archiveIncompleteEvalRounds, prepareChannelLedger, seedRunIntoWorkspace } from "../../deploy/verify/channel/channel.js";
import { checkApprovalLedgerStartup } from "../../packages/extensions/atf-core/src/approvalLedger.js";

const scratchRoots: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "channel-302-303-"));
  scratchRoots.push(dir);
  return dir;
};

const ENV_KEYS = ["HOME", "DSH_HOME", "ATF_DSH_KERNEL_DIR", "ATF_DSH_RUNS_ROOT", "ATF_DSH_EXEC_HOME", "ATF_DSH_LOG_DIR", "ATF_APPROVAL_LEDGER", "ATF_DSH_BRIDGE_COMMAND", "ATF_DSH_PIPELINE_COMMAND", "ATF_MODEL_ROOT", "ATF_TMUX_SESSION_PREFIX", "PYTHONDONTWRITEBYTECODE"];
const savedEnv = new Map<string, string | undefined>();
const snapshotEnv = (): void => {
  savedEnv.clear();
  for (const key of ENV_KEYS) savedEnv.set(key, process.env[key]);
};
const restoreEnv = (): void => {
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  savedEnv.clear();
};

afterEach(() => {
  for (const root of scratchRoots.splice(0)) rmSync(root, { recursive: true, force: true });
  restoreEnv();
});

const writeFileAt = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, "utf8");
};

const makeRun = (root: string, runId = "run-seeded-01"): string => {
  const runDir = join(root, "workspace", "experiments", "batch-1", runId);
  writeFileAt(join(runDir, "run.json"), `${JSON.stringify({ run_id: runId })}\n`);
  return runDir;
};

const writeRoundOutputs = (evalDir: string, name: string, ingestState = "eval_complete"): string => {
  const roundDir = join(evalDir, name);
  for (const file of ["raw_predictions.jsonl", "metrics_summary.json", "badcases.jsonl", "indexes.csv"]) {
    writeFileAt(join(roundDir, "outputs", file), "{}\n");
  }
  writeFileAt(join(roundDir, "outputs", "ingest.json"), `${JSON.stringify({ state: ingestState })}\n`);
  return roundDir;
};

describe("第 302 条：seed 半截轮归档（不完整轮不参与选轮 → 评估段可走生成服务件→出卡）", () => {
  it("拷入后不完整轮（半截/空轮/回灌未完成）归档为 _prev-*，完整轮保留，源目录不动", () => {
    const sourceRun = makeRun(scratch());
    const sourceEval = join(sourceRun, "eval");
    // 半截轮：只有部署探测件；空轮：只有 .keep；回灌未完成轮：四件套齐但 ingest 不是 eval_complete
    writeFileAt(join(sourceEval, "1-20261217", "service", "deploy-probed.local.yaml"), "x\n");
    writeFileAt(join(sourceEval, "2-20261217", ".keep"), "");
    const unfinished = writeRoundOutputs(sourceEval, "4-20261215", "running");
    // 已完成轮：保留；既有 _prev-* 原样保留，不误动
    writeRoundOutputs(sourceEval, "3-20261216");
    writeFileAt(join(sourceEval, "_prev-1-20261210", "keep.txt"), "old\n");

    const workspaceDir = join(scratch(), "workspace");
    mkdirSync(workspaceDir, { recursive: true });
    const seeded = seedRunIntoWorkspace(sourceRun, workspaceDir);

    expect(seeded.runId).toBe("run-seeded-01");
    expect(seeded.archivedEvalRounds).toEqual(["1-20261217", "2-20261217", "4-20261215"]);
    const targetEval = join(seeded.target, "eval");
    // 不完整轮原名已不在；改名为 _prev-*（内核轮名正则 /^\d+-\d{8}$/ 不匹配，不参与选轮）
    expect(existsSync(join(targetEval, "1-20261217"))).toBe(false);
    expect(existsSync(join(targetEval, "_prev-1-20261217", "service", "deploy-probed.local.yaml"))).toBe(true);
    expect(existsSync(join(targetEval, "_prev-2-20261217", ".keep"))).toBe(true);
    expect(existsSync(join(targetEval, "_prev-4-20261215", "outputs", "metrics_summary.json"))).toBe(true);
    // 完整轮保留，仍在可选轮集合里
    expect(existsSync(join(targetEval, "3-20261216", "outputs", "ingest.json"))).toBe(true);
    expect(existsSync(join(targetEval, "_prev-1-20261210", "keep.txt"))).toBe(true);
    const selectable = readdirSync(targetEval).filter((name) => /^\d+-\d{8}$/.test(name)).sort();
    expect(selectable).toEqual(["3-20261216"]);
    // 源目录不动
    expect(existsSync(join(sourceEval, "1-20261217", "service", "deploy-probed.local.yaml"))).toBe(true);
    expect(existsSync(join(unfinished, "outputs", "ingest.json"))).toBe(true);
  });

  it("没有完整轮（整 seed 全是半截轮）时选轮面为空——内核据此返回 walkthrough_eval_result_missing，桥接面走生成服务件→出卡", () => {
    const sourceRun = makeRun(scratch());
    writeFileAt(join(sourceRun, "eval", "1-20261217", "service", "deploy-probed.local.yaml"), "x\n");
    writeFileAt(join(sourceRun, "eval", "2-20261217", "outputs", "state.json"), "{\"state\":\"waiting_for_start\"}\n");
    const workspaceDir = join(scratch(), "workspace");
    mkdirSync(workspaceDir, { recursive: true });
    const seeded = seedRunIntoWorkspace(sourceRun, workspaceDir);
    expect(seeded.archivedEvalRounds).toEqual(["1-20261217", "2-20261217"]);
    const selectable = readdirSync(join(seeded.target, "eval")).filter((name) => /^\d+-\d{8}$/.test(name));
    expect(selectable).toEqual([]);
    // 归档件仍在（现场保留）；再归档一次为空（幂等）
    expect(existsSync(join(seeded.target, "eval", "_prev-2-20261217", "outputs", "state.json"))).toBe(true);
    expect(archiveIncompleteEvalRounds(seeded.target)).toEqual([]);
  });

  it("没有 eval 目录时归档为空且不动其他内容", () => {
    const sourceRun = makeRun(scratch(), "run-no-eval");
    writeFileAt(join(sourceRun, "prep", "iteration-config.json"), "{}\n");
    const workspaceDir = join(scratch(), "workspace");
    mkdirSync(workspaceDir, { recursive: true });
    const seeded = seedRunIntoWorkspace(sourceRun, workspaceDir);
    expect(seeded.archivedEvalRounds).toEqual([]);
    expect(archiveIncompleteEvalRounds(seeded.target)).toEqual([]);
  });
});

describe("第 303 条：放行账本单根（训练/评估写入方与检查器同一对文件）", () => {
  it("主目录同名软链指向 --ledger 同目录的真实文件；ATF_APPROVAL_LEDGER 为 HOME 推导位且启动校验不报双轴", () => {
    snapshotEnv();
    const runRoot = scratch();
    const ledgerRoot = scratch();
    const ledger = join(ledgerRoot, "training-release.jsonl");
    const paths = applyChannelEnv(runRoot, ledger, "real", "/data/sam/AgenticTrainingFlow");
    const home = join(runRoot, "home");
    const homeLedgerDir = join(home, ".atf", "approval-ledger");
    const evalLedger = join(ledgerRoot, "eval-release.jsonl");

    expect(paths.trainingRelease).toBe(resolve(ledger));
    expect(paths.evalRelease).toBe(resolve(evalLedger));
    expect(paths.homeLedgerDir).toBe(homeLedgerDir);
    expect(process.env["HOME"]).toBe(home);
    expect(process.env["ATF_APPROVAL_LEDGER"]).toBe(join(homeLedgerDir, "training-release.jsonl"));

    // 启动校验：ATF_APPROVAL_LEDGER 与 $HOME 推导同值（不再报双轴）
    const check = checkApprovalLedgerStartup(process.env);
    expect(check.mismatch).toBe(false);
    expect(check.dirWritable).toBe(true);
    expect(check.message).toContain("放行账本单源");

    // 主目录账本目录是运行根内的真实目录（isolation 自检的 exemptions.jsonl 落这里）；
    // 两本账名是指向 --ledger 同目录真实文件的软链
    expect(lstatSync(homeLedgerDir).isDirectory()).toBe(true);
    expect(lstatSync(homeLedgerDir).isSymbolicLink()).toBe(false);
    expect(readlinkSync(join(homeLedgerDir, "training-release.jsonl"))).toBe(resolve(ledger));
    expect(readlinkSync(join(homeLedgerDir, "eval-release.jsonl"))).toBe(resolve(evalLedger));

    // 训练写入方/检查器路径＝ATF_APPROVAL_LEDGER（HOME 推导位）→ 软链 → --ledger 真实文件
    const trainingLedgerViaHome = join(homeLedgerDir, "training-release.jsonl");
    writeFileSync(trainingLedgerViaHome, "{\"gate\":\"training_release\"}\n", { encoding: "utf8", flag: "a" });
    expect(readFileSync(resolve(ledger), "utf8")).toContain("training_release");

    // 评估写入方（Path.home() 推导位）与检查器（ATF_APPROVAL_LEDGER 同目录 eval-release.jsonl）同一文件
    const evalWriterPath = join(homeLedgerDir, "eval-release.jsonl");
    const evalCheckerPath = join(dirname(process.env["ATF_APPROVAL_LEDGER"] as string), "eval-release.jsonl");
    expect(evalCheckerPath).toBe(evalWriterPath);
    writeFileSync(evalWriterPath, "{\"gate\":\"eval_release\"}\n", { encoding: "utf8", flag: "a" });
    expect(readFileSync(resolve(evalLedger), "utf8")).toContain("eval_release");
    // 训练与评估两本真实文件同目录（单根），且不混写
    expect(dirname(resolve(ledger))).toBe(dirname(resolve(evalLedger)));
    expect(readFileSync(resolve(ledger), "utf8")).not.toContain("eval_release");
    expect(readFileSync(resolve(evalLedger), "utf8")).not.toContain("training_release");
  });

  it("--ledger 允许任意文件名（训练真实文件即该路径）；评估账本仍取同目录 eval-release.jsonl", () => {
    const runRoot = scratch();
    const ledgerRoot = scratch();
    const ledger = join(ledgerRoot, "custom-ledger-name.jsonl");
    const home = join(runRoot, "home");
    const paths = prepareChannelLedger(home, ledger);
    expect(paths.trainingRelease).toBe(resolve(ledger));
    expect(paths.evalRelease).toBe(join(resolve(ledgerRoot), "eval-release.jsonl"));
    expect(readlinkSync(join(paths.homeLedgerDir, "training-release.jsonl"))).toBe(resolve(ledger));
    expect(readlinkSync(join(paths.homeLedgerDir, "eval-release.jsonl"))).toBe(join(resolve(ledgerRoot), "eval-release.jsonl"));
  });
});

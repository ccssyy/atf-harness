/**
 * 20261204 eval-status-block——C1 判据先行（现状应红）：atf_evaluate action=status 在没有完成轮
 * 时要把「编排已失败退出／在等放行／在跑／停了没结果」四种现状分清——返回体带 eval_state 五值态
 * 与 retry_forbidden，失败态复用既有早退码（eval_orchestration_exited_early／
 * eval_orchestration_waiting_for_release）并判失败；用户面三句不再说「评估在跑或已出结果」，
 * blocked 态直投一次会话通知。
 * 七条对齐任务书条款 S-基1/2/3/7/4/5/6，一条对一条；本轮只落判据不改产品码——现状应全红。
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildEvalTools, evalStatus } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { resetToolFailureCounts } from "../../packages/extensions/atf-tools/src/receiptSummary.js";
import { evalOrchSessionBase, resolveLaunchSessionName } from "@atf/dsh-atf-core";
import { tmuxTest, tmuxTestOk } from "../fixtures/tmuxTestSocket.js";

type Tool = { name: string; execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>> };

const tempRoots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "esb-status-"));
  tempRoots.push(root);
  return root;
};
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});
beforeEach(() => { resetToolFailureCounts(); });

/** 每条用例独立的替身 run 号（randomUUID——不与并行文件/用例撞车）。 */
const freshRunId = (): string => `esb-${randomUUID().replace(/-/g, "").slice(0, 12)}`;

/** 造轮目录：只建 outputs/（没有完成件；名称照真机现场 1-20261203）。 */
const seedOutputsOnly = (root: string, runId: string): string => {
  const outputs = join(root, runId, "eval", "1-20261203", "outputs");
  mkdirSync(outputs, { recursive: true });
  return outputs;
};

/** 内核失败块 OrchestrationBlock/v1（键照内核 generate_eval_orchestration.py 模板）；
 *  S-基6 用 attempts=2＋retry_forbidden=true 的「不许再重试」现场。 */
const writeOrchBlock = (outputs: string, over: Partial<{ attempts: number; retry_forbidden: boolean }> = {}): void => {
  writeFileSync(join(outputs, "orch-block.json"), JSON.stringify({
    block: "service_not_ready",
    detail: "服务在 1200s 内未就绪",
    attempts: over.attempts ?? 1,
    retry_forbidden: over.retry_forbidden ?? false,
    next_action: "检查 service.log 的报错，处理后重跑本脚本",
    diagnosis_hints: "编排日志与 service.log 在轮目录下",
    ts: "2026-12-03T03:18:50Z",
  }));
};

/** 内核状态件（键照设计锚；state 现在只有 waiting_for_start 一种值）。 */
const writeWaitingState = (outputs: string): void => {
  writeFileSync(join(outputs, "state.json"), JSON.stringify({
    state: "waiting_for_start",
    gate: "eval_release",
    note: "放行记录已登记，编排侧按它查的账本还没查到",
    requests_sent: 0,
    effect_started: false,
    ts: "2026-12-03T03:18:50Z",
  }));
};

const cfg = (root: string) => ({ runsRoot: root, kernelDir: root });

/** 经 buildEvalTools 装配取 atf_evaluate（走 execute 真实出口——不 mock pin）。 */
const evalToolOf = (root: string, runId: string): Tool => {
  mkdirSync(join(root, runId), { recursive: true });
  const tools = buildEvalTools({ get: () => undefined }, { runsRoot: root, logDir: join(root, "logs"), kernelDir: join(root, "kernel") }) as unknown as Tool[];
  const tool = tools.find((entry) => entry.name === "atf_evaluate");
  if (tool === undefined) throw new Error("atf_evaluate 未挂载");
  return tool;
};

describe("20261204 eval-status-block——C1 判据先行（现状应红）", () => {
  it("S-基1 没有完成轮、失败块在场：回执带明确的失败态，失败块五个键取得到，latest_round 照旧有值", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    writeOrchBlock(seedOutputsOnly(root, runId));
    const out = await evalStatus(runId, cfg(root)) as Record<string, unknown>;
    // 现状键是「已失败退出」一类的明确态（不靠 eval_round=null 间接表达；eval_round 本身照旧为 null）
    expect(out["eval_state"]).toBe("blocked");
    expect(out["eval_round"]).toBeNull();
    // 失败块五个键：orchestration_block 原文带 block/detail/attempts/next_action，retry_forbidden 在返回体
    const block = out["orchestration_block"] as Record<string, unknown>;
    expect(block["block"]).toBe("service_not_ready");
    expect(String(block["detail"])).toContain("1200s");
    expect(block["attempts"]).toBe(1);
    expect(String(block["next_action"])).not.toBe("");
    expect(out["retry_forbidden"]).toBe(false);
    // 失败态复用既有早退码并判失败（不新增码——新码不在码表会推高升级）
    expect(out["error"]).toBe("eval_orchestration_exited_early");
    expect(out["ok"]).toBe(false);
    expect(out["latest_round"]).toBe("1-20261203");
  });

  it("S-基2 状态件说等放行：现状键是在等放行，说明不再是「尚无完成的评估轮」", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    writeWaitingState(seedOutputsOnly(root, runId));
    const out = await evalStatus(runId, cfg(root)) as Record<string, unknown>;
    expect(out["eval_state"]).toBe("waiting_for_release");
    expect(out["error"]).toBe("eval_orchestration_waiting_for_release");
    expect(out["note"]).not.toBe("尚无完成的评估轮");
    expect(String(out["note"])).toContain("等放行");
  });

  it("S-基3 编排还在跑（tmux 占位会话探活命中）：现状键是在跑，说明说评估正在跑", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    seedOutputsOnly(root, runId);
    // 占位编排会话照 evalInherit 的做法：经测试命名域前缀解析会话名，用毕杀掉
    const orchName = resolveLaunchSessionName(evalOrchSessionBase(runId));
    tmuxTest(`new-session -d -s ${orchName} "sleep 120"`);
    try {
      const out = await evalStatus(runId, cfg(root)) as Record<string, unknown>;
      expect(out["eval_state"]).toBe("running");
      expect(out["running"]).toBe(true);
      expect(String(out["note"])).toContain("在跑");
    } finally {
      tmuxTestOk(`kill-session -t ${orchName}`);
    }
  });

  it("S-基7 有轮目录、没状态件没失败块、编排不在：现状键是「停了、没结果」；说明照旧；用户面不再说「评估在跑或已出结果」", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    seedOutputsOnly(root, runId);
    const tool = evalToolOf(root, runId);
    const out = await tool.execute({ action: "status", run_id: runId }, { callId: "esb-s7" });
    expect(out["eval_state"]).toBe("stalled");
    // 说明照旧——evalStatusRounds 的两条既有断言靠这句
    expect(out["note"]).toBe("尚无完成的评估轮");
    const summary = out["user_summary"] as { conclusion: string; stage: string; next: string };
    expect(summary.stage).not.toContain("评估在跑或已出结果");
    expect(summary.stage).toContain("没在跑");
  });

  it("S-基4 失败现场的用户面三句：不再说「评估在跑或已出结果」，结论说没起来，阶段带 detail，下一步带 next_action 要点，零内部码", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    writeOrchBlock(seedOutputsOnly(root, runId));
    const tool = evalToolOf(root, runId);
    const out = await tool.execute({ action: "status", run_id: runId }, { callId: "esb-s4" });
    const summary = out["user_summary"] as { conclusion: string; stage: string; next: string };
    const all = `${summary.conclusion}${summary.stage}${summary.next}`;
    expect(all).not.toContain("评估在跑或已出结果");
    expect(summary.conclusion).toContain("没起来");
    expect(summary.stage).toContain("1200s");
    expect(summary.next).toContain("service.log");
    // F6 既有口径：三句都不含内部码原文
    expect(all).not.toContain("service_not_ready");
    expect(all).not.toContain("eval_orchestration_exited_early");
  });

  it("S-基5 失败态直投一次会话通知：正文说没起来并带 detail；同一次失败再查状态不重复投", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    writeOrchBlock(seedOutputsOnly(root, runId));
    const tool = evalToolOf(root, runId);
    const notices: Array<Record<string, unknown>> = [];
    const exec = { callId: "esb-s5", deferContext: (context: unknown) => { notices.push(context as Record<string, unknown>); } };
    await tool.execute({ action: "status", run_id: runId }, exec);
    expect(notices).toHaveLength(1);
    const notice = notices[0] as { role: string; source: { form: string; kind: string }; content: Array<{ text: string }> };
    expect(notice.role).toBe("user");
    expect(notice.source.form).toBe("notice");
    const text = notice.content[0]?.text ?? "";
    expect(text).toContain("没起来");
    expect(text).toContain("1200s");
    // 同一次失败（同轮目录同一失败块）再查一次——升级路径与直投路径共用去重，不重复投
    await tool.execute({ action: "status", run_id: runId }, exec);
    expect(notices).toHaveLength(1);
  });

  it("S-基6 不许再重试（attempts=2、retry_forbidden=true）：下一步说已失败两次、不再重试、交给用户决定", async () => {
    const root = tempRoot();
    const runId = freshRunId();
    writeOrchBlock(seedOutputsOnly(root, runId), { attempts: 2, retry_forbidden: true });
    const tool = evalToolOf(root, runId);
    const out = await tool.execute({ action: "status", run_id: runId }, { callId: "esb-s6" });
    const summary = out["user_summary"] as { conclusion: string; stage: string; next: string };
    expect(summary.next).toContain("两次");
    expect(summary.next).toContain("不再重试");
    expect(summary.next).toContain("交给用户决定");
  });
});

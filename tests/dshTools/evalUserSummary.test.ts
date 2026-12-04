/**
 * F6-a/F6-b 接线锚（atf_evaluate）：回执带 user_summary{conclusion,stage,next}；连续失败
 * 达 2 次回执带 escalate_to_user＋failure_count；升级时通知直接投进会话流（L 面）。
 * 走真实早退出口（adapter_path_missing——零产物零 python），不 mock pin。
 * 入口并一迁移：失败回执经抽出的评估启动执行体 executeEvalStart 制造（旧经工具 start
 * 分支）；回执加工层已抽成导出函数 decorateEvalReceipt（instrumentEvalOutcome 的
 * 「调原 execute 之后」体）——用例直接调它，不再按同一组成重拼（旧助手里的重拼与
 * 照录升级文案随之删除）。
 * 断言面与旧经工具回执逐键一致；status 查询成功出口仍走工具面（查询动作不退役）。
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildEvalTools, decorateEvalReceipt, executeEvalStart, evalUserSummaryOf } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { resetToolFailureCounts } from "../../packages/extensions/atf-tools/src/receiptSummary.js";

type Tool = { name: string; execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>> };

const roots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "f6-eval-summary-"));
  roots.push(root);
  return root;
};
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
beforeEach(() => { resetToolFailureCounts(); });

const evalCfgOf = (root: string): Parameters<typeof executeEvalStart>[1] =>
  ({ runsRoot: root, logDir: join(root, "logs"), kernelDir: join(root, "kernel") });

/** 启动链回执＋导出的加工函数（instrument 同一份——执行体产出回执，decorateEvalReceipt
 *  完成摘要/计数升级/通知投影，会话号照原用例的 exec 传）。 */
const evalStartOutcome = async (root: string, exec: unknown, args: Parameters<typeof executeEvalStart>[2]): Promise<Record<string, unknown>> =>
  decorateEvalReceipt(
    (await executeEvalStart({ get: () => undefined }, evalCfgOf(root), args, exec as { agent?: unknown; callId?: string; signal?: unknown })).receipt,
    args,
    exec,
  ) as Record<string, unknown>;

describe("F6 atf_evaluate：user_summary 与连续失败升级", () => {
  it("失败回执带三句话（业务语言、零内部码）；第 2 次连续失败升级并直投会话通知", async () => {
    const root = tempRoot();
    mkdirSync(join(root, "run-f6"), { recursive: true });
    const notices: Array<Record<string, unknown>> = [];
    const exec = { callId: "f6-1", deferContext: (context: unknown) => { notices.push(context as Record<string, unknown>); } };

    const first = await evalStartOutcome(root, exec, { run_id: "run-f6" });
    expect(first["error"]).toBe("adapter_path_missing");
    expect(first["escalate_to_user"]).toBeUndefined();
    const summary = first["user_summary"] as { conclusion: string; stage: string; next: string };
    expect(summary.conclusion).toContain("输入件");
    expect(summary.stage).not.toContain("adapter_path_missing"); // 零内部码
    expect(summary.next).toContain("补齐");
    expect(notices).toHaveLength(0); // 首次失败未升级——不打扰会话流

    const second = await evalStartOutcome(root, exec, { run_id: "run-f6" });
    expect(second["escalate_to_user"]).toBe(true);
    expect(second["failure_count"]).toBe(2);
    const escalatedSummary = second["user_summary"] as { next: string };
    // 批 5 3c:eval 恒强文案退役——本码(adapter_path_missing)按内核三分表判
    // self_heal=软文案(继续处理);需要人的码才「需要你介入」(receiptSummary 锚覆盖)。
    expect(escalatedSummary.next).not.toContain("需要你介入");
    // 升级文案必须点明「失败原因可见」（用户不用追问就知道去哪看）
    expect(escalatedSummary.next).toContain("失败原因");
    // L 面：升级即投影一条 form=notice 的 user/message
    expect(notices).toHaveLength(1);
    const notice = notices[0] as { role: string; source: { form: string; kind: string; summary: string }; content: Array<{ text: string }> };
    expect(notice.role).toBe("user");
    expect(notice.source.form).toBe("notice");
    expect(notice.source.kind).toBe("atf-notice");
    expect(notice.source.summary).toContain("输入件");
    // 通知正文含升级话术（失败原因可见）——L 面自带因果，不靠 agent 转述
    expect(notice.content[0]?.text ?? "").toContain("失败原因");
  });

  it("成功后计数清零（失败→失败→成功 后再失败不立即升级）", async () => {
    const root = tempRoot();
    mkdirSync(join(root, "run-f6"), { recursive: true });
    const exec = { callId: "f6-2" };
    await evalStartOutcome(root, exec, { run_id: "run-f6" });
    const second = await evalStartOutcome(root, exec, { run_id: "run-f6" });
    expect(second["escalate_to_user"]).toBe(true);
    // status 查询成功出口＝清零（空 run 也回执）——status 仍走工具面（查询动作不退役）
    const tools = buildEvalTools({ get: () => undefined }, evalCfgOf(root) as never) as unknown as Tool[];
    const tool = tools.find((entry) => entry.name === "atf_evaluate");
    if (tool === undefined) throw new Error("atf_evaluate 未挂载");
    const status = await tool.execute({ action: "status", run_id: "run-f6" }, exec);
    expect(status["user_summary"]).toBeDefined();
    const after = await evalStartOutcome(root, exec, { run_id: "run-f6" });
    expect(after["escalate_to_user"]).toBeUndefined();
  });
});

describe("F6 evalUserSummaryOf：码→业务话映射", () => {
  it("成功/失败/未知码都给三句且不含码原文", () => {
    const ok = evalUserSummaryOf({ started: true }, true);
    expect(ok.conclusion).toBe("评估已启动");
    expect(ok.stage).toContain("后台");
    const drift = evalUserSummaryOf({ error: "eval_template_drift" }, false);
    expect(drift.conclusion).toContain("模板骨架");
    expect(drift.conclusion).not.toContain("eval_template_drift");
    const unknown = evalUserSummaryOf({ error: "something_new" }, false);
    expect(unknown.conclusion).toContain("没有启动成功");
    expect(unknown.conclusion).not.toContain("something_new");
  });
});

/** D271 eval:训练完成 watcher——轮已闭场景的 wake(1109-6 实锚:agent 训完前
结束轮次,status 轮询侧 wake 永不触发;watcher 挂 launch 生命周期,不依赖轮存活)。

- 端到端:launch 成功注册 watcher→模拟轮次关闭(无轮询)→completion.json 落盘
  →断言 followup 唤醒被触发(1109-6 RED 形态:现无 watcher 即永不触发)。
- 防御:轮次关闭+超时未完成→watcher 静默清理不唤醒(不虚报)。
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { registerCompletionWake } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { writeTrainingStartedAt } from "@atf/dsh-atf-core";

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("D271 训练完成 watcher（轮已闭场景 wake）", () => {
  it("完成文件落盘→followup 唤醒触发（不依赖 status 轮询）", async () => {
    const dir = mkdtempSync(join(tmpdir(), "d271-ok-"));
    dirs.push(dir);
    mkdirSync(join(dir, "training"), { recursive: true });
    const calls: unknown[] = [];
    const exec = { agent: { followup: (m: unknown) => { calls.push(m); } } };
    const stop = registerCompletionWake(dir, exec, 10, 1);
    // 模拟训练完成:completion.json 落盘(D50 锚,training/completion.json)
    writeFileSync(join(dir, "training", "completion.json"), JSON.stringify({ status: "ok" }), "utf-8");
    await new Promise((r) => setTimeout(r, 120));
    stop();
    expect(calls.length).toBeGreaterThanOrEqual(1);
    const msg = JSON.stringify(calls[0]);
    expect(msg).toContain("训练已完成");
  });

  it("超时未完成→watcher 静默清理,不虚报唤醒", async () => {
    const dir = mkdtempSync(join(tmpdir(), "d271-timeout-"));
    dirs.push(dir);
    const calls: unknown[] = [];
    const exec = { agent: { followup: (m: unknown) => { calls.push(m); } } };
    const stop = registerCompletionWake(dir, exec, 10, 1); // maxMinutes=1 → 10ms 间隔下按比例换算仍远超
    await new Promise((r) => setTimeout(r, 60));
    stop();
    expect(calls.length).toBe(0);
  });
});

describe("285 条——失败叫醒凭终态事实（探测被拒不挡叫、无终态不叫）", () => {
  it("探测被拒（refused——产品闭包按存亡未知答 true）＋完成记录 failed 晚于启动锚 → followup 触发（凭终态事实，不看探测）", async () => {
    const dir = mkdtempSync(join(tmpdir(), "d271-failed-refused-"));
    dirs.push(dir);
    mkdirSync(join(dir, "training"), { recursive: true });
    writeTrainingStartedAt(dir, "2026-12-01T02:00:00.000Z");
    const calls: unknown[] = [];
    const exec = { agent: { followup: (m: unknown) => { calls.push(m); } } };
    const stop = registerCompletionWake(dir, exec, 10, 1, () => true); // 探测被拒——产品闭包对 refused 答 true（存亡未知按活着）
    writeFileSync(join(dir, "training", "completion.json"), `${JSON.stringify({
      status: "failed", exit_code: 1, checkpoint: null,
      started: "2026-12-01T02:00:00.000Z", finished: "2026-12-01T02:01:00.000Z",
    })}\n`, "utf-8");
    await new Promise((r) => setTimeout(r, 80));
    stop();
    expect(calls.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(calls[0])).toContain("训练已退出");
    expect(JSON.stringify(calls[0])).toContain("退出码 1");
  });

  it("探测被拒（refused→true）＋exit.code 非零（完成记录不在）→ followup 触发", async () => {
    const dir = mkdtempSync(join(tmpdir(), "d271-exit-refused-"));
    dirs.push(dir);
    mkdirSync(join(dir, "training"), { recursive: true });
    writeTrainingStartedAt(dir, "2026-12-01T02:00:00.000Z");
    writeFileSync(join(dir, "training", "exit.code"), "137\n", "utf-8");
    const calls: unknown[] = [];
    const exec = { agent: { followup: (m: unknown) => { calls.push(m); } } };
    const stop = registerCompletionWake(dir, exec, 10, 1, () => true); // 探测被拒——产品闭包对 refused 答 true（存亡未知按活着）
    await new Promise((r) => setTimeout(r, 80));
    stop();
    expect(calls.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(calls[0])).toContain("退出码 137");
  });

  it("探测被拒（refused→true）＋无终态事实（无完成记录、exit.code 缺席）→ 不叫（fail-closed 保留）", async () => {
    const dir = mkdtempSync(join(tmpdir(), "d271-noterm-refused-"));
    dirs.push(dir);
    mkdirSync(join(dir, "training"), { recursive: true });
    writeTrainingStartedAt(dir, "2026-12-01T02:00:00.000Z");
    const calls: unknown[] = [];
    const exec = { agent: { followup: (m: unknown) => { calls.push(m); } } };
    const stop = registerCompletionWake(dir, exec, 10, 1, () => true); // 探测被拒——产品闭包对 refused 答 true（存亡未知按活着）
    await new Promise((r) => setTimeout(r, 80));
    stop();
    expect(calls).toHaveLength(0);
  });
});

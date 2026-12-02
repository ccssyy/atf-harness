import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { excerptTrainingLog, sliceTrainingLog } from "@atf/dsh-atf-core";

const LOGS_DIR = join(import.meta.dirname, "..", "..", "fixtures", "training-logs");

describe("trainingLogExcerpt 纯函数（日志截取与切片）", () => {
  it("32 KB 边界两侧：<=32768 走 whole，>32768 走 excerpt", () => {
    const exact = "a".repeat(32_768);
    const rWhole = excerptTrainingLog(exact);
    expect(rWhole.mode).toBe("whole");
    expect(rWhole.total_bytes).toBe(32_768);
    expect(rWhole.total_lines).toBe(1);
    if (rWhole.mode === "whole") expect(rWhole.whole).toBe(exact);

    const over = "a".repeat(32_769);
    const rExcerpt = excerptTrainingLog(over);
    expect(rExcerpt.mode).toBe("excerpt");
    expect(rExcerpt.total_bytes).toBe(32_769);
  });

  it("无报错行：不返回 error_section，note 写明日志里没有找到报错行", () => {
    const lines = Array.from({ length: 600 }, (_, i) => `step ${String(i + 1)} normal training progress ok ` + "x".repeat(60));
    const res = excerptTrainingLog(lines.join("\n") + "\n");
    expect(res.mode).toBe("excerpt");
    if (res.mode === "excerpt") {
      expect(res.error_section).toBeUndefined();
      expect(res.note).toContain("日志里没有找到报错行");
      expect(res.tail.lines.length).toBeGreaterThan(0);
    }
  });

  it("报错段超封顶时保留头部（真实 2 卡崩溃日志：报错段带行号约 17 KB）", () => {
    const text = readFileSync(join(LOGS_DIR, "crash-2cards-default-deepspeed.train-stdout.log"), "utf8");
    const res = excerptTrainingLog(text);
    expect(res.mode).toBe("excerpt");
    expect(res.total_lines).toBe(595);
    if (res.mode === "excerpt") {
      expect(res.error_section).toBeDefined();
      expect(res.error_section!.from_line).toBe(431);
      expect(res.error_section!.to_line).toBeLessThan(595);
      // 保留头部：首错第 446 行及其前 15 行上下文均在
      expect(res.error_section!.lines.some((l) => l.line === 446 && l.text.includes("Traceback"))).toBe(true);
      expect(res.note).toContain("报错段超过封顶，只留前段");
      // 尾部仍由 tail 兜底
      expect(res.tail.to_line).toBe(595);
    }
  });

  it("关键词行先去掉 error_section 与 tail 里的行，再按 60 行封顶", () => {
    const lines: string[] = [];
    // 前 80 行都命中关键词（CUDA）且不在 error/tail 内
    for (let i = 1; i <= 80; i += 1) {
      lines.push(`line ${String(i)} CUDA memory init ` + "k".repeat(400));
    }
    // 中间 30 行普通填充，再加报错行（带 CUDA 关键词，应被 error_section 吞掉而不进 keyword_lines）
    for (let i = 81; i <= 110; i += 1) lines.push(`pad ${String(i)} ` + "p".repeat(300));
    lines.push("RuntimeError: CUDA out of memory at step 1");
    for (let i = 112; i <= 150; i += 1) lines.push(`after ${String(i)} ` + "q".repeat(300));
    // 尾部也带关键词（loss），应被 tail 覆盖而不进 keyword_lines
    lines.push("final loss=1.234 rank=0");

    const res = excerptTrainingLog(lines.join("\n") + "\n");
    expect(res.mode).toBe("excerpt");
    if (res.mode === "excerpt") {
      const excluded = new Set<number>([
        ...(res.error_section?.lines.map((l) => l.line) ?? []),
        ...res.tail.lines.map((l) => l.line),
      ]);
      expect(res.keyword_lines.length).toBe(60);
      for (const kw of res.keyword_lines) {
        expect(excluded.has(kw.line)).toBe(false);
      }
      // 行号严格升序
      for (let i = 1; i < res.keyword_lines.length; i += 1) {
        expect(res.keyword_lines[i]!.line).toBeGreaterThan(res.keyword_lines[i - 1]!.line);
      }
      expect(res.note).toMatch(/关键词命中 \d+ 行，只列前 60 行/);
    }
  });

  it("含 \\r 的进度条行不另算一行", () => {
    const text = "0%|          | 0/10\r50%|#####     | 5/10\r100%|##########| 10/10\nsecond line\n";
    const res = excerptTrainingLog(text);
    expect(res.total_lines).toBe(2);
    const sliced = sliceTrainingLog(text, { range: { from: 1, to: 2 } });
    expect(sliced.total_lines).toBe(2);
    expect(sliced.lines).toHaveLength(2);
    expect(sliced.lines[0]?.line).toBe(1);
    expect(sliced.lines[0]?.text).toContain("\r");
    expect(sliced.lines[1]?.text).toBe("second line");
  });

  it("sliceTrainingLog：区间越界夹到首尾、起止颠倒交换并在 note 写明、grep 区分大小写", () => {
    const text = Array.from({ length: 10 }, (_, i) => `Line-${String(i + 1)} ${i === 4 ? "NCCL init" : "nccl lower"}`).join("\n") + "\n";

    const swapped = sliceTrainingLog(text, { range: { from: 8, to: 5 } });
    expect(swapped.mode).toBe("range");
    expect(swapped.lines.map((l) => l.line)).toEqual([5, 6, 7, 8]);
    expect(swapped.note).toContain("交换");

    const clamped = sliceTrainingLog(text, { range: { from: 0, to: 50 } });
    expect(clamped.mode).toBe("range");
    expect(clamped.lines).toHaveLength(10);
    expect(clamped.lines[0]?.line).toBe(1);
    expect(clamped.lines[9]?.line).toBe(10);
    expect(clamped.note).toContain("越界");

    const grepped = sliceTrainingLog(text, { grep: "NCCL" });
    expect(grepped.mode).toBe("grep");
    expect(grepped.lines.map((l) => l.line)).toEqual([5]);
  });
});

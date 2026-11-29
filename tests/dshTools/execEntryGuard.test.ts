/**
 * 执行入口清单守卫（P0 追加批——M-C11/M-C12；「无机检，不立规」）。
 *
 * 机器半对账：跑与清单同一份扫描逻辑（execEntryScan.ts），与
 * tests/dshTools/execEntryInventory.json 的 machine.files 逐字比对——
 * 新增子进程调用点没登记 → 红并指出文件；调用点已删/改名（清单里多了）→ 红提示更新。
 * 入口防误删：必备入口名必须全部出现在清单 entries 里（2026-11-29：「启动执行」与
 * 「联合训练」两个入口退役，自必备清单去掉——训练启动只剩 atf_run_training 一个入口）。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanChildProcessFiles } from "./execEntryScan.js";

const repoRoot = process.cwd();
const inventory = JSON.parse(
  readFileSync(join(repoRoot, "tests", "dshTools", "execEntryInventory.json"), "utf8"),
) as {
  machine: { files: Array<{ file: string; triggers: string[] }> };
  entries: Array<{ entry: string }>;
};

/** 必备入口（逐字——防清单人工半被误删）。 */
const REQUIRED_ENTRIES = [
  "vendor bash（禁用中）",
  "atf_run_training",
  "atf_quantize_annotations",
  "atf_pipeline_stage",
  "atf_evaluate",
  "atf-ui 服务端显存不足时的自动降档重发",
  "晋升复现命令",
] as const;

describe("执行入口清单与守卫（P0 追加批）", () => {
  it("M-C11 扫描结果与清单机器半逐字一致（守卫即重跑）", () => {
    const scanned = scanChildProcessFiles(repoRoot);
    const listed = inventory.machine.files;
    const scannedFiles = new Set(scanned.map((entry) => entry.file));
    const listedFiles = new Set(listed.map((entry) => entry.file));
    // 清单里缺了（新增调用点没登记）→ 指出文件
    const unregistered = scanned.filter((entry) => !listedFiles.has(entry.file));
    expect(unregistered, `新增子进程调用点未登记进 execEntryInventory.json：${unregistered.map((entry) => entry.file).join("、")}——把该文件补进 machine.files（triggers 照扫描输出）`).toEqual([]);
    // 清单里多了（调用点已被删或改了名）→ 提示更新
    const stale = listed.filter((entry) => !scannedFiles.has(entry.file));
    expect(stale, `清单里的调用点已不存在（文件被删或不再引用 node:child_process）：${stale.map((entry) => entry.file).join("、")}——从 machine.files 移除`).toEqual([]);
    // 逐字一致（含 triggers 集合）
    expect(scanned).toEqual(listed);
  });

  it("M-C12 必备入口全部在清单 entries 里（防误删）", () => {
    const names = new Set(inventory.entries.map((entry) => entry.entry));
    const missing = REQUIRED_ENTRIES.filter((name) => !names.has(name));
    expect(missing, `清单人工半缺入口：${missing.join("、")}`).toEqual([]);
  });
});

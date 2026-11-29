/**
 * 执行入口清单·扫描器（P0 追加批——M-C11/M-C12 的机器半；清单与守卫共用同一份逻辑）。
 *
 * 「子进程调用点」的判定（文件级单位）：产品源码文件内容含 `node:child_process` 字样即
 * 登记——覆盖静态 import、`await import("node:child_process")` 动态引入与 require 三种
 * 形态（仓内全部为前两种）。经 tmux 起命令的底座也是 child_process 的 execSync/execFile
 * （tmuxLiveness/trainObsSync/trainingFace），同样被该字样覆盖。
 * triggers＝从 import 行提取的函数名集合；动态引入记 dynamic-import。
 *
 * 重跑命令：node tests/dshTools/execEntryScan.ts（打印 { files: [...] }）——
 * 与 tests/dshTools/execEntryInventory.json 的 machine.files 逐字比对即「重跑一致」。
 * 守卫：npx vitest run tests/dshTools/execEntryGuard.test.ts（同一扫描逻辑对账）。
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** 扫描根（产品代码；测试在 tests/ 不在根内，另按文件名排除包内测试）。冒烟脚本
 *  （src/ 下 smoke*.js）不排除——它们会起子进程，登记进清单并注明「开发期脚本」。 */
const SCAN_ROOTS = ["packages/extensions", "src"];
/** 目录段排除（任务书：vendor、node_modules、dist、src/core/generated）。 */
const EXCLUDED_DIR_PARTS = new Set(["vendor", "node_modules", "dist", "generated"]);
/** 源文件扩展名——.js/.mjs/.cjs 一并纳入：src/ 下的旧编译物仍被跟踪、仍可被 node 直接运行。 */
const SOURCE_FILE_RE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
/** 文件排除：测试（包内测试与入库的旧编译物测试）。 */
const EXCLUDED_FILE_RE = /\.(?:test|spec)\.[a-z]+$/;
/** 起子进程能力的标记字样。 */
const MARKER = "node:child_process";

export interface ExecEntryFile {
  /** 仓根相对路径（正斜杠，不含行号）。 */
  file: string;
  /** 该文件引人的 child_process 函数名集合（动态引入＝dynamic-import）。 */
  triggers: string[];
}

const listSourceFiles = (dir: string, acc: string[] = []): string[] => {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc; // 根不存在（如无 src 的裁剪装配）＝空集
  }
  for (const entry of entries) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIR_PARTS.has(entry.name)) continue;
      listSourceFiles(abs, acc);
    } else if (entry.isFile() && SOURCE_FILE_RE.test(entry.name) && !EXCLUDED_FILE_RE.test(entry.name)) {
      acc.push(abs);
    }
  }
  return acc;
};

const triggersOf = (text: string): string[] => {
  const names = new Set<string>();
  for (const m of text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']node:child_process["']/g)) {
    for (const piece of m[1]!.split(",")) {
      const name = piece.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]?.trim() ?? "";
      if (name !== "") names.add(name);
    }
  }
  if (new RegExp(`import\\s*\\(\\s*["']${MARKER}["']\\s*\\)`).test(text)) names.add("dynamic-import");
  return [...names].sort();
};

export const scanChildProcessFiles = (repoRoot: string): ExecEntryFile[] => {
  const files: ExecEntryFile[] = [];
  for (const root of SCAN_ROOTS) {
    for (const abs of listSourceFiles(join(repoRoot, root))) {
      const text = readFileSync(abs, "utf8");
      // 含字样即登记：默认导入、命名空间导入等形态也逃不掉（triggers 只认命名导入行，提不到＝空数组）。
      if (!text.includes(MARKER)) continue;
      files.push({ file: relative(repoRoot, abs).split(sep).join("/"), triggers: triggersOf(text) });
    }
  }
  return files.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
};

// 直接运行（node tests/dshTools/execEntryScan.ts）＝重跑出清单的机器半。
if (process.argv[1] !== undefined && process.argv[1].endsWith("execEntryScan.ts")) {
  console.log(JSON.stringify({ files: scanChildProcessFiles(process.cwd()) }, null, 1));
}

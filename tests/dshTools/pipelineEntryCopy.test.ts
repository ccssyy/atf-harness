/**
 * P-基21／P-基22／P-基23（任务书 20261204-pipeline-entry-merge）——指路与叫醒文案判据
 * （源码 grep 用例；实现 P-修11 落地后转绿）。
 *
 * 判据先行：未改码时应红的是前三条＋P-基22 两条；两条「回归锚」现状绿。
 *
 * 三层判据（封闭词表来源＝P-拓1 清单里「要改」各行的启动指路原文，逐条对行；行号取
 * 2026-12-04 状态查询片合并后的工作区实锚，grep 可复现）：
 *   ①pipelineFace.ts／prelaunchFace.ts 非注释行不再出现三个专用工具名与「用「启动训练」启动」
 *     （prelaunchFace:19 是注释、登记范围外；pipelineFace:52 同）；
 *   ②trainingFace.ts 里「要改」各处的启动指路原文消失（封闭词表逐条）；
 *   ③packages/extensions/、src/、deploy/verify/ 全目录扫描同一词表——注释行豁免
 *     （历史注释登记不改的两行：deploy/profiles/web/cordis.patch.template.yml:90、
 *     src/core/workspace/scratchExec.ts:32——都是注释，本就落在豁免内，此处再显式登记）。
 *   测试文件（*.test.*、smoke_*）不在扫描范围；channel／rehearsal 的拦截逻辑代码是
 *   P-修16／P-修17 自己的面，词表里没有它们的形态，不会被误伤。
 *
 * 「重推 start」类两条（主会话 2026-12-04 裁定纳入——任务书 P-拓1 同类拓扑枚举闭合，调查
 * 漏了的同类实例）：启动动作退役后「重推 start／重推 atf_evaluate start」的说法失效，
 * 应改指「再调一次本段」或按段推进的对应段。裁定点名的七行＝trainingFace:2456、:2465、
 * :3389、:3412、:3868、:4034、:4124（后两行在启动评估执行体里——执行体抽成导出函数
 * 保留，文案仍要改）；同一词面自然覆盖的同类行还有 :3713（atf_evaluate 工具描述，随
 * P-修9 改写）与 :4133、:4134（启动评估执行体的编排失败回执，同类应改）——都是要改的
 * 文案，不是误伤；保留文案（diagnose／action=status／模型发布指针／预设 diagnose 句）
 * 对这两条词零命中。
 *
 * 回归锚（现状绿）：
 *   - 指向 diagnose 与 action=status 的文案保留（P-修11「指向诊断动作与状态查询的文案保留」）；
 *   - 状态查询 next_steps 里指向模型发布的那半句保留（P-修11）；
 *   - P-基23 后半：「模型发布仍是独立治理点」的说法保留。
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const repoFile = (rel: string): string => readFileSync(join(process.cwd(), rel), "utf8");

/** 注释行豁免：TS 行注释／块注释体／yml-sh 注释。行内尾注释不算注释行（是代码行）。 */
const isCommentLine = (line: string): boolean => {
  const trimmed = line.trimStart();
  return trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("#");
};

/** P-拓1「要改」各处的启动指路原文（封闭词表；grep 实锚见各条 row 注记）。 */
const LAUNCH_COPY_PHRASES: ReadonlyArray<{ row: string; phrase: string }> = [
  { row: "P-修9 trainingFace:1404 atf_run_training 对外说明（整段在教 action=start）", phrase: "action=start 校验" },
  { row: "P-修9 trainingFace:1409 action 参数枚举说明（start=放行后启动训练）", phrase: "start=放行后启动训练" },
  { row: "P-修11 trainingFace:1633 训练完成 next_steps 指向 atf_evaluate start", phrase: "已可直接用于 atf_evaluate start" },
  { row: "P-修11 trainingFace:2467 与 :2543 状态查询 next_steps 指向坏例分析工具（未完轮／完成轮两分支）", phrase: "坏例分析（atf_analyze_badcases）" },
  { row: "P-修11 trainingFace:2548 analyze_guidance 指向坏例分析工具", phrase: "可调 atf_analyze_badcases" },
  { row: "P-基22 trainingFace:258 与 :3540 训练完成叫醒（出评估决策卡）", phrase: "出评估决策卡" },
  { row: "P-基22 trainingFace:3540 叫醒自称 trainer_state 终态（与实现不符）", phrase: "trainer_state 终态" },
  { row: "P-修11 pipelineFace:4418 启动件缺席指路（用「启动训练」启动＋点名专用工具）", phrase: "用「启动训练」启动" },
  { row: "防御位：任务书 P-基21 的例句形态（现状无命中）", phrase: "用 atf_run_training 启动" },
  { row: "P-拓1 闭合（主会话裁定 2026-12-04）trainingFace:2456/:2465/:3389/:3412/:3868/:4124——「重推 start」类指路（另自然覆盖同类 :3713 工具描述随 P-修9、:4133/:4134 执行体回执）；start 退役后应指「再调一次本段」或按段推进的对应段", phrase: "重推 start" },
  { row: "P-拓1 闭合（主会话裁定 2026-12-04）trainingFace:4034 启动评估执行体——「重推 atf_evaluate start 重走确认链」", phrase: "重推 atf_evaluate start" },
];

const hitLines = (source: string, phrase: string): number[] =>
  source.split("\n").reduce<number[]>((acc, line, index) => {
    if (line.includes(phrase)) acc.push(index + 1);
    return acc;
  }, []);

describe("P-基21 指路不再点名三个专用工具的启动，都指按段推进的下一段", () => {
  it("P-基21① pipelineFace／prelaunchFace 非注释行不再出现三个专用工具名与「用「启动训练」启动」（现状 :4418、:62、:173——红）", () => {
    const violations: string[] = [];
    for (const rel of ["packages/extensions/atf-tools/src/pipelineFace.ts", "packages/extensions/atf-tools/src/prelaunchFace.ts"]) {
      const lines = repoFile(rel).split("\n");
      lines.forEach((line, index) => {
        if (isCommentLine(line)) return;
        if (/atf_run_training|atf_evaluate|atf_analyze_badcases|用「启动训练」启动/.test(line)) {
          violations.push(`${rel}:${index + 1} ${line.trim().slice(0, 90)}`);
        }
      });
    }
    expect(violations, `\n${violations.join("\n")}`).toEqual([]);
  });

  it("P-基21② trainingFace「要改」各处的启动指路原文消失（封闭词表逐条；现状全在——红）", () => {
    const source = repoFile("packages/extensions/atf-tools/src/trainingFace.ts");
    const violations = LAUNCH_COPY_PHRASES
      .filter(({ phrase }) => source.includes(phrase))
      .map(({ row, phrase }) => `${row}——「${phrase}」仍在`);
    expect(violations, `\n${violations.join("\n")}`).toEqual([]);
  });

  it("P-基21③ packages/extensions、src、deploy/verify 全目录无启动指路词表命中（现状 trainingFace 多处＋pipelineFace:4418——红）", () => {
    const phrases = LAUNCH_COPY_PHRASES.map(({ phrase }) => phrase);
    const violations: string[] = [];
    const roots = ["packages/extensions", "src", "deploy/verify"];
    const extensions = new Set([".ts", ".tsx", ".mts", ".js", ".mjs", ".yml", ".yaml", ".md", ".py", ".sh", ".json"]);
    const skipDirs = new Set(["node_modules", "vendor", "dist", "lib", "__pycache__", ".git", ".worktrees"]);
    // 登记不改（历史注释，P-拓1）：两行都是注释，本就在注释豁免内；文件级跳过再登记一遍。
    const registeredHistorical = new Set([
      join(process.cwd(), "deploy/profiles/web/cordis.patch.template.yml"),
      join(process.cwd(), "src/core/workspace/scratchExec.ts"),
    ]);
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (!skipDirs.has(entry)) walk(full);
          continue;
        }
        if (!extensions.has(entry.slice(entry.lastIndexOf(".")))) continue;
        if (entry.includes(".test.") || entry.startsWith("smoke_")) continue;
        if (registeredHistorical.has(full)) continue;
        const lines = readFileSync(full, "utf8").split("\n");
        lines.forEach((line, index) => {
          if (isCommentLine(line)) return;
          for (const phrase of phrases) {
            if (line.includes(phrase)) violations.push(`${full.slice(process.cwd().length + 1)}:${index + 1} 「${phrase}」`);
          }
        });
      }
    };
    for (const root of roots) walk(join(process.cwd(), root));
    expect(violations, `\n${violations.join("\n")}`).toEqual([]);
  });

  it("回归锚：指向 diagnose 与 action=status 的文案保留（现状绿——P-修11 保留语义）", () => {
    const trainingFace = repoFile("packages/extensions/atf-tools/src/trainingFace.ts");
    const presets = [
      repoFile("packages/extensions/atf-ui/presets/atf-training.patch.yml"),
      repoFile("packages/extensions/atf-ui/presets/atf-unattended.patch.yml"),
    ];
    expect(trainingFace).toContain("用 atf_run_training 的 action=diagnose 取失败诊断材料");
    expect(trainingFace).toContain("用 atf_evaluate status 查");
    expect(presets[0]).toContain("先调「启动训练」的 diagnose 动作取失败诊断材料");
    expect(presets[1]).toContain("先调「启动训练」的 diagnose 动作取失败诊断材料");
  });

  it("回归锚：状态查询 next_steps 指向模型发布的那半句保留（现状绿——P-修11）", () => {
    expect(repoFile("packages/extensions/atf-tools/src/trainingFace.ts")).toContain("模型发布（atf_publish_model）");
  });
});

describe("P-基22 两处训练完成叫醒的文案指按段推进", () => {
  it("P-基22 两处叫醒文本含「按段推进」与 checkpoint_eval，不含「出评估决策卡」「trainer_state 终态」（现状两处都旧文案——红）", () => {
    const source = repoFile("packages/extensions/atf-tools/src/trainingFace.ts");
    const wakes = [...source.matchAll(/训练已完成[^"'`\n]*/g)].map((match) => match[0]);
    expect(wakes.length, `应有两处训练完成叫醒（registerCompletionWake 与终态回流），实取 ${wakes.length} 处：\n${wakes.join("\n")}`).toBeGreaterThanOrEqual(2);
    const violations: string[] = [];
    wakes.forEach((wake, index) => {
      if (!wake.includes("按段推进")) violations.push(`叫醒#${index + 1} 缺「按段推进」：${wake}`);
      if (!wake.includes("checkpoint_eval")) violations.push(`叫醒#${index + 1} 缺 checkpoint_eval 段名：${wake}`);
      if (wake.includes("出评估决策卡")) violations.push(`叫醒#${index + 1} 仍在说「出评估决策卡」`);
      if (wake.includes("trainer_state 终态")) violations.push(`叫醒#${index + 1} 仍在说「trainer_state 终态」`);
    });
    expect(violations, `\n${violations.join("\n")}`).toEqual([]);
  });

  it("P-基22 补断言（主会话裁定 2026-12-04）：trainTerminalNoticeOf 的 next 指按段推进评估段——含「按段推进」与 checkpoint_eval、不含 atf_evaluate（现状指向 atf_evaluate——红）", () => {
    const source = repoFile("packages/extensions/atf-tools/src/trainingFace.ts");
    const lines = source.split("\n");
    // 定位锚＝trainTerminalNoticeOf 的终态结论句（唯一，grep 实锚 :3479）；行窗口只罩
    // conclusion/stage/next 三行——实现重写该函数时若锚失效，按新形态更新锚。
    const anchor = lines.findIndex((line) => line.includes("训练进程已结束"));
    expect(anchor, "trainTerminalNoticeOf 终态结论句「训练进程已结束」未找到——定位锚失效，按实现后的形态更新锚").toBeGreaterThanOrEqual(0);
    const window = lines.slice(anchor, anchor + 6).join("\n");
    const violations: string[] = [];
    if (!window.includes("按段推进")) violations.push("训练终态通知 next 缺「按段推进」（训练完成后的下一步该指按段推进的评估段）");
    if (!window.includes("checkpoint_eval")) violations.push("训练终态通知 next 缺 checkpoint_eval 段名");
    if (window.includes("atf_evaluate")) violations.push("训练终态通知 next 仍点名 atf_evaluate（专用工具的启动动作已退役）");
    expect(violations, `\n${violations.join("\n")}；窗口原文：\n${window}`).toEqual([]);
  });
});

describe("P-基23 人设里「training_run 为断点段」的说法不再成立", () => {
  const presetRels = [
    "packages/extensions/atf-ui/presets/atf-training.patch.yml",
    "packages/extensions/atf-ui/presets/atf-unattended.patch.yml",
  ];

  it("P-基23 两份预设的 system prompt 里没有「断点段」（现状 training_run 为断点段——红）", () => {
    const violations: string[] = [];
    for (const rel of presetRels) {
      for (const line of hitLines(repoFile(rel), "断点段")) {
        violations.push(`${rel}:${line} 含「断点段」`);
      }
    }
    expect(violations, `\n${violations.join("\n")}`).toEqual([]);
  });

  it("P-基23 后半（回归锚）：「模型发布仍是独立治理点」的说法保留（现状绿）", () => {
    for (const rel of presetRels) {
      expect(repoFile(rel), `${rel} 缺「仍是独立治理点」`).toContain("仍是独立治理点");
    }
  });
});

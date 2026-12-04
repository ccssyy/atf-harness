/**
 * 入口并一·判据先行——第 16 段（坏例分析）与第 17 段（迭代建议）的「按段推进」分支。
 *
 * 任务书 docs/task-briefs/20261204-pipeline-entry-merge.md C1 的 P-基12 到 P-基18；
 * C2 的 P-修8（后四段分支）与 P-修10（建议卡）。回执键名与取值照实施记录第二节
 * 「两仓的约定」：next_stage／badcase_outputs／proposal_path／badcase_excerpt／
 * started／card_shown／card_answer，界面侧参数 proposal，建议文件来源标记
 * `<!-- atf-proposal source=model run=<任务号> ts=<时间> -->`（第一行）。
 *
 * 判据只落用户可见面：回执键、建议卡（问题 id 前缀／卡面全文／三选项）、产物文件
 * （report.md／viewer.html／iteration-recommendations.md 及其首行）。内核段方法用替身
 * 脚本顶替（照 pipelineStageFacts.test.ts 的打桩形态）：替身按**实现后的判据**裁段
 * （第 16 段报告双件、第 17 段建议文件＋来源标记首行），事实键放 results[0].raw_response
 * ——与真内核 summary() 的文档形态同构（码只在 results[0].reason_codes 条目里，现状
 * 回执顶层不带 reason_codes，断言红——判据钉 harness 把 results[0].reason_codes 平铺
 * 到回执顶层的动作，不给替身文档加顶层键）。替身会话号用 randomUUID()。
 *
 * 第 16 段分支要调的内核联合分析入口照 atf_analyze_badcases 现在调的同一命令
 * （run_joint_analysis.py --run <任务目录> --output-dir <run>/analysis）。联合分析按
 * 实现方案的装配时注入形态走 buildPipelineTool 第 4 参（deps.runJointAnalysis，真身是
 * executeJointAnalysis）——夹具直接注入替身函数：按注入点契约收 { run_id, workspace_path }、
 * 解析 legacy 落点后以真链同款命令行调替身脚本。替身联合入口按真链行为裁：真脚本在
 * 评估标签缺席时 fail-closed 非零退出（joint_slot_labels_missing），有完成评估轮才落
 * report/report.md 与 viewer/viewer.html——所以 P-基12②（无评估产物）实现后走到
 * 「分析跑不成→重判仍阻断」，P-基13（评估完成）走到「分析落盘→重判通过」。
 *
 * 现状（按段推进对这两段零处理）上本文件全部应红，每条红都是断言失败：
 * 回执缺新键／卡没出／产物没落盘／联合分析没被调。
 */
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildPipelineTool } from "../../packages/extensions/atf-tools/src/pipelineFace.js";

type ExecuteLike = (args: Record<string, unknown>, exec: unknown) => Promise<Record<string, unknown>>;
type ToolCtx = { get(service: string): unknown };

/**
 * buildPipelineTool 第 4 参＝装配注入的执行体（本文件只用到 runJointAnalysis——第 16 段
 * 分支的联合分析入口；返回形态照执行体约定 { receipt }）。经 unknown 转型避开
 * PipelineStageDeps 全量签名（startTraining/startEvaluation 不在本文件夹具面）。
 */
const buildPipeline = buildPipelineTool as unknown as (
  ctx: ToolCtx,
  command: string,
  timeoutMs: number,
  deps?: {
    runJointAnalysis?: (args: { run_id?: string; workspace_path?: string }, exec: unknown) =>
      Promise<{ receipt: Record<string, unknown> }>;
  },
) => { execute: ExecuteLike };

const tempRoots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "pem-badcase-"));
  tempRoots.push(root);
  return root;
};
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** 会话号每次全新（绑定账本跨运行留痕，复用会话号会带出上次运行的事实）。 */
const execOf = (): unknown => ({ callId: `call-${randomUUID()}`, agent: { session: { id: randomUUID() } } });

/** 基础 ctx：审批直通（ADR-0022 段审批轴已退役，仅留痕）；extra 按服务名叠加。 */
const ctxOf = (extra: Record<string, unknown> = {}): ToolCtx => ({
  get: (service: string) => {
    if (service === "approval") return { request: async () => "allowed-once" };
    return extra[service];
  },
});

/** 无人值守档的会话投影：sandbox=danger-full-access + 预设 atf-unattended（permissionTierOf 判据）。 */
const unattendedProjections = {
  stateOf: (_session: unknown, key: string) =>
    key === "sandboxMode" ? "danger-full-access" : key === "agentPreset" ? "atf-unattended" : undefined,
};

type ProposalAnswer = "adopt" | "revise" | "reject";
const PROPOSAL_ANSWER_LABEL: Record<ProposalAnswer, string> = { adopt: "采纳", revise: "改一改再出", reject: "先不采纳" };

interface ProposalCard {
  /** 供 ctxOf 叠加的 userQuestions 服务。 */
  service: unknown;
  ctx: ToolCtx;
  asked: () => number;
  lastQuestion: () => { id?: string; detail?: string; optionLabels: string[] };
}

/** 建议卡替身：记录卡面（问题 id/detail/选项），按给定选项作答（custom 可带自由输入）。 */
const proposalCardCtx = (answer: ProposalAnswer, custom?: string): ProposalCard => {
  let count = 0;
  let last: { id?: string; detail?: string; optionLabels: string[] } = { optionLabels: [] };
  const service = {
    ask: async (payload: { questions: ReadonlyArray<{ id?: string; detail?: string; options?: ReadonlyArray<{ label?: string }> }> }) => {
      count += 1;
      const q = payload.questions[0];
      last = { id: q?.id, detail: q?.detail, optionLabels: (q?.options ?? []).map((o) => String(o?.label ?? "")) };
      return { answers: [{ id: q?.id, selected: [PROPOSAL_ANSWER_LABEL[answer]], ...(custom !== undefined ? { custom } : {}) }] };
    },
  };
  return { service, ctx: ctxOf({ userQuestions: service }), asked: () => count, lastQuestion: () => last };
};

// ── 替身内核段驱动（walkthrough_pipeline 段模式同构）────────────────────────────

const REPORT_TEXT = [
  "# 坏例分析报告（run 级）",
  "- 评估轮：1-20261204",
  "- 字段 goods_name：F1 0.42，低于下限",
  "（替身产物——判据用例夹具）",
].join("\n");

const EXCERPT_ANCHOR = "字段 goods_name：F1 0.42，低于下限 0.6";

const PROPOSAL_TEXT = [
  "## 下一轮迭代建议",
  "",
  "1. 训练轮数由 3 提到 5：第 2、4 轮 page_exact_rate 仍在爬升，loss 未进平台期。",
  "2. goods_name 字段 F1 0.42 低于下限：负样本带上限提到 0.05，并增补 200 页形近字样本。",
  "3. 版式 B 的坏例集中在表格线遮挡：增补表格线增强样本后再跑一轮对照。",
].join("\n");

const REVISE_OPINION = "训练轮数再翻一倍，其余照建议执行";

/**
 * 替身段驱动：按 --round-dir 落点 run 目录的盘上事实裁段（实现后内核的判据），
 * 摘要文档形态照真内核 summary()（mode/stage/run_id/exit_code/stages/rejections/results，
 * 事实在 results[0].raw_response）。每次被调向 capturePath 追加一行（段/任务号），
 * 供用例核对「联合分析后重跑段方法判一次」。
 */
const writeDriverStub = (root: string, capturePath: string): string => {
  const path = join(root, "walkthrough-driver.mjs");
  writeFileSync(path, [
    `import { existsSync, readFileSync, appendFileSync } from "node:fs";`,
    `import { join } from "node:path";`,
    `const argv = process.argv.slice(2);`,
    `const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };`,
    `const stage = flag("--stage") ?? "";`,
    `const runDir = flag("--round-dir") ?? "";`,
    `const runId = flag("--run-id") ?? "";`,
    `appendFileSync(${JSON.stringify(capturePath)}, JSON.stringify({ stage, run_id: runId }) + "\\n");`,
    `const analysis = join(runDir, "analysis");`,
    `const report = join(analysis, "report", "report.md");`,
    `const viewer = join(analysis, "viewer", "viewer.html");`,
    `const rec = join(analysis, "iteration-recommendations.md");`,
    `const EXCERPT = [`,
    `  "# 坏例分析报告（前 40 行机械截取）",`,
    `  "- 评估轮：1-20261204（micro F1 0.61）",`,
    `  "- ${EXCERPT_ANCHOR}——坏例集中在 0/9 形近与表格线遮挡",`,
    `  "- 建议复核页：bl_page001、bl_page007（预测与标注逐字对照见 viewer）",`,
    `].join("\\n");`,
    `let exitCode = 0;`,
    `let codes = [];`,
    `let missing = [];`,
    `let raw = {};`,
    `if (stage === "badcase_analysis") {`,
    `  if (existsSync(report) && existsSync(viewer)) {`,
    `    raw = { badcase_report: report, badcase_outputs: { report_path: report, viewer_path: viewer } };`,
    `  } else {`,
    `    exitCode = 2;`,
    `    codes = ["walkthrough_badcase_report_missing"];`,
    `    missing = ["坏例报告与查看器缺一——分析目录里有别的文件不代表分析完成"];`,
    `    raw = { expected: analysis };`,
    `  }`,
    `} else if (stage === "iteration_proposal") {`,
    `  if (!existsSync(rec)) {`,
    `    exitCode = 2;`,
    `    codes = ["walkthrough_iteration_proposal_missing"];`,
    `    missing = ["还没有迭代建议文件——写一份建议，带上建议文本再调本段"];`,
    `    raw = {`,
    `      expected: rec,`,
    `      metrics_summary: { model: "fixture-awq-base", micro: { f1: 0.61 } },`,
    `      badcase_outputs: { report_path: report, viewer_path: viewer },`,
    `      badcase_excerpt: EXCERPT,`,
    `    };`,
    `  } else {`,
    `    const firstLine = readFileSync(rec, "utf8").split("\\n")[0] ?? "";`,
    `    if (firstLine.startsWith("# 迭代建议（引擎骨架")) {`,
    `      exitCode = 2;`,
    `      codes = ["walkthrough_iteration_proposal_placeholder"];`,
    `      missing = ["在场的是编排写的占位骨架，不是模型写的建议"];`,
    `      raw = { expected: rec, placeholder_kind: "skeleton" };`,
    `    } else if (!firstLine.startsWith("<!-- atf-proposal source=model")) {`,
    `      exitCode = 2;`,
    `      codes = ["walkthrough_iteration_proposal_placeholder"];`,
    `      missing = ["建议文件第一行缺来源标记"];`,
    `      raw = { expected: rec, placeholder_kind: "unmarked" };`,
    `    } else {`,
    `      raw = { iteration_proposal: rec, proposal_source: "model" };`,
    `    }`,
    `  }`,
    `}`,
    `const status = exitCode === 0 ? "ok" : "blocked";`,
    `const doc = {`,
    `  schema_version: "WalkthroughPipelineReport/v1",`,
    `  mode: "stage",`,
    `  stage,`,
    `  run_id: runId,`,
    `  exit_code: exitCode,`,
    `  stages: { [stage]: status },`,
    `  rejections: exitCode === 0 ? [] : [{ stage, reason_codes: codes, missing }],`,
    `  results: [{ stage, status, reason_codes: codes, missing, raw_response: raw }],`,
    `};`,
    `process.stdout.write(JSON.stringify(doc));`,
    `process.exit(exitCode);`,
  ].join("\n"), "utf8");
  return path;
};

/**
 * 替身联合分析入口（run_joint_analysis.py）：收到参数记到同目录 joint-argv.json。
 * 真链判据的替身：没有完成的评估轮（eval/<轮>/outputs/ingest.json state=eval_complete）
 * 就 fail-closed 非零退出（真脚本同类现场报 joint_slot_labels_missing）；有则落
 * report/report.md 与 viewer/viewer.html。
 */
const JOINT_STUB = `#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "joint-argv.json"), "w", encoding="utf-8") as fh:
    fh.write(json.dumps(args))
def flag(name):
    return args[args.index(name) + 1] if name in args else None
run = flag("--run")
out = flag("--output-dir") or (os.path.join(run, "analysis") if run else None)
ok_eval = False
if run and os.path.isdir(os.path.join(run, "eval")):
    for name in sorted(os.listdir(os.path.join(run, "eval"))):
        ingest = os.path.join(run, "eval", name, "outputs", "ingest.json")
        if os.path.isfile(ingest):
            try:
                with open(ingest, encoding="utf-8") as fh:
                    if json.load(fh).get("state") == "eval_complete":
                        ok_eval = True
            except Exception:
                pass
if not ok_eval:
    print("joint_slot_labels_missing: 没有完成的评估轮可分析", file=sys.stderr)
    sys.exit(3)
os.makedirs(os.path.join(out, "report"), exist_ok=True)
os.makedirs(os.path.join(out, "viewer"), exist_ok=True)
with open(os.path.join(out, "report", "report.md"), "w", encoding="utf-8") as fh:
    fh.write(${JSON.stringify(REPORT_TEXT)} + "\\n")
with open(os.path.join(out, "viewer", "viewer.html"), "w", encoding="utf-8") as fh:
    fh.write("<!doctype html><title>viewer</title>\\n")
print(json.dumps({"ok": True}))
`;

// ── 现场夹具───────────────────────────────────────────────────────────────────

const ROUND = "1-20261204";

/** 造 legacy 落点（<ws>/runs/<runId>，resolvePipelineRunDir 对该形态直接命中）。 */
const seedRun = (root: string, runId: string): { ws: string; runDir: string } => {
  const ws = join(root, "ws");
  const runDir = join(ws, "runs", runId);
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, "run.json"), `${JSON.stringify({ run_id: runId, layout_version: "RunLayout/v3" })}\n`);
  return { ws, runDir };
};

/** 造完成的评估轮：池化四件套＋回灌件 state=eval_complete（评估完成的现场）。 */
const seedEvalComplete = (runDir: string): void => {
  const outputs = join(runDir, "eval", ROUND, "outputs");
  mkdirSync(outputs, { recursive: true });
  writeFileSync(join(outputs, "metrics_summary.json"), `${JSON.stringify({ model: "fixture-awq-base", pages: 1, micro: { precision: 0.5, recall: 1.0, f1: 0.61 } })}\n`);
  for (const name of ["raw_predictions.jsonl", "badcases.jsonl", "indexes.csv"]) writeFileSync(join(outputs, name), "{}\n");
  writeFileSync(join(outputs, "ingest.json"), `${JSON.stringify({ state: "eval_complete", artifact_files: ["metrics_summary.json", "raw_predictions.jsonl", "badcases.jsonl", "indexes.csv"] })}\n`);
};

const seedReportViewer = (runDir: string): void => {
  mkdirSync(join(runDir, "analysis", "report"), { recursive: true });
  mkdirSync(join(runDir, "analysis", "viewer"), { recursive: true });
  writeFileSync(join(runDir, "analysis", "report", "report.md"), `${REPORT_TEXT}\n`);
  writeFileSync(join(runDir, "analysis", "viewer", "viewer.html"), "<!doctype html><title>viewer</title>\n");
};

/** 造「只有保留目录」现场：analysis/ 下只有 journal/、decisions/（P-基12② 的对抗现场）。 */
const seedAnalysisKeepOnly = (runDir: string): void => {
  mkdirSync(join(runDir, "analysis", "journal"), { recursive: true });
  mkdirSync(join(runDir, "analysis", "decisions"), { recursive: true });
  writeFileSync(join(runDir, "analysis", "journal", "journal.jsonl"), "");
  writeFileSync(join(runDir, "analysis", "decisions", "decisions.jsonl"), "");
};

/** 造编排写的占位骨架（首行与 generate_eval_orchestration.py 逐字同形）。 */
const seedSkeletonRec = (runDir: string): void => {
  mkdirSync(join(runDir, "analysis"), { recursive: true });
  writeFileSync(join(runDir, "analysis", "iteration-recommendations.md"), [
    "# 迭代建议（引擎骨架——基于本轮评估事实，细化归 agent/用户）",
    "",
    "- 生成时间：2026-12-04T00:00:00",
    "- badcase 条数：12",
    "",
    "## 待细化方向（由 agent 结合看图判读补全）",
    "",
    "- 按字段 F1 下限字段补样/增强；",
    "- 值归一化口径对齐评测；",
    "- 高噪声字段专项增强。",
  ].join("\n") + "\n");
};

/** 造采纳落盘形态的建议文件（首行来源标记＋模型正文）。 */
const seedMarkedRec = (runDir: string, runId: string): string => {
  mkdirSync(join(runDir, "analysis"), { recursive: true });
  const path = join(runDir, "analysis", "iteration-recommendations.md");
  writeFileSync(path, `<!-- atf-proposal source=model run=${runId} ts=2026-12-04T00:00:00 -->\n${PROPOSAL_TEXT}\n`);
  return path;
};

const recPathOf = (runDir: string): string => join(runDir, "analysis", "iteration-recommendations.md");

interface RunOpts {
  ctx?: ToolCtx;
  /** 造联合分析替身并按第 4 参注入 runJointAnalysis 替身函数（第 16 段分支的注入点）。 */
  withJoint?: boolean;
}

/** 造按段推进工具（替身驱动＋可选替身联合入口）。 */
const pipelineToolOf = (root: string, opts: RunOpts = {}): { execute: ExecuteLike } => {
  const pin = join(root, "pin");
  let jointDeps: Parameters<typeof buildPipeline>[3] = undefined;
  if (opts.withJoint === true) {
    const scriptDir = join(pin, "skills", "atf-analyze-badcases", "scripts");
    mkdirSync(scriptDir, { recursive: true });
    const jointScript = join(scriptDir, "run_joint_analysis.py");
    writeFileSync(jointScript, JOINT_STUB, "utf8");
    // 直接注入替身函数（不走真 executeJointAnalysis 的配置解析面）：按注入点契约收
    // { run_id, workspace_path }，解析 legacy 落点后按真链同款命令行（--run/--output-dir）
    // 调替身脚本——替身把 argv 记到脚本同目录 joint-argv.json，断言照旧读那里。
    jointDeps = {
      runJointAnalysis: async (jargs, _exec) => {
        const jointRunDir = join(String(jargs.workspace_path ?? ""), "runs", String(jargs.run_id ?? ""));
        const joint = spawnSync("python3", [jointScript, "--run", jointRunDir, "--output-dir", join(jointRunDir, "analysis")], { encoding: "utf8", timeout: 30_000 });
        return {
          receipt: joint.status === 0
            ? { ok: true, analysis_dir: join(jointRunDir, "analysis") }
            : {
                ok: false,
                error: "joint_analysis_failed",
                exit_code: joint.status ?? null,
                stderr_tail: (joint.stderr ?? "").slice(-800),
                note: (joint.stderr ?? "").trim().split("\n").slice(-2).join("；"),
              },
        };
      },
    };
  }
  const driver = writeDriverStub(root, join(root, "driver-calls.jsonl"));
  return buildPipeline(opts.ctx ?? ctxOf(), `node ${driver}`, 30_000, jointDeps);
};

/** 驱动替身被调记录（逐行 {stage, run_id}）。 */
const driverCalls = (root: string): Array<{ stage?: string }> => {
  const path = join(root, "driver-calls.jsonl");
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as { stage?: string });
};

/** 回执顶层 reason_codes（主会话更正的约定：harness 把 summary.results[0].reason_codes 平铺到回执顶层）。 */
const reasonCodesOf = (result: Record<string, unknown>): string[] => {
  const codes = result["reason_codes"];
  return Array.isArray(codes) ? codes.map(String) : [];
};

/** 迭代建议段通过的 next_stage 约定：缺席（流程走完），为 null 也收（任务书口径）。 */
const nextStageDone = (result: Record<string, unknown>): boolean =>
  !("next_stage" in result) || result["next_stage"] === null || result["next_stage"] === undefined;

// ── 第 16 段：坏例分析─────────────────────────────────────────────────────────

describe("第 16 段·坏例分析——按段推进分支（判据先行，现状红）", () => {
  it("P-基12①：报告双件在场 → 段通过，回执顶层 badcase_outputs 带 report_path/viewer_path，next_stage=iteration_proposal", async () => {
    const root = tempRoot();
    const runId = `run-p12a-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedEvalComplete(runDir);
    seedReportViewer(runDir);
    const tool = pipelineToolOf(root, { withJoint: true });
    const result = await tool.execute({ stage: "badcase_analysis", run_id: runId, workspace_path: ws }, execOf());
    expect(result["ok"], `段应通过（exit 0）：exit_code=${String(result["exit_code"])} note=${String(result["note"] ?? "")}`).toBe(true);
    expect(result["badcase_outputs"], "回执顶层应带内核事实键 badcase_outputs（report_path/viewer_path）").toMatchObject({
      report_path: join(runDir, "analysis", "report", "report.md"),
      viewer_path: join(runDir, "analysis", "viewer", "viewer.html"),
    });
    expect(result["next_stage"], "段通过后指路应为下一段 iteration_proposal").toBe("iteration_proposal");
  });

  it("P-基12②：analysis 下只有 journal/decisions → 不通过，顶层 reason_codes 含 walkthrough_badcase_report_missing", async () => {
    const root = tempRoot();
    const runId = `run-p12b-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedAnalysisKeepOnly(runDir);
    const tool = pipelineToolOf(root, { withJoint: true });
    const result = await tool.execute({ stage: "badcase_analysis", run_id: runId, workspace_path: ws }, execOf());
    expect(result["ok"], "只有保留目录不算分析完成——段不通过").toBe(false);
    expect(reasonCodesOf(result), "回执顶层 reason_codes 应含内核码（现状顶层不带 reason_codes）").toContain("walkthrough_badcase_report_missing");
  });

  it("P-基13：报告不在 → 内核联合分析入口被调、report.md 与 viewer.html 落盘、重判段通过 next_stage=iteration_proposal", async () => {
    const root = tempRoot();
    const runId = `run-p13-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedEvalComplete(runDir);
    const tool = pipelineToolOf(root, { withJoint: true });
    const result = await tool.execute({ stage: "badcase_analysis", run_id: runId, workspace_path: ws }, execOf());
    const jointArgvPath = join(root, "pin", "skills", "atf-analyze-badcases", "scripts", "joint-argv.json");
    expect(existsSync(jointArgvPath), "内核联合分析入口应被调（替身未收到任何调用）").toBe(true);
    const jointArgv = JSON.parse(readFileSync(jointArgvPath, "utf8")) as string[];
    expect(jointArgv[jointArgv.indexOf("--run") + 1]).toBe(runDir);
    expect(jointArgv[jointArgv.indexOf("--output-dir") + 1]).toBe(join(runDir, "analysis"));
    expect(driverCalls(root).filter((c) => c.stage === "badcase_analysis").length, "段方法应被重跑判一次（首判 blocked + 重判）").toBeGreaterThanOrEqual(2);
    expect(existsSync(join(runDir, "analysis", "report", "report.md")), "报告应落盘").toBe(true);
    expect(existsSync(join(runDir, "analysis", "viewer", "viewer.html")), "viewer 应落盘").toBe(true);
    expect(result["ok"], "分析落盘后重判应通过").toBe(true);
    expect(result["next_stage"]).toBe("iteration_proposal");
    expect(result["badcase_outputs"]).toMatchObject({
      report_path: join(runDir, "analysis", "report", "report.md"),
      viewer_path: join(runDir, "analysis", "viewer", "viewer.html"),
    });
  });
});

// ── 第 17 段：迭代建议─────────────────────────────────────────────────────────

describe("第 17 段·迭代建议——建议卡与落盘（判据先行，现状红）", () => {
  it("P-基14：不带 proposal 调第 17 段 → 不出卡不通过，回执带指标摘要/坏例产物/坏例摘录与建议落点，指路写一份建议", async () => {
    const root = tempRoot();
    const runId = `run-p14-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedEvalComplete(runDir);
    seedReportViewer(runDir);
    const card = proposalCardCtx("adopt");
    const tool = pipelineToolOf(root, { ctx: card.ctx });
    const result = await tool.execute({ stage: "iteration_proposal", run_id: runId, workspace_path: ws }, execOf());
    expect(card.asked(), "没带建议不该出卡").toBe(0);
    expect(result["ok"], "没有建议文件段不通过").toBe(false);
    expect(reasonCodesOf(result), "回执顶层 reason_codes 应含内核码（现状顶层不带 reason_codes）").toContain("walkthrough_iteration_proposal_missing");
    expect(result["metrics_summary"], "回执顶层应带指标摘要（模型照它写建议）").toMatchObject({ micro: { f1: 0.61 } });
    expect(result["badcase_outputs"], "回执顶层应带坏例产物路径").toMatchObject({
      report_path: join(runDir, "analysis", "report", "report.md"),
      viewer_path: join(runDir, "analysis", "viewer", "viewer.html"),
    });
    expect(String(result["badcase_excerpt"] ?? ""), "回执应带坏例报告摘录（badcase_excerpt）").toContain(EXCERPT_ANCHOR);
    const recPath = recPathOf(runDir);
    const noteText = String(result["note"] ?? "");
    expect(
      result["proposal_path"] === recPath || noteText.includes("analysis/iteration-recommendations.md"),
      "回执应给出建议文件的落点（proposal_path 或 note 点名 analysis/iteration-recommendations.md）",
    ).toBe(true);
    expect(noteText).toMatch(/写.{0,8}建议/);
    expect(noteText, "指路应说清带上建议文本再调本段").toMatch(/带上.{0,12}再调|再调本段/);
  });

  it("P-基15：带 proposal 卡答「采纳」→ 卡出一次（iteration-proposal- 前缀、全文、三选项），建议落盘带来源标记，段通过流程走完", async () => {
    const root = tempRoot();
    const runId = `run-p15-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedEvalComplete(runDir);
    seedReportViewer(runDir);
    const card = proposalCardCtx("adopt");
    const tool = pipelineToolOf(root, { ctx: card.ctx });
    const result = await tool.execute({ stage: "iteration_proposal", run_id: runId, workspace_path: ws, proposal: PROPOSAL_TEXT }, execOf());
    expect(card.asked(), "建议卡应恰好出一次（现状不出卡）").toBe(1);
    const q = card.lastQuestion();
    expect((q.id ?? "").startsWith("iteration-proposal-"), `问题 id 应以 iteration-proposal- 起，实得 ${String(q.id)}`).toBe(true);
    expect(q.detail ?? "", "卡面应带建议全文").toContain(PROPOSAL_TEXT);
    expect(q.optionLabels, "卡面应为三选项：采纳、改一改再出、先不采纳").toEqual(["采纳", "改一改再出", "先不采纳"]);
    const recPath = recPathOf(runDir);
    expect(existsSync(recPath), "采纳后建议文件应落盘").toBe(true);
    const firstLine = readFileSync(recPath, "utf8").split("\n")[0] ?? "";
    expect(firstLine.startsWith("<!-- atf-proposal source=model"), `第一行应是来源标记，实得「${firstLine}」`).toBe(true);
    expect(firstLine).toContain(`run=${runId}`);
    expect(readFileSync(recPath, "utf8")).toContain(PROPOSAL_TEXT);
    expect(result["ok"], "落盘后重判应通过").toBe(true);
    expect(result["proposal_path"], "回执顶层应带建议文件路径 proposal_path（内核 raw_response 键名 iteration_proposal——唯一的非同名透传键）").toBe(recPath);
    expect(result["card_answer"], "卡上选的选项原文应随回执").toBe("采纳");
    expect(result["card_shown"], "本次出过卡应如实标注").toBe(true);
    expect(nextStageDone(result), "迭代建议段通过＝流程走完，next_stage 缺席（或 null）").toBe(true);
  });

  it("P-基16：卡答「改一改再出」带意见 → 不落盘不通过，card_answer=改一改再出、回执带意见、next_stage=iteration_proposal", async () => {
    const root = tempRoot();
    const runId = `run-p16-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedEvalComplete(runDir);
    seedReportViewer(runDir);
    const card = proposalCardCtx("revise", REVISE_OPINION);
    const tool = pipelineToolOf(root, { ctx: card.ctx });
    const result = await tool.execute({ stage: "iteration_proposal", run_id: runId, workspace_path: ws, proposal: PROPOSAL_TEXT }, execOf());
    expect(card.asked(), "建议卡应出一次（现状不出卡）").toBe(1);
    expect(existsSync(recPathOf(runDir)), "改一改再出不落盘").toBe(false);
    expect(result["ok"], "段不通过").toBe(false);
    expect(result["card_answer"]).toBe("改一改再出");
    expect(JSON.stringify(result), "回执应带用户的修改意见原话").toContain(REVISE_OPINION);
    expect(result["next_stage"], "改完要重调本段——next_stage=iteration_proposal").toBe("iteration_proposal");
  });

  it("P-基17：卡答「先不采纳」→ 不落盘不通过，回执说用户决定先不采纳、等用户说下一步", async () => {
    const root = tempRoot();
    const runId = `run-p17-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedEvalComplete(runDir);
    seedReportViewer(runDir);
    const card = proposalCardCtx("reject");
    const tool = pipelineToolOf(root, { ctx: card.ctx });
    const result = await tool.execute({ stage: "iteration_proposal", run_id: runId, workspace_path: ws, proposal: PROPOSAL_TEXT }, execOf());
    expect(card.asked(), "建议卡应出一次（现状不出卡）").toBe(1);
    expect(existsSync(recPathOf(runDir)), "先不采纳不落盘").toBe(false);
    expect(result["ok"]).toBe(false);
    expect(result["card_answer"]).toBe("先不采纳");
    const noteText = String(result["note"] ?? "");
    expect(noteText, "回执应说用户决定先不采纳").toContain("先不采纳");
    expect(noteText, "回执应说等用户说下一步").toMatch(/等.{0,8}(你|用户)|下一步/);
  });

  it("对抗：卡答「改一改再出」但 custom 留空 → 不落盘，回执说用户要改但没说改什么，指路问用户", async () => {
    const root = tempRoot();
    const runId = `run-adv-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedEvalComplete(runDir);
    seedReportViewer(runDir);
    const card = proposalCardCtx("revise", "");
    const tool = pipelineToolOf(root, { ctx: card.ctx });
    const result = await tool.execute({ stage: "iteration_proposal", run_id: runId, workspace_path: ws, proposal: PROPOSAL_TEXT }, execOf());
    expect(card.asked(), "建议卡应出一次（现状不出卡）").toBe(1);
    expect(existsSync(recPathOf(runDir)), "意见留空不落盘").toBe(false);
    expect(result["ok"]).toBe(false);
    const noteText = String(result["note"] ?? "");
    expect(noteText, "回执应说用户要改但没说改什么").toMatch(/没(有)?说|要改什么/);
    expect(noteText, "指路是问用户要改什么").toContain("用户");
    expect(noteText).toMatch(/问/);
  });

  it("无人值守档：带 proposal 调第 17 段 → 不出卡，建议落盘带来源标记，段通过，回执带建议全文", async () => {
    const root = tempRoot();
    const runId = `run-unat-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedEvalComplete(runDir);
    seedReportViewer(runDir);
    const card = proposalCardCtx("adopt");
    const ctx = ctxOf({ userQuestions: card.service, sessionProjections: unattendedProjections });
    const tool = pipelineToolOf(root, { ctx });
    const result = await tool.execute({ stage: "iteration_proposal", run_id: runId, workspace_path: ws, proposal: PROPOSAL_TEXT }, execOf());
    expect(card.asked(), "无人值守档不出卡（卡通道在场也不弹）").toBe(0);
    expect(result["card_shown"], "回执应如实标注本次没出卡").toBe(false);
    const recPath = recPathOf(runDir);
    expect(existsSync(recPath), "无人值守档建议应直接落盘").toBe(true);
    const firstLine = readFileSync(recPath, "utf8").split("\n")[0] ?? "";
    expect(firstLine.startsWith("<!-- atf-proposal source=model"), `第一行应是来源标记，实得「${firstLine}」`).toBe(true);
    expect(firstLine).toContain(`run=${runId}`);
    expect(readFileSync(recPath, "utf8")).toContain(PROPOSAL_TEXT);
    expect(result["ok"]).toBe(true);
    // JSON.stringify 的输出把换行恒转义成 \n——多行全文不可能逐字命中（夹具缺陷：
    // 判据先行时该行因 card_shown 先红而从未受检，2026-12-04 实现时以 node 实证不可满足）；
    // 断言的事实不变——回执（note 载体）带建议全文
    expect(String(result["note"] ?? ""), "回执应带建议全文").toContain(PROPOSAL_TEXT);
  });

  it("P-基18：在场的是编排骨架 → 不通过，顶层 reason_codes 含 walkthrough_iteration_proposal_placeholder", async () => {
    const root = tempRoot();
    const runId = `run-p18-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedEvalComplete(runDir);
    seedReportViewer(runDir);
    seedSkeletonRec(runDir);
    const card = proposalCardCtx("adopt");
    const tool = pipelineToolOf(root, { ctx: card.ctx });
    const result = await tool.execute({ stage: "iteration_proposal", run_id: runId, workspace_path: ws }, execOf());
    expect(card.asked(), "骨架不算建议——不出卡、指路重写").toBe(0);
    expect(result["ok"], "占位骨架不算建议——段不通过").toBe(false);
    expect(reasonCodesOf(result), "回执顶层 reason_codes 应含占位骨架码（现状顶层不带 reason_codes）").toContain("walkthrough_iteration_proposal_placeholder");
  });

  it("P-基15 变体：采纳落盘后不带 proposal 再调 → 文件带标记判段通过，不出卡（card_shown=false）", async () => {
    const root = tempRoot();
    const runId = `run-p15v-${randomUUID().slice(0, 8)}`;
    const { ws, runDir } = seedRun(root, runId);
    seedEvalComplete(runDir);
    seedReportViewer(runDir);
    seedMarkedRec(runDir, runId);
    const card = proposalCardCtx("adopt");
    const tool = pipelineToolOf(root, { ctx: card.ctx });
    const result = await tool.execute({ stage: "iteration_proposal", run_id: runId, workspace_path: ws }, execOf());
    expect(result["ok"], "文件已带来源标记——重调应直接通过").toBe(true);
    expect(card.asked(), "文件在场且带标记——不出卡").toBe(0);
    expect(result["card_shown"], "回执应如实标注本次没出卡").toBe(false);
    const firstLine = readFileSync(recPathOf(runDir), "utf8").split("\n")[0] ?? "";
    expect(firstLine.startsWith("<!-- atf-proposal source=model"), "已落盘文件不应被改写").toBe(true);
  });
});

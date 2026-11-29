/**
 * P0 最小版（work/20261126-p0-minimal）对抗用例——高危修复三条＋两处顺手小改。
 *
 * 覆盖面（用例名以条款号起头，对应任务书 M-C1 至 M-C10）：
 *   M-C1/M-C6 确认前不执行模型指定脚本（atf_run_training 直调＋atf_joint_train 直调两入口；
 *             2026-11-29 起启动训练的确认走确认卡，原宿主审批卡退役）；
 *   M-C2      确认启动后 DRY_RUN 校验不过＝不启动＋回执改法；
 *   M-C3/M-C4 确认卡通道故障不放行／正常路径（atf_launch_execute）；
 *   M-C5/M-C9 预检缺省桥命令＝atfCommand 成文命令串（单源 mcpInvocation）；
 *   M-C8      train_sh 路径校验（相对拒；run 树外拒）；
 *   M-C10     预设文案如实化（有人值守逐次确认；无人值守 agent 决定并记账；十七段）。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildRunTrainingTool } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { buildJointTrainTool } from "../../packages/extensions/atf-tools/src/jointTrainFace.js";
import { buildMcpTools } from "../../packages/extensions/atf-tools/src/mcpToolFace.js";
import { runBootPreflight } from "../../src/core/workspace/bootPreflight.js";
import { mcpInvocation } from "../../src/mcp/atfCommand.js";
import { resolveLaunchSessionName, trainingSessionBase, TOOL_DEFINITIONS, rpcMethodFor } from "@atf/dsh-atf-core";
import { tmuxTestOk } from "../fixtures/tmuxTestSocket.js";
import { launchConfirmCtx, writeStubKernel } from "../fixtures/trainingLaunchStub.js";

// 批㊶-K：GPU 排队编排直启旁路（测试不等待真实 GPU 窗口——与 trainingFace.test.ts 同款）
process.env["ATF_GPU_POLL_MS"] = "0";

const tempRoots: string[] = [];
const tempRoot = (prefix = "p0-minimal-"): string => {
  const root = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
};
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Tool = { name: string; execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>> };
const fakeExec = { callId: "p0" };
const launchName = (runId = "r1"): string => resolveLaunchSessionName(trainingSessionBase(runId));
const tmuxAbsent = (session: string): boolean => !tmuxTestOk(`has-session -t ${session}`);
const noteOf = (result: Record<string, unknown>): string => String(result["note"] ?? "");

/** run 树内训练脚本夹具（root/r1/launch/train.sh）：进入即写标记文件并立即退出。
 *  DRY_RUN=1 分支按 dryFail 决定退出码与 ADMISSION 行——校验面判据由调用方选。 */
const writeMarkerTrainSh = (root: string, opts: { dryFail?: boolean } = {}): { trainSh: string; marker: string } => {
  const launchDir = join(root, "r1", "launch");
  mkdirSync(launchDir, { recursive: true });
  const marker = join(launchDir, "exec-marker.txt");
  const trainSh = join(launchDir, "train.sh");
  const dryBranch = opts.dryFail === true ? `echo "admission broken"\nexit 9\n` : `exit 0\n`;
  writeFileSync(trainSh, `#!/bin/bash\nexport MASTER_PORT=\${MASTER_PORT:-39061}\necho executed > '${marker}'\nif [ "\${DRY_RUN:-0}" = "1" ]; then\n${dryBranch}fi\nexit 0\n`);
  writeFileSync(join(launchDir, "prelaunch-report.md"), "# 训练前报告\n");
  return { trainSh, marker };
};

/** 计数形态训练脚本：每被 bash 执行一遍就向 exec-log 追加一行（内容＝当时的 DRY_RUN 值）。 */
const writeCountingTrainSh = (root: string, dryFail = true): { trainSh: string; log: string } => {
  const launchDir = join(root, "r1", "launch");
  mkdirSync(launchDir, { recursive: true });
  const log = join(launchDir, "exec-log.txt");
  const trainSh = join(launchDir, "train.sh");
  const dryBranch = dryFail ? `echo "admission broken"\nexit 9\n` : `echo "ADMISSION=pass keys=1"\nexit 0\n`;
  writeFileSync(trainSh, `#!/bin/bash\nexport MASTER_PORT=\${MASTER_PORT:-39061}\necho "\${DRY_RUN:-}" >> '${log}'\nif [ "\${DRY_RUN:-0}" = "1" ]; then\n${dryBranch}fi\nexit 0\n`);
  writeFileSync(join(launchDir, "prelaunch-report.md"), "# 训练前报告\n");
  return { trainSh, log };
};

/** 模型复核夹具（防线③——run r1 的 iteration-config 指向本地假模型目录）。 */
const seedModelFixture = (root: string): void => {
  const modelDir = join(root, "models", "fake-model");
  mkdirSync(modelDir, { recursive: true });
  writeFileSync(join(modelDir, "config.json"), "{}\n");
  mkdirSync(join(root, "r1", "prep"), { recursive: true });
  writeFileSync(
    join(root, "r1", "prep", "iteration-config.json"),
    `${JSON.stringify({ base_model: { path: modelDir }, training: {} }, null, 1)}\n`,
  );
};

/** 有人值守：对启动确认卡应答「确认启动」的 ctx（onAsk 在应答时回调——取当时的现场）。 */
const confirmCtx = (onAsk: () => void) => launchConfirmCtx({ onAsk });

describe("P0 最小版——训练启动（审批前不执行；校验挪审批后；路径校验）", () => {
  it("M-C1 确认应答前标记文件不存在", async () => {
    const root = tempRoot();
    const { trainSh, marker } = writeMarkerTrainSh(root);
    seedModelFixture(root);
    let markerAtApproval: boolean | null = null;
    const ctx = confirmCtx(() => { markerAtApproval = existsSync(marker); });
    const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
    expect(result["started"]).toBe(false);   // 脚本无 ADMISSION=pass——审批后的校验不过＝不启动
    expect(markerAtApproval).toBe(false);    // 确认应答时脚本从未被执行（SEC-1）
  });

  it("M-C6 校验挪到确认后：确认应答前执行计数为零，确认后恰一次且带 DRY_RUN=1", async () => {
    const root = tempRoot();
    const { trainSh, log } = writeCountingTrainSh(root, true);
    seedModelFixture(root);
    let runsAtApproval: number | null = null;
    const ctx = confirmCtx(() => {
      runsAtApproval = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((line) => line !== "").length : 0;
    });
    const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
    expect(result["started"]).toBe(false);
    expect(runsAtApproval).toBe(0);  // 确认应答前零次执行
    // 确认后恰一次执行，且该遍带 DRY_RUN=1（日志恰一行 "1"）
    expect(readFileSync(log, "utf8").trim().split("\n")).toEqual(["1"]);
  });

  it("M-C2 确认启动后 DRY_RUN 校验不过＝不启动，回执说明原因并给两条改法", async () => {
    const root = tempRoot();
    const { trainSh } = writeMarkerTrainSh(root, { dryFail: true });
    seedModelFixture(root);
    let approvals = 0;
    const ctx = confirmCtx(() => { approvals += 1; });
    const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: trainSh, run_id: "r1" }, fakeExec);
    expect(approvals).toBe(1);               // 校验发生在确认之后（确认卡先出）
    expect(result["started"]).toBe(false);   // 校验不过＝不启动
    const text = `${String(result["error"] ?? "")}${String(result["reason"] ?? "")}${String(result["note"] ?? "")}`;
    expect(text).toContain("未启动");
    const fixes = result["how_to_fix"];
    expect(Array.isArray(fixes)).toBe(true);
    expect((fixes as string[]).length).toBeGreaterThanOrEqual(2);
    expect(tmuxAbsent(launchName())).toBe(true); // 不进 tmux
  });

  it("M-C8 相对路径 train_sh 被拒且回执带改法", async () => {
    const root = tempRoot();
    seedModelFixture(root);
    let approvals = 0;
    const ctx = confirmCtx(() => { approvals += 1; });
    const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: "train.sh", run_id: "r1" }, fakeExec);
    expect(result["started"]).toBe(false);
    const text = `${String(result["error"] ?? "")}${String(result["note"] ?? "")}`;
    expect(text).toContain("绝对路径");
    expect(text).toContain("run 树");
    expect(text).toContain("改法");
    expect(approvals).toBe(0); // 路径校验在确认之前——零确认消耗
  });

  it("M-C8 run 树外绝对路径被拒且不执行脚本", async () => {
    const root = tempRoot();
    const outside = tempRoot("p0-outside-");
    const outsideSh = join(outside, "train.sh");
    const marker = join(outside, "outside-marker.txt");
    writeFileSync(outsideSh, `#!/bin/bash\necho executed > '${marker}'\nexit 0\n`);
    seedModelFixture(root);
    const ctx = confirmCtx(() => undefined);
    const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: outsideSh, run_id: "r1" }, fakeExec);
    expect(result["started"]).toBe(false);
    expect(existsSync(marker)).toBe(false); // 未执行（审批前不碰模型指定的脚本）
    const text = `${String(result["error"] ?? "")}${String(result["note"] ?? "")}`;
    expect(text).toContain("run 树");
    expect(text).toContain("改法");
  });

  it("M-C8 run 树内的符号链接指向树外脚本＝拒（按真实路径判定）", async () => {
    const root = tempRoot();
    const outside = tempRoot("p0-outside-");
    const outsideSh = join(outside, "real-train.sh");
    writeFileSync(outsideSh, "#!/bin/bash\nexit 0\n");
    const { trainSh: _fixture } = writeMarkerTrainSh(root); // 夹具＝建 launch 目录与 prelaunch 报告
    const linkSh = join(root, "r1", "launch", "link-train.sh");
    symlinkSync(outsideSh, linkSh);
    seedModelFixture(root);
    let approvals = 0;
    const ctx = confirmCtx(() => { approvals += 1; });
    const tool = buildRunTrainingTool(ctx, { runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir, ctx }) as unknown as Tool;
    const result = await tool.execute({ action: "start", train_sh: linkSh, run_id: "r1" }, fakeExec);
    expect(result["started"]).toBe(false);
    expect(result["error"]).toBe("run_tree_escape"); // 字面路径在树内、真实路径在树外——按真实路径拒
    expect(approvals).toBe(0); // 路径校验在确认之前——零确认消耗
  });
});

describe("P0 最小版——启动执行（确认卡通道故障不放行；正常路径）", () => {
  /** atf_launch_execute 的可启动桩（scratch 相对形态——launch.sh 写 state.json 即退，
   *  与 launchQueueGate.test.ts 同构）。 */
  const seedLaunchEnv = (root: string): { stateJson: string } => {
    const scratchOut = join(root, "default", "scratch", "out");
    mkdirSync(scratchOut, { recursive: true });
    writeFileSync(join(scratchOut, "launch.sh"), [
      "#!/usr/bin/env bash",
      'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"',
      'mkdir -p "$SCRIPT_DIR/launch"',
      "sleep 0.1",
      'cat > "$SCRIPT_DIR/launch/state.json" <<EOF',
      '{"state": "started", "run_token": "stub", "pid": 4321, "log": "stub.log", "launcher_count": 1, "effect_started": true}',
      "EOF",
      "",
    ].join("\n"));
    return { stateJson: join(scratchOut, "launch", "state.json") };
  };

  const buildLaunchTool = async (root: string, ctx: { get(service: string): unknown }): Promise<Tool> => {
    // 本地治理径测试不 spawn 真对端——最小 descriptor 桩供装配（同 workspaceRegistry.test.ts）
    const manager = {
      mcpTools: async () => TOOL_DEFINITIONS.map((definition) => ({ name: rpcMethodFor(definition.name), description: definition.description, inputSchema: { type: "object", properties: {}, additionalProperties: true } })),
      transport: async () => ({ request: async () => ({ ok: true, value: {} }), close: async () => undefined }),
    };
    const tools = await buildMcpTools(ctx, manager as never, { runsRoot: root, kernelDir: root, execHome: root });
    const tool = tools.find((entry) => (entry as { name: string }).name === "atf_launch_execute");
    if (tool === undefined) throw new Error("atf_launch_execute 未注册");
    return tool as unknown as Tool;
  };

  it("M-C3 确认卡通道缺席＝不执行不登记放行，回执带两条改法", async () => {
    const root = tempRoot();
    const { stateJson } = seedLaunchEnv(root);
    const tool = await buildLaunchTool(root, { get: () => undefined }); // userQuestions 缺席（有人值守默认档）
    const result = await tool.execute({ launch_sh: "out/launch.sh" }, fakeExec);
    expect(result["error"]).toBe("launch_paused_by_user");
    expect(noteOf(result)).toContain("确认卡通道不可用");
    expect(noteOf(result)).toContain("启动未执行");
    expect(noteOf(result)).toContain("①");
    expect(noteOf(result)).toContain("②");
    expect(existsSync(stateJson)).toBe(false); // launch.sh 未执行、未登记放行
  });

  it("M-C3 确认卡通道异常（ask 抛错）＝同上不放行", async () => {
    const root = tempRoot();
    const { stateJson } = seedLaunchEnv(root);
    const ctx = { get: (service: string) => (service === "userQuestions" ? { ask: async () => { throw new Error("bridge down"); } } : undefined) };
    const tool = await buildLaunchTool(root, ctx);
    const result = await tool.execute({ launch_sh: "out/launch.sh" }, fakeExec);
    expect(result["error"]).toBe("launch_paused_by_user");
    expect(noteOf(result)).toContain("确认卡通道不可用");
    expect(noteOf(result)).toContain("启动未执行");
    expect(existsSync(stateJson)).toBe(false);
  });

  it("M-C4 用户确认启动＝编排执行（state 落盘）", async () => {
    const root = tempRoot();
    const { stateJson } = seedLaunchEnv(root);
    const ctx = { get: (service: string) => (service === "userQuestions" ? { ask: async ({ questions }: { questions: unknown[] }) => ({ answers: questions.map(() => ({ selected: ["确认启动"], custom: "" })) }) } : undefined) };
    const tool = await buildLaunchTool(root, ctx);
    const result = await tool.execute({ launch_sh: "out/launch.sh" }, fakeExec);
    expect(result["error"]).toBeUndefined();
    expect(existsSync(stateJson)).toBe(true);
  });

  it("M-C4 用户暂停＝不启动", async () => {
    const root = tempRoot();
    const { stateJson } = seedLaunchEnv(root);
    const ctx = { get: (service: string) => (service === "userQuestions" ? { ask: async ({ questions }: { questions: unknown[] }) => ({ answers: questions.map(() => ({ selected: ["暂停，我要改参数"], custom: "" })) }) } : undefined) };
    const tool = await buildLaunchTool(root, ctx);
    const result = await tool.execute({ launch_sh: "out/launch.sh" }, fakeExec);
    expect(result["error"]).toBe("launch_paused_by_user");
    expect(existsSync(stateJson)).toBe(false);
  });

  it("M-C3 确认卡故障回执的第二条改法是用户动作（不是模型自换预设）", async () => {
    const root = tempRoot();
    seedLaunchEnv(root);
    const tool = await buildLaunchTool(root, { get: () => undefined });
    const result = await tool.execute({ launch_sh: "out/launch.sh" }, fakeExec);
    const note = noteOf(result);
    expect(note).toContain("由用户在界面上"); // 换预设是界面上的用户动作——模型自己换不了
    expect(note).not.toContain("改用 atf-unattended 预设"); // 旧措辞易被读成绕过确认的路径
  });

  /** 权限轴与预设轴的桩：全自动档＝完全权限＋全自动训练预设；训练预设同权限＝有人值守。 */
  const tierCtx = (preset: string, withQuestions: boolean) => ({
    get: (service: string): unknown => {
      if (service === "permissionPresets") return { current: () => "tier", resolve: () => ({ sandbox: "danger-full-access" }) };
      if (service === "sessionProjections") return { stateOf: (_session: unknown, key: string) => (key === "agentPreset" ? preset : undefined) };
      if (service === "userQuestions" && withQuestions) {
        return { ask: async ({ questions }: { questions: unknown[] }) => ({ answers: questions.map(() => ({ selected: ["确认启动"], custom: "" })) }) };
      }
      return undefined;
    },
  });
  const sessionExec = { callId: "p0", agent: { session: { id: "sess-p0-tier" } } };

  it("M-C3 全自动档：确认卡通道缺席时照常放行（该模式下确认卡本就交回模型自决）", async () => {
    const root = tempRoot();
    const { stateJson } = seedLaunchEnv(root);
    const tool = await buildLaunchTool(root, tierCtx("atf-unattended", false));
    const result = await tool.execute({ launch_sh: "out/launch.sh" }, sessionExec);
    expect(result["error"]).toBeUndefined();
    expect(existsSync(stateJson)).toBe(true);
  });

  it("M-C3 放行只发生在全自动档：同一个故障（确认卡通道缺席）换成训练预设就不放行", async () => {
    const root = tempRoot();
    const { stateJson } = seedLaunchEnv(root);
    const tool = await buildLaunchTool(root, tierCtx("atf-training", false));
    const result = await tool.execute({ launch_sh: "out/launch.sh" }, sessionExec);
    expect(result["error"]).toBe("launch_paused_by_user");
    expect(existsSync(stateJson)).toBe(false);
  });

  it("M-C3 全自动档：确认卡通道在场时仍按确认卡的结果走（确认＝执行，暂停＝不执行）", async () => {
    const root = tempRoot();
    const { stateJson } = seedLaunchEnv(root);
    const tool = await buildLaunchTool(root, tierCtx("atf-unattended", true));
    const result = await tool.execute({ launch_sh: "out/launch.sh" }, sessionExec);
    expect(result["error"]).toBeUndefined();
    expect(existsSync(stateJson)).toBe(true);
  });

  it("M-C3 启动执行的确认卡分支不再声称「由 agent 决定并记账」（本工具没有这类落账）", async () => {
    const { readFileSync: read } = await import("node:fs");
    const source = read(join(import.meta.dirname, "..", "..", "packages/extensions/atf-tools/src/mcpToolFace.ts"), "utf-8");
    const start = source.indexOf("const launchConfirmCardOf");
    expect(start).toBeGreaterThan(0);
    const body = source.slice(start, source.indexOf("\nconst ", start + 40));
    expect(body).not.toContain("decided_by=agent");
  });
});

describe("P0 最小版——联合训练入口（同一执行体）", () => {
  const MOCK_PIPELINE = join(import.meta.dirname, "..", "fixtures", "mock_pipeline_params.mjs");

  const buildJointTool = (root: string, ctx: { get(service: string): unknown }): Tool =>
    buildJointTrainTool(ctx, {
      runsRoot: root, logDir: root, kernelDir: writeStubKernel(root).kernelDir,
      pipelineCommand: `node ${MOCK_PIPELINE}`, pipelineTimeoutMs: 30_000,
      registryWorkspaces: [],
    }) as unknown as Tool;

  /** 槽位夹具（与 jointTrain.test 同构——run.json docs[] 登记形态；单类单行）。 */
  const seedJointSlots = (root: string, runId: string): string => {
    const runDir = join(root, "runs", runId);
    mkdirSync(join(runDir, "prep", "variants", "pl"), { recursive: true });
    writeFileSync(join(runDir, "prep", "variants", "pl", "train.jsonl"), `${JSON.stringify({ row: "pl-0" })}\n`);
    writeFileSync(join(runDir, "run.json"), `${JSON.stringify({
      run_id: runId, layout_version: "RunLayout/v1",
      docs: [{ doc_type: "pl", registered_at: "2026-11-26T00:00:00+00:00" }],
    }, null, 1)}\n`);
    return runDir;
  };

  /** 装配产物预置（mock assemble 成功后的盘面形态）：合并件＋行级账＋prelaunch。train.sh 由用例覆盖。 */
  const seedJointAssemble = (runDir: string): void => {
    const variantsRoot = join(runDir, "prep", "variants");
    writeFileSync(join(variantsRoot, "train.jsonl"), `${JSON.stringify({ row: "pl-0" })}\n`);
    writeFileSync(join(variantsRoot, "merge_manifest.json"), `${JSON.stringify({
      schema_version: "JointDatasetMergeManifest/v1",
      merged: { path: "train.jsonl", row_count: 1, sha256: "0".repeat(64) },
      rows: [{ row_index: 0, doc_type: "pl" }],
    }, null, 1)}\n`);
    mkdirSync(join(runDir, "launch"), { recursive: true });
    writeFileSync(join(runDir, "launch", "prelaunch.md"), "# prelaunch\n");
  };

  it("M-C1 联合训练直调同一执行体：审批前不执行（无 DRY_RUN 的执行遍不存在）", async () => {
    const root = tempRoot();
    const runDir = seedJointSlots(root, "j1-run");
    seedJointAssemble(runDir);
    // 模型复核夹具（start 面读 resolveRunDir 落点——root/runs/j1-run 由 bucketed 命中）
    const modelDir = join(root, "models", "fake-model");
    mkdirSync(modelDir, { recursive: true });
    writeFileSync(join(modelDir, "config.json"), "{}\n");
    writeFileSync(join(runDir, "prep", "iteration-config.json"),
      `${JSON.stringify({ base_model: { path: modelDir }, training: {} }, null, 1)}\n`);
    // 双标记脚本：无 DRY_RUN 写 plain（＝审批前那遍的足迹）；DRY_RUN=1 写 dry 后失败（校验不过即不启动）
    const plainMarker = join(runDir, "launch", "plain-marker.txt");
    const dryMarker = join(runDir, "launch", "dry-marker.txt");
    writeFileSync(join(runDir, "launch", "train.sh"),
      `#!/bin/bash\nexport MASTER_PORT=\${MASTER_PORT:-39062}\nif [ "\${DRY_RUN:-0}" = "1" ]; then echo executed > '${dryMarker}'; echo "admission broken"; exit 9; fi\necho executed > '${plainMarker}'\nexit 0\n`);
    const ctx = {
      get: (service: string) => service === "approval"
        ? { request: async () => "allowed-once" }
        : service === "userQuestions"
        ? { ask: async ({ questions }: { questions: unknown[] }) => ({ answers: questions.map(() => ({ selected: ["确认启动"], custom: "" })) }) }
        : undefined,
    };
    const tool = buildJointTool(root, ctx);
    const result = await tool.execute({ run_id: "j1-run", workspace_path: root, oversample: { pl: 1 }, seed: 0 }, fakeExec);
    expect(result["ok"]).toBe(true);
    const training = result["training"] as Record<string, unknown>;
    expect(training["started"]).toBe(false);      // DRY_RUN 校验不过＝不启动
    expect(existsSync(plainMarker)).toBe(false);  // 无 DRY_RUN 的执行遍不存在＝审批前不执行
    expect(existsSync(dryMarker)).toBe(true);     // 唯一执行＝审批后的 DRY_RUN 校验遍
  });
});

describe("P0 最小版——预检缺省命令与预设文案", () => {
  it("M-C5 预检缺省桥命令＝atfCommand 成文命令串", () => {
    const kernelDir = tempRoot("p0-kernel-");
    mkdirSync(join(kernelDir, "tools"), { recursive: true });
    writeFileSync(join(kernelDir, "tools", "walkthrough_pipeline.py"), "# stub\n");
    const report = runBootPreflight(
      { ATF_DSH_KERNEL_DIR: kernelDir, HOME: "" },
      { commandWorks: () => true, gpuProbe: () => ({ status: "ok", elapsedMs: 0 }) },
    );
    const bridge = report.autoFixed.find((fix) => fix.key === "ATF_DSH_BRIDGE_COMMAND");
    expect(bridge).toBeDefined();
    const invocation = mcpInvocation(kernelDir);
    expect(bridge?.value).toBe([invocation.command, ...invocation.args].join(" "));
    expect(bridge?.value).toBe("python3 -m agentic_training_flow.mcp"); // 成文命令串的字面值——mcpInvocation 自身写错时也要红
  });

  it("M-C10 两份预设人设的治理点表述如实（有人值守逐次确认；无人值守 agent 决定并记账）", () => {
    const presetsDir = join(import.meta.dirname, "..", "..", "packages", "extensions", "atf-ui", "presets");
    for (const name of ["atf-training.patch.yml", "atf-unattended.patch.yml"]) {
      const text = readFileSync(join(presetsDir, name), "utf8");
      expect(text, name).not.toContain("任何档位都逐次人工确认");
      expect(text, name).toContain("有人值守档逐次人工确认");
      expect(text, name).toContain("无人值守档由 agent 决定");
    }
  });

  it("M-C10 全自动预设 description 为十七段（八段旧称退役）", () => {
    const presetsDir = join(import.meta.dirname, "..", "..", "packages", "extensions", "atf-ui", "presets");
    const text = readFileSync(join(presetsDir, "atf-unattended.patch.yml"), "utf8");
    expect(text).toContain("按十七段流程自主推进");
    expect(text).not.toContain("按八段流程自主推进");
  });

  it("M-C10 两份预设零「八段」残留（含注释）", () => {
    const presetsDir = join(import.meta.dirname, "..", "..", "packages", "extensions", "atf-ui", "presets");
    for (const name of ["atf-training.patch.yml", "atf-unattended.patch.yml"]) {
      const text = readFileSync(join(presetsDir, name), "utf8");
      expect(text, name).not.toContain("八段");
    }
  });
});

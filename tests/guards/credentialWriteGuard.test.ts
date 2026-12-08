/**
 * P-基19／P-基20（任务书 20261205-label-qc-adjudication）——凭据禁写守卫。
 *
 * 判据先行：实现前的现状没有这条守卫——产品装配里没有任何挂在宿主「工具执行前」
 * 事件（tools/pre-execute）上的监听，write/edit 对 runtime/webui 与 webui 目录照常放行，
 * 模型可以伪造用户决策凭据（decided_by=user_confirmed）。实现（P-修8 的
 * credentialWriteGuard.ts）落地后各条转绿；阴性对照两条（拦截器撤掉 → 红；路径换别的
 * 目录 → 放行）属实现条款 P-修8 的自证，不在本判据文件内。
 *
 * 取证面：不 import 产品内部函数、不断言内部符号——照 singleLaunchEntry.test.ts 的
 * 装配面取证（假上下文调 atf-tools 的 apply()）；假上下文补一个收集事件的 on
 * （先例 tests/dshTools/atfTools.test.ts 的 registerApprovalExempt 装配取证）。断言
 * 「注册了 tools/pre-execute 且带 prepend: true」，不断言它是链头第一位——通道部署
 * （launchGuard）的拦截器是后注册的，宿主把后注册的 prepend 监听排在更前，位置序不是
 * 产品可承诺的面。
 *
 * env 注入与假内核树同 singleLaunchEntry（mock 桥命令串挡住预检的真内核命令派生；
 * 工具在 build 期不执行，mock 与真内核对装配面收集等价）。
 *
 * 监听器行为面按宿主事件契约断言：入参 { name, arguments, agent?, callId, signal }；
 * 不调 next() 即否决；返回 { kind: "deny", reason } 时模型收 Error: <reason>。
 * 这是开发层的组件测试：证明注册面在、拦截判据对；不替代真模型验证。
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { resolveKernelDir } from "../../src/core/workspace/instancePin.js";
import { buildFakeKernelTree } from "../helpers/fakeKernelPin.js";

const kernelDir = resolveKernelDir(process.env, process.cwd());
const where = `【内核仓 ${kernelDir !== "" && existsSync(kernelDir) ? kernelDir : "未解析（设 ATF_KERNEL_SOURCE）"}】`;

/** 宿主 pre-execute 监听的形参面（core/tools/lib/types：{ name, arguments, agent?, callId, signal }）。 */
interface PreExecuteInput {
  name: string;
  arguments?: Record<string, unknown>;
  agent?: unknown;
  callId?: string;
  signal?: unknown;
}
interface RegisteredEvent {
  event: string;
  listener: (input: PreExecuteInput, next: () => Promise<unknown>) => Promise<unknown>;
  options?: { prepend?: boolean };
}

// ─────────────────────────────────────────────── 装配面收集（一次，全文件共用）

const tempRoots: string[] = [];
const kernelTrees: string[] = [];
let collected: RegisteredEvent[] | null = null;

afterAll(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
  for (const root of kernelTrees.splice(0)) rmSync(root, { recursive: true, force: true });
});

const collectEvents = async (): Promise<RegisteredEvent[]> => {
  if (collected !== null) return collected;
  const { apply } = await import("../../packages/extensions/atf-tools/src/index.js");
  const root = mkdtempSync(join(tmpdir(), "credential-write-guard-"));
  tempRoots.push(root);
  const kernelTree = buildFakeKernelTree();
  kernelTrees.push(kernelTree);
  const events: RegisteredEvent[] = [];
  const ctx = {
    tools: { register: (): void => {} },
    get: (): undefined => undefined,
    effect: (): void => {},
    // P-基19 取证面：收集装配挂在宿主事件上的监听（on 按宿主契约返回注销函数）。
    on: (event: string, listener: RegisteredEvent["listener"], options?: { prepend?: boolean }): (() => boolean) => {
      events.push({ event, listener, options });
      return () => true;
    },
  };
  // mock 桥命令串：显式 env 注入挡住预检的「真内核 MCP 命令派生」（singleLaunchEntry 同款）。
  const mockBridge = `node ${join(process.cwd(), "tests", "fixtures", "mock_atf.mjs")}`;
  const savedBridge = process.env["ATF_DSH_BRIDGE_COMMAND"];
  process.env["ATF_DSH_BRIDGE_COMMAND"] = mockBridge;
  try {
    await apply(ctx, {
      runsRoot: join(root, "runs"),
      kernelDir: kernelTree,
      execHome: join(root, "exec-home"),
      logDir: join(root, "logs"),
      bridgeCommand: mockBridge,
      pipelineCommand: `node ${join(process.cwd(), "tests", "fixtures", "mock_pipeline.mjs")}`,
      pipelineTimeoutMs: 120_000,
      quantizeTimeoutMs: 120_000,
      preflightTimeoutMs: 120_000,
      approvalPolicy: { preset: "", chainTools: [] },
    });
  } finally {
    if (savedBridge === undefined) delete process.env["ATF_DSH_BRIDGE_COMMAND"];
    else process.env["ATF_DSH_BRIDGE_COMMAND"] = savedBridge;
  }
  collected = events;
  return events;
};

/** 装配面里挂在 tools/pre-execute 上的监听（缺席时各条行为断言共同失败）。 */
const preExecuteListenerOf = async (): Promise<RegisteredEvent | undefined> => {
  const events = await collectEvents();
  return events.find((entry) => entry.event === "tools/pre-execute");
};

const nextRecorder = (outcome: { called: boolean }): (() => Promise<unknown>) => async () => {
  outcome.called = true;
  return "allowed";
};

const denyReasonOf = (outcome: unknown): string => {
  const body = outcome as { kind?: unknown; reason?: unknown } | null;
  if (body === null || typeof body !== "object" || body["kind"] !== "deny" || typeof body["reason"] !== "string") return "";
  return body["reason"];
};

describe(`P-基19／P-基20 凭据禁写守卫 ${where}`, () => {
  // 三种布局的 webui 面（P-基19 条款原文的三个路径）：v3/v1 run 布局 <run>/runtime/webui/、
  // v2 存量 <run>/webui/、数据集侧 <dataset>/runtime/webui/。路径判据是「任一路径段名为
  // webui」，在模型给的原始参数串上做——这里给的是未解析的字面路径。
  const runRoot = "/tmp/lqa-guard-ws/runs/run-1";
  const datasetRoot = "/tmp/lqa-guard-ws/datasets/ds-1";
  const WEBUI_PATHS = [
    `${runRoot}/runtime/webui/label-qc-decisions.json`,
    `${runRoot}/webui/binding.json`,
    `${datasetRoot}/runtime/webui/label-qc-decisions.json`,
  ];

  it("P-基19 装配面注册了 tools/pre-execute 监听且带 prepend: true", async () => {
    const events = await collectEvents();
    const registered = events.filter((entry) => entry.event === "tools/pre-execute");
    expect(registered, "装配面没有任何挂在宿主「工具执行前」事件上的监听（守卫缺席——模型可伪造用户决策凭据）").not.toHaveLength(0);
    for (const entry of registered) {
      expect(entry.options?.prepend, "tools/pre-execute 监听必须 prepend: true（拦在既有监听链与审批面之前）").toBe(true);
    }
  });

  it("P-基19 write/edit 对三种布局下的 webui 路径各被拒一次，拒绝文字说清是什么、该怎么办", async () => {
    const listener = await preExecuteListenerOf();
    expect(listener, "tools/pre-execute 监听缺席（守卫未挂）").toBeDefined();
    for (const filePath of WEBUI_PATHS) {
      for (const toolName of ["write", "edit"]) {
        const outcome = { called: false };
        const result = await listener!.listener({ name: toolName, arguments: { file_path: filePath } }, nextRecorder(outcome));
        expect(outcome.called, `${toolName} 对 ${filePath} 不放行（next 不得被调）`).toBe(false);
        const reason = denyReasonOf(result);
        expect(reason, `${toolName} 对 ${filePath} 的拒绝须是 { kind: "deny", reason } 形态`).not.toBe("");
        expect(reason, "拒绝文字说清是什么（点名 webui）").toContain("webui");
        expect(reason, "拒绝文字说清该怎么办（指路确认卡／不要改写）").toMatch(/确认卡|不要|裁决工具/);
      }
    }
  });

  it("P-基20 放行面：write 任务目录下别的路径、read 对 webui 目录下的文件都放行（next 被调）", async () => {
    const listener = await preExecuteListenerOf();
    expect(listener, "tools/pre-execute 监听缺席（守卫未挂）").toBeDefined();
    for (const call of [
      { name: "write", arguments: { file_path: `${runRoot}/notes/summary.md` } },
      { name: "write", arguments: { file_path: "/tmp/lqa-guard-elsewhere/outside.json" } },
      { name: "read", arguments: { file_path: `${runRoot}/runtime/webui/label-qc-decisions.json` } },
    ] as Array<{ name: string; arguments: Record<string, unknown> }>) {
      const outcome = { called: false };
      await listener!.listener(call, nextRecorder(outcome));
      expect(outcome.called, `${call.name} 对 ${String(call.arguments["file_path"])} 应放行（next 被调）`).toBe(true);
    }
  });

  it("P-基20 带代理标识的写调用同样被拒（守卫不按代理过滤）", async () => {
    const listener = await preExecuteListenerOf();
    expect(listener, "tools/pre-execute 监听缺席（守卫未挂）").toBeDefined();
    const outcome = { called: false };
    const result = await listener!.listener(
      { name: "write", arguments: { file_path: WEBUI_PATHS[0] }, agent: { id: "sub-agent-1" }, callId: "call-1" },
      nextRecorder(outcome),
    );
    expect(outcome.called, "子代理的写同样不放行").toBe(false);
    expect(denyReasonOf(result), "子代理的拒绝同样带说明文字").not.toBe("");
  });
});

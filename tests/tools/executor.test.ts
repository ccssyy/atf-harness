import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { AtfBridgeConnection } from "../../src/mcp/connection.js";
import { err, type Result } from "../../src/mcp/index.js";
import type { BridgeError } from "../../src/mcp/index.js";
import { ToolExecutor, ToolRegistry, resolveHeadlessExitCode, type BridgeTransport } from "@atf/dsh-atf-core";
import { type ScopeRef } from "@atf/dsh-atf-core";

/**
 * S3 工具执行测试（Phase 1 任务书 §3 验收 + owner 启动指令口径 #1/#3/#4）。
 * 4 个工具方法 + MockLedger（审批链预录/查询/消费/一次性语义）均由契约 mock 对端承载。
 * 契约 v2（2026-09-13 契约修订）：账本查询以 scope_ref 定位、消费以 {approval_ref, record_id}
 * 逐值一致校验；atf_fact_scan 为 v1 证据面扫描方法的改名形态（facts 数组）。
 */

const mockAtf = fileURLToPath(new URL("../fixtures/mock_atf.mjs", import.meta.url));
const spawnMock = (...flags: string[]) => AtfBridgeConnection.spawn({ command: ["node", mockAtf, ...flags] });

const openConnections: AtfBridgeConnection[] = [];
const track = (connection: AtfBridgeConnection): AtfBridgeConnection => {
  openConnections.push(connection);
  return connection;
};

const SCOPE_REF: ScopeRef = { project_id: "proj-test", scope_type: "run", scope_id: "run-test", scope_mode: "headless" };

const makeExecutor = async (...flags: string[]): Promise<{ connection: AtfBridgeConnection; executor: ToolExecutor }> => {
  const spawned = await spawnMock(...flags);
  expect(spawned.ok, spawned.ok ? "" : JSON.stringify(spawned.error)).toBe(true);
  if (!spawned.ok) throw new Error("unreachable");
  const connection = track(spawned.value);
  return { connection, executor: new ToolExecutor(connection, ToolRegistry.createDefault(), SCOPE_REF) };
};

afterEach(async () => {
  while (openConnections.length > 0) {
    const connection = openConnections.pop();
    if (connection !== undefined) await connection.close({ timeoutMs: 2_000 }).catch(() => undefined);
  }
});

describe("S3 验收（ADR-0022 后）——直通执行与退出码单出口", () => {
  it("resolveHeadlessExitCode(executed) = 0", () => {
    expect(resolveHeadlessExitCode({ kind: "executed", tool: "x", result: null })).toBe(0);
  });

  it("只读工具免审批：无预录 fact_scan / workspace_status 直接 executed", async () => {
    const { executor } = await makeExecutor();

    const scan = await executor.execute("atf_fact_scan", {});
    expect(scan.kind).toBe("executed");
    if (scan.kind === "executed") expect((scan.result as { count?: number }).count).toBe(0);

    const status = await executor.execute("atf_workspace_status", {});
    expect(status.kind).toBe("executed");
    if (status.kind === "executed") {
      expect((status.result as { run_id?: string }).run_id).toBe("mock-run-1");
      expect((status.result as { scope_ref?: ScopeRef }).scope_ref).toEqual({
        project_id: "mock-project",
        scope_type: "run",
        scope_id: "mock-run-1",
        scope_mode: "headless",
      });
    }
  });
});

describe("S3 补充语义——canonical 反例 / 对端拒绝 / 参数白名单 / unknown_tool / 桥接故障 / scope_ref 缺省（fail-closed）", () => {
  it("对端响应缺 required 字段（--corrupt-output）→ failed(schema_violation)，不猜测成功", async () => {
    const { executor } = await makeExecutor("--corrupt-output=atf_workspace_status");
    const outcome = await executor.execute("atf_workspace_status", {});
    expect(outcome.kind).toBe("failed");
    if (outcome.kind !== "failed") return;
    expect(outcome.error.code).toBe("schema_violation");
    expect(outcome.error.message).toContain("canonical output 校验失败");
    expect(outcome.error.message).toContain("ok");
  });

  it("对端业务拒绝（--reject-method，ok=false）→ rejected 结构化回填，非 harness 故障", async () => {
    const { executor } = await makeExecutor("--reject-method=atf_fact_scan");
    const outcome = await executor.execute("atf_fact_scan", {});
    expect(outcome.kind).toBe("rejected");
    if (outcome.kind !== "rejected") return;
    expect(outcome.reason).toBe("gate_rejected");
    expect(resolveHeadlessExitCode(outcome)).toBe(1);
  });

  it("参数违反模型可见 schema（缺 required / 多余字段）→ input_violation(schema_violation)，不触桥接（快修批 D-a R-1：入参点位独立类别，供 runner 回流）", async () => {
    const requests: string[] = [];
    const countingTransport: BridgeTransport = {
      request: async (method: string) => {
        requests.push(method);
        return { ok: false, error: { code: "request_rejected", message: "不应触达（计数桩）" } as BridgeError };
      },
    };
    const executor = new ToolExecutor(countingTransport, ToolRegistry.createDefault());

    // 入参违规以未声明字段触发（harness schema 面）
    const extra = await executor.execute("atf_fact_scan", { evil_param: 1 });
    expect(extra.kind).toBe("input_violation");
    if (extra.kind === "input_violation") {
      expect(extra.reason).toBe("schema_violation");
      expect(JSON.stringify(extra.detail)).toContain("evil_param");
    }
    expect(requests.length).toBe(0); // 未触桥接（E2 点位在桥接请求之前）
  });

  it("registry 外工具 → failed(unknown_tool)；注册表恰为契约 3 工具（2026-12-19 旧流程工具退役后留 3）", async () => {
    const { executor } = await makeExecutor();

    const ghost = await executor.execute("atf_deploy_to_production", {});
    expect(ghost.kind).toBe("failed");
    if (ghost.kind === "failed") expect(ghost.error.code).toBe("unknown_tool");

    expect(ToolRegistry.createDefault().names()).toEqual([
      "atf_label_qc_resolve",
      "atf_fact_scan",
      "atf_workspace_status",
    ]);
  });

  it("桥接层故障透传：连接未就绪 → failed(bridge_failure)；审批面查询失败同样 fail-closed", async () => {
    const closedTransport: BridgeTransport = {
      request: async (): Promise<Result<unknown, BridgeError>> => err({ code: "closed", message: "连接尚未就绪" }),
    };
    const executor = new ToolExecutor(closedTransport, ToolRegistry.createDefault(), SCOPE_REF);

    const readonlyOutcome = await executor.execute("atf_fact_scan", {});
    expect(readonlyOutcome.kind).toBe("failed");
    if (readonlyOutcome.kind === "failed") expect(readonlyOutcome.error.code).toBe("bridge_failure");

    // 须确认卡工具（无 handler 直通留痕）触桥失败 → failed（不猜测成功）
    const gatedOutcome = await executor.execute("atf_label_qc_resolve", {
      dataset_id: "ds-x",
      actor: "tester",
      report_digest: `sha256:${"a".repeat(64)}`,
      decisions: [{ item_id: "qc-q1-aaaaaaaaaaaa", action: "reject" }],
      run_id: "run-guard",
      workspace_path: "/tmp/ws-guard",
    });
    expect(gatedOutcome.kind).toBe("failed");
    if (gatedOutcome.kind === "failed") expect(gatedOutcome.error.code).toBe("bridge_failure");
  });

  it("ADR-0022：scope_ref 缺省不再 fail-closed——直通触桥（连接未就绪 → failed(bridge_failure)）", async () => {
    const transport: BridgeTransport = {
      request: async (): Promise<Result<unknown, BridgeError>> => err({ code: "closed", message: "连接尚未就绪" }),
    };
    const executor = new ToolExecutor(transport, ToolRegistry.createDefault()); // 未注入 scope_ref
    const outcome = await executor.execute("atf_workspace_status", {});
    expect(outcome.kind).toBe("failed");
    if (outcome.kind === "failed") {
      expect(outcome.error.code).toBe("bridge_failure");
    }
  });
});

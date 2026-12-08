/**
 * B-修7（任务书 20261201-bridge-tool-schema-parity）：裁决工具两条既有路径的用例——
 * 此前没有用例从真实执行路径覆盖过它们。经 buildMcpTools 装配（替身内核），从工具对外的
 * execute 进：宿主 defineTool 那道参数校验也在路径上。
 *  ① 不传 workspace_path 键 → 宿主那道就拒（走不到 harness 的缺参快失败）；
 *  ② 传空串 → 过宿主的类型检查，harness 的缺参快失败拒，不出确认卡，回执带缺失项与改法；
 *  ③ 凭据账本不在场（裁决与用户在卡上选的对不上）→ 出确认卡；用户暂停 → 不执行。
 */
import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BridgeManager, buildMcpTools } from "../../packages/extensions/atf-tools/src/mcpToolFace.js";

const repoRoot = join(import.meta.url.replace("file://", ""), "..", "..", "..");
const mockBridgePath = join(repoRoot, "tests", "fixtures", "mock_atf.mjs");

interface ToolLike {
  name: string;
  execute: (args: unknown, exec: unknown) => Promise<unknown>;
}
interface CardRequest {
  questions: Array<{ id?: string; options?: Array<{ label?: string }> }>;
}

const tempRoots: string[] = [];
const managers: BridgeManager[] = [];
afterEach(async () => {
  for (const manager of managers.splice(0)) await manager.close();
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const fakeExec = { agent: undefined, callId: "test-call-1", signal: undefined };

/** 提问通道替身：记下每次出卡，固定答 given（选项 label）。 */
const cardCtx = (picked: string[]): { ctx: { get(service: string): unknown }; asked: CardRequest[] } => {
  const asked: CardRequest[] = [];
  return {
    asked,
    ctx: {
      get: (service: string) =>
        service === "userQuestions"
          ? {
              ask: async (req: CardRequest) => {
                asked.push(req);
                return { answers: [{ id: req.questions[0]?.id ?? "q", selected: picked }] };
              },
            }
          : undefined,
    },
  };
};

const resolveToolOf = async (ctx: { get(service: string): unknown }, root: string): Promise<ToolLike> => {
  const manager = new BridgeManager(["node", mockBridgePath], repoRoot);
  managers.push(manager);
  const tools = (await buildMcpTools(ctx as never, manager, {
    runsRoot: join(root, "runs"),
    kernelDir: root,
    execHome: join(root, "exec-home"),
  })) as unknown as ToolLike[];
  const tool = tools.find((entry) => entry.name === "atf_label_qc_resolve");
  if (tool === undefined) throw new Error("atf_label_qc_resolve 未装配");
  return tool;
};

const newRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "label-qc-resolve-params-"));
  tempRoots.push(root);
  mkdirSync(join(root, "runs"), { recursive: true });
  return root;
};

const fullArgs = (workspacePath: string): Record<string, unknown> => ({
  dataset_id: "ds-test",
  actor: "tui-operator",
  report_digest: `sha256:${"0".repeat(64)}`,
  run_id: "run-test",
  workspace_path: workspacePath,
  decisions: [{ item_id: "qc-q2-000000000000", action: "accept", disposition: "keep_both", reason_text: "两个候选都要" }],
});

/** P-基21-24 的凭据产物定位：把 run 目录在 legacy 桶（<wp>/runs/<runId>）建实——
 *  resolvePipelineRunDir 的 legacy 命中只查目录存在，凭据落点随之确定（不建实会落到
 *  v3 占位路径，带日期推导，断言面收不了）。 */
const ledgerPathOf = (root: string): string => {
  mkdirSync(join(root, "runs", "run-test"), { recursive: true });
  return join(root, "runs", "run-test", "runtime", "webui", "label-qc-decisions.json");
};

describe("B-修7 裁决工具缺参快失败与确认卡（既有路径补用例）", () => {
  it("B-修7① 不传 workspace_path 键 → 宿主那道就拒，错误文字点名它", async () => {
    const { ctx, asked } = cardCtx(["确认按建议提交"]);
    const tool = await resolveToolOf(ctx, newRoot());
    const args: Record<string, unknown> = { ...fullArgs("/nowhere") };
    delete args["workspace_path"];
    await expect(tool.execute(args, fakeExec)).rejects.toThrow(/missing required property "workspace_path"/);
    expect(asked).toHaveLength(0);
  });

  it("B-修7② workspace_path 传空串 → 缺参快失败拒、不出确认卡，回执带缺失项与改法", async () => {
    const { ctx, asked } = cardCtx(["确认按建议提交"]);
    const tool = await resolveToolOf(ctx, newRoot());
    const result = (await tool.execute(fullArgs(""), fakeExec)) as Record<string, unknown>;
    expect(result["error"]).toBe("label_qc_resolve_params_missing");
    expect(result["missing"]).toEqual(["workspace_path"]);
    expect(String(result["how_to_fix"])).toContain("run_id");
    expect(String(result["how_to_fix"])).toContain("workspace_path");
    expect(asked).toHaveLength(0);
  });

  it("B-修7③ 凭据账本不在场 → 出确认卡；用户暂停 → 不执行", async () => {
    const root = newRoot();
    const { ctx, asked } = cardCtx(["暂停，我要调整"]);
    const tool = await resolveToolOf(ctx, root);
    const result = (await tool.execute(fullArgs(root), fakeExec)) as Record<string, unknown>;
    expect(asked).toHaveLength(1);
    expect(asked[0]?.questions[0]?.options?.map((option) => option.label)).toEqual(["确认按建议提交", "暂停，我要调整"]);
    expect(result["error"]).toBe("user_decision_paused");
  });
  it("P-基21 内核拒绝时凭据不落：确认卡确认了、内核回业务拒绝——凭据文件不存在、回执带拒绝原因", async () => {
    const root = newRoot();
    const { ctx, asked } = cardCtx(["确认按建议提交"]);
    const tool = await resolveToolOf(ctx, root);
    const args = fullArgs(root);
    args["dataset_id"] = "ds-reject-trigger"; // 替身内核按参数触发的业务拒绝分支（tests/fixtures/mock_atf.mjs）
    const ledgerPath = ledgerPathOf(root); // 先于 execute 建实 run 目录——凭据落点由此确定
    const result = (await tool.execute(args, fakeExec)) as Record<string, unknown>;
    expect(asked).toHaveLength(1); // 卡出了、用户在卡上确认了
    expect(existsSync(ledgerPath), "内核拒绝后凭据不得留在盘上（先落后调会把被拒决策写进凭据）").toBe(false);
    expect(String(result["reason"]), "回执带拒绝原因（reason 是替身回的稳定业务码）").toBe("label_qc_decision_conflict");
  });

  it("P-基22 内核接受后凭据落盘：decided_by=user_confirmed、顶层 report_digest 等于提交里的（回归锚）", async () => {
    const root = newRoot();
    const { ctx, asked } = cardCtx(["确认按建议提交"]);
    const tool = await resolveToolOf(ctx, root);
    const args = fullArgs(root);
    const ledgerPath = ledgerPathOf(root); // 先于 execute 建实 run 目录——凭据落点由此确定
    const result = (await tool.execute(args, fakeExec)) as Record<string, unknown>;
    expect(asked).toHaveLength(1);
    expect(result["ok"], "内核回执成功（不是 rejected）").toBe(true);
    const ledger = JSON.parse(readFileSync(ledgerPath, "utf8")) as Record<string, unknown>;
    expect(ledger["decided_by"]).toBe("user_confirmed");
    expect(ledger["report_digest"], "顶层摘要等于提交里的 report_digest").toBe(args["report_digest"]);
  });

  it("P-基24 同样的提交再调一次直通：卡没再出（回归锚）", async () => {
    const root = newRoot();
    const { ctx, asked } = cardCtx(["确认按建议提交"]);
    const tool = await resolveToolOf(ctx, root);
    const args = fullArgs(root);
    ledgerPathOf(root); // 先于 execute 建实 run 目录——凭据落点由此确定
    const first = (await tool.execute(args, fakeExec)) as Record<string, unknown>;
    expect(asked).toHaveLength(1);
    expect(first["ok"]).toBe(true);
    const second = (await tool.execute(args, fakeExec)) as Record<string, unknown>;
    expect(second["ok"]).toBe(true);
    expect(asked, "凭据匹配直通——第二次没有再出卡").toHaveLength(1);
  });

});

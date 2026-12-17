/**
 * 训练自动驾驶测试锚（owner 2026-10-26 两轴裁定后的回归面）。
 *
 * 段1 预设面：权限轴回三档（auto_training 权限档退役）；Agent 预设 atf-training 在模板声明，
 *   其与 standard 的工具集差异（技能面 B17 原生化开启形态）与九段流程约束全在配置里；免审工具清单
 *   由 atf-tools config.approvalPolicy 显式列举（零前缀匹配、零治理点）。
 * 段2 两轴判据：预设 + 权限档**同时**齐备才算自动驾驶（任一缺席 fail-closed）；确认链路
 *   免阻塞落快照＋通报写入＋agent 推荐护栏；人工档 recommend 不消费＋审批链零变化。
 * 段3 直通留痕判定（ADR-0022）：chainTools 显式命中→allowed-once/chain（直通无轴）；
 *   atf_* 契约工具恒 null（B 层确认卡保护）；bash/write 类留痕放行；清单外 null。
 * 段4 OOM 自动降档重发：批参解析/补丁纯函数＋编排护栏（通报前置·每 run 一次·bs1 不重发·
 *   端口占用停手·DRY_RUN 不过不重发）。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildConfirmTools } from "../../packages/extensions/atf-tools/src/confirmFace.js";
import {
  agentPresetOf,
  isTrainingAutopilot,
  sandboxModeOf,
  ATF_TRAINING_PRESET,
} from "../../packages/extensions/atf-tools/src/trainingPreset.js";
import { exemptOutcomeOf, type ApprovalExemptPolicy } from "../../packages/extensions/atf-tools/src/approvalExempt.js";
import { readTrainShBatchParams, patchTrainShForOom, maybeAutoOomFallback, oomFallbackStatePath } from "@atf/dsh-atf-core";
import { resolveLaunchSessionName, tmuxSocketFlag, trainingSessionBase } from "@atf/dsh-atf-core";
import { injectMonitorGlobal } from "../../packages/extensions/atf-ui/src/server.js";
import { executeTrainingStart } from "../../packages/extensions/atf-tools/src/trainingFace.js";
import { buildPipelineTool } from "../../packages/extensions/atf-tools/src/pipelineFace.js";
import { releaseSubjectShaOf } from "@atf/dsh-atf-core";
import { STAGE_REGISTRY_ORDER } from "../../src/core/generated/stageOrder.js";

/** atf-training 预设已移出模板：走 bundle 层 `- insert:` 声明（profile 层新增不加载）。 */
const presetPatch = (): string =>
  readFileSync(
    join(import.meta.url.replace("file://", ""), "..", "..", "..", "packages", "extensions", "atf-ui", "presets", "atf-training.patch.yml"),
    "utf8",
  );

const repoRoot = join(import.meta.dirname, "..", "..");

/** 预设文本里两个条目 id 之间的插件块（块内形态断言用——disabled 混进块内即被抓住）。 */
const pluginBlockOf = (text: string, id: string, nextId: string): string =>
  text.slice(text.indexOf(`- id: ${id}`), text.indexOf(`- id: ${nextId}`));

const tempRoots: string[] = [];
const tempRoot = (prefix: string): string => {
  const root = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
};
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

interface DshToolLike {
  name: string;
  execute: (args: unknown, exec: unknown) => Promise<unknown>;
}
const findTool = (tools: unknown[], name: string): DshToolLike => {
  const tool = tools.find((entry) => (entry as DshToolLike).name === name);
  if (tool === undefined) throw new Error(`工具未注册: ${name}`);
  return tool as DshToolLike;
};

/** exec 带 agent.session（档位识别与会话绑定双消费）。 */
const sessionExec = { agent: { session: { id: "sess-q-test" } }, callId: "q-call-1", signal: undefined };

/**
 * ctx 桩（两轴）：sessionProjections.agentPreset ＝ Agent 预设轴；
 * permissionPresets.current/resolve ＝ 权限档轴（按 sandbox 值判危险档）。
 * approval 记录调用（断言免阻塞/阻塞）。
 */
const twoAxisCtx = (
  axes: { preset: string | null; sandbox: string },
  recorded?: { approvals: string[] },
) => ({
  get: (service: string) => {
    if (service === "permissionPresets") {
      return {
        current: (session: unknown) => (session !== undefined ? "danger-full-access" : axes.sandbox),
        resolve: () => ({ sandbox: axes.sandbox, approval: "ask" }),
        defaultPreset: "danger-full-access",
        catalog: () => ({
          options: [
            { value: "read-only", name: "Read only" },
            { value: "workspace-write", name: "Workspace write" },
            { value: "danger-full-access", name: "Full access" },
          ],
          defaultPreset: "danger-full-access",
        }),
      };
    }
    if (service === "sessionProjections") {
      return {
        stateOf: (_session: unknown, key: string) =>
          key === "agentPreset" ? axes.preset : key === "sandboxMode" ? axes.sandbox : undefined,
      };
    }
    if (service === "approval") {
      return { request: async (req: { reason: string }) => { recorded?.approvals.push(req.reason); return "allowed-once"; } };
    }
    if (service === "userQuestions") {
      // F5 表单卡假件：直接提交（空 selected＝零改动→按现值→审批卡）
      return { ask: async () => ({ answers: [{ id: "config-confirm-run-q", selected: [] }] }) };
    }
    return undefined;
  },
});

/** 自动驾驶档：预设 atf-training ＋ 权限档 danger-full-access（两轴齐备）。 */
const autopilotCtx = (recorded?: { approvals: string[] }) =>
  twoAxisCtx({ preset: "atf-training", sandbox: "danger-full-access" }, recorded);

/** 人工档：预设 standard（权限档仍是完全权限——故意让「只缺预设」这一轴单独成立）。 */
const manualCtx = (recorded?: { approvals: string[] }) =>
  twoAxisCtx({ preset: "standard", sandbox: "danger-full-access" }, recorded);

/** run 夹具：iteration-config 登记源（training 段带 L3 可 clamp 值）。 */
const seedRun = (root: string, runId = "run-q"): string => {
  const runDir = join(root, runId);
  mkdirSync(join(runDir, "prep", "iteration-config"), { recursive: true });
  writeFileSync(
    join(runDir, "prep", "iteration-config", "iteration-config.json"),
    JSON.stringify({
      schema_version: "IterationConfig/v1",
      training: {
        learning_rate: "1e-4",
        num_train_epochs: 2,
        per_device_train_batch_size: 2,
        cutoff_len: 9000,
        lora_rank: 32,
      },
    }),
  );
  return root;
};

const readAlertsFile = (runDir: string): Array<Record<string, unknown>> =>
  JSON.parse(readFileSync(join(runDir, "webui", "alerts.json"), "utf8")) as Array<Record<string, unknown>>;

// ---------------------------------------------------------------- 段1 预设面（权限轴回三档）

describe("两轴改造 段1：权限轴回三档＋Agent 预设 atf-training 声明在配置里", () => {
  /** atf-training 预设已移出模板：走 bundle 层 `- insert:` 声明（profile 层新增不加载）。 */
const presetPatch = (): string => {
  const p = join(import.meta.url.replace("file://", ""), "..", "..", "..", "packages", "extensions", "atf-ui", "presets", "atf-training.patch.yml");
  return readFileSync(p, "utf8");
};
const template = readFileSync(join(repoRoot, "deploy", "profiles", "web", "cordis.patch.template.yml"), "utf8");
  it("模板不再注册 auto_training 档（训练形态已改由 Agent 预设承担；权限轴回三档）", () => {
    expect(template).not.toMatch(/^\s+auto_training:\s*$/m);
    const sandboxLines = template.match(/^\s{6}(read-only|workspace-write|danger-full-access):$/gm) ?? [];
    expect(sandboxLines).toHaveLength(3);
    expect(template).toContain("defaultPreset: danger-full-access");
  });
  it("Agent 预设 atf-training 在 bundle 层声明：id／order／17 段流程约束／工具集差异全在配置里", () => {
    const bundle = presetPatch();
    // 模板里不该再有该行（profile 层新增不加载）
    expect(template).not.toContain("- id: preset-atf-training");
    expect(bundle).toContain("- id: preset-atf-training");
    expect(bundle).toMatch(/id: atf-training\n\s+order: 2/);
    // 段流程约束（persona 内，配置声明——不是 TS 分支）：AB 归一后 17 段全表逐段在场
    for (const stage of STAGE_REGISTRY_ORDER) {
      expect(bundle).toContain(stage);
    }
    expect(bundle).toContain("训练链固定十七段");
    // 工具集差异：技能面开启形态在场（B17 原生化——vendor skill-filesystem 带 watch: true、
    // tool-skill 启用；atf_skill_read 已退役）；disabled 关闭形态不得回归（插件块内零 disabled）
    expect(bundle).toMatch(/- id: skill-filesystem\n\s+name: '@deepseek-ai\/dsh-skill-filesystem'\n\s+config:\n\s+watch: true/);
    expect(bundle).toMatch(/- id: tool-skill\n\s+name: '@deepseek-ai\/dsh-tool-skill'/);
    expect(pluginBlockOf(bundle, "skill-filesystem", "tool-skill")).not.toContain("disabled: true");
    expect(pluginBlockOf(bundle, "tool-skill", "tool-goal")).not.toContain("disabled: true");
  });
  it("Agent 预设 atf-unattended 技能面同开启形态：全自动档撤两行 disabled（与 atf-training 同形态）", () => {
    const unattended = readFileSync(
      join(import.meta.url.replace("file://", ""), "..", "..", "..", "packages", "extensions", "atf-ui", "presets", "atf-unattended.patch.yml"),
      "utf8",
    );
    expect(unattended).toMatch(/- id: skill-filesystem\n\s+name: '@deepseek-ai\/dsh-skill-filesystem'\n\s+config:\n\s+watch: true/);
    expect(unattended).toMatch(/- id: tool-skill\n\s+name: '@deepseek-ai\/dsh-tool-skill'/);
    // 旧关闭形态不得回归：把 disabled: true 加回任一插件即红（对抗用例）
    expect(pluginBlockOf(unattended, "skill-filesystem", "tool-skill")).not.toContain("disabled: true");
    expect(pluginBlockOf(unattended, "tool-skill", "tool-goal")).not.toContain("disabled: true");
  });
  it("全自动预设装配后技能目录无非 atf- 前缀条目（引导面纯度——混入非 atf- 目录即红）", () => {
    const kernelSkillsDir = join(process.env["ATF_KERNEL_SOURCE"] ?? join(repoRoot, "..", "AgenticTrainingFlow"), "skills");
    if (!existsSync(kernelSkillsDir)) throw new Error("内核技能目录解析不到——本测试要求 ATF_KERNEL_SOURCE 指向内核仓");
    // 装配口径＝试跑环境同款：内核 skills/ 下带 SKILL.md 的目录链进 <HOME>/.agents/skills，
    // 宿主从那里把技能目录报给模型——条目名即技能目录名（channel skillCatalogOf 同口径）。
    const linkInto = (home: string): void => {
      const target = join(home, ".agents", "skills");
      mkdirSync(target, { recursive: true });
      for (const entry of readdirSync(kernelSkillsDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !existsSync(join(kernelSkillsDir, entry.name, "SKILL.md"))) continue;
        symlinkSync(join(kernelSkillsDir, entry.name), join(target, entry.name), "dir");
      }
    };
    const impureOf = (home: string): string[] =>
      readdirSync(join(home, ".agents", "skills")).sort().filter((name) => !/^atf-/.test(name));
    const home = tempRoot("atf-skill-purity-");
    linkInto(home);
    const clean = impureOf(home);
    expect(clean, `装配后技能目录混入非 atf- 前缀条目：${clean.join("、")}`).toEqual([]);
    // 红路径自证：同一条纯度判据跑在混入非 atf- 技能的装配上必须点名违例
    mkdirSync(join(home, ".agents", "skills", "evil-guide"), { recursive: true });
    writeFileSync(join(home, ".agents", "skills", "evil-guide", "SKILL.md"), "# 非 ATF 技能（对抗注入）\n");
    expect(impureOf(home)).toEqual(["evil-guide"]);
  });
  it("免审清单在 atf-tools config.approvalPolicy：显式工具名、零 atf_ 前缀、零治理点", () => {
    const block = template.slice(template.indexOf("approvalPolicy:"), template.indexOf("# —— M3 品牌定稿"));
    expect(block).toContain("preset: atf-training");
    for (const tool of ["atf_pipeline_stage", "atf_config_confirm", "atf_training_preflight", "atf_records_query", "atf_label_qc_resolve", "atf_admit_data", "atf_gate"]) { // D170v2 步3:链内可逆面免审扩至 7 项
      expect(block).toContain(`- ${tool}`);
    }
    // 治理点排除（既有裁定「GPU 训练启动确认任何档位阻塞」因此无需废止）
    for (const governed of ["atf_run_training", "atf_publish_confirm", "atf_publish_model", "atf_scratch_exec", "atf_quantize_annotations"]) { // gate/admit 已改判链内免审(D170v2 步3)；2026-11-29 两个退役的训练启动入口自名单去掉
      expect(block).not.toContain(`- ${governed}`);
      expect(block).not.toContain(governed);
    }
    // 禁前缀/通配：清单行必须是完整工具名（无 atf_* / atf_ 结尾通配）
    const entries = block.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("- "));
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect(entry).toMatch(/^- atf_[a-z_]+$/);
  });
  it("投影面：injectMonitorGlobal catalog 投影仍为 additive（三档时代形态不变）", () => {
    const html = injectMonitorGlobal(
      "<html><head></head><body></body></html>",
      "/runs/atf-ui/monitor.json",
      { mode: "real", version: "v0.7.11b0" },
      { key: "danger-full-access", label: "Full access" },
      [
        { key: "read-only", label: "Read only" },
        { key: "workspace-write", label: "Workspace write" },
        { key: "danger-full-access", label: "Full access" },
      ],
    );
    expect(html).toContain('"permissionPresets":[{"key":"read-only","label":"Read only"},{"key":"workspace-write","label":"Workspace write"},{"key":"danger-full-access","label":"Full access"}]');
    expect(html).toContain('"permissionPreset":{"key":"danger-full-access","label":"Full access"}');
    // 缺席 catalog＝旧装配面零变化（不投影该键）
    expect(injectMonitorGlobal("<html></html>", "/m.json")).not.toContain("permissionPresets");
  });
});

// ---------------------------------------------------------------- 段2 两轴判据（fail-closed）

describe("两轴改造 段2：预设 + 权限档双齐才自动驾驶（任一缺席 fail-closed）", () => {
  const exec = { agent: { session: { id: "sess-axis" } } };
  const ctxOf = (axes: { preset?: string | null; sandbox?: string | null }) => ({
    get: (name: string) => {
      if (name === "sessionProjections") {
        return {
          stateOf: (_s: unknown, key: string) => {
            if (key === "agentPreset") return axes.preset === undefined ? "atf-training" : axes.preset;
            if (key === "sandboxMode") return axes.sandbox === undefined ? "danger-full-access" : axes.sandbox;
            return undefined;
          },
        };
      }
      if (name === "permissionPresets") {
        return {
          current: () => "any",
          resolve: () => ({ sandbox: axes.sandbox === undefined ? "danger-full-access" : axes.sandbox }),
        };
      }
      return undefined;
    },
  });
  it("两轴齐备 → isTrainingAutopilot true（预设/权限档各自可见）", () => {
    expect(isTrainingAutopilot(ctxOf({}), exec)).toBe(true);
    expect(agentPresetOf(ctxOf({}), exec)).toBe("atf-training");
    expect(sandboxModeOf(ctxOf({}), exec)).toBe("danger-full-access");
  });
  it("只缺预设轴（standard）或只缺权限轴（workspace-write）→ 一律 false", () => {
    expect(isTrainingAutopilot(ctxOf({ preset: "standard" }), exec)).toBe(false);
    expect(isTrainingAutopilot(ctxOf({ sandbox: "workspace-write" }), exec)).toBe(false);
    expect(isTrainingAutopilot(ctxOf({ preset: null }), exec)).toBe(false);
    expect(isTrainingAutopilot(ctxOf({ sandbox: null }), exec)).toBe(false);
  });
  it("服务缺席 / 会话缺席 / stateOf 抛错 → 一律 false（fail-closed 阻塞审批语义不变）", () => {
    expect(isTrainingAutopilot({ get: () => undefined }, exec)).toBe(false);
    expect(isTrainingAutopilot(ctxOf({}), { agent: undefined })).toBe(false);
    expect(isTrainingAutopilot({ get: () => { throw new Error("boom"); } }, exec)).toBe(false);
  });
  it("ATF 预设 id 常量与声明单源一致（防两份字面量漂移）", () => {
    // 预设声明已从模板迁到 bundle 层：id 常量对 bundle presets，模板只保留 approvalPolicy 引用
    const template = readFileSync(join(repoRoot, "deploy", "profiles", "web", "cordis.patch.template.yml"), "utf8");
    const bundle = presetPatch();
    // 预设声明单源＝bundle presets；模板里只剩 approvalPolicy 的 preset 引用（不校验，避免把引用当声明）
    expect(bundle).toContain(`id: ${ATF_TRAINING_PRESET}`);
  });
});

// ---------------------------------------------------------------- 段3 直通留痕判定真值表（ADR-0022：直通无轴，命中即留痕放行）

describe("ADR-0022 段3：训练链直通留痕 = chainTools 显式命中（无轴条件；atf_* 恒 next）", () => {
  const policy: ApprovalExemptPolicy = {
    preset: "atf-training",
    chainTools: ["chain_advance", "grep"],
  };
  const outcomeOf = (toolName: string, declared: ApprovalExemptPolicy | undefined = policy) =>
    exemptOutcomeOf({ toolName }, { policy: declared });

  it("chainTools 显式命中 → allowed-once / basis=chain（不看预设与权限档——直通无轴）", () => {
    expect(outcomeOf("chain_advance")).toEqual({ outcome: "allowed-once", basis: "chain" });
    expect(outcomeOf("grep")).toEqual({ outcome: "allowed-once", basis: "chain" });
  });
  it("未声明 chainTools / 未给 policy → null（next()，vendor 面板兜底）", () => {
    expect(outcomeOf("chain_advance", { preset: "atf-training", chainTools: [] })).toBeNull();
    expect(exemptOutcomeOf({ toolName: "chain_advance" }, {})).toBeNull();
    expect(exemptOutcomeOf({ toolName: "chain_advance" })).toBeNull();
  });
  it("atf_* 契约工具恒 null（B 层确认卡保护，即使被误列进 chainTools）：训练启动/发布/release/门/准入/临时执行", () => {
    for (const governed of ["atf_run_training", "atf_publish_confirm", "atf_publish_model", "atf_evaluate", "atf_gate", "atf_admit_data", "atf_scratch_exec"]) {
      expect(outcomeOf(governed)).toBeNull();
    }
    expect(outcomeOf("atf_pipeline_stage", { preset: "atf-training", chainTools: ["atf_pipeline_stage"] })).toBeNull();
  });
  it("禁前缀匹配：清单精确命中，同前缀治理点不被连带放行", () => {
    const loose: ApprovalExemptPolicy = { preset: "atf-training", chainTools: ["chain_advance"] };
    expect(outcomeOf("chain_advance_v2", loose)).toBeNull();
    expect(outcomeOf("atf_run_training", { preset: "atf-training", chainTools: ["atf_"] })).toBeNull();
  });
  it("bash/write 类：留痕闭集，恒 allowed-once / basis=bash-write（不看清单与档位）", () => {
    for (const toolName of ["bash", "write", "edit"]) {
      expect(outcomeOf(toolName, { preset: "", chainTools: [] })).toEqual({ outcome: "allowed-once", basis: "bash-write" });
    }
  });
  it("清单外（非 atf_、非 bash/write、不在 chainTools）→ null", () => {
    expect(outcomeOf("sort")).toBeNull();
  });
});

// ---------------------------------------------------------------- 段2 confirmFace 全自动分支

describe("批㊶-Q 段2 atf_config_confirm 全自动分支（免阻塞落快照＋agent 推荐护栏＋通报）", () => {
  it("present＋域内推荐：免审批落快照（auto/tier/sources），alerts info·config_auto 通报含全键取值＋来源，无 pending 卡", async () => {
    const root = seedRun(tempRoot("kQ-auto-"));
    const recorded = { approvals: [] as string[] };
    const tools = buildConfirmTools({ runsRoot: root, ctx: autopilotCtx(recorded) });
    const result = (await findTool(tools, "atf_config_confirm").execute(
      { action: "present", run_id: "run-q", recommend: { num_train_epochs: 3, learning_rate: "2e-4", lora_rank: 64, reason: "2.8万样本→3 epochs 防欠拟合" } },
      sessionExec,
    )) as Record<string, unknown>;
    // 免阻塞：审批零调用；结构化 auto 面
    expect(recorded.approvals).toHaveLength(0);
    expect(result).toMatchObject({ ok: true, confirmed: true, auto: true, tier: "atf-training" });
    // 推荐域内原样采纳（不做判断——lr 2e-4 非 clamp 出口形态也保留）
    const fields = result.fields as Array<{ key: string; value: string; tag: string }>;
    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
    expect(byKey["num_train_epochs"]).toEqual({ key: "num_train_epochs", value: "3", tag: "agent_recommend" });
    expect(byKey["learning_rate"]).toEqual({ key: "learning_rate", value: "2e-4", tag: "agent_recommend" });
    expect(byKey["lora_rank"]).toEqual({ key: "lora_rank", value: "64", tag: "agent_recommend" });
    expect(byKey["lora_alpha"]).toEqual({ key: "lora_alpha", value: "128", tag: "agent_recommend" });
    // 快照 auto 面＋逐键来源（agent 推荐键＝default:agent-recommend:<简据>，其余＝default:harness-smart-defaults）
    const snap = JSON.parse(readFileSync(join(root, "run-q", "webui", "config-snapshot.json"), "utf8")) as { auto?: boolean; tier?: string; sources?: Record<string, string>; confirmed: Record<string, string> };
    expect(snap.auto).toBe(true);
    expect(snap.tier).toBe("atf-training");
    expect(snap.confirmed["num_train_epochs"]).toBe("3");
    expect(snap.sources?.["num_train_epochs"]).toMatch(/^default:agent-recommend:.+/);
    expect(snap.sources?.["cutoff_len"]).toBe("default:harness-smart-defaults");
    // 通报：alerts.json info·config_auto，含取值＋来源标注＋推荐理由
    const alerts = readAlertsFile(join(root, "run-q"));
    const notice = alerts.find((a) => a["kind"] === "config_auto");
    expect(notice).toMatchObject({ level: "info" });
    expect(String(notice?.["reason"])).toContain("num_train_epochs=3");
    expect(String(notice?.["reason"])).toContain("default:agent-recommend:");
    expect(String(notice?.["reason"])).toContain("2.8万样本");
    // 无 pending 卡（卡面内容转为通报——无审批可应答面）
    expect(existsSync(join(root, "run-q", "webui", "pending-confirm.json"))).toBe(false);
    // E4-乙（改动 2）：停写 iteration-config——param_sources/training 段由内核 training_prep 段写
    // （user_confirmed(ref=stage:training_overrides)）；确认链零触碰内核产物（夹具原值原样）
    const iter = JSON.parse(readFileSync(join(root, "run-q", "prep", "iteration-config", "iteration-config.json"), "utf8")) as { param_sources?: Record<string, string>; training?: Record<string, unknown> };
    expect(iter.param_sources).toBeUndefined(); // 停写锚：确认链不再落 param_sources
    expect(iter.training?.["num_train_epochs"]).toBe(2); // 夹具预置原值——零改写（回写时代会被改成 "3"）
  });
  it("越界推荐逐键拦截回退：epochs 15 / lr 9e-4 被拒（终值=登记建议），拦截事实进通报；快照仍落盘", async () => {
    const root = seedRun(tempRoot("kQ-clamp-"));
    const tools = buildConfirmTools({ runsRoot: root, ctx: autopilotCtx() });
    const result = (await findTool(tools, "atf_config_confirm").execute(
      { action: "present", run_id: "run-q", recommend: { num_train_epochs: 15, learning_rate: "9e-4" } },
      sessionExec,
    )) as Record<string, unknown>;
    expect(result).toMatchObject({ ok: true, confirmed: true, auto: true });
    const fields = result.fields as Array<{ key: string; value: string; tag: string }>;
    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
    expect(byKey["num_train_epochs"]).toEqual({ key: "num_train_epochs", value: "2", tag: "from_registry" });
    expect(byKey["learning_rate"]).toEqual({ key: "learning_rate", value: "1e-4", tag: "from_registry" });
    const report = result.recommend_report as Array<{ key: string; accepted: boolean; note: string }>;
    expect(report.find((v) => v.key === "num_train_epochs")?.accepted).toBe(false);
    expect(report.find((v) => v.key === "num_train_epochs")?.note).toContain("越界被拒");
    expect(String(result.notification)).toContain("拦截");
  });
  it("rank 非档位（24）拦截；推荐缺失全键回退固定建议（不猜不编造）", async () => {
    const root = seedRun(tempRoot("kQ-fallback-"));
    const tools = buildConfirmTools({ runsRoot: root, ctx: autopilotCtx() });
    const rankResult = (await findTool(tools, "atf_config_confirm").execute(
      { action: "present", run_id: "run-q", recommend: { lora_rank: 24 } },
      sessionExec,
    )) as Record<string, unknown>;
    const rankFields = rankResult.fields as Array<{ key: string; value: string }>;
    expect(Object.fromEntries(rankFields.map((f) => [f.key, f]))["lora_rank"]).toMatchObject({ key: "lora_rank", value: "32" });

    const root2 = seedRun(tempRoot("kQ-missing-"));
    const missing = (await findTool(buildConfirmTools({ runsRoot: root2, ctx: autopilotCtx() }), "atf_config_confirm").execute(
      { action: "present", run_id: "run-q", recommend: {} },
      sessionExec,
    )) as Record<string, unknown>;
    expect(missing).toMatchObject({ ok: true, recommend: "missing_fallback_defaults" });
    expect(String(missing.notification)).toContain("agent 推荐缺失——全键回退固定建议");
  });
  it("全自动档 amend 结构化改参（F5 edits 形态）：同样免阻塞，改参键来源 user-specified", async () => {
    const root = seedRun(tempRoot("kQ-amend-"));
    const recorded = { approvals: [] as string[] };
    const tools = buildConfirmTools({ runsRoot: root, ctx: autopilotCtx(recorded) });
    const result = (await findTool(tools, "atf_config_confirm").execute(
      { action: "amend", run_id: "run-q", edits: { learning_rate: "2e-4" } },
      sessionExec,
    )) as Record<string, unknown>;
    expect(recorded.approvals).toHaveLength(0);
    expect(result).toMatchObject({ ok: true, confirmed: true, auto: true });
    const sources = result.sources as Record<string, string>;
    expect(sources["learning_rate"]).toBe("user-specified");
    const fields = result.fields as Array<{ key: string; value: string; tag: string }>;
    expect(Object.fromEntries(fields.map((f) => [f.key, f]))["learning_rate"]).toMatchObject({ value: "2e-4", tag: "need_confirm" });
  });
});

describe("批㊶-Q 段2 手动档回归（确认卡行为零变化＋recommend 不消费）", () => {
  it("手动档 present：审批链原样（requestApproval 调用），确认完成后 pending 卡清（增补二3——.answered 备份留存），alerts 无 config_auto 通报", async () => {
    const root = seedRun(tempRoot("kQ-manual-"));
    const recorded = { approvals: [] as string[] };
    const tools = buildConfirmTools({ runsRoot: root, ctx: manualCtx(recorded) });
    const result = (await findTool(tools, "atf_config_confirm").execute({ action: "present", run_id: "run-q" }, sessionExec)) as Record<string, unknown>;
    expect(recorded.approvals).toHaveLength(1);
    expect(result).toMatchObject({ ok: true, confirmed: true });
    // 增补二3：确认完成即清 pending 卡（备份改名 .answered——原文件不在场）
    expect(existsSync(join(root, "run-q", "webui", "pending-confirm.json"))).toBe(false);
    const webuiFiles = readdirSync(join(root, "run-q", "webui"));
    expect(webuiFiles.some((f) => f.startsWith("pending-confirm.json.answered."))).toBe(true);
    expect(existsSync(join(root, "run-q", "webui", "alerts.json"))).toBe(false);
    expect(result["auto"]).toBeUndefined();
  });
  it("增补二3：自动档确认清理历史残留 pending 卡（手动卡后切档场景）", async () => {
    const root = seedRun(tempRoot("kQ-auto-pending-"));
    mkdirSync(join(root, "run-q", "webui"), { recursive: true });
    writeFileSync(join(root, "run-q", "webui", "pending-confirm.json"), '{"kind":"config_confirm","run_id":"run-q"}');
    const tools = buildConfirmTools({ runsRoot: root, ctx: autopilotCtx() });
    await findTool(tools, "atf_config_confirm").execute({ action: "present", run_id: "run-q" }, sessionExec);
    expect(existsSync(join(root, "run-q", "webui", "pending-confirm.json"))).toBe(false);
    const webuiFiles = readdirSync(join(root, "run-q", "webui"));
    expect(webuiFiles.some((f) => f.startsWith("pending-confirm.json.answered."))).toBe(true);
  });
  it("手动档 recommend 参数不消费（自动档专属）——不落快照不通报，结构化提示", async () => {
    const root = seedRun(tempRoot("kQ-manual-rec-"));
    const tools = buildConfirmTools({ runsRoot: root, ctx: manualCtx() });
    const result = (await findTool(tools, "atf_config_confirm").execute(
      { action: "present", run_id: "run-q", recommend: { num_train_epochs: 3 } },
      sessionExec,
    )) as Record<string, unknown>;
    expect(result).toMatchObject({ ok: false });
    expect(String(result.note)).toContain("全自动训练档专属");
    expect(existsSync(join(root, "run-q", "webui", "config-snapshot.json"))).toBe(false);
  });
});

// ---------------------------------------------------------------- 段3 OOM 自动降档重发

const TRAIN_SH_TEMPLATE = [
  "#!/usr/bin/env bash",
  "# test fixture",
  "export NPROC_PER_NODE=8",
  "export MASTER_PORT=${MASTER_PORT:-29517}",
  "TRAIN_CMD=(",
  "  'llamafactory-cli' \\",
  "  'train' \\",
  "  '--per_device_train_batch_size' \\",
  "  '2' \\",
  "  '--gradient_accumulation_steps' \\",
  "  '16' \\",
  "  '--bf16'",
  ")",
  'if [[ "${DRY_RUN:-0}" == "1" ]]; then',
  "  printf 'COMMAND='; printf '%q ' \"${TRAIN_CMD[@]}\"; printf '\\n'",
  "  echo ADMISSION=pass",
  "  exit 0",
  "fi",
  "echo training-sim",
  "",
].join("\n");

describe("批㊶-Q 段3 OOM 自动降档重发（纯函数＋编排护栏）", () => {
  it("批参解析：bs/accum/nproc 三值提取；特征行缺失 fail-closed", () => {
    const ok = readTrainShBatchParams(TRAIN_SH_TEMPLATE);
    expect(ok).toEqual({ bs: 2, accum: 16, nproc: 8 });
    expect(readTrainShBatchParams("echo nothing")).toMatchObject({ error: expect.stringContaining("train_sh_batch_params_missing") });
  });
  it("降档补丁：bs 2→1、accum 16→32、头部来历注记；纯函数不改原文", () => {
    const patched = patchTrainShForOom(TRAIN_SH_TEMPLATE, { bs: 1, accum: 32 }, "2026-10-10T00:00:00Z");
    expect(patched).not.toBeNull();
    expect(patched).toContain("'--per_device_train_batch_size' \\\n  '1' \\");
    expect(patched).toContain("'--gradient_accumulation_steps' \\\n  '32' \\");
    expect(patched).toContain("OOM 自动降档重发");
    // 原文不动（调用方写新文件）
    expect(TRAIN_SH_TEMPLATE).toContain("'--per_device_train_batch_size' \\\n  '2' \\");
    // 特征行缺失 → null
    expect(patchTrainShForOom("echo x", { bs: 1, accum: 32 }, "n")).toBeNull();
  });
  it("编排 happy path：通报先于重发（alerts 在 tmux 之前），fallback 脚本 bs1/accum32，状态文件落盘，原 train.sh 不动", async () => {
    const root = tempRoot("kQ-oom-");
    const runDir = join(root, "run-q");
    mkdirSync(join(runDir, "launch"), { recursive: true });
    writeFileSync(join(runDir, "launch", "train.sh"), TRAIN_SH_TEMPLATE);
    const calls: string[] = [];
    const outcome = await maybeAutoOomFallback({
      runDir,
      runId: "run-q",
      logDir: join(root, "logs"),
      alert: { level: "error", kind: "probe", reason: "CUDA out of memory（训练日志 OOM 特征）", since: "2026-10-10T00:00:00.000Z" },
      now: () => new Date("2026-10-10T00:05:00Z"),
      log: () => {},
      exists: (abs) => existsSync(abs),
      readText: (abs) => (existsSync(abs) ? readFileSync(abs, "utf8") : null),
      writeText: (abs, text) => {
        mkdirSync(join(abs, ".."), { recursive: true });
        writeFileSync(abs, text, "utf8");
      },
      dryRun: async () => ({ code: 0, stdout: "ADMISSION=pass\n" }),
      probePort: async () => null,
      tmux: (command) => calls.push(command),
      rotateLog: (logPath) => calls.push(`rotate:${logPath}`),
      startIngest: (logPath) => calls.push(`ingest:${logPath}`),
    });
    expect(outcome.triggered).toBe(true);
    expect(calls[0]).toContain("rotate:");
    expect(calls[1]).toContain("kill-session");
    // 批㊶-ISO E1/D2①：重发会话名走命名域单源＋命令构造带测试 socket 注入（fixture env 同源）
    expect(calls[1]).toContain(resolveLaunchSessionName(trainingSessionBase("run-q")));
    expect(calls[1]).toContain(tmuxSocketFlag().trim());
    expect(calls[2]).toContain("new-session");
    expect(calls[2]).toContain(resolveLaunchSessionName(trainingSessionBase("run-q")));
    expect(calls[2]).toContain(tmuxSocketFlag().trim());
    expect(calls[2]).toContain("train-oom-fallback.sh");
    // 通报先于重发（alerts.json 已在 tmux 调用前写盘）
    const alerts = readAlertsFile(runDir);
    const notice = alerts.find((a) => a["kind"] === "oom_fallback");
    expect(notice).toMatchObject({ level: "info" });
    expect(String(notice?.["reason"])).toContain("2→1");
    expect(String(notice?.["reason"])).toContain("16→32");
    expect(String(notice?.["reason"])).toContain("256 不变");
    // fallback 脚本降档形态＋原件不动
    const fallbackText = readFileSync(join(runDir, "launch", "train-oom-fallback.sh"), "utf8");
    expect(fallbackText).toContain("'--per_device_train_batch_size' \\\n  '1' \\");
    expect(fallbackText).toContain("'--gradient_accumulation_steps' \\\n  '32' \\");
    expect(readFileSync(join(runDir, "launch", "train.sh"), "utf8")).toBe(TRAIN_SH_TEMPLATE);
    // 状态文件（每 run 一次护栏）
    const state = JSON.parse(readFileSync(oomFallbackStatePath(runDir), "utf8")) as Record<string, unknown>;
    expect(state).toMatchObject({ status: "relaunched", bs: 1, accum: 32, global_batch: 256 });
  });
  it("护栏：状态文件在场／bs 已 1／非探针 OOM 告警 → 不重发", async () => {
    const mk = async (preState: boolean, alert: { level: string; kind?: string; reason: string; since: string }): Promise<{ triggered: boolean }> => {
      const root = tempRoot("kQ-guard-");
      const runDir = join(root, "run-q");
      mkdirSync(join(runDir, "launch"), { recursive: true });
      writeFileSync(join(runDir, "launch", "train.sh"), TRAIN_SH_TEMPLATE);
      if (preState) {
        mkdirSync(join(runDir, "webui"), { recursive: true });
        writeFileSync(oomFallbackStatePath(runDir), "{}\n");
      }
      const outcome = await maybeAutoOomFallback({
        runDir, runId: "run-q", logDir: join(root, "logs"), alert,
        now: () => new Date(), log: () => {},
        exists: (abs) => existsSync(abs),
        readText: (abs) => (existsSync(abs) ? readFileSync(abs, "utf8") : null),
        writeText: (abs, text) => writeFileSync(abs, text, "utf8"),
        dryRun: async () => ({ code: 0, stdout: "ADMISSION=pass" }),
        probePort: async () => null,
        tmux: () => {}, rotateLog: () => {}, startIngest: () => {},
      });
      return { triggered: outcome.triggered };
    };
    expect((await mk(true, { level: "error", kind: "probe", reason: "CUDA out of memory", since: "s" })).triggered).toBe(false);
    expect((await mk(false, { level: "info", kind: "config_auto", reason: "CUDA out of memory", since: "s" })).triggered).toBe(false);
    expect((await mk(false, { level: "error", kind: "probe", reason: "训练疑似停滞", since: "s" })).triggered).toBe(false);
    const root2 = tempRoot("kQ-bs1-");
    const runDir2 = join(root2, "run-q");
    mkdirSync(join(runDir2, "launch"), { recursive: true });
    writeFileSync(join(runDir2, "launch", "train.sh"), TRAIN_SH_TEMPLATE.replace("'--per_device_train_batch_size' \\\n  '2' \\", "'--per_device_train_batch_size' \\\n  '1' \\").replace("'--gradient_accumulation_steps' \\\n  '16' \\", "'--gradient_accumulation_steps' \\\n  '32' \\"));
    const skip = await maybeAutoOomFallback({
      runDir: runDir2, runId: "run-q", logDir: join(root2, "logs"),
      alert: { level: "error", kind: "probe", reason: "CUDA out of memory", since: "s" },
      now: () => new Date(), log: () => {},
      exists: (abs) => existsSync(abs),
      readText: (abs) => (existsSync(abs) ? readFileSync(abs, "utf8") : null),
      writeText: (abs, text) => writeFileSync(abs, text, "utf8"),
      dryRun: async () => ({ code: 0, stdout: "ADMISSION=pass" }),
      probePort: async () => null, tmux: () => {}, rotateLog: () => {}, startIngest: () => {},
    });
    expect(skip.triggered).toBe(false);
    expect(JSON.parse(readFileSync(oomFallbackStatePath(runDir2), "utf8"), undefined)).toMatchObject({ status: "skipped_already_bs1" });
    expect((await mk(false, { level: "info", kind: "config_auto", reason: "CUDA out of memory", since: "s" })).triggered).toBe(false);
    expect((await mk(false, { level: "error", kind: "probe", reason: "训练疑似停滞", since: "s" })).triggered).toBe(false);
  });
  it("护栏：DRY_RUN 不过／端口占用 → warn 通报＋不重发＋状态留痕", async () => {
    const mk = (dry: { code: number; stdout: string }, port: unknown | null): Promise<{ triggered: boolean; runDir: string }> => {
      const root = tempRoot("kQ-fail-");
      const runDir = join(root, "run-q");
      mkdirSync(join(runDir, "launch"), { recursive: true });
      writeFileSync(join(runDir, "launch", "train.sh"), TRAIN_SH_TEMPLATE);
      return maybeAutoOomFallback({
        runDir, runId: "run-q", logDir: join(root, "logs"),
        alert: { level: "error", kind: "probe", reason: "CUDA out of memory", since: "s" },
        now: () => new Date(), log: () => {},
        exists: (abs) => existsSync(abs),
        readText: (abs) => (existsSync(abs) ? readFileSync(abs, "utf8") : null),
        writeText: (abs, text) => writeFileSync(abs, text, "utf8"),
        dryRun: async () => dry,
        probePort: async () => port,
        tmux: () => {}, rotateLog: () => {}, startIngest: () => {},
      }).then((outcome) => ({ triggered: outcome.triggered, runDir }));
    };
    const dryFail = await mk({ code: 1, stdout: "ADMISSION=fail" }, null);
    expect(dryFail.triggered).toBe(false);
    const alerts = readAlertsFile(join(dryFail.runDir));
    expect(alerts.find((a) => a["kind"] === "oom_fallback")).toMatchObject({ level: "warn" });
    const portBusy = await mk({ code: 0, stdout: "ADMISSION=pass" }, { occupied: true });
    expect(portBusy.triggered).toBe(false);
    expect(readAlertsFile(join(portBusy.runDir)).find((a) => a["kind"] === "oom_fallback")).toMatchObject({ level: "warn" });
  });
});

// ------------------------------------------------- 批㊶Q增补一 danger 卡收窄（裁定 1 乙）


/** 启动确认卡应答可控的 ctx 桩（tierCtx 的 request 恒 allowed-once——本组需要暂停形态）。
 *  审批请求照记（recorded.approvals）——启动确认改走确认卡后，这里应当恒为空。 */
const tierCtxConfirm = (
  axes: { preset: string | null; sandbox: string },
  answer: string,
  recorded: { approvals: string[]; cards: Array<{ question: string; detail: string }> },
) => ({
  get: (service: string) => {
    if (service === "permissionPresets") {
      return {
        current: (session: unknown) => (session !== undefined ? "danger-full-access" : axes.sandbox),
        resolve: () => ({ sandbox: axes.sandbox, approval: "ask" }),
        defaultPreset: "danger-full-access",
      };
    }
    if (service === "sessionProjections") {
      return {
        stateOf: (_session: unknown, key: string) =>
          key === "agentPreset" ? axes.preset : key === "sandboxMode" ? axes.sandbox : undefined,
      };
    }
    if (service === "approval") {
      return { request: async (req: { reason: string }) => { recorded.approvals.push(req.reason); return "allowed-once"; } };
    }
    if (service === "userQuestions") {
      return {
        ask: async ({ questions }: { questions: ReadonlyArray<{ id: string; question?: string; detail?: string }> }) => {
          recorded.cards.push({ question: String(questions[0]?.question ?? ""), detail: String(questions[0]?.detail ?? "") });
          return { answers: questions.map((question) => ({ id: question.id, selected: [answer], custom: "" })) };
        },
      };
    }
    return undefined;
  },
});

/** 自动驾驶两轴 / 人工两轴（启动确认卡阻塞回归的两侧）。 */
const AUTOPILOT_AXES = { preset: "atf-training", sandbox: "danger-full-access" } as const;
const MANUAL_AXES = { preset: "standard", sandbox: "danger-full-access" } as const;

// ── 入口并一（2026-12-04）：上面两档的启动确认卡用例迁经「按段推进」第 14 段（training_run）
// ——能启动训练的入口只剩本段，启动执行体抽成导出的 executeTrainingStart（工具入口的 start
// 动作随之退役）。装配形态照生产 index.ts：buildPipelineTool 第四参 deps 注入真执行体
// （函数闭包、cfg 调用时才取——不用替身，本组测的就是真执行体经段的卡序）。经段后段回执把
// 启动回执整体放 launch_receipt 键下、started/card_shown 提到顶层。夹具照新判据
// pipelineTrainingRun.test.ts：RunLayout/v3 canonical 最小盘面（内核段方法前序三键的再水合源）
// ＋可启动的启动件；本组只走卡上暂停，不真起训练、不占 tmux。真内核驱动脚本经
// ATF_KERNEL_SOURCE 的转发壳（同生产 pipelineCommand 形态），未设则整组跳过。──

// 真内核脚本被反复 spawn——不在内核工作区落 __pycache__（共享工作区，不添杂物）。
process.env["PYTHONDONTWRITEBYTECODE"] = "1";

const REAL_KERNEL_DIR = process.env["ATF_KERNEL_SOURCE"];
const kernelScript = REAL_KERNEL_DIR === undefined ? null : join(REAL_KERNEL_DIR, "tools", "walkthrough_pipeline.py");
const KERNEL_CMD = kernelScript !== null && existsSync(kernelScript) ? `python3 ${kernelScript}` : null;
const KERNEL_SKIP_NOTE = KERNEL_CMD === null ? "【跳过：未设 ATF_KERNEL_SOURCE 或内核转发壳不在场】" : "";

/** RunLayout/v3 冻结骨架（run.json 的 dirs 声明闭集——内核 _declared_dirs 校验面）。 */
const RUN_LAYOUT_V3_DIRS = [
  "config", "config/iteration-config", "config/experiment-setup", "config/bootstrap",
  "data", "data/variants", "data/l1", "data/risk-signals",
  "stage", "launch", "training", "eval",
  "analysis", "analysis/decisions", "analysis/journal", "analysis/verification",
  "publish", "publish/models", "runtime", "runtime/webui", "runtime/loop",
];

let nextStagePort = 39_581;
let nextStageRunSeq = 0;

/** 经段用例的任务目录（RunLayout/v3 canonical）＋可启动的启动件（夹具照
 *  pipelineTrainingRun.test.ts 的 seedPipelineRun——本组用例只需走到「出卡→暂停」）：
 *  run.json 合法身份；datasets/walkthrough-pl@<pin12> 唯一登记类；splits 切分证据；
 *  publish-ws-x 唯一在场；config/iteration-config 指向本地假模型目录（模型复核过闸）；
 *  launch/train.sh 替身（冷端口＋DRY_RUN 遍 pass）＋启动清单（指纹与账本声明）＋prelaunch 报告。 */
const seedStageRun = async (): Promise<{ ws: string; runId: string; runDir: string }> => {
  const runId = `q-r${(nextStageRunSeq += 1)}`;
  const ws = tempRoot("kQz1-stage-");
  const runDir = join(ws, "experiments", "exp-1", runId);
  const launchDir = join(runDir, "launch");
  mkdirSync(join(runDir, "config", "iteration-config"), { recursive: true });
  mkdirSync(launchDir, { recursive: true });
  mkdirSync(join(runDir, "stage"), { recursive: true });
  mkdirSync(join(runDir, "publish-ws-x"), { recursive: true });
  mkdirSync(join(ws, "datasets", "walkthrough-pl@0123456789ab"), { recursive: true });
  mkdirSync(join(ws, "splits", "walkthrough-pl"), { recursive: true });
  writeFileSync(join(runDir, "run.json"), `${JSON.stringify({
    layout_version: "RunLayout/v3",
    workspace_id: "q-ws",
    run_id: runId,
    experiment_id: "exp-1",
    created_at: "2026-12-04T00:00:00Z",
    dirs: RUN_LAYOUT_V3_DIRS,
  }, null, 1)}\n`);
  writeFileSync(join(ws, "splits", "walkthrough-pl", "split_manifest.json"), `${JSON.stringify({ row_digest: "a".repeat(64), total: 8 }, null, 1)}\n`);
  const modelDir = join(ws, "models", "fake-model");
  mkdirSync(modelDir, { recursive: true });
  writeFileSync(join(modelDir, "config.json"), "{}\n");
  const configPath = join(runDir, "config", "iteration-config", "iteration-config.json");
  writeFileSync(configPath, `${JSON.stringify({
    schema_version: "IterationConfig/v1",
    base_model: { path: modelDir },
    output: { run_name: runId },
    training: { learning_rate: "1e-4", num_train_epochs: 2, per_device_train_batch_size: 2, nproc_per_node: 1 },
  }, null, 1)}\n`);
  const ledger = join(ws, "approval-ledger", "training-release.jsonl");
  const port = nextStagePort;
  nextStagePort += 1;
  writeFileSync(join(launchDir, "train.sh"), [
    "#!/bin/bash",
    `export MASTER_PORT=\${MASTER_PORT:-${String(port)}}`,
    "export NPROC_PER_NODE=1",
    "echo 'SHA=pass entries=1'",
    "echo 'ADMISSION=pass keys=1'",
    "TRAIN_CMD=( '--learning_rate' '1e-4' '--num_train_epochs' '2' '--per_device_train_batch_size' '2' )",
    "exit 0",
  ].join("\n") + "\n");
  writeFileSync(join(launchDir, "prelaunch-report.md"), "# 训练前报告\n");
  const subject = await releaseSubjectShaOf(readFileSync(configPath));
  writeFileSync(join(launchDir, "launch_manifest.json"), `${JSON.stringify({
    iteration_config_sha256: subject,
    approval_ledger: ledger,
    summary_card: { epochs: 2, train_samples: 8 },
    global_batch: 4,
  }, null, 1)}\n`);
  return { ws, runId, runDir };
};

/** 装配形态照生产 index.ts（buildPipelineTool 四参——deps 注入抽出的真执行体，照 index.ts
 *  的传法传函数闭包；cfg 的 canonicalRoots 指本次工作区）。 */
const stageToolOf = (ctx: { get(service: string): unknown }, ws: string): DshToolLike =>
  buildPipelineTool(ctx, KERNEL_CMD as string, 120_000, {
    startTraining: (args, exec) => executeTrainingStart(ctx, {
      runsRoot: ws, logDir: join(ws, "train-logs"), kernelDir: REAL_KERNEL_DIR as string, ctx, canonicalRoots: [ws],
    }, args, exec),
  }) as unknown as DshToolLike;

describe("批㊶Q增补一 启动确认卡在有人值守的任何档阻塞（原 danger 审批卡——2026-11-29 起由确认卡承载）", () => {
  it.skipIf(KERNEL_CMD === null)(`全自动档 经 training_run 段：启动确认卡仍阻塞——确认卡恰一次（正文含真实 GPU 训练启动的三句话），选暂停即结构化拒绝，无审批请求、无 train_auto 通报${KERNEL_SKIP_NOTE}`, async () => {
    const { ws, runId, runDir } = await seedStageRun();
    const recorded = { approvals: [] as string[], cards: [] as Array<{ question: string; detail: string }> };
    const tool = stageToolOf(tierCtxConfirm(AUTOPILOT_AXES, "暂停，我要改参数", recorded), ws);
    const result = (await tool.execute(
      { stage: "training_run", run_id: runId, workspace_path: ws },
      sessionExec,
    )) as Record<string, unknown>;
    // 启动确认卡任何有人值守档都阻塞：确认卡恰一次、零审批请求；暂停即不开训
    expect(recorded.cards).toHaveLength(1);
    expect(recorded.cards[0]?.detail).toContain("将要执行：启动真实 GPU 训练");
    expect(recorded.approvals).toHaveLength(0);
    // 暂停＝段回执 started 假；结构化拒绝整体在 launch_receipt 键下（入口并一约定）
    expect(result["started"]).toBe(false);
    expect(result["launch_receipt"]).toMatchObject({ started: false, error: "launch_not_confirmed", outcome: "paused" });
    // 不再转通报（train_auto 通报块已随裁定 1 乙移除）
    expect(existsSync(join(runDir, "webui", "alerts.json"))).toBe(false);
  }, 120_000);

  it.skipIf(KERNEL_CMD === null)(`手动档 经 training_run 段全链不变：同样一张确认卡＋暂停即停（与全自动档同语义）${KERNEL_SKIP_NOTE}`, async () => {
    const { ws, runId } = await seedStageRun();
    const recorded = { approvals: [] as string[], cards: [] as Array<{ question: string; detail: string }> };
    const tool = stageToolOf(tierCtxConfirm(MANUAL_AXES, "暂停，我要改参数", recorded), ws);
    const result = (await tool.execute(
      { stage: "training_run", run_id: runId, workspace_path: ws },
      sessionExec,
    )) as Record<string, unknown>;
    expect(recorded.cards).toHaveLength(1);
    expect(recorded.cards[0]?.detail).toContain("将要执行：启动真实 GPU 训练");
    expect(recorded.approvals).toHaveLength(0);
    expect(result["started"]).toBe(false);
    expect(result["launch_receipt"]).toMatchObject({ started: false, error: "launch_not_confirmed", outcome: "paused" });
  }, 120_000);

  it("源码锚：GPU 琥珀卡免再确认分支在位（自动驾驶通报化语义保持）＋train_auto 放行通报块已移除", () => {
    const src = readFileSync(join(repoRoot, "packages", "extensions", "atf-tools", "src", "trainingFace.ts"), "utf8");
    // 琥珀卡：训练自动驾驶与无人值守档免再确认（窗口命中即启动）保持 Q 批语义
    expect(src).toContain("if (!autoTierStart && !unattendedLaunch)");
    // 裁定 1 乙：train_auto「训练自动放行（免审批）」通报块不再存在
    expect(src).not.toContain("训练自动放行");
    // 启动确认卡在有人值守的两个档永远保留人工确认（原 danger 审批卡退役）——注释行如实声明
    expect(src).toContain("有人值守的两个档永远保留人工确认");
    expect(src).not.toContain("本 danger 卡永远保留人工审批");
    expect(src).toContain("atf_run_training 不进 chainTools");
  });
});

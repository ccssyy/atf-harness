/**
 * 批㊶-S5 测试锚——设置面数据层（B1/B3：五字段校验·实例派生·生效值投影）／§九基模型锚
 * （卡键基线注入·agentRecommend 本地目录校验·iteration-config base_model.path 嵌套写回）。
 * C1-C3 增补：评估环境三件与量化基座校验、awq_base 生效值投影、保存即写档案（内核脚本）。
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  instanceSettingsPath,
  deriveAtfRoot,
  validateDirWritable,
  validateVenvPath,
  validateEvalEnvPath,
  validateAwqBasePath,
  validateGpuBaseline,
  ensureConventionSubdirs,
  effectiveStorageValues,
} from "@atf/dsh-atf-core";
import { openSettingsStore, EMPTY_STORAGE_SETTINGS } from "@atf/dsh-atf-core";
import { DEFAULT_BASE_MODEL_NAME, defaultBaseModelPath } from "@atf/dsh-atf-core";
import { CONFIG_CONFIRM_KEYS, buildConfigConfirmFields } from "@atf/dsh-atf-core";
import { evalAgentRecommend, RECOMMENDABLE_KEYS } from "@atf/dsh-atf-core";
import { buildSettingsReadonlyBlock, persistWebuiEnvProfile } from "../../packages/extensions/atf-ui/src/server.js";
import { resolveInstanceKernelDir } from "../../src/core/workspace/instancePin.js";

const tempRoots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "s5-test-"));
  tempRoots.push(root);
  return root;
};
afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("批㊶-S5 B1——实例派生与设置 store", () => {
  it("store 路径实例隔离：HOME 派生＋env 覆写（§三.2 零跨实例共享）", () => {
    expect(instanceSettingsPath({ HOME: "/home/uat" })).toBe("/home/uat/.atf/webui-settings.json");
    expect(instanceSettingsPath({ HOME: "/home/uat", ATF_DSH_SETTINGS: "/x/s.json" })).toBe("/x/s.json");
    expect(instanceSettingsPath({})).toBe(join(".", ".atf", "webui-settings.json"));
  });
  it("根目录缺省派生：ATF_ATF_ROOT ＞ runsRoot 父目录（…/runs 形态）＞ null", () => {
    expect(deriveAtfRoot({ ATF_ATF_ROOT: "/data/atf" })).toBe("/data/atf");
    expect(deriveAtfRoot({ ATF_DSH_RUNS_ROOT: "/data/atf/uat/runs" })).toBe("/data/atf/uat");
    expect(deriveAtfRoot({ ATF_DSH_RUNS_ROOT: "/x/y/tasks" })).toBeNull();
    expect(deriveAtfRoot({})).toBeNull();
  });
  it("store storage 块读写回环（缺席视为全未配置）", () => {
    const path = join(tempRoot(), "webui-settings.json");
    const store = openSettingsStore(path);
    expect(store.get().storage).toEqual(EMPTY_STORAGE_SETTINGS);
    store.put({ storage: { ...EMPTY_STORAGE_SETTINGS, atf_root: "/data/atf", train_gpu_baseline: "8" } });
    const reread = openSettingsStore(path).get();
    expect(reread.storage.atf_root).toBe("/data/atf");
    expect(reread.storage.train_gpu_baseline).toBe("8");
    expect(reread.storage.model_root).toBe("");
  });
});

describe("批㊶-S5 B3——fail-fast 校验集", () => {
  it("validateDirWritable：不存在/是文件/不可写各拒；可写目录过", () => {
    const root = tempRoot();
    expect(validateDirWritable(join(root, "nope")).ok).toBe(false);
    const file = join(root, "f");
    writeFileSync(file, "x");
    expect(validateDirWritable(file).ok).toBe(false);
    expect(validateDirWritable(root).ok).toBe(true);
    expect(validateDirWritable("").ok).toBe(false);
  });
  it("validateVenvPath：非 venv 拒（缺 bin/python 与 pyvenv.cfg）；pyvenv.cfg 在位过；空＝合法（未配置停下问）", () => {
    const root = tempRoot();
    const notVenv = join(root, "plain");
    mkdirSync(notVenv, { recursive: true });
    expect(validateVenvPath(notVenv).ok).toBe(false);
    const venv = join(root, "venv");
    mkdirSync(join(venv, "bin"), { recursive: true });
    writeFileSync(join(venv, "pyvenv.cfg"), "version = 3.10\n");
    expect(validateVenvPath(venv).ok).toBe(true);
    expect(validateVenvPath(join(root, "nope")).ok).toBe(false);
    expect(validateVenvPath("").ok).toBe(true);
  });
  it("validateGpuBaseline：正整数过；非正整数/超可用卡数拒；空＝跟随探测拉满", () => {
    expect(validateGpuBaseline("8", 8).ok).toBe(true);
    expect(validateGpuBaseline("4", 8).ok).toBe(true);
    expect(validateGpuBaseline("9", 8).ok).toBe(false);
    expect(validateGpuBaseline("abc", 8).ok).toBe(false);
    expect(validateGpuBaseline("", 8).ok).toBe(true);
  });
  it("约定子目录：根保存时缺失创建、已有不动（§三.3 仅新建生效）", () => {
    const root = tempRoot();
    mkdirSync(join(root, "runs"), { recursive: true });
    const created = ensureConventionSubdirs(root);
    expect(created).toEqual([join(root, "datasets"), join(root, "logs")]);
    expect(ensureConventionSubdirs(root)).toEqual([]);
    expect(existsSync(join(root, "datasets"))).toBe(true);
    expect(existsSync(join(root, "runs"))).toBe(true);
    expect(existsSync(join(root, "logs"))).toBe(true);
  });
  it("生效值投影：instance env 优先于设置值（漂移显性呈现的数据源）", () => {
    const effective = effectiveStorageValues(
      { ATF_MODEL_ROOT: "/data/LLM_model", ATF_DSH_RUNS_ROOT: "/data/atf/uat/runs" },
      { atf_root: "", model_root: "/other", train_env: "", eval_env: "", awq_base: "", train_gpu_baseline: "8" },
    );
    expect(effective.atf_root).toBe("/data/atf/uat");
    expect(effective.model_root).toBe("/data/LLM_model");
    expect(effective.sources.model_root).toBe("instance-env");
    expect(effective.sources.train_gpu_baseline).toBe("settings");
  });
});

describe("批㊶-S5 §九——默认基模型锚点（确认卡基线＋防线①同源校验）", () => {
  it("锚点路径派生：模型库 env 拼默认名；未配置＝null（零绝对路径硬编码）", () => {
    expect(defaultBaseModelPath({ ATF_MODEL_ROOT: "/data/LLM_model" })).toBe("/data/LLM_model/Qwen3-VL-32B-Instruct");
    expect(defaultBaseModelPath({})).toBeNull();
    expect(DEFAULT_BASE_MODEL_NAME).toBe("Qwen3-VL-32B-Instruct");
  });
  it("卡键入集（第 15 键）＋RECOMMENDABLE_KEYS 自动流入", () => {
    expect(CONFIG_CONFIRM_KEYS.some((e) => e.key === "base_model_path")).toBe(true);
    expect(RECOMMENDABLE_KEYS.has("base_model_path")).toBe(true);
  });
  it("agentRecommend base_model_path：本地目录在采纳；家族名拦截（防线①同源口径）", () => {
    const dir = tempRoot();
    const ok = evalAgentRecommend("base_model_path", dir, "", "owner 偏置锚点");
    expect(ok.accepted).toBe(true);
    const bad = evalAgentRecommend("base_model_path", "qwen3_vl", "", undefined);
    expect(bad.accepted).toBe(false);
    expect(bad.note).toContain("不是本地存在的目录");
  });
  it("E4-乙停写：base_model_path 不再嵌套写回 iteration-config（快照唯一出口——确认值只落 config-snapshot）", () => {
    const root = tempRoot();
    const iterPath = join(root, "iteration-config.json");
    const before = `${JSON.stringify({ base_model: { family: "qwen3_vl", path: "/old" }, training: { learning_rate: "1e-4" } }, null, 1)}\n`;
    writeFileSync(iterPath, before);
    // 回写函数已退役（applyConfirmedToIterationConfig 删）——内核产物零触碰锚：
    // 确认链不再改写 iteration-config；base_model.path 由内核 training_prep 段按快照落账。
    const moduleText = readFileSync(join(import.meta.dirname, "..", "..", "packages", "extensions", "atf-core", "src", "smartDefaults.ts"), "utf8");
    expect(moduleText).not.toContain("export const applyConfirmedToIterationConfig");
    expect(readFileSync(iterPath, "utf8")).toBe(before);
  });
});

describe("批㊶-S5 B2——只读区块组装与卡面投影", () => {
  it("只读区：内核版本/账本位置/凭据状态/实例标识（不回凭据值）", () => {
    const block = buildSettingsReadonlyBlock(
      { HOME: "/home/uat", DSH_HOME: "/x/poc/dsh-home-tongshi", ATF_LLM_KEY_GLM: "sk-xxx" },
      { mode: "real", version: "v0.7.5b1" },
      "/repo",
    );
    expect(block.kernel_version).toBe("v0.7.5b1");
    expect(block.approval_ledger).toBe("/home/uat/.atf/approval-ledger/training-release.jsonl");
    expect(block.key_status).toBe("已配置");
    expect(block.instance_id).toBe("dsh-home-tongshi");
    const noKey = buildSettingsReadonlyBlock({ HOME: "/h", DSH_HOME: "/h/d1" }, { mode: "mock", version: null }, "/repo");
    expect(noKey.key_status).toBe("未配置");
    expect(JSON.stringify(block)).not.toContain("sk-xxx");
  });
  it("卡面投影：基模型路径行在卡（overrides 形态 need_confirm）", () => {
    const fields = buildConfigConfirmFields({ base_model_path: "/m/model" }, {});
    const row = fields.find((f) => f.key === "base_model_path");
    expect(row?.value).toBe("/m/model");
    expect(row?.tag).toBe("need_confirm");
  });
});

describe("批㊶-U §五范围升级——共用双段式 helper 四卡统一（批㊶-W F5 表单卡语义改版）", () => {
  it("dualStageNote：可改卡完整双段式文案（表单卡改值提交）；凭据卡退化形式不造参数", async () => {
    const { dualStageNote } = await import("../../packages/extensions/atf-tools/src/confirmFace.js");
    const full = dualStageNote("评估服务 EVAL_RELEASE 确认", { extra: "九必报项报告：…" });
    expect(full).toContain("双段式");
    expect(full).toContain("改参在表单卡改值提交");
    expect(full).toContain("Allow once");
    const cred = dualStageNote("契约凭据卡", { amendable: false });
    expect(cred).toContain("无可调参数");
    expect(cred).toContain("复核通道");
    expect(cred).not.toContain("改参在表单卡改值提交");
  });
  it("live 链三卡锚：问题卡 note/凭据卡 body 仍投 helper；审批卡 reason 一律走 E5 模板（禁每卡手搓）", async () => {
    const confirm = readFileSync(join(import.meta.dirname, "../../packages/extensions/atf-tools/src/confirmFace.ts"), "utf8");
    const training = readFileSync(join(import.meta.dirname, "../../packages/extensions/atf-tools/src/trainingFace.ts"), "utf8");
    expect((confirm.match(/dualStageNote\(/g) ?? []).length).toBeGreaterThanOrEqual(2); // 定义＋九要素表单卡 note（凭据卡走 body 拼接同 helper）
    // 批C2 E5：评估审批卡 reason 由 buildApprovalReason 模板构造（dualStageNote 退问题卡域）
    expect(training).toContain("buildApprovalReason({");
    expect(training).not.toContain("dualStageNote(\"评估服务 EVAL_RELEASE 确认");
  });
});

describe("C1/C3——评估环境三件与量化基座校验（训练配置页回写面的数据层）", () => {
  it("validateEvalEnvPath：bin 三件同在过；缺 vllm 拒且文案带缺件；不存在拒；空＝合法", () => {
    const root = tempRoot();
    const venv = join(root, "venv");
    mkdirSync(join(venv, "bin"), { recursive: true });
    for (const entry of ["python", "activate", "vllm"]) {
      writeFileSync(join(venv, "bin", entry), "#!/bin/sh\nexit 0\n");
    }
    expect(validateEvalEnvPath(venv).ok).toBe(true);
    const noVllm = join(root, "no-vllm");
    mkdirSync(join(noVllm, "bin"), { recursive: true });
    writeFileSync(join(noVllm, "bin", "python"), "");
    writeFileSync(join(noVllm, "bin", "activate"), "");
    const v = validateEvalEnvPath(noVllm);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toContain("vllm");
    const missing = validateEvalEnvPath(join(root, "nope"));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.reason).toContain("不存在");
    expect(validateEvalEnvPath("").ok).toBe(true); // 空串＝未配置（评估停下问——现行行为保持）
  });
  it("validateAwqBasePath：目录在过；不存在拒且文案带原因；空＝合法", () => {
    const root = tempRoot();
    mkdirSync(join(root, "model-dir"), { recursive: true });
    expect(validateAwqBasePath(join(root, "model-dir")).ok).toBe(true);
    const miss = validateAwqBasePath(join(root, "nope"));
    expect(miss.ok).toBe(false);
    if (!miss.ok) expect(miss.reason).toContain("不存在");
    expect(validateAwqBasePath("").ok).toBe(true);
  });
  it("effectiveStorageValues：awq_base 无 env 覆写键——source 只有 settings/unset 两态", () => {
    const configured = effectiveStorageValues(
      {},
      { atf_root: "", model_root: "", train_env: "", eval_env: "", awq_base: "/data/awq", train_gpu_baseline: "" },
    );
    expect(configured.awq_base).toBe("/data/awq");
    expect(configured.sources.awq_base).toBe("settings");
    const unset = effectiveStorageValues(
      {},
      { atf_root: "", model_root: "", train_env: "", eval_env: "", awq_base: "", train_gpu_baseline: "" },
    );
    expect(unset.awq_base).toBe("");
    expect(unset.sources.awq_base).toBe("unset");
  });
});

describe("C2/F1——保存即写档案（设置页唯一写面＝内核建档脚本）", () => {
  it("两值齐 → 调真内核脚本落盘 webui-default：connect local、空串绑卡键、过内核读面校验", async () => {
    const root = tempRoot();
    const venv = join(root, "venv");
    mkdirSync(join(venv, "bin"), { recursive: true });
    for (const entry of ["python", "activate", "vllm"]) {
      writeFileSync(join(venv, "bin", entry), "#!/bin/sh\nexit 0\n");
    }
    const awq = join(root, "awq-base");
    mkdirSync(awq, { recursive: true });
    const kernelDir = resolveInstanceKernelDir(process.env, import.meta.dirname);
    if (kernelDir === "") throw new Error("内核目录解析不到——本测试要求 ATF_KERNEL_SOURCE 指向内核仓");
    const result = await persistWebuiEnvProfile(
      { train_env: "", eval_env: venv, awq_base: awq },
      kernelDir,
      { ATF_INSTANCE_ROOT: root },
    );
    expect(result.ok).toBe(true);
    const profile = JSON.parse(readFileSync(join(root, ".atf", "env-profiles", "webui-default.json"), "utf8")) as {
      connect: { mode: string };
      train: Record<string, unknown>;
    };
    expect(profile.connect.mode).toBe("local");
    expect(profile.train.train_env).toBe("system"); // train_env 未配置＝system（训练侧认可值）
    expect(profile.train.eval_env).toBe(venv);
    expect(profile.train.awq_base).toBe(awq);
    expect(profile.train.visible_devices).toBe(""); // 绑卡不下发＝空串键（内核投影滤除，评估走实测 free）
    // 产物过内核读面校验（脚本 show 走同一读面单源；读不到即 fail-closed）
    const show = spawnSync(
      "python3",
      [join(kernelDir, "skills", "atf-prepare-training", "scripts", "build_env_profile.py"), "show", "--name", "webui-default"],
      { env: { ...process.env, ATF_INSTANCE_ROOT: root }, encoding: "utf8" },
    );
    expect(show.status).toBe(0);
  });
  it("内核目录不存在 → ok:false 且字段/原因在（400 errors 挂回的映射源）", async () => {
    const result = await persistWebuiEnvProfile(
      { train_env: "", eval_env: "/x", awq_base: "/y" },
      "/nonexistent-kernel-dir",
      {},
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field === "eval_env" || result.field === "awq_base").toBe(true);
    if (!result.ok) expect(result.reason).not.toBe("");
  });
});

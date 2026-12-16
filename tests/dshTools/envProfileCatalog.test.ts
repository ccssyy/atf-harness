/**
 * F11-2 锚：atf_evaluate 的 env_profile 参数描述注入**实例**档案清单（启动时读磁盘，
 * 源码不写死档案名）；目录不可得＝保留原文案并标「目录不可得」且不抛错。
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildEvalTools, envProfileCatalogLineOf, resolveEvalEnvProfile } from "../../packages/extensions/atf-tools/src/trainingFace.js";

type Tool = { name: string; description: string };

const roots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "f112-profiles-"));
  roots.push(root);
  return root;
};
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

const seedProfile = (instanceRoot: string, name: string, evalEnv: string): void => {
  const dir = join(instanceRoot, ".atf", "env-profiles");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ train: { eval_env: evalEnv } }), "utf8");
};

type ParamTool = Tool & { parameters?: { properties?: Record<string, { description?: string }> } };

/** env_profile 参数描述（清单注入面在参数描述里——工具描述本身不列档案名）。 */
const evalDescriptionOf = (env: Record<string, string | undefined>): string => {
  const root = tempRoot();
  const tools = buildEvalTools({ get: () => undefined }, { runsRoot: root, logDir: join(root, "logs"), kernelDir: join(root, "kernel"), env }) as unknown as ParamTool[];
  const tool = tools.find((entry) => entry.name === "atf_evaluate");
  if (tool === undefined) throw new Error("atf_evaluate 未挂载");
  const description = tool.parameters?.properties?.["env_profile"]?.description;
  if (description === undefined) throw new Error("env_profile 参数描述缺失");
  return description;
};

describe("F11-2 env_profile 动态档案清单", () => {
  it("目录内两档 → 描述列两档档案名与各自 eval_env 摘要（尾注 webui-default 优先句）", () => {
    const instance = tempRoot();
    seedProfile(instance, "a800-local", "/data/venv/a800/bin/python");
    seedProfile(instance, "h20-local", "/data/venv/h20/bin/python");
    const env = { ATF_INSTANCE_ROOT: instance };
    expect(envProfileCatalogLineOf(env)).toBe(
      "实例档案：a800-local(eval_env=/data/venv/a800/bin/python)、h20-local(eval_env=/data/venv/h20/bin/python)"
      + "；设置页保存的 webui-default 在场且可用时优先派生它（env_profile_source=webui_default(webui-default)）",
    );
    const description = evalDescriptionOf(env);
    expect(description).toContain("a800-local(eval_env=/data/venv/a800/bin/python)");
    expect(description).toContain("h20-local(eval_env=/data/venv/h20/bin/python)");
    expect(description).not.toContain("可选值见该目录内 .json 文件名");
  });

  it("档案缺 eval_env → 该档标「缺」（不造值）", () => {
    const instance = tempRoot();
    seedProfile(instance, "no-env", "");
    mkdirSync(join(instance, ".atf", "env-profiles"), { recursive: true });
    writeFileSync(join(instance, ".atf", "env-profiles", "empty.json"), JSON.stringify({ train: {} }), "utf8");
    expect(envProfileCatalogLineOf({ ATF_INSTANCE_ROOT: instance })).toContain("empty(eval_env=缺)");
  });

  it("实例根不可得 → 描述保留原文案并标「目录不可得」，构建不抛错", () => {
    expect(envProfileCatalogLineOf({})).toBeNull();
    const description = evalDescriptionOf({});
    expect(description).toContain("可选值见该目录内 .json 文件名（目录不可得）");
  });

  it("实例根在场但目录为空 → 同「目录不可得」档（不列空集）", () => {
    const instance = tempRoot();
    mkdirSync(join(instance, ".atf", "env-profiles"), { recursive: true });
    expect(envProfileCatalogLineOf({ ATF_INSTANCE_ROOT: instance })).toBeNull();
    expect(evalDescriptionOf({ ATF_INSTANCE_ROOT: instance })).toContain("（目录不可得）");
  });
});

/** 直写档案（raw train 段——C4 派生用例不受 seedProfile 的 eval_env 形态约束）。 */
const seedRaw = (instanceRoot: string, name: string, train: Record<string, unknown>): void => {
  const dir = join(instanceRoot, ".atf", "env-profiles");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ train }), "utf8");
};

describe("C4/F3——评估派生优先级（显式 > webui-default > 恰一份可用 > ambiguous > not_found）", () => {
  it("显式 > 一切：给了档案名即 explicit，不进目录派生", () => {
    const instance = tempRoot();
    seedRaw(instance, "webui-default", { eval_env: "/venvs/webui" });
    expect(resolveEvalEnvProfile("other", { ATF_INSTANCE_ROOT: instance }))
      .toEqual({ ok: true, name: "other", source: "explicit" });
  });

  it("webui-default 且可用 > 恰一份可用：两档在场也选 webui_default", () => {
    const instance = tempRoot();
    seedRaw(instance, "a800-local", { eval_env: "/venvs/a800" });
    seedRaw(instance, "webui-default", { eval_env: "/venvs/webui" });
    expect(resolveEvalEnvProfile(undefined, { ATF_INSTANCE_ROOT: instance }))
      .toEqual({ ok: true, name: "webui-default", source: "webui_default(webui-default)" });
  });

  it("webui-default 在场但不可用（缺 eval_env）→ 回落恰一份可用（instance_default）", () => {
    const instance = tempRoot();
    seedRaw(instance, "webui-default", {});
    seedRaw(instance, "a800-local", { eval_env: "/venvs/a800" });
    expect(resolveEvalEnvProfile(undefined, { ATF_INSTANCE_ROOT: instance }))
      .toEqual({ ok: true, name: "a800-local", source: "instance_default(a800-local)" });
  });

  it("恰一份可用（非 webui-default）→ instance_default（现行行为保持）", () => {
    const instance = tempRoot();
    seedRaw(instance, "a800-local", { eval_env: "/venvs/a800" });
    expect(resolveEvalEnvProfile(undefined, { ATF_INSTANCE_ROOT: instance }))
      .toEqual({ ok: true, name: "a800-local", source: "instance_default(a800-local)" });
  });

  it("多份可用且无 webui-default → env_profile_ambiguous", () => {
    const instance = tempRoot();
    seedRaw(instance, "a", { eval_env: "/v/a" });
    seedRaw(instance, "b", { eval_env: "/v/b" });
    const r = resolveEvalEnvProfile(undefined, { ATF_INSTANCE_ROOT: instance });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.payload["error"]).toBe("env_profile_ambiguous");
      expect((r.payload["candidates"] as Array<{ name: string }>).map((c) => c.name).sort())
        .toEqual(["a", "b"]);
    }
  });

  it("零份可用 → env_profile_not_found", () => {
    const instance = tempRoot();
    seedRaw(instance, "empty", {});
    const r = resolveEvalEnvProfile(undefined, { ATF_INSTANCE_ROOT: instance });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.payload["error"]).toBe("env_profile_not_found");
  });

  it("env_profile 参数描述补 webui-default 优先句", () => {
    const instance = tempRoot();
    const description = evalDescriptionOf({ ATF_INSTANCE_ROOT: instance });
    expect(description).toContain("webui_default(webui-default)");
    expect(description).toContain("instance_default(");
  });
});

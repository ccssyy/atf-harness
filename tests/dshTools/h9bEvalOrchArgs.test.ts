/**
 * 评估编排 argv 组装单点——只有「把任务目录交给内核」一种形态（原单值三参形态与
 * 「一类单值命令行逐字恒等」的黄金锚随任务书 20261129-eval-badcase-single-path 退役）。
 */
import { describe, expect, it } from "vitest";

import { buildEvalOrchArgs, type EvalOrchArgsInput } from "../../packages/extensions/atf-tools/src/evalOrchArgs.js";

const BASE: EvalOrchArgsInput = {
  orchestration: "/k/gen.py",
  serviceDir: "/svc",
  ckptPlanDir: "/ckpt",
  orchDir: "/round/orch",
  runner: "/k/runner.py",
  promptRenderer: "/k/render.py",
  port: 5002,
  envProfile: "b7-swb-eval-local",
  concurrency: 2,
  runDir: "/data/atf/dev/runs/do-swb-joint-01",
};

describe("评估编排 argv 组装单点", () => {
  it("argv 逐字：服务／检查点／编排目录／runner／渲染器／任务目录／地址／档案／并发，顺序固定", () => {
    expect(buildEvalOrchArgs(BASE)).toEqual([
      "/k/gen.py",
      "--service", "/svc",
      "--ckpt", "/ckpt",
      "--out", "/round/orch",
      "--eval-runner", "/k/runner.py",
      "--prompt-renderer", "/k/render.py",
      "--run", "/data/atf/dev/runs/do-swb-joint-01",
      "--base-url", "http://127.0.0.1:5002/v1",
      "--env-profile", "b7-swb-eval-local",
      "--concurrency", "2",
    ]);
  });

  it("单值三参的旗标一个都不出现（内核 eval_run_inputs_exclusive 互斥；逐类输入由内核按槽位表派生）", () => {
    const argv = buildEvalOrchArgs(BASE);
    for (const flag of ["--assets", "--field-config", "--split-manifest", "--assets-external-confirm"]) {
      expect(argv).not.toContain(flag);
    }
  });

  it("显式勾选附加评估时多一个 --eval-mode1（紧跟 --out 之后）", () => {
    expect(buildEvalOrchArgs({ ...BASE, evalMode1: true })).toContain("--eval-mode1");
    expect(buildEvalOrchArgs(BASE)).not.toContain("--eval-mode1");
  });
});

/**
 * 评估编排 argv 组装单点。
 *
 * 只留一种形态：把任务目录交给内核（--run），逐类评估输入（评估资产／字段配置／分区清单／lane）
 * 由内核按权威槽位表派生。原先的「单值三参」形态与「一类单值的命令行逐字恒等」约束已退役——
 * 不论几类单据都是这一种；传了单值参数在 atf_evaluate 入口即拒。
 */
export interface EvalOrchArgsInput {
  /** 内核编排生成器脚本绝对路径。 */
  readonly orchestration: string;
  /** 环节③服务目录（含 evalservice.sh / service_manifest.json）。 */
  readonly serviceDir: string;
  /** 环节④checkpoint staging 计划目录。 */
  readonly ckptPlanDir: string;
  /** 本轮编排输出目录（<轮>/orch）。 */
  readonly orchDir: string;
  /** 既有 formal eval runner 脚本。 */
  readonly runner: string;
  /** prompt 渲染器（run_formal_eval.py 必填参数，D58 生成期即拒）。 */
  readonly promptRenderer: string;
  /** 服务端口（base_url 取 manifest 端口——G11 收口，不设第二套缺省）。 */
  readonly port: number;
  /** 环境档案（existing 模式接入既有服务）。 */
  readonly envProfile: string;
  /** 推理并发（恒传，缺省 1）。 */
  readonly concurrency: number;
  /** 任务根目录（runDir）——逐类评估输入由内核按槽位表派生。 */
  readonly runDir: string;
  /** D274:mode1(按组口径)附加评估——仅用户在评估决策卡显式勾选时传。 */
  readonly evalMode1?: boolean;
}

/** 返回 argv（不含 `python3` 前缀，与调用点 `runCapture("python3", argv, …)` 同式）。 */
export const buildEvalOrchArgs = (input: EvalOrchArgsInput): string[] => [
  input.orchestration,
  "--service", input.serviceDir,
  "--ckpt", input.ckptPlanDir,
  "--out", input.orchDir,
  ...(input.evalMode1 === true ? ["--eval-mode1"] : []),
  "--eval-runner", input.runner,
  "--prompt-renderer", input.promptRenderer,
  "--run", input.runDir,
  "--base-url", `http://127.0.0.1:${String(input.port)}/v1`,
  "--env-profile", input.envProfile,
  // 批D17：并发贯通编排（恒传，缺省 1）
  "--concurrency", String(input.concurrency),
];

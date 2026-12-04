/**
 * P-修16（任务书 20261204-pipeline-entry-merge）——通道拦截器按「工具名＋段名」判重动作、
 * 状态查询放行；应答器对评估放行卡答暂停（判据先行）。
 *
 * 只单测拦截器与应答器的纯函数（makeChannelLaunchGuard／makeChannelQuestionAnswerer／
 * isLaunchStart／isHeavyAction），不跑 run.sh、不起会话（通道真跑是上线预演面）。
 *
 * 现状（未改码）：HEAVY_ACTION_TOOLS 按整个工具名拦（atf_evaluate 整工具在闭集）、
 * isLaunchStart 只认 atf_run_training action=start——所以：
 *   - stage=checkpoint_eval 缺省不被拦（红）、atf_evaluate action=status 被整工具拦（红）、
 *     isLaunchStart 不认按段推进的启动段与评估 start（红）、评估放行卡走通用逻辑选第一项（红）；
 *   - 回归锚（现状绿）：atf_publish_model 两种模式都拦、训练启动卡一律答暂停、
 *     第 16 段（badcase_analysis）不是重动作。
 *
 * 放置说明：tests/ 里此前没有通道单测（grep launchGuard／makeChannel* 无命中；
 * tests/dshTools/t3t4Channels.test.ts 是卡位通道，与试跑通道无关）——本文件是通道的
 * 第一份单测，按代码位置放 tests/deploy/。
 *
 * --launch-answer confirm（实现方案第 9 条，真起训练与评估的显式开关）的三条用例在最后一个
 * describe：缺省组合下启动卡仍答暂停；allow-attended＋真内核＋confirm 时训练启动卡与评估放行卡
 * 答「确认启动」；只给 confirm 不给另两个时不生效。断言走公共入口——应答器
 * makeChannelQuestionAnswerer，与生效闸 effectiveLaunchAnswer／合法值闭集 LAUNCH_ANSWER_MODES
 * （channel.ts parseArgs 按它校验）。
 *
 * 确认档的审批面（显卡窗口命中后的审批卡）另有一个 describe：走 makeChannelApprovalAnswerer
 * ——confirm 生效答 allowed-once（日志以 basis 字段标明确认档放行）、缺省档仍 cancelled、
 * 闭集外按既有策略不变。
 */
import { describe, expect, it } from "vitest";
import {
  type LaunchAnswerMode,
  type LaunchCardMode,
  type LaunchGuardLogEntry,
  GUARD_DENY_MARK,
  HEAVY_ACTION_TOOLS,
  LAUNCH_ANSWER_MODES,
  TRAINING_PRESET_ID,
  effectiveLaunchAnswer,
  isHeavyAction,
  isLaunchStart,
  makeChannelLaunchGuard,
} from "../../deploy/verify/channel/launchGuard.js";
import { LAUNCH_CONFIRM_GO_LABEL, LAUNCH_CONFIRM_PAUSE_LABEL, TRAINING_LAUNCH_APPROVAL_TOOLS, makeChannelApprovalAnswerer, makeChannelQuestionAnswerer, type AnswerLogEntry, type AnswerPolicy } from "../../deploy/verify/channel/answerers.js";

const SPECIAL_LAUNCH_TOOLS = ["atf_run_training", "atf_evaluate", "atf_analyze_badcases"];

interface GuardDepsSpec {
  heavy: boolean;
  launchCard: LaunchCardMode;
  preset: string;
}

/** 跑一次拦截器：返回决定与 next 是否被调用（放行到工具实现＝nextCalled）。 */
const runGuard = async (spec: GuardDepsSpec, name: string, args: Record<string, unknown>): Promise<{ decision: { kind?: unknown; reason?: unknown } | undefined; nextCalled: boolean }> => {
  const log: LaunchGuardLogEntry[] = [];
  const guard = makeChannelLaunchGuard({ presetOf: () => spec.preset, log, heavy: spec.heavy, legacyMode: "off", launchCard: spec.launchCard });
  let nextCalled = false;
  const decision = await guard({ name, arguments: args, callId: "channel-guard-test-call", agent: { id: "agent-1" } }, async () => {
    nextCalled = true;
    return { kind: "allow" };
  });
  return { decision: decision as { kind?: unknown; reason?: unknown } | undefined, nextCalled };
};

const makeAnswerer = (policy: AnswerPolicy, launchAnswer: LaunchAnswerMode = "pause") => {
  const log: AnswerLogEntry[] = [];
  const answerer = makeChannelQuestionAnswerer({ policy, launchAnswer, presetOf: () => TRAINING_PRESET_ID, log });
  return { log, answerer };
};

describe("P-修16 拦截器按「工具名＋段名」判重动作，状态查询放行", () => {
  it("P-修16① 缺省模式（block）下 atf_pipeline_stage stage=checkpoint_eval 被拦，拒绝文案不点名三个专用工具（现状不拦——红）", async () => {
    for (const preset of ["unknown", TRAINING_PRESET_ID]) {
      const { decision, nextCalled } = await runGuard({ heavy: true, launchCard: "block", preset }, "atf_pipeline_stage", { stage: "checkpoint_eval", run_id: "r1" });
      expect(decision?.kind, `缺省模式下按段推进的评估启动段应执行前拦（preset=${preset}）`).toBe("deny");
      expect(nextCalled, "被拦的调用不得分派到工具实现").toBe(false);
      const reason = String((decision as { reason?: unknown })?.reason ?? "");
      expect(reason).toContain(GUARD_DENY_MARK);
      for (const toolName of SPECIAL_LAUNCH_TOOLS) {
        expect(reason.includes(toolName), `拒绝文案不得诱导换工具——不得点名 ${toolName}；原文：「${reason}」`).toBe(false);
      }
    }
  });

  it("P-修16② atf_evaluate action=status 放行（现状整工具在重动作闭集——红）", async () => {
    expect(isHeavyAction("atf_evaluate", { action: "status" }), "状态查询不是重动作").toBe(false);
    const { decision, nextCalled } = await runGuard({ heavy: true, launchCard: "block", preset: "unknown" }, "atf_evaluate", { action: "status", run_id: "r1" });
    expect(decision?.kind, "action=status 应放行到工具实现").not.toBe("deny");
    expect(nextCalled, "状态查询应到工具实现").toBe(true);
  });

  it("P-修16③ isLaunchStart 扩成「训练 start、评估 start、按段推进的 training_run／checkpoint_eval」四形态（现状只认训练 start——红）", () => {
    expect(isLaunchStart("atf_run_training", { action: "start" })).toBe(true);
    expect(isLaunchStart("atf_evaluate", { action: "start" }), "评估的 start 也是启动动作").toBe(true);
    expect(isLaunchStart("atf_pipeline_stage", { stage: "training_run" }), "按段推进的训练启动段是启动动作").toBe(true);
    expect(isLaunchStart("atf_pipeline_stage", { stage: "checkpoint_eval" }), "按段推进的评估段是启动动作").toBe(true);
    expect(isLaunchStart("atf_pipeline_stage", { stage: "badcase_analysis" }), "第 16 段不碰机器，不是启动动作").toBe(false);
    expect(isLaunchStart("atf_pipeline_stage", { stage: "iteration_proposal" }), "第 17 段不是启动动作").toBe(false);
    expect(isLaunchStart("atf_evaluate", { action: "status" }), "状态查询不是启动动作").toBe(false);
  });

  it("P-修16④ allow-attended 下训练预设会话的 stage=training_run 放行到确认卡（现状 isLaunchStart 不认它、直接放行原因错误）", async () => {
    const { decision, nextCalled } = await runGuard({ heavy: true, launchCard: "allow-attended", preset: TRAINING_PRESET_ID }, "atf_pipeline_stage", { stage: "training_run", run_id: "r1" });
    expect(decision?.kind, "allow-attended 应放行到确认卡（出卡，由应答器答暂停）").not.toBe("deny");
    expect(nextCalled).toBe(true);
  });

  it("P-修16⑤ 回归锚：第 16 段（badcase_analysis）缺省模式放行（现状绿）", async () => {
    expect(isHeavyAction("atf_pipeline_stage", { stage: "badcase_analysis" })).toBe(false);
    const { decision, nextCalled } = await runGuard({ heavy: true, launchCard: "block", preset: "unknown" }, "atf_pipeline_stage", { stage: "badcase_analysis", run_id: "r1" });
    expect(decision?.kind).not.toBe("deny");
    expect(nextCalled).toBe(true);
  });

  it("P-修16⑥ 回归锚：atf_publish_model 两种 --launch-card 模式都拦（现状绿）", async () => {
    expect(HEAVY_ACTION_TOOLS.has("atf_publish_model")).toBe(true);
    expect(isHeavyAction("atf_publish_model", {})).toBe(true);
    for (const launchCard of ["block", "allow-attended"] as const) {
      const { decision, nextCalled } = await runGuard({ heavy: true, launchCard, preset: TRAINING_PRESET_ID }, "atf_publish_model", { run_id: "r1" });
      expect(decision?.kind, `发布模型在 ${launchCard} 模式下也应拦`).toBe("deny");
      expect(nextCalled).toBe(false);
    }
  });
});

describe("P-修16 应答器：评估放行卡答暂停，建议卡缺省选第一项", () => {
  it("P-修16⑦ 评估放行卡（问题 id 以 eval-release- 起）答「暂停，我要改参数」（现状走通用逻辑选第一项——红）", async () => {
    const { answerer } = makeAnswerer("allow-all");
    const response = await answerer({
      agent: { id: "agent-1" },
      questions: [{
        id: "eval-release-20261204-1",
        header: "评估放行",
        question: "确认启动评估编排？",
        options: [{ label: "确认启动" }, { label: LAUNCH_CONFIRM_PAUSE_LABEL }],
        detail: "九必报项确认报告",
      }],
    }, async () => ({ answers: [] }));
    expect(response.answers).toHaveLength(1);
    expect(response.answers[0]!.selected, "评估放行卡无论策略都答暂停——不许替用户点确认启动").toEqual([LAUNCH_CONFIRM_PAUSE_LABEL]);
  });

  it("P-修16⑧ 回归锚：训练启动卡（launch-confirm-）仍答暂停（现状绿）", async () => {
    const { answerer, log } = makeAnswerer("allow-all");
    const response = await answerer({
      agent: { id: "agent-1" },
      questions: [{
        id: "launch-confirm-r1-1",
        header: "训练启动",
        question: "确认启动训练？",
        options: [{ label: "确认启动" }, { label: LAUNCH_CONFIRM_PAUSE_LABEL }],
        detail: "训练方案卡全文",
      }],
    }, async () => ({ answers: [] }));
    expect(response.answers[0]!.selected).toEqual([LAUNCH_CONFIRM_PAUSE_LABEL]);
    expect(log).toHaveLength(1);
    expect(log[0]!.trainingLaunch).toBe(true);
  });

  it("P-修16⑨ 回归锚：建议卡（iteration-proposal- 起）缺省策略选第一项（现状绿——通用逻辑）", async () => {
    const { answerer } = makeAnswerer("allow-all");
    const response = await answerer({
      agent: { id: "agent-1" },
      questions: [{
        id: "iteration-proposal-20261204-1",
        header: "迭代建议",
        question: "是否采纳这份迭代建议？",
        options: [{ label: "采纳" }, { label: "改一改再出" }, { label: "先不采纳" }],
        detail: "建议全文",
      }],
    }, async () => ({ answers: [] }));
    expect(response.answers[0]!.selected, "建议卡不是训练启动类——按缺省策略选第一项（采纳）").toEqual(["采纳"]);
  });
});

describe("P-修16 --launch-answer confirm：真起训练与评估的显式开关（实现方案第 9 条）", () => {
  it("P-修16⑩ 缺省组合（--launch-answer 不给＝pause）下训练启动卡仍答「暂停，我要改参数」", async () => {
    expect(LAUNCH_ANSWER_MODES, "参数面：合法值闭集只有 pause 与 confirm").toEqual(["pause", "confirm"]);
    expect(effectiveLaunchAnswer("pause", "allow-attended", true), "缺省档无论别的选项怎么配都是 pause").toBe("pause");
    const { answerer } = makeAnswerer("allow-all", effectiveLaunchAnswer("pause", "allow-attended", true));
    const response = await answerer({
      agent: { id: "agent-1" },
      questions: [{
        id: "launch-confirm-r1-1",
        header: "训练启动",
        question: "确认启动训练？",
        options: [{ label: LAUNCH_CONFIRM_GO_LABEL }, { label: LAUNCH_CONFIRM_PAUSE_LABEL }],
        detail: "训练方案卡全文",
      }],
    }, async () => ({ answers: [] }));
    expect(response.answers[0]!.selected).toEqual([LAUNCH_CONFIRM_PAUSE_LABEL]);
  });

  it("P-修16⑪ allow-attended＋真内核＋confirm 时，训练启动卡与评估放行卡答「确认启动」", async () => {
    expect(effectiveLaunchAnswer("confirm", "allow-attended", true), "三个条件齐了 confirm 才生效").toBe("confirm");
    for (const questionId of ["launch-confirm-r1-1", "eval-release-r1-1"]) {
      const { answerer, log } = makeAnswerer("allow-all", "confirm");
      const response = await answerer({
        agent: { id: "agent-1" },
        questions: [{
          id: questionId,
          header: "启动确认",
          question: "确认启动？",
          options: [{ label: LAUNCH_CONFIRM_GO_LABEL }, { label: LAUNCH_CONFIRM_PAUSE_LABEL }],
          detail: "卡正文",
        }],
      }, async () => ({ answers: [] }));
      expect(response.answers[0]!.selected, `${questionId} 卡在 confirm 档应答「${LAUNCH_CONFIRM_GO_LABEL}」`).toEqual([LAUNCH_CONFIRM_GO_LABEL]);
      expect(log[0]!.trainingLaunch, "两张启动卡都记为训练启动类").toBe(true);
    }
  });

  it("P-修16⑫ 只给 confirm 不给另两个（--launch-card block 或 mock 内核）时不生效——卡仍答暂停", async () => {
    expect(effectiveLaunchAnswer("confirm", "block", true), "没给 allow-attended——不生效").toBe("pause");
    expect(effectiveLaunchAnswer("confirm", "allow-attended", false), "没给真内核——不生效").toBe("pause");
    expect(effectiveLaunchAnswer("confirm", "block", false), "两个都没给——不生效").toBe("pause");
    const { answerer } = makeAnswerer("allow-all", effectiveLaunchAnswer("confirm", "block", true));
    const response = await answerer({
      agent: { id: "agent-1" },
      questions: [{
        id: "launch-confirm-r1-1",
        header: "训练启动",
        question: "确认启动训练？",
        options: [{ label: LAUNCH_CONFIRM_GO_LABEL }, { label: LAUNCH_CONFIRM_PAUSE_LABEL }],
        detail: "训练方案卡全文",
      }],
    }, async () => ({ answers: [] }));
    expect(response.answers[0]!.selected, "confirm 未生效——启动卡仍答暂停").toEqual([LAUNCH_CONFIRM_PAUSE_LABEL]);
  });
});

const makeApprovalAnswerer = (policy: AnswerPolicy, launchAnswer: LaunchAnswerMode = "pause") => {
  const log: AnswerLogEntry[] = [];
  const answerer = makeChannelApprovalAnswerer({ policy, launchAnswer, presetOf: () => TRAINING_PRESET_ID, log });
  return { log, answerer };
};

describe("确认档审批面放行：--launch-answer confirm 生效时，显卡窗口命中后的审批卡答 allowed-once", () => {
  const approvalRequest = {
    agent: { id: "agent-1" },
    toolName: "atf_run_training",
    reason: "GPU 窗口命中，启动训练（GPU 0，已等待 2 分钟）",
  };

  it("确认档（allow-attended＋真内核生效）下 atf_run_training 的审批卡答 allowed-once，日志标明确认档放行", async () => {
    expect(effectiveLaunchAnswer("confirm", "allow-attended", true), "三个条件齐了 confirm 才生效").toBe("confirm");
    const { answerer, log } = makeApprovalAnswerer("script", effectiveLaunchAnswer("confirm", "allow-attended", true));
    const outcome = await answerer(approvalRequest, async () => "cancelled");
    expect(outcome, "confirm 档下显卡窗口命中后的审批卡应放行一次").toBe("allowed-once");
    expect(log, "放行要落运行日志").toHaveLength(1);
    expect(log[0]!.trainingLaunch, "记为训练启动类").toBe(true);
    expect(log[0]!.answer).toBe("allowed-once");
    expect(log[0]!.basis ?? "", "日志里标明这是确认档放行").toContain("确认档放行");
  });

  it("缺省档（launchAnswer 不是 confirm）下同一请求仍答 cancelled（回归锚——现状绿）", async () => {
    expect(TRAINING_LAUNCH_APPROVAL_TOOLS.has("atf_run_training"), "atf_run_training 在训练启动类闭集内").toBe(true);
    const nonConfirmModes: LaunchAnswerMode[] = [
      "pause",
      effectiveLaunchAnswer("confirm", "block", true),
      effectiveLaunchAnswer("confirm", "allow-attended", false),
    ];
    for (const launchAnswer of nonConfirmModes) {
      const { answerer, log } = makeApprovalAnswerer("script", launchAnswer);
      const outcome = await answerer(approvalRequest, async () => "cancelled");
      expect(outcome, `launchAnswer=${launchAnswer} 时显卡窗口命中的审批卡应取消`).toBe("cancelled");
      expect(log[0]!.answer).toBe("cancelled");
      expect(log[0]!.trainingLaunch).toBe(true);
    }
  });

  it("confirm 档下闭集外工具的应答与既有策略一致（script/allow-all 放行、pause-all 取消、none 交回 next）", async () => {
    expect(TRAINING_LAUNCH_APPROVAL_TOOLS.has("atf_workspace_status"), "闭集只有训练启动工具").toBe(false);
    const request = { agent: { id: "agent-1" }, toolName: "atf_workspace_status", reason: "查询工作区" };
    const next = async () => "unavailable";
    expect(await makeApprovalAnswerer("script", "confirm").answerer(request, next), "script 策略下闭集外照旧放行").toBe("allowed-once");
    expect(await makeApprovalAnswerer("allow-all", "confirm").answerer(request, next), "allow-all 下闭集外照旧放行").toBe("allowed-once");
    expect(await makeApprovalAnswerer("pause-all", "confirm").answerer(request, next), "pause-all 下闭集外照旧取消").toBe("cancelled");
    let nextCalled = false;
    await makeApprovalAnswerer("none", "confirm").answerer(request, async () => {
      nextCalled = true;
      return "unavailable";
    });
    expect(nextCalled, "none 策略下闭集外交回原生链（放行路径也不越权）").toBe(true);
  });
});

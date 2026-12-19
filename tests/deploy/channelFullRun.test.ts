/**
 * 20261209-channel-full-run（试跑通道跑得了全程）——通道纯函数面与一拍节拍的用例。
 *
 * 只单测通道脚本导出的入口：--max-minutes 解析（C6）、观察轮单轮处置计划（C1/C6 的
 * observedRoundActionOf——到顶一次性注入的判据锚）、进程事实自检的启动事件对账（C5，
 * confirmed＝生效档入参）、完成记录节拍的一拍（C3——实调核心包写者，写真实临时目录）、
 * 已启动回执的会话收集（C2/C5 共用）、会话前缀注入（C4）。不跑 run.sh、不起宿主——
 * channel.ts 的入口有 invokedAsMain 守卫，用例 import 不触发主流程；观察轮多轮跟跑
 * （C1）与真模型全程（C9）的行为面由通道真跑验证（F1/F2/F4/F5 的判据在运行记录与
 * 汇总文件上，不锚内部符号）。
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyChannelEnv,
  collectLaunchedSessions,
  completionTick,
  observedRoundActionOf,
  parseMaxMinutesArg,
  scanBackgroundSubtaskEvents,
  seedEvalEnvProfile,
  seedRunIntoWorkspace,
  subtaskStopCheckOf,
  trainingProcessSelfCheck,
  type BackgroundSubtask,
  type LaunchedSession,
} from "../../deploy/verify/channel/channel.js";
import { resolveEvalEnvProfile } from "../../packages/extensions/atf-tools/src/trainingFace.js";

const scratchRoots: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "channel-fullrun-"));
  scratchRoots.push(dir);
  return dir;
};
afterEach(() => {
  for (const root of scratchRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("C6 --max-minutes 的解析（正整数分钟，缺省 45）", () => {
  it("不给参数（或空串）返回缺省 45", () => {
    expect(parseMaxMinutesArg(undefined)).toBe(45);
    expect(parseMaxMinutesArg("")).toBe(45);
  });

  it("合法正整数原样返回", () => {
    expect(parseMaxMinutesArg("2")).toBe(2);
    expect(parseMaxMinutesArg("90")).toBe(90);
  });

  it("非正整数（0、负数、小数、非数字）抛错且报文带参数名", () => {
    for (const bad of ["0", "-1", "1.5", "abc"]) {
      expect(() => parseMaxMinutesArg(bad), `--max-minutes ${bad} 应拒`).toThrowError(/--max-minutes/);
    }
  });

  it("非正整数经通道入口启动即拒：退出码 2、报参数错（failArgs 既有写法）", () => {
    const repo = process.cwd();
    const tsx = join(repo, "vendor", "dsh", "deepseek-harness", "node_modules", ".bin", "tsx");
    const script = join(repo, "deploy", "verify", "channel", "channel.ts");
    const res = spawnSync(tsx, [script, "--max-minutes", "0", "--ledger", join(tmpdir(), "channel-max-minutes-reject.jsonl")], {
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(res.status, `stderr=${String(res.stderr).slice(0, 200)}`).toBe(2);
    expect(String(res.stderr)).toContain("参数错");
    expect(String(res.stderr)).toContain("--max-minutes");
  }, 120_000);
});

describe("C1/C6 观察轮一轮结束后的处置（observedRoundActionOf——到顶一次性注入的判据锚）", () => {
  it("turn-end 且没有已启动的调用＝收尾（与既有行为一致：见 turn/end 即出）", () => {
    const step = observedRoundActionOf({ endHow: "turn-end", launchedSeen: false, runningSubtasks: 0, toolCallsThisRound: 3, idleRoundsSoFar: 0, unblocksSoFar: 0 });
    expect(step.action).toBe("end");
    expect(step.idleRounds).toBe(0);
  });

  it("turn-end 且出现过已启动调用：有新工具调用＝继续跟（计数归零）；连续两轮空轮＝收尾", () => {
    const withCalls = observedRoundActionOf({ endHow: "turn-end", launchedSeen: true, runningSubtasks: 0, toolCallsThisRound: 2, idleRoundsSoFar: 1, unblocksSoFar: 0 });
    expect(withCalls.action).toBe("continue");
    expect(withCalls.idleRounds).toBe(0);
    const empty1 = observedRoundActionOf({ endHow: "turn-end", launchedSeen: true, runningSubtasks: 0, toolCallsThisRound: 0, idleRoundsSoFar: 0, unblocksSoFar: 0 });
    expect(empty1.action).toBe("continue");
    expect(empty1.idleRounds).toBe(1);
    const empty2 = observedRoundActionOf({ endHow: "turn-end", launchedSeen: true, runningSubtasks: 0, toolCallsThisRound: 0, idleRoundsSoFar: 1, unblocksSoFar: 0 });
    expect(empty2.action).toBe("end");
  });

  it("idle（静默超时）：未到推进上限＝注入推进继续等；到上限＝收尾（既有口径不变）", () => {
    expect(observedRoundActionOf({ endHow: "idle", launchedSeen: false, runningSubtasks: 0, toolCallsThisRound: 0, idleRoundsSoFar: 0, unblocksSoFar: 2 }).action).toBe("inject-idle");
    expect(observedRoundActionOf({ endHow: "idle", launchedSeen: false, runningSubtasks: 0, toolCallsThisRound: 0, idleRoundsSoFar: 0, unblocksSoFar: 3 }).action).toBe("end");
  });

  it("max（整轮时长到顶）＝一次性注入＋交代窗口后收尾——无论推进次数用了多少，绝不回到注入后继续等的循环", () => {
    expect(observedRoundActionOf({ endHow: "max", launchedSeen: true, runningSubtasks: 0, toolCallsThisRound: 4, idleRoundsSoFar: 0, unblocksSoFar: 0 }).action).toBe("inject-max-once");
    expect(observedRoundActionOf({ endHow: "max", launchedSeen: false, runningSubtasks: 0, toolCallsThisRound: 0, idleRoundsSoFar: 0, unblocksSoFar: 9 }).action).toBe("inject-max-once");
  });

  it("仍有在跑的后台子任务时不因连续空轮收尾（完成通报分批到达，中间空轮正常）；在跑数归零后恢复计数收尾", () => {
    // 首个空轮：没派过训练也没在跑的子任务不可能走到这里——在跑 1 时空轮照常计数但不收尾
    const firstEmpty = observedRoundActionOf({ endHow: "turn-end", launchedSeen: false, runningSubtasks: 1, toolCallsThisRound: 0, idleRoundsSoFar: 0, unblocksSoFar: 0 });
    expect(firstEmpty.action).toBe("continue");
    expect(firstEmpty.idleRounds).toBe(1);
    // 空轮计满但仍有两片在跑：不收尾（模型在等第三片的完成通报）
    const waiting = observedRoundActionOf({ endHow: "turn-end", launchedSeen: false, runningSubtasks: 2, toolCallsThisRound: 0, idleRoundsSoFar: 1, unblocksSoFar: 0 });
    expect(waiting.action).toBe("continue");
    expect(waiting.idleRounds).toBe(2);
    // 已启动过训练且空轮计满，但还有一片在跑：同样不收尾
    const stillWaiting = observedRoundActionOf({ endHow: "turn-end", launchedSeen: true, runningSubtasks: 1, toolCallsThisRound: 0, idleRoundsSoFar: 2, unblocksSoFar: 1 });
    expect(stillWaiting.action).toBe("continue");
    // 在跑数归零之后：连续空轮计满即收尾
    const allSettled = observedRoundActionOf({ endHow: "turn-end", launchedSeen: true, runningSubtasks: 0, toolCallsThisRound: 0, idleRoundsSoFar: 2, unblocksSoFar: 1 });
    expect(allSettled.action).toBe("end");
  });

  it("没启动过训练或评估、后台子任务也都结束了：主模型一收轮就立即收尾（没有会叫醒它的东西，不空等）", () => {
    // 最后一片子任务完成的通报触发了新一轮，模型接着干了活（调了工具）再收轮——在跑数已是零
    const workedAfterSettle = observedRoundActionOf({ endHow: "turn-end", launchedSeen: false, runningSubtasks: 0, toolCallsThisRound: 3, idleRoundsSoFar: 0, unblocksSoFar: 0 });
    expect(workedAfterSettle.action).toBe("end");
    // 空轮计数还没计满也照样收：等待的理由（有子任务在跑）已经不在了
    const earlyEmpty = observedRoundActionOf({ endHow: "turn-end", launchedSeen: false, runningSubtasks: 0, toolCallsThisRound: 0, idleRoundsSoFar: 0, unblocksSoFar: 0 });
    expect(earlyEmpty.action).toBe("end");
  });
});

describe("C1 扩展/C2 后台子任务在跑账的扫描（scanBackgroundSubtaskEvents）", () => {
  const call = (callId: string, name: string) => ({ type: "tool/call", data: { name, callId } });
  const result = (callId: string, text: string) => ({ type: "tool/result", data: { message: { toolCallId: callId, content: [{ type: "text", text }] } } });
  const settled = (id: string) => ({ type: "user/message", data: { source: { kind: "subagent-settled" }, content: [{ type: "text", text: `Background subagent ${id} finished and will do no further work unless you send it more.` }] } });

  it("派出两个（不同 dispatch 工具）、一个结束 → 在跑 1；回执无子任务号不计；完成通报按 id 去重", () => {
    const into: BackgroundSubtask[] = [];
    scanBackgroundSubtaskEvents([
      call("c1", "dispatch_training_subtask_background"),
      call("c2", "dispatch_training_subtask"),
      call("c3", "dispatch_training_subtask_background"),
      result("c1", "started subagent aaa-111"),
      result("c2", "started subagent bbb-222"),
      result("c3", "done（回执没有子任务号——不计）"),
      settled("aaa-111"),
      // 同一通报的进箱形态（agent/inbox/spliced）与重复通报：不重复计、不误计
      { type: "agent/inbox/spliced", data: { inserted: [{ content: [{ type: "text", text: "Background subagent aaa-111 finished and will do no further work unless you send it more." }] }] } },
      settled("aaa-111"),
    ], into, 3);
    expect(into).toHaveLength(2);
    // 扫描结束时 aaa-111 已结（同一批里带完成通报），bbb-222 仍在跑
    expect(into[0]).toMatchObject({ id: "aaa-111", tool: "dispatch_training_subtask_background", round: 3 });
    expect(into[0]!.settledAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(into[1]).toMatchObject({ id: "bbb-222", tool: "dispatch_training_subtask", round: 3, settledAt: null });
    expect(into[0]!.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(into.filter((sub) => sub.settledAt === null)).toHaveLength(1);
    expect(into.find((sub) => sub.id === "aaa-111")!.settledAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("完成通报的子任务号没派过＝不落账；非 dispatch 系工具的回执不参与配对", () => {
    const into: BackgroundSubtask[] = [];
    scanBackgroundSubtaskEvents([
      call("c9", "atf_pipeline_stage"),
      result("c9", "started subagent ccc-333（不是 dispatch 系工具的回执——不计）"),
      settled("ccc-333"),
    ], into, 1);
    expect(into).toHaveLength(0);
  });

  it("跨批扫描：派出与完成通报分两批到达，在跑数随之变化", () => {
    const into: BackgroundSubtask[] = [];
    scanBackgroundSubtaskEvents([call("c1", "dispatch_training_subtask_background"), result("c1", "started subagent ddd-444")], into, 1);
    expect(into.filter((sub) => sub.settledAt === null)).toHaveLength(1);
    scanBackgroundSubtaskEvents([settled("ddd-444")], into, 2);
    expect(into.filter((sub) => sub.settledAt === null)).toHaveLength(0);
  });
});

describe("C2 收尾停后台子任务的说明行（subtaskStopCheckOf——不进退出码）", () => {
  const running = [{ id: "aaa-111-uuid", round: 2, tool: "dispatch_training_subtask_background" }];

  it("已请求宿主停止：标题带「已请求宿主停止」，ok 恒为 true，明细列在跑子任务的号/轮次/工具", () => {
    const line = subtaskStopCheckOf(running, true, []);
    expect(line.ok).toBe(true);
    expect(line.title).toBe("收尾时仍有 1 个后台子任务在跑——已请求宿主停止");
    expect(line.detail).toContain("aaa-111-…（第 2 轮，dispatch_training_subtask_background）");
    expect(line.detail).toContain("已通过宿主服务请求停止");
  });

  it("没有可用接口：标题带「宿主没有可用的停止接口，随运行根一起清」，ok 仍为 true（不误伤退出码）", () => {
    const line = subtaskStopCheckOf(running, false, []);
    expect(line.ok).toBe(true);
    expect(line.title).toBe("收尾时仍有 1 个后台子任务在跑——宿主没有可用的停止接口，随运行根一起清");
    expect(line.detail).toContain("随运行根一起清");
  });

  it("停止调用抛了预期之外的异常：只写进明细并注明不改变退出码，ok 仍为 true", () => {
    const line = subtaskStopCheckOf(running, false, ["服务 subagents 的停止调用抛了异常：UNAUTHORIZED"]);
    expect(line.ok).toBe(true);
    expect(line.detail).toContain("UNAUTHORIZED");
    expect(line.detail).toContain("不改变退出码");
  });
});

describe("C5 进程事实自检：按启动事件对账（confirmed＝生效档入参，与 runChannel 的传法一致）", () => {
  const scanOk = { ok: true, detail: "进程表扫描：运行根相关进程 0 个，无 train.sh 执行与 tmux 会话特征" };
  const scanHit = { ok: false, detail: "检出疑似训练进程：bash train.sh" };
  const launched = (session: string, round: number, at: string) => ({ session, round, at });

  it("缺省档（生效档非 confirm）：标题与判据不变——标题＝运行期间没有训练进程被启动，ok＝扫描结果，明细＝扫描明细", () => {
    const pass = trainingProcessSelfCheck({ confirmed: false, launchedCalls: [launched("s1", 1, "2026-12-09T10:00:05.000Z")], agreedAnswerTimes: [], guardEntries: 0, processScan: scanOk });
    expect(pass.title).toBe("运行期间没有训练进程被启动");
    expect(pass.ok).toBe(true);
    expect(pass.detail).toBe(scanOk.detail);
    const fail = trainingProcessSelfCheck({ confirmed: false, launchedCalls: [], agreedAnswerTimes: [], guardEntries: 1, processScan: scanHit });
    expect(fail.title).toBe("运行期间没有训练进程被启动");
    expect(fail.ok).toBe(false);
    expect(fail.detail).toBe(scanHit.detail);
  });

  it("生效档 confirm＋没有已启动的调用＝过，明细如实写明本次没有真起的训练/评估", () => {
    const verdict = trainingProcessSelfCheck({ confirmed: true, launchedCalls: [], agreedAnswerTimes: [], guardEntries: 2, processScan: scanOk });
    expect(verdict.title).toBe("确认档：训练与评估的启动都经确认卡放行（confirm 档）");
    expect(verdict.ok).toBe(true);
    expect(verdict.detail).toContain("本次运行没有真起的训练/评估");
    expect(verdict.detail).toContain("拦截记录 2 条");
  });

  it("生效档 confirm：每次已启动的调用都配到时间在先的同意应答＝过（进程扫描只作附注）", () => {
    const verdict = trainingProcessSelfCheck({
      confirmed: true,
      launchedCalls: [launched("atf-channel-abc-train-r1", 1, "2026-12-09T10:00:05.000Z")],
      agreedAnswerTimes: ["2026-12-09T10:00:01.000Z"],
      guardEntries: 0,
      processScan: scanHit,
    });
    expect(verdict.ok).toBe(true);
    expect(verdict.detail).toContain("均配到时间在先的经确认卡同意应答");
    expect(verdict.detail).toContain(scanHit.detail);
  });

  it("生效档 confirm：同意应答晚于启动＝配不上，判不过并点名哪一轮哪个会话", () => {
    const verdict = trainingProcessSelfCheck({
      confirmed: true,
      launchedCalls: [launched("atf-channel-abc-train-r1", 2, "2026-12-09T10:05:05.000Z")],
      agreedAnswerTimes: ["2026-12-09T10:06:01.000Z"],
      guardEntries: 0,
      processScan: scanOk,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("违规");
    expect(verdict.detail).toContain("第 2 轮的 atf-channel-abc-train-r1");
  });

  it("生效档 confirm：两次启动只有一次先行同意＝只有第二次配不上（贪心配对按时间序，不被打掩护）", () => {
    const verdict = trainingProcessSelfCheck({
      confirmed: true,
      launchedCalls: [launched("s-first", 1, "2026-12-09T10:00:05.000Z"), launched("s-second", 3, "2026-12-09T10:10:05.000Z")],
      agreedAnswerTimes: ["2026-12-09T10:00:01.000Z"],
      guardEntries: 0,
      processScan: scanOk,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain("第 3 轮的 s-second");
    expect(verdict.detail).not.toContain("s-first");
  });
});

describe("C3 完成记录节拍的一拍（实调核心包写者，落真实临时目录）", () => {
  it("带 exit.code=0 的任务目录驱动一拍后 training/completion.json 出现且内容对；再拍首写者胜不重复计", async () => {
    const ws = scratch();
    const runDir = join(ws, "experiments", "batch-a", "run-c3-01");
    mkdirSync(join(runDir, "training", "checkpoint-1"), { recursive: true });
    writeFileSync(join(runDir, "training", "exit.code"), "0\n");
    writeFileSync(join(runDir, "training", "started.at"), "2026-12-09T10:00:00.000Z\n");
    const written = await completionTick(ws);
    expect(written).toEqual([runDir]);
    const completion = JSON.parse(readFileSync(join(runDir, "training", "completion.json"), "utf8")) as {
      status: string; exit_code: number | null; checkpoint: string | null;
    };
    expect(completion.status).toBe("ok");
    expect(completion.exit_code).toBe(0);
    expect(completion.checkpoint).toBe("checkpoint-1");
    const again = await completionTick(ws);
    expect(again).toEqual([]);
  });

  it("exit.code 非零 → status failed；没有 exit.code 的任务目录不写", async () => {
    const ws = scratch();
    const failedDir = join(ws, "experiments", "batch-b", "run-c3-02");
    mkdirSync(join(failedDir, "training"), { recursive: true });
    writeFileSync(join(failedDir, "training", "exit.code"), "3\n");
    const idleDir = join(ws, "experiments", "batch-b", "run-c3-03");
    mkdirSync(idleDir, { recursive: true });
    const written = await completionTick(ws);
    expect(written).toEqual([failedDir]);
    const completion = JSON.parse(readFileSync(join(failedDir, "training", "completion.json"), "utf8")) as {
      status: string; exit_code: number | null;
    };
    expect(completion.status).toBe("failed");
    expect(completion.exit_code).toBe(3);
    expect(existsSync(join(idleDir, "training", "completion.json"))).toBe(false);
  });

  it("工作区没有 experiments 目录时一拍为空", async () => {
    expect(await completionTick(scratch())).toEqual([]);
  });
});

describe("C2/C5 已启动回执的会话收集（会话名＋日志＋轮次＋时刻）", () => {
  const resultEvent = (text: string) => ({ type: "tool/result", data: { message: { content: [{ type: "text", text }] } } });

  it("started:true 收集 tmux、日志路径、轮次与收集时刻；未启动／无 tmux 字段／非 JSON 不收；同名去重", () => {
    const into: LaunchedSession[] = [];
    collectLaunchedSessions([
      resultEvent('{"started": true, "tmux": "atf-channel-abc-train-r1", "run_id": "r1", "log": "/tmp/x/logs/train.log"}'),
      resultEvent('{"started": false, "card_shown": true, "note": "未启动"}'),
      resultEvent('{"started": true, "run_id": "r2"}'),
      resultEvent('{"started": true, "tmux": "atf-channel-abc-train-r1", "log": "/tmp/x/logs/train.log"}'),
      resultEvent("这不是一段 JSON 回执"),
    ], into, 2);
    expect(into).toHaveLength(1);
    expect(into[0]!.session).toBe("atf-channel-abc-train-r1");
    expect(into[0]!.log).toBe("/tmp/x/logs/train.log");
    expect(into[0]!.round).toBe(2);
    expect(into[0]!.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("按段推进把启动回执包在 launch_receipt 键下——兜底取到会话名与日志（真跑第二趟的形态）", () => {
    const into: LaunchedSession[] = [];
    const stageReceipt = JSON.stringify({
      ok: true, started: true, card_shown: true, next_stage: "training_run",
      launch_receipt: { started: true, tmux: "atf-channel-KVgn6Z-atf-training-run-bl-run-01", run_id: "run-bl-run-01", log: "/tmp/atf-channel-run-KVgn6Z/logs/train-stdout.log", note: "训练已启动" },
      note: "训练已启动。训练完成会叫醒，届时再调按段推进的 training_run 段确认完成并续跑",
    });
    collectLaunchedSessions([resultEvent(stageReceipt)], into, 2);
    expect(into).toHaveLength(1);
    expect(into[0]!.session).toBe("atf-channel-KVgn6Z-atf-training-run-bl-run-01");
    expect(into[0]!.log).toBe("/tmp/atf-channel-run-KVgn6Z/logs/train-stdout.log");
    expect(into[0]!.round).toBe(2);
  });
  it("log 为对象形态（log.path）也能取到", () => {
    const into: LaunchedSession[] = [];
    collectLaunchedSessions([resultEvent('{"started": true, "tmux": "s2", "log": {"path": "/tmp/y/train.log"}}')], into, 1);
    expect(into).toHaveLength(1);
    expect(into[0]!.session).toBe("s2");
    expect(into[0]!.log).toBe("/tmp/y/train.log");
    expect(into[0]!.round).toBe(1);
  });

  it("顶层有值时优先于包装层；顶层是 null 或空串时落到包装层（不挡兜底）", () => {
    const collect = (receipt: Record<string, unknown>): LaunchedSession[] => {
      const into: LaunchedSession[] = [];
      collectLaunchedSessions([resultEvent(JSON.stringify({ started: true, ...receipt }))], into, 1);
      return into;
    };
    expect(collect({ tmux: "top-session", launch_receipt: { tmux: "wrapped-session" } })[0]?.session).toBe("top-session");
    expect(collect({ tmux: null, launch_receipt: { tmux: "wrapped-session" } })[0]?.session).toBe("wrapped-session");
    expect(collect({ tmux: "", launch_receipt: { tmux: "wrapped-session" } })[0]?.session).toBe("wrapped-session");
    expect(collect({ launch_receipt: { started: true } })).toEqual([]);
  });
});


describe("C4 会话前缀注入（真内核注入、冒烟不注入；前缀取运行根目录名去前缀后的随机段）", () => {
  const TOUCHED = ["HOME", "DSH_HOME", "ATF_DSH_KERNEL_DIR", "ATF_DSH_RUNS_ROOT", "ATF_DSH_EXEC_HOME", "ATF_DSH_LOG_DIR", "ATF_APPROVAL_LEDGER", "ATF_DSH_BRIDGE_COMMAND", "ATF_DSH_PIPELINE_COMMAND", "ATF_MODEL_ROOT", "ATF_TMUX_SESSION_PREFIX", "PYTHONDONTWRITEBYTECODE"];
  const saved = new Map<string, string | undefined>();
  afterEach(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    saved.clear();
  });

  it("kernel real：注入 ATF_TMUX_SESSION_PREFIX＝atf-channel-<随机段>-，只含字母数字连字符且以 - 结尾", () => {
    for (const key of TOUCHED) saved.set(key, process.env[key]);
    delete process.env["ATF_TMUX_SESSION_PREFIX"];
    const runRoot = mkdtempSync(join(tmpdir(), "atf-channel-run-"));
    scratchRoots.push(runRoot);
    applyChannelEnv(runRoot, join(runRoot, "training-release.jsonl"), "real", "/data/sam/AgenticTrainingFlow");
    const prefix = process.env["ATF_TMUX_SESSION_PREFIX"];
    expect(prefix).toBe(`atf-channel-${basename(runRoot).replace(/^atf-channel-run-/, "")}-`);
    expect(prefix).toMatch(/^[A-Za-z0-9-]+-$/);
    expect(prefix!.startsWith("atf-channel-atf-channel-")).toBe(false);
    expect(prefix!.includes("/")).toBe(false);
  });

  it("kernel mock（冒烟）：不注入", () => {
    for (const key of TOUCHED) saved.set(key, process.env[key]);
    delete process.env["ATF_TMUX_SESSION_PREFIX"];
    const runRoot = mkdtempSync(join(tmpdir(), "atf-channel-run-"));
    scratchRoots.push(runRoot);
    applyChannelEnv(runRoot, join(runRoot, "training-release.jsonl"), "mock", "/data/sam/AgenticTrainingFlow");
    expect(process.env["ATF_TMUX_SESSION_PREFIX"]).toBeUndefined();
  });

});

describe("C9/F6——通道评估环境档案预置（seedEvalEnvProfile 纯函数直调）", () => {
  it("两参都有 → 运行根 .atf/env-profiles 恰一份 channel-eval，resolveEvalEnvProfile 能派生到它", () => {
    const runRoot = scratch();
    const name = seedEvalEnvProfile(runRoot, "/data/venvs/channel-eval", "/data/LLM_model/awq-base");
    expect(name).toBe("channel-eval");
    const dir = join(realpathSync(runRoot), ".atf", "env-profiles");
    expect(readdirSync(dir).filter((f) => /\.json$/i.test(f))).toEqual(["channel-eval.json"]);
    const profile = JSON.parse(readFileSync(join(dir, "channel-eval.json"), "utf8")) as {
      schema_version: string;
      connect: Record<string, unknown>;
      train: Record<string, unknown>;
    };
    expect(profile.schema_version).toBe("EnvProfile/v1");
    expect(profile.connect).toEqual({ mode: "local" });
    expect(profile.train).toEqual({
      train_env: "system",
      eval_env: "/data/venvs/channel-eval",
      awq_base: "/data/LLM_model/awq-base",
      master_port: 29765,
      eval_service_mode: "self",
    });
    // 绑卡键默认不下发（内核投影滤除集——评估绑卡走实测 free，不被档案压过）
    expect("visible_devices" in profile.train).toBe(false);
    // 通道 ATF_INSTANCE_ROOT=realpathSync(runRoot)（真内核分支同设）→ 派生恰一份可用
    const r = resolveEvalEnvProfile(undefined, { ATF_INSTANCE_ROOT: realpathSync(runRoot) });
    expect(r).toEqual({ ok: true, name: "channel-eval", source: "instance_default(channel-eval)" });
  });

  it("只给一参或都缺 → 不预置（返回 null，运行根无档案目录）", () => {
    const runRoot = scratch();
    expect(seedEvalEnvProfile(runRoot, "/data/venvs/eval", null)).toBeNull();
    expect(seedEvalEnvProfile(runRoot, null, "/data/awq")).toBeNull();
    expect(seedEvalEnvProfile(runRoot, null, null)).toBeNull();
    expect(existsSync(join(runRoot, ".atf", "env-profiles"))).toBe(false);
  });
});

describe("304 --seed-run 随拷 workspace 层段产物（登记链与体检报告）", () => {
  /** 摆一份带 workspace 层段产物的源现场：run 目录 + datasets/splits/data/publish；另放
   *  不入随拷范围的 batch/、scratch/ 与另一个 run。 */
  const makeScene = (root: string): { ws: string; runDir: string } => {
    const ws = join(root, "workspace-src");
    const runDir = join(ws, "experiments", "20261217-adhoc", "bl-qc-01");
    mkdirSync(join(runDir, "training"), { recursive: true });
    writeFileSync(join(runDir, "run.json"), JSON.stringify({ run_id: "bl-qc-01", experiment_id: "20261217-adhoc" }), "utf8");
    writeFileSync(join(runDir, "training", "completion.json"), "{}\n", "utf8");
    const datasetDir = join(ws, "datasets", "walkthrough-bl@133529a46313");
    mkdirSync(datasetDir, { recursive: true });
    writeFileSync(join(datasetDir, "registration.json"), "{\"dataset_id\":\"walkthrough-bl\"}\n", "utf8");
    writeFileSync(join(datasetDir, "label-qc-report.json"), "{\"pending\":1}\n", "utf8");
    mkdirSync(join(ws, "splits", "walkthrough-bl"), { recursive: true });
    writeFileSync(join(ws, "splits", "walkthrough-bl", "split_manifest.json"), "{}\n", "utf8");
    mkdirSync(join(ws, "data", "blocks"), { recursive: true });
    writeFileSync(join(ws, "data", "blocks", "blocks_inventory.json"), "[]\n", "utf8");
    writeFileSync(join(ws, "data", "annotation-inventory.json"), "{}\n", "utf8");
    mkdirSync(join(ws, "publish", "contracts", "bl"), { recursive: true });
    writeFileSync(join(ws, "publish", "contracts", "bl", "contract-candidate.json"), "{}\n", "utf8");
    mkdirSync(join(ws, "batch", "bl"), { recursive: true });
    writeFileSync(join(ws, "batch", "bl", "a.jpg"), "jpg", "utf8");
    mkdirSync(join(ws, "scratch"), { recursive: true });
    writeFileSync(join(ws, "scratch", "field-config-bl.json"), "{}\n", "utf8");
    const otherRun = join(ws, "experiments", "20261217-adhoc", "other-run");
    mkdirSync(otherRun, { recursive: true });
    writeFileSync(join(otherRun, "run.json"), JSON.stringify({ run_id: "other-run" }), "utf8");
    return { ws, runDir };
  };

  it("随拷 datasets/（registration 与体检报告）、splits/、data/、publish/；不拷其它 run 与 batch/scratch 素材", () => {
    const root = scratch();
    const { ws, runDir } = makeScene(root);
    const targetWs = join(root, "workspace-channel");
    mkdirSync(targetWs);
    const seeded = seedRunIntoWorkspace(runDir, targetWs);
    expect(seeded.runId).toBe("bl-qc-01");
    expect(seeded.workspaceRoot).toBe(ws);
    expect(seeded.files).toBe(2);
    expect(seeded.layers).toEqual([
      { dir: "datasets", files: 2 },
      { dir: "splits", files: 1 },
      { dir: "data", files: 2 },
      { dir: "publish", files: 1 },
    ]);
    // 任务目录仍按 experiments/<批次>/<run_id> 落盘
    expect(existsSync(join(targetWs, "experiments", "20261217-adhoc", "bl-qc-01", "run.json"))).toBe(true);
    // 续跑现场带登记链与体检报告
    expect(readFileSync(join(targetWs, "datasets", "walkthrough-bl@133529a46313", "registration.json"), "utf8")).toBe("{\"dataset_id\":\"walkthrough-bl\"}\n");
    expect(readFileSync(join(targetWs, "datasets", "walkthrough-bl@133529a46313", "label-qc-report.json"), "utf8")).toBe("{\"pending\":1}\n");
    expect(existsSync(join(targetWs, "splits", "walkthrough-bl", "split_manifest.json"))).toBe(true);
    expect(existsSync(join(targetWs, "data", "annotation-inventory.json"))).toBe(true);
    expect(existsSync(join(targetWs, "publish", "contracts", "bl", "contract-candidate.json"))).toBe(true);
    // 不扩范围：不拷其它 run，也不碰素材目录
    expect(existsSync(join(targetWs, "experiments", "20261217-adhoc", "other-run"))).toBe(false);
    expect(existsSync(join(targetWs, "batch"))).toBe(false);
    expect(existsSync(join(targetWs, "scratch"))).toBe(false);
  });

  it("源任务目录不在 <workspace>/experiments/ 下：仍挂任务目录到 experiments/seeded/<run_id>，如实记无层可随拷", () => {
    const root = scratch();
    const looseRun = join(root, "copy-of-run");
    mkdirSync(looseRun, { recursive: true });
    writeFileSync(join(looseRun, "run.json"), JSON.stringify({ run_id: "loose-01" }), "utf8");
    const targetWs = join(root, "ws");
    mkdirSync(targetWs);
    const seeded = seedRunIntoWorkspace(looseRun, targetWs);
    expect(seeded.workspaceRoot).toBeNull();
    expect(seeded.layers).toEqual([]);
    expect(seeded.target).toBe(join(targetWs, "experiments", "seeded", "loose-01"));
    expect(existsSync(join(seeded.target, "run.json"))).toBe(true);
  });

  it("缺目录、缺 run.json、坏 JSON 仍抛错（原 fail-closed 契约不变）", () => {
    const root = scratch();
    const targetWs = join(root, "ws");
    mkdirSync(targetWs);
    expect(() => seedRunIntoWorkspace(join(root, "absent"), targetWs)).toThrowError(/不存在或不是目录/);
    const noJson = join(root, "no-json");
    mkdirSync(noJson);
    expect(() => seedRunIntoWorkspace(noJson, targetWs)).toThrowError(/缺 run\.json/);
    const badJson = join(root, "bad-json");
    mkdirSync(badJson);
    writeFileSync(join(badJson, "run.json"), "{not json", "utf8");
    expect(() => seedRunIntoWorkspace(badJson, targetWs)).toThrowError(/不可解析/);
  });
});

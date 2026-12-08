#!/usr/bin/env node
/**
 * 契约忠实 mock 对端（bridge.contract.yaml 的内核侧实现）——仅 harness 测试基建，非内核代码。
 * 行为：stdin 逐行读 request 帧 → 回 response 帧（id 回显）；atf.version 返回握手结果，
 * 其他未登记方法一律 ok=false / method_not_found；stdin 关闭 → 退出码 0（配合优雅关闭语义）。
 *
 * S1 行为注入旗标（全部可选，供测试制造分帧/合包/反例；不加旗标 = 行为不变）：
 *   --chunk=N                  每次仅异步写 N 字节，模拟输出被字节级分帧
 *   --flush-delay=MS           每个响应延迟 MS 再写，使多个响应合包到达
 *   --delay-response=MS        收到请求后延迟 MS 再响应（配合超时用例）
 *   --contract-version=N       握手返回的 contract_version（默认 1 = 会话协议版本轴，与内核
 *                              SESSION_CONTRACT_VERSION 同源；注入 2 等用于版本不一致反例——
 *                              双轴口径见 bridge.contract.yaml「版本轴注记」与 connection.ts 常量注释）
 *   --emit-ready-event         首个响应前先发一条 atf.ready event 帧
 *   --crash-on-second-request  第二个 request 到达时写 stderr 并以退出码 3 崩溃（模拟意外退出）
 *   --bad-line-after-handshake 首个响应后再发一行非法文本（协议违规反例）
 *
 * S3 扩展（bridge.contract.yaml methods 工具面 + ledger 方法面的 mock 承载；
 * 契约 v2 2026-09-13：MockLedger 重做为内核审批链形态——
 *   ledger_record（预录，测试 setup 基建；params = {scope_ref, tool, params_digest}，
 *     tool/params_digest 为审计检索辅助，不再是账本键）/ ledger_query（scope_ref(+operation_id)
 *     查询，默认只返回可消费记录）/ ledger_consume（{approval_ref, record_id} 逐值一致消费，
 *     一次性语义在对端强制：重复消费 = approval_already_consumed，不匹配 =
 *     approval_record_mismatch，不存在 = not_found）。
 *   工具内状态：admit_data 登记事实（dataset-registry / <dataset_id>@<pin>）→
 *     fact_scan / workspace_status / gate(advance) 读取。
 *   --corrupt-output=METHOD    指定方法响应剔除一个 required 字段（canonical 校验失败反例）
 *   --reject-method=METHOD     指定方法响应 ok=false/gate_rejected（对端业务拒绝反例，结构化回填路径）
 *   --invalid-params-on-path-dataset-id  atf_admit_data 的 dataset_id 含 "/" 时回
 *                              invalid_params（快修批 D-a 2026-09-20；复刻走查 S1 实况；缺省关）
 *
 * 契约 v2 方法面补登（2026-09-13，B1–B4）：会话级 run 绑定——
 *   atf.bind_run（B1）：params {run_id} → result {ok, run_id, scope_ref}；重复绑定允许覆盖，
 *     覆盖时先发 event session/run-bound（payload {from,to}）再回 response（B4 留痕）。
 *   run 解析（B2）：显式 params.run_id 优先于会话绑定；未绑定且未显式 → no_run_bound
 *     （fail-closed，连接保持）；run_id 不存在/不可解析 → unknown_run（连接保持）。
 *   mock 口径注记（与真实内核的差异面，真实对端以内核批次二实现为准）：
 *     - run 存在性 = auto-registry：除 --unknown-run=ID 注定的不可解析值外，显式 run_id
 *       首个引用即登记为已知 run（mock 无内核 run 注册表，自动登记保住多场景可解析）；
 *     - 会话绑定默认启动即绑定 mock-run-1（批次一隐含"当前 run"口径的兼容承载，
 *       既有用例零回归）；--no-auto-bind 时严格启动（无绑定），供 no_run_bound 反例与新口径用例。
 *   --no-auto-bind             会话启动不绑定任何 run（严格口径；默认绑定 mock-run-1）
 *   --unknown-run=ID           指定该 run_id 为不可解析（unknown_run 反例注入）
 */
import readline from "node:readline";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const findOpt = (name) => {
  const prefix = `--${name}=`;
  const hit = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return hit === undefined ? undefined : hit.slice(prefix.length);
};

const findNum = (name) => {
  const v = findOpt(name);
  return v === undefined ? undefined : Number(v);
};

const chunkBytes = findNum("chunk") ?? 0;
const flushDelayMs = findNum("flush-delay") ?? 0;
const delayResponseMs = findNum("delay-response") ?? 0;
const contractVersion = findNum("contract-version") ?? 1; // 会话协议版本轴（双轴修正 2026-09-13；握手默认与内核一致回 1）
const corruptOutput = findOpt("corrupt-output") ?? "";
const rejectMethod = findOpt("reject-method") ?? "";
const unknownRunId = findOpt("unknown-run") ?? "";
const flags = new Set(process.argv.slice(2));
const emitReadyEvent = flags.has("--emit-ready-event");
const crashOnSecond = flags.has("--crash-on-second-request");
const badLineAfterHandshake = flags.has("--bad-line-after-handshake");
// 快修批 D-a（2026-09-20）：opt-in 行为注入——atf_admit_data 的 dataset_id 含 "/"（路径形态）
// 时回 invalid_params（内核同码），复刻走查 S1 实况供回流链用例/证据；缺省关 = 既有行为零变化。
const invalidParamsOnPathDatasetId = flags.has("--invalid-params-on-path-dataset-id");

// 审批键 digest：sha256(stableParamsJson)，与 harness 侧同构（契约登记，防漂移）
const stableStringify = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
};
const sha256Hex = (text) => createHash("sha256").update(text, "utf8").digest("hex");

// ---------------- MockLedger（进程内账本；契约 v2 审批链形态，一次性消费语义在对端强制） ----------------
// 内部记录 = { record_id, approval_id, sequence, state, scope_ref, tool, params_digest, ... }；
// scope_ref 为查询定位键，tool/params_digest 仅为审计检索辅助（契约 v2：不再是账本键），
// 线缆 result 只回契约登记字段（approval 链五项 + 可选明细）。
const ledger = new Map();
let recordSeq = 0;

const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

const sameScopeRef = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const ledgerWireRecord = (record) => {
  const wire = {
    record_id: record.record_id,
    approval_id: record.approval_id,
    sequence: record.sequence,
    state: record.state,
  };
  for (const key of ["command_id", "actor", "operation_id", "attempt_id", "evidence_refs"]) {
    if (record[key] !== undefined) wire[key] = record[key];
  }
  return wire;
};

// re-pin R2（v0.7.1b0）wire 切换：ledger_record 按 K4 §13.8 形态——
// params {scope_ref, command_id, actor, operation_id, attempt_id, subject_ref, evidence_refs[, run_id]}；
// 同 command_id 同内容重放幂等（不追加新行）；不同内容 = approval_command_conflict；
// run 解析＝显式 run_id 优先于会话绑定（§13.0 覆盖口径），未绑定且未显式 = no_run_bound。
const ledgerRecord = (params) => {
  if (!isPlainObject(params.scope_ref)) {
    return { error: { code: "invalid_params", message: "ledger_record 需要 scope_ref（契约 v2 审批链定位）" } };
  }
  for (const key of ["command_id", "actor", "operation_id", "attempt_id", "subject_ref", "evidence_refs"]) {
    if (params[key] === undefined) {
      return { error: { code: "invalid_params", message: `ledger_record 缺 ${key}（§13.8 形态）` } };
    }
  }
  const resolved = resolveRun(params);
  if (resolved.error !== undefined) return { error: resolved.error };
  const contentKey = JSON.stringify([params.actor, params.operation_id, params.attempt_id, params.subject_ref, params.evidence_refs]);
  const existing = [...ledger.values()].find((r) => r.command_id === params.command_id);
  if (existing !== undefined) {
    // 幂等：同 command_id 同内容重放 → 原记录原样返回（不追加）
    if (JSON.stringify([existing.actor, existing.operation_id, existing.attempt_id, existing.subject_ref, existing.evidence_refs]) === contentKey) {
      return { ok: true, command_id: existing.command_id, record_id: existing.record_id, state: "recorded" };
    }
    return { error: { code: "approval_command_conflict", message: "同 command_id 不同内容（§13.8）" } };
  }
  recordSeq += 1;
  const record = {
    record_id: `approval-record:${params.subject_ref}:${String(recordSeq).padStart(3, "0")}`,
    approval_id: `apr-${String(recordSeq).padStart(3, "0")}`,
    sequence: recordSeq,
    state: "approved",
    scope_ref: params.scope_ref,
    run_id: resolved.runId,
    command_id: params.command_id,
    actor: params.actor,
    operation_id: params.operation_id,
    attempt_id: params.attempt_id,
    subject_ref: params.subject_ref,
    evidence_refs: params.evidence_refs,
  };
  ledger.set(record.record_id, record);
  return { ok: true, command_id: params.command_id, record_id: record.record_id, state: "recorded" };
};

const ledgerQuery = (params) => {
  if (!isPlainObject(params.scope_ref)) {
    return { error: { code: "invalid_params", message: "ledger_query 需要 scope_ref（契约 v2 审批链定位）" } };
  }
  const includeConsumed = params.include_consumed === true;
  const records = [];
  for (const record of ledger.values()) {
    if (!sameScopeRef(record.scope_ref, params.scope_ref)) continue;
    if (params.operation_id !== undefined && record.operation_id !== params.operation_id) continue;
    if (params.state !== undefined) {
      if (record.state !== params.state) continue;
    } else if (!includeConsumed && record.state !== "approved") {
      // 默认只返回可消费记录（state=approved 且未 consumed）
      continue;
    }
    records.push(ledgerWireRecord(record));
  }
  return { ok: true, records };
};

const ledgerConsume = (params) => {
  const record = ledger.get(params.record_id);
  if (record === undefined) {
    return { error: { code: "not_found", message: `账本无此记录: ${params.record_id}` } };
  }
  if (record.approval_id !== params.approval_ref) {
    return { error: { code: "approval_record_mismatch", message: `approval_ref 与 record_id 不匹配: ${params.approval_ref} / ${params.record_id}` } };
  }
  if (record.state === "consumed") {
    return { error: { code: "approval_already_consumed", message: `记录已消费（一次性语义）: ${params.record_id}` } };
  }
  record.state = "consumed";
  return { ok: true, record_id: record.record_id, state: "consumed" };
};

// ---------------- 工具内状态与四个工具方法（canonical output 见契约 methods 段 v2） ----------------
// 契约 v2（变更 #7）：admit_data 三元组 = dataset-registry / <dataset_id>@<pin> / 登记记录 digest；
// pin 以 dataset_id 的 sha256 前 12 位确定性派生（mock 语义，真实 pin 来源由批次二任务书明确）。
const admittedFacts = [];

// ---------------- 会话 run 绑定（契约 v2 方法面补登 2026-09-13，B1–B4） ----------------
// 解析顺序：显式 params.run_id → 会话绑定 → no_run_bound（B2/B3）；留痕见 sessionBindRun（B4）。
const scopeRefFor = (runId) => ({ project_id: "mock-project", scope_type: "run", scope_id: runId, scope_mode: "headless" });
const noAutoBind = flags.has("--no-auto-bind");
let boundRunId = noAutoBind ? null : "mock-run-1"; // 默认绑定 = 批次一隐含"当前 run"口径的兼容承载（见头部注记）
const knownRuns = new Set(["mock-run-1"]);

const isResolvableRun = (runId) => runId !== unknownRunId; // auto-registry：除注定不可解析值外均可登记

const resolveRun = (params) => {
  const explicit = isPlainObject(params) && typeof params.run_id === "string" && params.run_id.length > 0 ? params.run_id : undefined;
  if (explicit !== undefined) {
    if (!isResolvableRun(explicit)) {
      return { error: { code: "unknown_run", message: `run_id 不存在/不可解析: ${explicit}` } };
    }
    knownRuns.add(explicit);
    return { runId: explicit };
  }
  if (boundRunId === null) {
    return { error: { code: "no_run_bound", message: "会话未绑定 run 且未显式给 run_id（fail-closed，契约补登 B3）" } };
  }
  return { runId: boundRunId };
};

const sessionBindRun = (params) => {
  const runId = isPlainObject(params) ? params.run_id : undefined;
  if (typeof runId !== "string" || runId.length === 0) {
    return { error: { code: "invalid_params", message: "atf.bind_run 需要非空 run_id（契约补登 B1）" } };
  }
  if (!isResolvableRun(runId)) {
    return { error: { code: "unknown_run", message: `run_id 不存在/不可解析: ${runId}` } };
  }
  const from = boundRunId;
  knownRuns.add(runId);
  boundRunId = runId;
  if (from !== null && from !== runId) {
    // 绑定留痕（B4）：覆盖绑定先发 event 再回 response（单向通知，不影响 id 配对）；
    // 经 writeChain 串行写出，与 response 的先后次序有保证。
    sendFrame({ type: "event", name: "session/run-bound", payload: { from, to: runId } });
  }
  return { ok: true, run_id: runId, scope_ref: scopeRefFor(runId) };
};

const corrupt = (method, result) => {
  if (corruptOutput !== method) return result;
  const clone = { ...result };
  delete clone.ok; // 剔除必有的 ok 字段 → canonical 校验必失败
  return clone;
};

// 登记面双形态补丁（2026-09-21，对齐内核件B 实测面 main 61631e6）：
//   显式形态 {dataset_id, source_ref?, pin?}（既有行为；refs 仅 source_ref 档案——
//   不被 atf_data_admission.request 定位消费）；自动形态（无 dataset_id）
//   {source_root, split_root, pin?, label?}：源根须为存在目录（同机 fs 校验，同内核口径），
//   dataset_id＝内容寻址派生 ds-<digest12>（双树文件清单摘要，同内容幂等），refs 写双源根；
//   两形态互斥（混用 invalid_params，双向把守，同内核）。
const isExistingDir = (value) => {
  try { return typeof value === "string" && value !== "" && statSync(value).isDirectory(); } catch { return false; }
};
const treeDigestLite = (root) => {
  // 简化同构：文件相对路径+大小清单的稳定 sha256（同内容幂等；仿真面不复制内核 _tree_digest 全语义）
  const files = readdirSync(root, { recursive: true })
    .filter((rel) => statSync(join(root, rel)).isFile())
    .sort()
    .map((rel) => `${rel.replaceAll("\\", "/")}:${statSync(join(root, rel)).size}`);
  return sha256Hex(stableStringify(files));
};
const isSafeText = (value) => typeof value === "string" && value !== "";
const toolAdmitData = (params) => {
  if (params.dataset_id === undefined || params.dataset_id === null) {
    // 自动形态（件B）：{source_root, split_root, pin?, label?}——dataset_id 缺省派生
    if (params.source_ref !== undefined) {
      return { error: { code: "invalid_params", message: "params.source_ref 属 dataset_id 显式形态,自动形态不得混用" } };
    }
    for (const key of ["source_root", "split_root"]) {
      if (!isExistingDir(params[key])) {
        return { error: { code: "invalid_params", message: `params 源根必须是可解析为存在目录的路径:${String(params[key] ?? "")}` } };
      }
    }
    if (params.label !== undefined && !isSafeText(params.label)) {
      return { error: { code: "invalid_params", message: "params.label 必须是非空字符串" } };
    }
    const sourceRoot = String(params.source_root);
    const splitRoot = String(params.split_root);
    const derivedId = `ds-${sha256Hex(stableStringify([treeDigestLite(sourceRoot), treeDigestLite(splitRoot)])).slice(0, 12)}`;
    const pin = isSafeText(params.pin) && isSafeComponent(params.pin) ? String(params.pin) : sha256Hex(stableStringify({ dataset_id: derivedId, source_ref: "" })).slice(0, 12);
    const factId = `${derivedId}@${pin}`;
    const digest = sha256Hex(stableStringify({ dataset_id: derivedId, pin }));
    const existing = admittedFacts.find((fact) => fact.fact_id === factId);
    const entry = { journal_type: "dataset-registry", fact_id: factId, sha256_digest: digest, refs: { source_root: sourceRoot, split_root: splitRoot }, ...(params.label !== undefined ? { label: String(params.label) } : {}) };
    if (existing !== undefined) Object.assign(existing, entry); // 重复登记同 id@pin＝覆盖（登记面为当前态）
    else admittedFacts.push(entry);
    return { ok: true, journal_type: "dataset-registry", fact_id: factId, sha256_digest: digest, dataset_id: derivedId };
  }
  // 显式形态（既有）：{dataset_id, source_ref?, pin?}
  if (["source_root", "split_root", "label"].some((key) => params[key] !== undefined)) {
    const mixed = ["source_root", "split_root", "label"].filter((key) => params[key] !== undefined);
    return { error: { code: "invalid_params", message: `params ${mixed.join(",")} 属 dataset_id 自动生成形态,显式形态不得混用` } };
  }
  if (invalidParamsOnPathDatasetId && String(params.dataset_id ?? "").includes("/")) {
    return {
      error: {
        code: "invalid_params",
        message: `dataset_id 须为注册标识符（形如 ds-<slug>-<date>），非文件路径: ${String(params.dataset_id)}`,
      },
    };
  }
  if (!isSafeComponent(params.dataset_id)) {
    return { error: { code: "invalid_params", message: "params.dataset_id 必须不含路径分隔符与 @ 的非空字符串" } };
  }
  if (params.source_ref !== undefined && !isSafeText(params.source_ref)) {
    return { error: { code: "invalid_params", message: "params.source_ref 必须是非空字符串" } };
  }
  const pin = isSafeText(params.pin) && isSafeComponent(params.pin) ? String(params.pin) : sha256Hex(stableStringify({ dataset_id: String(params.dataset_id), source_ref: String(params.source_ref ?? "") })).slice(0, 12);
  const factId = `${String(params.dataset_id)}@${pin}`;
  const digest = sha256Hex(stableStringify({ dataset_id: String(params.dataset_id), pin }));
  const existing = admittedFacts.find((fact) => fact.fact_id === factId);
  const entry = { journal_type: "dataset-registry", fact_id: factId, sha256_digest: digest, ...(params.source_ref !== undefined ? { refs: { source_ref: String(params.source_ref) } } : {}) };
  if (existing !== undefined) Object.assign(existing, entry);
  else admittedFacts.push(entry);
  return { ok: true, journal_type: "dataset-registry", fact_id: factId, sha256_digest: digest, dataset_id: params.dataset_id };
};

// 三件小批 D-1/D-2（2026-09-21）：gate 命名校验对齐内核（G1–G4 大小写不敏感 → 数据准入闸；
// 其余须命中七组完整性 GateId；都不命中 → unknown_gate）——供阈值收口链用例仿真。
const INTEGRITY_GATE_IDS = [
  "extraction-contract-valid", "source-identity-valid", "split-integrity-valid", "training-data-valid",
  "training-preflight-valid", "evaluation-preflight-valid", "evaluation-evidence-valid",
];
const toolGate = (params) => {
  const gateName = String(params.gate ?? "");
  if (!/^g[1-4]$/i.test(gateName) && !INTEGRITY_GATE_IDS.includes(gateName)) {
    return { error: { code: "unknown_gate", message: `未收录 GateId: ${gateName}（合法清单见工具描述：G1–G4 命名分流＋七组完整性 GateId）` } };
  }
  if (params.action === "advance") {
    const hasEvidence = admittedFacts.length > 0 || (Array.isArray(params.evidence_refs) && params.evidence_refs.length > 0);
    if (!hasEvidence) {
      return { ok: true, gate: String(params.gate), status: "blocked", reason_codes: ["evidence_missing"], missing: ["admitted_fact"] };
    }
    return { ok: true, gate: String(params.gate), status: "pass" };
  }
  return { ok: true, gate: String(params.gate), status: "pass" };
};

// R1 接线批（D-6，2026-09-20）：atf_data_admission.request 三态仿真——
//   adjudicated（缺省成功）／waiting_on_human（--admission-status=waiting_on_human，
//   含 requests 载荷、诚实停止）／invalid_params（形态校验失败，供回流链复测）。
// D-f 批（2026-09-21）增 --admission-reason=<码>：登记通过后准入执行阶段业务阻断
//   （内核同名稳定码直出；供 guidance 回填／缺口卡收口链用例，如 split_manifest_missing）。
// 仿真口径与 bridge.contract.yaml 登记段逐字段一致；dataset 未登记 → dataset_not_registered
// （与内核 fail-closed 同口径：本仿真要求先经 atf_admit_data 登记）。
const admissionStatus = findOpt("admission-status") ?? "adjudicated";
const admissionReason = findOpt("admission-reason") ?? "";
// K-Gap-2 接线批（2026-09-21）：split_policy 新语义旗标（缺省关——re-pin 前保既有用例零回归）
const splitPolicyEnabled = flags.has("--kgap2-split-policy");
const isSafeComponent = (value) => typeof value === "string" && value !== "" && !/[\\/]/.test(value) && !value.includes("@");
const toolDataAdmissionRequest = (params) => {
  const datasetId = params.dataset_id;
  if (!isSafeComponent(datasetId)) {
    return { error: { code: "invalid_params", message: "params.dataset_id 必须不含路径分隔符与 @ 的非空字符串" } };
  }
  if (params.pin !== undefined && !isSafeComponent(params.pin)) {
    return { error: { code: "invalid_params", message: "params.pin 必须是不含路径分隔符与 @ 的非空字符串" } };
  }
  const resolved = resolveRun({});
  if (resolved.error !== undefined) return resolved;
  const matches = admittedFacts.filter((fact) => fact.fact_id.startsWith(`${String(datasetId)}@`));
  if (matches.length === 0) {
    return { error: { code: "dataset_not_registered", message: `数据集未登记（须先 atf_admit_data）: ${String(datasetId)}` } };
  }
  const fact = matches[0];
  if ((fact.refs?.source_root ?? undefined) === undefined) {
    return { error: { code: "dataset_not_registered", message: `登记记录缺可解析源根（显式登记不支持真实数据校验，请用自动形态重新登记）: ${String(datasetId)}` } };
  }
  if (admissionReason !== "") {
    // 业务阻断仿真（内核 ValueError→MethodError 同码直出形态）：诚实拒绝，不静默补齐
    const messages = {
      split_manifest_missing: `split_root 下缺 global_assignment.csv 或 global_plan.json（内核 _read_assignments 强制清单）: ${String(datasetId)}`,
    };
    return { error: { code: admissionReason, message: messages[admissionReason] ?? `业务阻断（仿真注入）: ${admissionReason}` } };
  }
  // K-Gap-2 接线批（2026-09-21）：split_policy 确认态仿真（§13.10 扩展）——旗标门控
  // （--kgap2-split-policy）。会话侧校验/优先级/拒绝码同内核口径；深度 schema 校验归
  // 内核（本仿真镜像其加严面）；harness 只透传，禁静默补齐/静默换策略。
  let policySource;
  let policyPayload;
  if (splitPolicyEnabled) {
  const sp = params.split_policy;
  policyPayload = sp;
  let effectivePolicy = null;
  if (sp !== undefined) {
    if (typeof sp !== "object" || sp === null || Array.isArray(sp)) {
      return { error: { code: "invalid_params", message: "params.split_policy 必须是经确认的完整策略 payload 对象,不接受自由文本" } };
    }
    if (sp.style_cluster_assignment_ref !== undefined && (typeof sp.style_cluster_assignment_ref !== "string" || sp.style_cluster_assignment_ref === "")) {
      return { error: { code: "invalid_params", message: "params.split_policy 的 style_cluster_assignment_ref 必须是非空字符串" } };
    }
    if (sp.training_lanes !== undefined) {
      const lanes = sp.training_lanes;
      if (!Array.isArray(lanes) || lanes.length === 0 || !lanes.every((l) => typeof l === "string" && l !== "") || new Set(lanes).size !== lanes.length) {
        return { error: { code: "invalid_params", message: "params.split_policy 的 training_lanes 必须是非空、无重复的字符串数组" } };
      }
    }
    if (sp.target_ratios !== undefined) {
      const ratioValues = Object.values(sp.target_ratios);
      if (typeof sp.target_ratios !== "object" || sp.target_ratios === null || ratioValues.length === 0 || ratioValues.some((v) => typeof v !== "number" || !(v > 0)) || Math.abs(ratioValues.reduce((a, b) => a + b, 0) - 1) > 1e-9) {
        return { error: { code: "invalid_params", message: "params.split_policy 的 target_ratios 须为正且总和为 1" } };
      }
    }
    effectivePolicy = sp;
  } else if ((fact.refs?.split_policy_ref ?? undefined) === undefined) {
    // 确认态与 skills 建议皆无 → 诚实拒绝（不透传、不猜、不静默补齐）
    return { error: { code: "split_policy_missing", message: `缺经确认的划分策略（确认态与登记面 skills 建议均无）: ${String(datasetId)}` } };
  } else {
    effectivePolicy = { split_strategy: "cluster_content_family_seeded", auto_style_cluster: false };
  }
  if (
    (fact.refs?.style_cluster_assignment_ref ?? undefined) === undefined &&
    effectivePolicy.auto_style_cluster !== true &&
    effectivePolicy.split_strategy === "cluster_content_family_seeded"
  ) {
    return { error: { code: "split_recompute_cluster_required", message: `既无版式聚类产物亦未选择免聚类策略（聚类确认点被跳过）: ${String(datasetId)}` } };
  }
  policySource = sp !== undefined ? "confirmed" : "suggested";
  }
  const pin = fact.fact_id.split("@")[1] ?? "";
  const summaryRef = `runs/${resolved.runId}/l1/${fact.fact_id}/source-backed-admission-summary.json`;
  // re-pin v0.7.7b0 投影同步（K3 伴随件）：gates 逐闸 evaluated:true（§13.10 modern 形态；
  // 变长序列语义在 mock 简化为全闸在场，短路/缺闸形态归真内核契约口径专验）。
  const gates = [
    { gate_id: "G1", verdict: admissionStatus === "adjudicated" ? "pass" : "blocked", reason_codes: admissionStatus === "adjudicated" ? [] : ["annotation_conflict_pending_human"], evaluated: true },
    { gate_id: "G2", verdict: "pass", reason_codes: [], evaluated: true },
    { gate_id: "G3", verdict: "pass", reason_codes: [], evaluated: true },
    { gate_id: "G4", verdict: "pass", reason_codes: [], evaluated: true },
  ];
  const result = {
    ok: true,
    run_id: resolved.runId,
    dataset_id: String(datasetId),
    pin,
    fact_id: fact.fact_id,
    status: admissionStatus,
    summary_ref: summaryRef,
    summary_sha256: sha256Hex(stableStringify({ dataset_id: String(datasetId), pin, status: admissionStatus })),
    gates,
  };
  if (admissionStatus === "waiting_on_human") {
    result.requests = [
      {
        request_id: `lar-${String(datasetId)}-1`,
        kind: "label_adjudication",
        dataset_id: String(datasetId),
        pin,
        reason: "同像素候选标注冲突（仿真载荷）",
      },
    ];
  }
  if (splitPolicyEnabled) {
    // §13.10 K-Gap-2 返回扩展：双层报告（machine＋human_summary 六字段冻结表）
    result.policy = {
      source: policySource,
      digest: sha256Hex(stableStringify({ dataset_id: String(datasetId), pin, policy: policyPayload ?? null })),
    };
    result.style_cluster_source = (fact.refs?.style_cluster_assignment_ref ?? undefined) !== undefined ? "kernel" : null;
    result.allocation_unit_source = "provided_split_manifest";
    result.human_summary = kgap2HumanSummary(
      `数据集 ${String(datasetId)} 已完成划分与准入检查，四项闸门全部通过。`,
      "调用 atf_gate 逐项推进 G1–G4 登记复核。",
      [],
    );
  }
  return result;
};

// K-Gap-2 接线批（2026-09-21）：两新方法仿真（方法面 10→12；内核 §13.11/§13.12 对齐）。
// human_summary 六字段冻结表（owner 裁定方案 A）：headline/sections/metrics/actions/
// pending_confirmations/notes；下一动作由 actions[] 首条 needs_decision=false 承载；
// 人读文案经闭集映射，禁 code/schema 名/digest/gate 名直出。
const kgap2HumanSummary = (headline, nextAction, pending) => ({
  headline,
  sections: [],
  metrics: [],
  actions: [{ title: "下一动作", detail: nextAction, needs_decision: false }],
  pending_confirmations: pending,
  notes: [],
});

// 聚类参数能力闭集（内核 session/tools.py 逐字镜像；键集与取值双闭）
const KGAP2_CLUSTER_PARAMS_CLOSED = {
  algorithm_version: ["bbox_layout_v1"],
  granularity: ["page"],
  metric: ["cosine"],
  linkage: ["average"],
  threshold: ["auto_candidates"],
  min_cluster_size: ["1"],
};

const toolPreparationPropose = (params) => {
  const datasetId = params.dataset_id;
  if (!isSafeComponent(datasetId)) {
    return { error: { code: "invalid_params", message: "params.dataset_id 必须不含路径分隔符与 @ 的非空字符串" } };
  }
  if (params.pin !== undefined && !isSafeComponent(params.pin)) {
    return { error: { code: "invalid_params", message: "params.pin 必须是不含路径分隔符与 @ 的非空字符串" } };
  }
  const matches = admittedFacts.filter((fact) => fact.fact_id.startsWith(`${String(datasetId)}@`));
  if (matches.length === 0) {
    return { error: { code: "dataset_not_registered", message: `数据集未登记（须先 atf_admit_data）: ${String(datasetId)}` } };
  }
  const fact = matches[0];
  const clusterReady = (fact.refs?.style_cluster_assignment_ref ?? undefined) !== undefined;
  const result = {
    ok: true,
    dataset_id: String(datasetId),
    pin: fact.fact_id.split("@")[1] ?? "",
    fact_id: fact.fact_id,
    stage: clusterReady ? "split_confirmation" : "cluster_confirmation",
    cluster_material: clusterReady ? "skills_ready" : "absent",
  };
  if (!clusterReady) {
    result.cluster_params_template = Object.fromEntries(Object.entries(KGAP2_CLUSTER_PARAMS_CLOSED).map(([k, v]) => [k, v[0]]));
  } else {
    result.policy_template = {
      schema_version: "DatasetSplitPolicy/v2",
      policy_id: null,
      target_ratios: { train: 0.8, test: 0.2 },
      seed: null,
      assignment_mode: "recompute_with_policy",
      split_strategy: "cluster_content_family_seeded",
      auto_style_cluster: false,
    };
  }
  result.explanation = clusterReady
    ? { strategy_semantics: "训练集/测试集按已确认策略从全体样本重新分配，以不可拆分单元为原子。", ratio: "默认建议 训练:测试 = 8:2；比例在确认点可改。" }
    : { cluster_semantics: "版式聚类把版面相似的样本页归为一类，划分时同类样本尽量同分区；只看框几何分布，不做模型推理。" };
  result.human_summary = clusterReady
    ? kgap2HumanSummary(
        `数据集 ${fact.fact_id} 的版式聚类料已就位，可以进入划分确认。`,
        "确认划分策略后调用 atf_data_admission_request（可携带修改后的划分策略）。",
        [{ title: "确认划分方式", detail: "直接采用默认 训练:测试 = 8:2，或给出修改后的比例", options: ["默认 8:2", "自定义比例"] }],
      )
    : kgap2HumanSummary(
        `数据集 ${fact.fact_id} 尚无版式聚类料，需要先完成聚类确认。`,
        "确认聚类参数后调用 atf_style_cluster_execute 执行聚类并落料。",
        [{ title: "确认聚类参数", detail: "当前内核提供唯一一组确定性参数，确认后按该参数执行" }],
    );
  return result;
};

const toolStyleClusterExecute = (params) => {
  const datasetId = params.dataset_id;
  if (!isSafeComponent(datasetId)) {
    return { error: { code: "invalid_params", message: "params.dataset_id 必须不含路径分隔符与 @ 的非空字符串" } };
  }
  if (params.pin !== undefined && !isSafeComponent(params.pin)) {
    return { error: { code: "invalid_params", message: "params.pin 必须是不含路径分隔符与 @ 的非空字符串" } };
  }
  const cp = params.cluster_params;
  if (typeof cp !== "object" || cp === null || Array.isArray(cp)) {
    return { error: { code: "invalid_params", message: "params.cluster_params 必须是逐项显式声明的参数对象（无隐式缺省）" } };
  }
  const closedKeys = Object.keys(KGAP2_CLUSTER_PARAMS_CLOSED);
  for (const key of closedKeys) {
    if (typeof cp[key] !== "string" || !KGAP2_CLUSTER_PARAMS_CLOSED[key].includes(cp[key])) {
      return { error: { code: "invalid_params", message: `params.cluster_params.${key} 越出能力闭集（取值以 propose 模板回显为准）` } };
    }
  }
  if (Object.keys(cp).length !== closedKeys.length) {
    return { error: { code: "invalid_params", message: "params.cluster_params 键集必须与能力闭集完全一致（缺字段或多字段皆拒）" } };
  }
  const resolved = resolveRun({});
  if (resolved.error !== undefined) return resolved;
  const matches = admittedFacts.filter((fact) => fact.fact_id.startsWith(`${String(datasetId)}@`));
  if (matches.length === 0) {
    return { error: { code: "dataset_not_registered", message: `数据集未登记（须先 atf_admit_data）: ${String(datasetId)}` } };
  }
  const fact = matches[0];
  const clusterDigest = `sha256:${sha256Hex(stableStringify({ dataset_id: String(datasetId), params: cp }))}`; // 内核实义含 sha256: 前缀
  const assignmentRef = `style-cluster-assignment:${clusterDigest.slice(0, 12)}`;
  fact.refs = { ...(fact.refs ?? {}), style_cluster_assignment_ref: assignmentRef, style_cluster_digest: clusterDigest };
  return {
    ok: true,
    run_id: resolved.runId,
    dataset_id: String(datasetId),
    pin: fact.fact_id.split("@")[1] ?? "",
    fact_id: fact.fact_id,
    assignment_ref: assignmentRef,
    cluster_digest: clusterDigest,
    cluster_count: 1,
    clusters: [{ cluster_id: "cluster-001", size: 1, representative_sample_ref: "pair-1" }],
    no_feature_count: 0,
    page_count: 1,
    source: "kernel",
    human_summary: kgap2HumanSummary(
      `数据集 ${String(datasetId)} 版式聚类完成：共聚出 1 类版式，覆盖 1 张样本页。`,
      "复查 atf_preparation_propose 进入划分确认阶段。",
      [],
    ),
  };
};

const toolFactScan = (params) => {
  const resolved = resolveRun(params);
  if (resolved.error !== undefined) return resolved;
  // 契约 canonical 白名单：仅三元组（登记条目的内部 refs 不出事实面——D-f 批修复）
  return {
    ok: true,
    facts: admittedFacts.map((fact) => ({ journal_type: fact.journal_type, fact_id: fact.fact_id, sha256_digest: fact.sha256_digest })),
    count: admittedFacts.length,
  };
};

const wsOverview = flags.has("--ws-overview");
const toolWorkspaceStatus = (params) => {
  const resolved = resolveRun(params);
  if (resolved.error !== undefined) return resolved;
  const result = {
    ok: true,
    run_id: resolved.runId,
    admitted_count: admittedFacts.length,
    scope_ref: scopeRefFor(resolved.runId),
  };
  if (wsOverview) {
    // F6 harness 侧小批（2026-09-21）：状态面数据集概览仿真（内核 §一 冻结前以裁定形态仿真；
    // 旗标 --ws-overview 缺省关＝既有行为零变化）。只含登记身份/形态摘要/登记时间，不含源路径直出。
    result.datasets = admittedFacts.map((fact, index) => ({
      fact_id: fact.fact_id,
      dataset_id: fact.fact_id.split("@")[0] ?? fact.fact_id,
      pin: fact.fact_id.split("@")[1] ?? "",
      shape_summary: `成对样本 ${String((index + 1) * 50)} 张（png×json 成对）`,
      registered_at: "2026-09-21T12:00:00Z",
    }));
    result.human_summary = {
      headline: `工作区已有 ${String(admittedFacts.length)} 批已登记数据。`,
      sections: admittedFacts.map((fact, index) => ({
        title: `已登记：${fact.fact_id.split("@")[0] ?? fact.fact_id}`,
        items: [`形态摘要：成对样本 ${(index + 1) * 50} 张（png×json 成对）。`, `最近登记：2026-09-21。`],
      })),
      metrics: [{ label: "已登记批次", value: String(admittedFacts.length) }],
      actions: [{ title: "下一步", detail: "按工作区现状继续准备即可；来源根形态以上述登记摘要为准。", needs_decision: false }],
      pending_confirmations: [],
      notes: [],
    };
  }
  return result;
};

// re-pin R2 wire 切换：atf_flow_anchor（K3 §13.9）流程位置纯读出口——三态 current/stale/missing。
// mock 承载：锚 = 进程内 Map（bind 时写锚为 current；--stale-anchor=RUN 可注入 stale 形态）；
// 纯读纪律（不重算、不写锚）与三态形状按契约条目；显式 run_id 优先于会话绑定。
const anchorStore = new Map(); // runId -> { document, as_of_digest }
const flowAnchor = (params) => {
  const resolved = resolveRun(params);
  if (resolved.error !== undefined) return { error: resolved.error };
  const anchor = anchorStore.get(resolved.runId);
  if (anchor === undefined) {
    return { ok: true, run_id: resolved.runId, anchor_status: "missing" };
  }
  if (anchor.stale === true) {
    return {
      ok: true,
      run_id: resolved.runId,
      anchor_status: "stale",
      anchor_phase: anchor.document.phase,
      as_of_digest: anchor.recomputedDigest,
      expected_as_of_digest: anchor.document.as_of_digest,
    };
  }
  return { ok: true, run_id: resolved.runId, anchor_status: "current", anchor: anchor.document.raw };
};

// G5 MCP 切换补登（2026-11-22）：mock 缺席的三方法面（内核 15 方法闭集补齐——
// 旧 JSONL 用例未触达，MCP tools/list/tools/call 面需要；语义为最简诚实形态）。
const boundWorkspace = { path: null };
const sessionBindWorkspace = (params) => {
  const wsPath = isPlainObject(params) ? params.workspace_path : undefined;
  if (typeof wsPath !== "string" || wsPath.length === 0) {
    return { error: { code: "invalid_params", message: "atf.bind_workspace 需要非空 workspace_path" } };
  }
  boundWorkspace.path = wsPath;
  return { ok: true, workspace_path: wsPath };
};
const toolLabelQcInspect = (params) => {
  if (!isSafeComponent(params?.dataset_id)) {
    return { error: { code: "invalid_params", message: "atf_label_qc.inspect 需要合法 dataset_id" } };
  }
  const resolved = resolveRun(params ?? {});
  if (resolved.error !== undefined) return resolved;
  const pin = isSafeComponent(params?.pin) ? String(params.pin) : "pin000000001";
  const reportBody = JSON.stringify({ dataset_id: String(params.dataset_id), pin });
  const sha = sha256Hex(reportBody);
  return {
    ok: true,
    dataset_id: String(params.dataset_id),
    pin,
    report_ref: `datasets/${String(params.dataset_id)}@${pin}/label-qc-report.json`,
    report_file_sha256: sha,
    report_digest: `sha256:${sha}`,
    counts: { total_items: 0, pending: 0, resolved: 0, by_check_class: {} },
    human_summary: {},
  };
};
const toolLabelQcResolve = (params) => {
  if (!isSafeComponent(params?.dataset_id)) {
    return { error: { code: "invalid_params", message: "atf_label_qc.resolve 需要合法 dataset_id" } };
  }
  if (typeof params?.actor !== "string" || params.actor.length === 0) {
    return { error: { code: "invalid_params", message: "atf_label_qc.resolve 需要 actor" } };
  }
  if (typeof params?.report_digest !== "string" || params.report_digest.length === 0) {
    return { error: { code: "invalid_params", message: "atf_label_qc.resolve 需要 report_digest" } };
  }
  if (!Array.isArray(params?.decisions) || params.decisions.length === 0) {
    return { error: { code: "invalid_params", message: "atf_label_qc.resolve 需要非空 decisions 批次" } };
  }
  const resolved = resolveRun(params ?? {});
  if (resolved.error !== undefined) return resolved;
  // P-基21（任务书 20261205-label-qc-adjudication）：按参数触发的业务拒绝分支。
  // 线缆形态照内核真实的业务拒绝（MCP isError 结果，错误体 {code,message,detail?}）；
  // harness 的 runKernelViaMcp 把它折成 rejected:true、reason 取错误体的 code。
  // 触发面收窄在专用 dataset_id，不影响既有四个参数校验分支与其它用例的成功路径。
  if (params?.dataset_id === "ds-reject-trigger") {
    return {
      error: {
        code: "label_qc_decision_conflict",
        message: `裁决与已落账处置冲突（mock 注入的业务拒绝）: ${String(params.decisions?.[0]?.item_id ?? "")}`,
        detail: { item_id: String(params.decisions?.[0]?.item_id ?? "") },
      },
    };
  }
  const pin = isSafeComponent(params?.pin) ? String(params.pin) : "pin000000001";
  const sha = sha256Hex(JSON.stringify(params.decisions));
  return {
    ok: true,
    dataset_id: String(params.dataset_id),
    pin,
    resolved_count: params.decisions.length,
    pending_count: 0,
    decisions_ref: `datasets/${String(params.dataset_id)}@${pin}/label-qc-decisions.json`,
    decisions_sha256: sha,
    human_summary: {},
  };
};

const METHODS = {
  ledger_record: ledgerRecord,
  ledger_query: ledgerQuery,
  ledger_consume: ledgerConsume,
  "atf.bind_run": sessionBindRun,
  "atf.bind_workspace": sessionBindWorkspace,
  atf_admit_data: toolAdmitData,
  "atf_data_admission.request": toolDataAdmissionRequest,
  "atf_label_qc.inspect": toolLabelQcInspect,
  "atf_label_qc.resolve": toolLabelQcResolve,
  atf_gate: toolGate,
  atf_fact_scan: toolFactScan,
  atf_workspace_status: toolWorkspaceStatus,
  "atf_preparation.propose": toolPreparationPropose,
  "atf_style_cluster.execute": toolStyleClusterExecute,
  atf_flow_anchor: flowAnchor,
};

// 响应写出经串行链，保证分片模式下不同响应的字节不交错（对端自身的帧完整性义务）
let writeChain = Promise.resolve();
const writeRaw = (text) => {
  writeChain = writeChain.then(async () => {
    if (chunkBytes > 0) {
      for (let i = 0; i < text.length; i += chunkBytes) {
        await new Promise((resolve) => setTimeout(resolve, 1));
        process.stdout.write(text.slice(i, i + chunkBytes));
      }
    } else {
      if (flushDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, flushDelayMs));
      process.stdout.write(text);
    }
  });
  return writeChain;
};

const sendFrame = (frame) => writeRaw(`${JSON.stringify(frame)}\n`);

const respondTo = (req, servedCount) => {
  // atf.ready 语义 = 版本交换（第 1 个请求即握手）完成后对端就绪；此时 TS 侧监听器已可挂载
  if (emitReadyEvent && servedCount === 2) {
    sendFrame({ type: "event", name: "atf.ready", payload: { peer: "mock" } });
  }
  if (req.method === "atf.version") {
    sendFrame({
      type: "response",
      id: req.id,
      ok: true,
      result: { name: "atf", version: "v0.2.0b7-mock", contract_version: contractVersion },
    });
    return;
  }
  const handler = METHODS[req.method];
  if (rejectMethod !== "" && req.method === rejectMethod) {
    sendFrame({
      type: "response",
      id: req.id,
      ok: false,
      error: { code: "gate_rejected", message: `对端业务拒绝（注入反例）: ${req.method}` },
    });
    return;
  }
  if (handler === undefined) {
    sendFrame({
      type: "response",
      id: req.id,
      ok: false,
      error: { code: "method_not_found", message: `未知方法: ${req.method}` },
    });
    return;
  }
  const outcome = handler(req.params ?? {});
  if (outcome.error !== undefined) {
    sendFrame({ type: "response", id: req.id, ok: false, error: outcome.error });
    return;
  }
  sendFrame({ type: "response", id: req.id, ok: true, result: corrupt(req.method, outcome) });
};

let served = 0;

// ---------------- G5 MCP 双协议探测（2026-11-22）----------------
// 首帧判协议：JSON-RPC 形态（jsonrpc/method 在场）→ MCP；旧契约帧（type=request）→ 旧径。
// 两种形态共享同一 METHODS 方法面与行为注入旗标；MCP 形态是 G5 切换后的对端面。
const MCP_TOOL_NAMES = [
  "atf.bind_run",
  "atf.bind_workspace",
  "atf_workspace_status",
  "atf_fact_scan",
  "atf_gate",
  "atf_admit_data",
  "atf_data_admission.request",
  "atf_preparation.propose",
  "atf_style_cluster.execute",
  "atf_label_qc.inspect",
  "atf_label_qc.resolve",
  "ledger_query",
  "ledger_consume",
  "ledger_record",
  "atf_flow_anchor",
];
const MCP_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const mcpToolList = () => ({
  tools: MCP_TOOL_NAMES.map((name) => ({
    name,
    description: `mock 承载（${name}）——G5 契约仿真面`,
    inputSchema: { type: "object", properties: {}, additionalProperties: true },
    outputSchema: { type: "object", additionalProperties: true },
  })),
});
const mcpToolResult = (payload) => ({
  content: [{ type: "text", text: JSON.stringify(payload) }],
  structuredContent: payload,
});
const mcpToolError = (error) => ({
  content: [{ type: "text", text: JSON.stringify(error) }],
  structuredContent: error,
  isError: true,
});
const mcpSend = (frame) => sendFrame(frame);
const mcpErrorBody = (code, message, data) => {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return error;
};

const handleMcpMessage = (msg, servedCount) => {
  const method = msg.method;
  if (typeof method !== "string" || method === "") {
    mcpSend({ jsonrpc: "2.0", id: msg.id ?? null, error: mcpErrorBody(-32600, "缺 method 字段") });
    return;
  }
  if (method.startsWith("notifications/")) return; // 通知不回帧（含 notifications/initialized）
  const id = msg.id ?? null;
  if (method === "ping") {
    mcpSend({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "initialize") {
    const requested = msg.params?.protocolVersion;
    const version = MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : MCP_PROTOCOL_VERSIONS[0];
    mcpSend({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "atf-mock", version: `v0.2.0b7-mock+${String(contractVersion)}` },
        instructions: "mock 承载的 ATF 内核 MCP 面（G5 双协议探测）",
      },
    });
    return;
  }
  if (method === "tools/list") {
    mcpSend({ jsonrpc: "2.0", id, result: mcpToolList() });
    return;
  }
  if (method === "tools/call") {
    const name = msg.params?.name;
    if (typeof name !== "string" || name === "") {
      mcpSend({ jsonrpc: "2.0", id, error: mcpErrorBody(-32602, "params.name 必须是非空字符串", { available_tools: MCP_TOOL_NAMES }) });
      return;
    }
    if (rejectMethod !== "" && name === rejectMethod) {
      mcpSend({ jsonrpc: "2.0", id, result: mcpToolError({ code: "gate_rejected", message: `对端业务拒绝（注入反例）: ${name}` }) });
      return;
    }
    const handler = METHODS[name];
    if (handler === undefined) {
      mcpSend({ jsonrpc: "2.0", id, error: mcpErrorBody(-32602, `未注册的工具:${name}`, { available_tools: MCP_TOOL_NAMES }) });
      return;
    }
    const outcome = handler(msg.params?.arguments ?? {});
    if (outcome.error !== undefined) {
      mcpSend({ jsonrpc: "2.0", id, result: mcpToolError(outcome.error) });
      return;
    }
    mcpSend({ jsonrpc: "2.0", id, result: mcpToolResult(corrupt(name, outcome)) });
    return;
  }
  mcpSend({
    jsonrpc: "2.0",
    id,
    error: mcpErrorBody(-32601, `Method not found:${method}`, { supported_methods: ["initialize", "tools/list", "tools/call", "ping"] }),
  });
};

let protocolMode = null; // null=未定 | "legacy" | "mcp"
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    process.stderr.write(`mock: 非法请求行: ${line.slice(0, 80)}\n`);
    process.exit(2);
  }
  if (protocolMode === null) {
    protocolMode = request !== null && typeof request === "object" && typeof request.method === "string" ? "mcp" : "legacy";
  }
  // MCP 通知不计 served（crash 注入按请求数计——通知不是请求）
  const isNotification = protocolMode === "mcp" && typeof request?.method === "string" && request.method.startsWith("notifications/");
  if (!isNotification) served += 1;
  if (crashOnSecond && served >= 2 && !isNotification) {
    process.stderr.write("mock: crash-on-second-request 触发，进程退出(3)\n");
    process.exit(3);
  }
  if (protocolMode === "mcp") {
    if (delayResponseMs > 0 && !isNotification) setTimeout(() => handleMcpMessage(request, served), delayResponseMs);
    else handleMcpMessage(request, served);
    return;
  }
  if (request === null || typeof request !== "object" || request.type !== "request" || !Number.isInteger(request.id)) {
    process.stderr.write("mock: 请求帧不符合契约（缺 type=request 或 id）\n");
    process.exit(2);
  }
  const respond = () => {
    respondTo(request, served);
    if (badLineAfterHandshake && served === 1) writeRaw("这不是合法JSON帧\n");
  };
  if (delayResponseMs > 0) setTimeout(respond, delayResponseMs);
  else respond();
});
rl.on("close", () => {
  process.exit(0);
});

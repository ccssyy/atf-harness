/**
 * D170v2 §4.1 确认卡分派（ADR-0022 后语义）：readonly/chain_advance 直通（留痕义务
 * 在消费点），governance/user_decision 任何档位走业务确认卡（governance 类自 2026-11-29
 * 训练编排执行点退役后没有工具，判定分支保留、本文件不再单测）；未收编工具维持既有链
 * （谓词优先，退基准旗标）。原档位双轴（训练预设×完全权限档）随审批拦截退役。
 */
import { describe, expect, it } from "vitest";
import { requiresUserConfirmationOf, TOOL_DEFINITIONS } from "@atf/dsh-atf-core";

// 分类表按工具名判定;核心 TOOL_DEFINITIONS 之外的扩展面工具(pipeline_stage 等)用最小 stub——
// 分类表只消费 name,不依赖定义其余字段。
const defOf = (name: string): Parameters<typeof requiresUserConfirmationOf>[0] => {
  const def = TOOL_DEFINITIONS.find((entry) => entry.name === name);
  return def !== undefined ? def : ({ name } as never);
};

describe("D170v2 §4.1 确认卡语义分类表（ADR-0022 退役后）", () => {
  it("只读面直通", () => {
    for (const name of ["atf_workspace_status", "atf_label_qc_inspect"]) {
      expect(requiresUserConfirmationOf(defOf(name), {})).toBe(false);
    }
  });

  it("链内推进直通（原档位审批轴退役——直通留痕由 mcpToolFace 分支承载）", () => {
    expect(requiresUserConfirmationOf(defOf("atf_admit_data"), {})).toBe(false);
    expect(requiresUserConfirmationOf(defOf("atf_pipeline_stage"), { stage: "register" })).toBe(false);
    expect(requiresUserConfirmationOf(defOf("atf_create_experiment"), {})).toBe(false);
  });

  it("user_decision 任何档位走确认卡（D243 防回潮）", () => {
    expect(requiresUserConfirmationOf(defOf("atf_label_qc_resolve"), {})).toBe(true);
  });

  it("atf_gate 参数面分派：query/advance 均直通（ADR-0022）", () => {
    const def = defOf("atf_gate");
    expect(requiresUserConfirmationOf(def, { action: "query" })).toBe(false);
    expect(requiresUserConfirmationOf(def, { action: "advance" })).toBe(false);
    expect(requiresUserConfirmationOf(def, {})).toBe(false);
  });
});

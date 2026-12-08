/**
 * P-基23（任务书 20261205-label-qc-adjudication）：挂卡条目的构造抽成导出函数后直接测它。
 *
 * 实现前的现状红在导入上：labelQcCardEntryOf 缺席（当时条目构造内联在 mcpToolFace.ts
 * 的挂卡分支里，一律 action:"modify"、处置缺省 no_action、不带
 * judgements，「不处置」配「修改」与「没带判断依据」两类条目过不了内核校验）。单独成
 * 文件的原因：ESM 静态导入缺席导出会让整个文件的用例收集失败，若与 P-基21/22/24 同
 * 文件，会把那两条「现状应绿」的回归锚一并拖红。
 *
 * 断言面（产品语义，不 mock）：输入建议不带处置码的报告项 → 输出 action:"reject"、
 * judgements 一条且 basis 是 user；输入建议带处置码的项 → 输出带那个处置码（看图修正值
 * 一并带上）。函数名是本条款钦定的新接口面（P-修9 照此名抽函数）。
 */
import { describe, expect, it } from "vitest";
import { labelQcCardEntryOf } from "../../packages/extensions/atf-tools/src/mcpToolFace.js";

describe("P-基23 挂卡条目构造（抽出的导出函数）", () => {
  it("P-基23 建议不带处置码的报告项：action=reject、judgements 一条且 basis=user", () => {
    const entry = labelQcCardEntryOf({
      item_id: "qc-q2-000000000001",
      suggested_action: { review_hint: "归属字段乙更合理" },
    });
    expect(entry["action"], "无处置码建议的项是拒绝不是修改").toBe("reject");
    const judgements = entry["judgements"] as Array<Record<string, unknown>>;
    expect(Array.isArray(judgements), "带判断依据（judgements 一条）").toBe(true);
    expect(judgements).toHaveLength(1);
    expect(judgements[0]?.["basis"], "判断依据落在用户").toBe("user");
    expect(judgements[0]?.["item_id"]).toBe("qc-q2-000000000001");
  });

  it("P-基23 建议带处置码的项：输出带那个处置码（看图修正值一并带上）", () => {
    const entry = labelQcCardEntryOf({
      item_id: "qc-q3-000000000001",
      suggested_action: { disposition_hint: "set_value", review_hint: "值应为 42", visual_fix: { new_value: "42" } },
    });
    expect(entry["disposition"], "输出带建议的处置码").toBe("set_value");
    expect(entry["modified_value"], "看图修正建议的新值随条目带上").toBe("42");
  });
});

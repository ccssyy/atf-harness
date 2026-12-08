/**
 * P-基26（任务书 20261205-label-qc-adjudication）：三份预设与模板不再说过时口径——
 * 「read/edit/write 由守卫恒 deny 并改道」说的守卫已删；「bash 能力由 atf_bash 承接」
 * 说的工具在产品树里已无注册点。
 *
 * 文件内的实际措辞是「恒 deny 并改道」（判据词面「恒 deny 改道」在文件里的形态），
 * 断言用兼容两种连写形态的正则。tests/deploy/template.test.ts:133 的用例名同步（用例名
 * 里复述着「恒 deny 改道」）属实现条款 P-修12，本判据只立源文件断言、不动旧用例名。
 */
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FILES = [
  join(repo, "packages", "extensions", "atf-ui", "presets", "atf-training.patch.yml"),
  join(repo, "packages", "extensions", "atf-ui", "presets", "atf-unattended.patch.yml"),
  join(repo, "deploy", "profiles", "web", "cordis.patch.template.yml"),
];
const STALE_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "恒 deny 改道（守卫已删）", pattern: /恒\s*deny\s*(并)?\s*改道/ },
  { label: "atf_bash 承接（工具已无注册点）", pattern: /atf_bash\s*承接/ },
];

describe("P-基26 预设与模板的注释不再说旧口径", () => {
  for (const file of FILES) {
    it(`P-基26 ${basename(file)} 不再有「恒 deny 改道」「atf_bash 承接」`, () => {
      const text = readFileSync(file, "utf8");
      for (const { label, pattern } of STALE_PATTERNS) {
        const hit = pattern.exec(text);
        expect(hit, `${basename(file)} 仍有过时注释「${label}」（命中：${hit?.[0] ?? ""}）`).toBeNull();
      }
    });
  }
});

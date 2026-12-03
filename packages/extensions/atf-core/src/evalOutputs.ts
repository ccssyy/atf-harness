/**
 * 评估产物的位置单源。
 *
 * 内核编排脚本把推理输出与状态件（state／orch-block／ingest／attempts）都写在该轮目录的 outputs/ 下；
 * 逐类四件套在 <轮>/metrics/<类>-<模式>/。全仓读评估产物一律经这里取目录——不再手拼旧位置
 * （编排目录下那一层、eval 根、轮根；守卫见 tests/dshTools/evalSinglePath.test.ts 的 E-基11）。
 */
import { existsSync } from "node:fs";
import { join } from "node:path";

/** 评估轮目录 → 该轮的评估产物目录（outputs/）。 */
export const evalOutputsDirOf = (roundDir: string): string => join(roundDir, "outputs");

/** 评估四件套文件名（内核池化四件套的闭集；顺序即回执里的清单顺序）。 */
export const EVAL_FOUR_SET_FILES: readonly string[] = ["raw_predictions.jsonl", "metrics_summary.json", "badcases.jsonl", "indexes.csv"];

/** 该轮 outputs/ 下在场的四件套文件名（四件套顺序；轮目录不存在＝空数组）。 */
export const evalFourSetFilesIn = (roundDir: string): string[] =>
  EVAL_FOUR_SET_FILES.filter((name) => existsSync(join(evalOutputsDirOf(roundDir), name)));

/** 该轮 outputs/ 下四件套是否全部在场。 */
export const evalFourSetReadyIn = (roundDir: string): boolean => evalFourSetFilesIn(roundDir).length === EVAL_FOUR_SET_FILES.length;

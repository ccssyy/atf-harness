/**
 * 训练日志截取与切片纯函数——只做字面匹配与按字节/行号截取，不解读日志语义。
 */

export interface LogLine {
  line: number;
  text: string;
}

export interface LogSection {
  from_line: number;
  to_line: number;
  lines: LogLine[];
}

export interface ExcerptTrainingLogOptions {
  wholeLimitBytes?: number;
  errorBefore?: number;
  errorAfter?: number;
  errorMaxBytes?: number;
  tailBytes?: number;
  keywordMaxLines?: number;
}

export type LogExcerpt =
  | {
      mode: "whole";
      total_lines: number;
      total_bytes: number;
      whole: string;
    }
  | {
      mode: "excerpt";
      total_lines: number;
      total_bytes: number;
      error_section?: LogSection;
      tail: LogSection;
      keyword_lines: LogLine[];
      note?: string;
    };

export interface SliceTrainingLogRequest {
  range?: { from: number; to: number };
  grep?: string;
  tailBytes?: number;
}

export interface LogSlice {
  mode: "range" | "grep" | "tail";
  total_lines: number;
  total_bytes: number;
  lines: LogLine[];
  note?: string;
}

const DEFAULT_WHOLE_LIMIT_BYTES = 32_768;
const DEFAULT_ERROR_BEFORE = 15;
const DEFAULT_ERROR_AFTER = 5;
const DEFAULT_ERROR_MAX_BYTES = 16_384;
const DEFAULT_TAIL_BYTES = 8_192;
const MAX_TAIL_BYTES = 65_536;
const DEFAULT_KEYWORD_MAX_LINES = 60;

const ERROR_LINE_RE = /Traceback|Error\b|Exception|FATAL|Killed|Out of memory|Segmentation|Aborted|AssertionError/i;
const KEYWORD_LINE_RE = /world size|Quantizing|ZeRO|batch|memory|\bMA\b|CUDA|NCCL|version|loss|nproc|rank/i;

/** 仅按 \n 切行（进度条的 \r 不另算一行），末尾换行符不多算一个空行。 */
const splitLogLines = (text: string): string[] => {
  if (text === "") return [];
  const raw = text.split("\n");
  if (raw.length > 0 && raw[raw.length - 1] === "") raw.pop();
  return raw;
};

/** 收集文件末尾不超过 maxBytes 的完整行（行号升序；不截半行）。 */
const collectTailLines = (lines: readonly string[], maxBytes: number): LogSection => {
  if (lines.length === 0) return { from_line: 0, to_line: 0, lines: [] };
  const picked: LogLine[] = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const text = lines[i] as string;
    const cost = Buffer.byteLength(text, "utf8") + 1;
    if (picked.length > 0 && used + cost > maxBytes) break;
    if (picked.length === 0 && cost > maxBytes) {
      picked.push({ line: i + 1, text });
      break;
    }
    used += cost;
    picked.push({ line: i + 1, text });
  }
  picked.reverse();
  return {
    from_line: picked[0]!.line,
    to_line: picked[picked.length - 1]!.line,
    lines: picked,
  };
};

export const excerptTrainingLog = (text: string, opts?: ExcerptTrainingLogOptions): LogExcerpt => {
  const wholeLimitBytes = opts?.wholeLimitBytes ?? DEFAULT_WHOLE_LIMIT_BYTES;
  const errorBefore = opts?.errorBefore ?? DEFAULT_ERROR_BEFORE;
  const errorAfter = opts?.errorAfter ?? DEFAULT_ERROR_AFTER;
  const errorMaxBytes = opts?.errorMaxBytes ?? DEFAULT_ERROR_MAX_BYTES;
  const tailBytes = opts?.tailBytes ?? DEFAULT_TAIL_BYTES;
  const keywordMaxLines = opts?.keywordMaxLines ?? DEFAULT_KEYWORD_MAX_LINES;

  const totalBytes = Buffer.byteLength(text, "utf8");
  const lines = splitLogLines(text);
  const totalLines = lines.length;

  if (totalBytes <= wholeLimitBytes) {
    return { mode: "whole", total_lines: totalLines, total_bytes: totalBytes, whole: text };
  }

  const notes: string[] = [];
  const errorLineNumbers: number[] = [];
  for (let i = 0; i < totalLines; i += 1) {
    if (ERROR_LINE_RE.test(lines[i] as string)) errorLineNumbers.push(i + 1);
  }

  let errorSection: LogSection | undefined;
  const coveredLines = new Set<number>();

  if (errorLineNumbers.length === 0) {
    notes.push("日志里没有找到报错行");
  } else {
    const fromLine = Math.max(1, errorLineNumbers[0]! - errorBefore);
    const toLine = Math.min(totalLines, errorLineNumbers[errorLineNumbers.length - 1]! + errorAfter);
    const picked: LogLine[] = [];
    let used = 0;
    let truncated = false;
    // 报错段超封顶时保留头部：首错与它前面的上下文诊断价值最高，尾部由 tail 兜底。
    // 字节成本按带行号文本估算（与输出携带行号一致）。
    for (let lineNo = fromLine; lineNo <= toLine; lineNo += 1) {
      const lineText = lines[lineNo - 1] as string;
      const cost = Buffer.byteLength(`${String(lineNo)}: ${lineText}\n`, "utf8");
      if (picked.length > 0 && used + cost > errorMaxBytes) {
        truncated = true;
        break;
      }
      used += cost;
      picked.push({ line: lineNo, text: lineText });
      coveredLines.add(lineNo);
    }
    if (truncated) notes.push("报错段超过封顶，只留前段");
    if (picked.length > 0) {
      errorSection = {
        from_line: picked[0]!.line,
        to_line: picked[picked.length - 1]!.line,
        lines: picked,
      };
    }
  }

  const tail = collectTailLines(lines, tailBytes);
  for (const item of tail.lines) coveredLines.add(item.line);

  const dedupedKeywords: LogLine[] = [];
  for (let i = 0; i < totalLines; i += 1) {
    const lineNo = i + 1;
    if (coveredLines.has(lineNo)) continue;
    const lineText = lines[i] as string;
    if (KEYWORD_LINE_RE.test(lineText)) dedupedKeywords.push({ line: lineNo, text: lineText });
  }
  let keywordLines = dedupedKeywords;
  if (dedupedKeywords.length > keywordMaxLines) {
    notes.push(`关键词命中 ${String(dedupedKeywords.length)} 行，只列前 ${String(keywordMaxLines)} 行`);
    keywordLines = dedupedKeywords.slice(0, keywordMaxLines);
  }

  const note = notes.length > 0
    ? notes.join("；")
    : "日志超过 32 KB，已按报错段、尾部与关键词行截取；如需更多请用 log_range 或 log_grep";

  return {
    mode: "excerpt",
    total_lines: totalLines,
    total_bytes: totalBytes,
    ...(errorSection !== undefined ? { error_section: errorSection } : {}),
    tail,
    keyword_lines: keywordLines,
    note,
  };
};

export const sliceTrainingLog = (text: string, req: SliceTrainingLogRequest): LogSlice => {
  const totalBytes = Buffer.byteLength(text, "utf8");
  const lines = splitLogLines(text);
  const totalLines = lines.length;

  if (req.range !== undefined) {
    if (totalLines === 0) {
      return { mode: "range", total_lines: 0, total_bytes: totalBytes, lines: [], note: "日志为空，无可读行" };
    }
    const notes: string[] = [];
    let from = Math.trunc(req.range.from);
    let to = Math.trunc(req.range.to);
    if (from > to) {
      [from, to] = [to, from];
      notes.push(`起行大于止行，已交换为 ${String(from)}-${String(to)}`);
    }
    const clampedFrom = Math.max(1, Math.min(totalLines, from));
    const clampedTo = Math.max(1, Math.min(totalLines, to));
    if (clampedFrom !== from || clampedTo !== to) {
      notes.push(`区间越界，已夹到 1-${String(totalLines)} 之内（实际 ${String(clampedFrom)}-${String(clampedTo)}）`);
    }
    const picked: LogLine[] = [];
    for (let lineNo = clampedFrom; lineNo <= clampedTo; lineNo += 1) {
      picked.push({ line: lineNo, text: lines[lineNo - 1] as string });
    }
    return {
      mode: "range",
      total_lines: totalLines,
      total_bytes: totalBytes,
      lines: picked,
      ...(notes.length > 0 ? { note: notes.join("；") } : {}),
    };
  }

  if (req.grep !== undefined) {
    const matched: LogLine[] = [];
    for (let i = 0; i < totalLines; i += 1) {
      const lineText = lines[i] as string;
      if (lineText.includes(req.grep)) matched.push({ line: i + 1, text: lineText });
    }
    return {
      mode: "grep",
      total_lines: totalLines,
      total_bytes: totalBytes,
      lines: matched,
      ...(matched.length === 0 ? { note: `未命中关键词「${req.grep}」` } : {}),
    };
  }

  const rawTail = req.tailBytes ?? DEFAULT_TAIL_BYTES;
  const clampedTail = Math.max(1, Math.min(MAX_TAIL_BYTES, Math.trunc(rawTail)));
  const tail = collectTailLines(lines, clampedTail);
  return {
    mode: "tail",
    total_lines: totalLines,
    total_bytes: totalBytes,
    lines: tail.lines,
    ...(rawTail > MAX_TAIL_BYTES ? { note: `尾部字节数已按封顶 ${String(MAX_TAIL_BYTES)} 截取` } : {}),
  };
};

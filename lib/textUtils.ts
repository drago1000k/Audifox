// lib/textUtils.ts – Vietnamese text processing utilities

// Sanitize novel text: strip watermarks, URLs, dividers, and normalize Vietnamese NFC
export function sanitizeNovelText(text: string, blacklist: string[] = []): string {
  let t = text
    // Strip zero-width & directional control chars without inserting spaces
    .replace(/[\u200b-\u200f\u202a-\u202e\u00ad\ufeff]/g, '')
    .replace(/\u00a0/g, ' ')
    // Re-attach any combining diacritics separated by stray spaces
    .replace(/\s+([\u0300-\u036f])/g, '$1')
    .normalize('NFC');

  // Remove URLs
  t = t.replace(/https?:\/\/[^\s]+/gi, '');

  // Remove common Vietnamese novel site watermarks
  const defaultWatermarks = [
    /truyenfull\.vn/gi,
    /truyen\.tv/gi,
    /wattpad\.com/gi,
    /tangthuvien\.vn/gi,
    /metruyen\.com/gi,
    /novelfull\.(com|net)/gi,
    /metruyencv\.com/gi,
    /doctruyen\d*\.com/gi,
    /truyenchu\.(vn|com)/gi,
    /sangtacviet\.vn/gi,
    /truyensex\d*\.com/gi,
  ];
  for (const r of defaultWatermarks) {
    t = t.replace(r, '');
  }

  // Apply user blacklist (plain strings or regex patterns)
  for (const word of blacklist) {
    if (!word.trim()) continue;
    try {
      const r = new RegExp(word, 'gi');
      t = t.replace(r, '');
    } catch {
      // plain string fallback
      t = t.split(word).join('');
    }
  }

  // Remove dividers & trailing login/promo lines
  t = t.replace(/^[*=─—_~\-]{3,}$/gm, '');
  t = t.replace(/^.*(?:đăng nhập để đọc tiếp|đăng nhập để lưu trữ|đăng nhập để đồng bộ|vui lòng đăng nhập để đọc).*$/gim, '');

  // Clean up whitespace while preserving paragraph breaks (\n\n)
  t = t
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n')
    .normalize('NFC');

  return t.trim();
}

// Split cleaned novel text into distinct display paragraphs
export function splitIntoParagraphs(text: string): string[] {
  return text
    .normalize('NFC')
    .split(/\n{2,}|\r?\n/)
    .map((p) => p.replace(/[ \t]+/g, ' ').trim().normalize('NFC'))
    .filter(Boolean);
}

export interface ParagraphChunkMap {
  chunks: string[];
  paragraphToChunkStart: number[];
  chunkToParagraph: number[];
  chunkOffsetInParagraph: number[];
  hasTitleChunk: boolean;
}

// Build TTS chunks (<= maxLen) with exact bidirectional mapping to paragraphs
export function buildParagraphChunks(
  paragraphs: string[],
  maxLen = 450,
  chapterTitle = ''
): ParagraphChunkMap {
  const chunks: string[] = [];
  const paragraphToChunkStart: number[] = [];
  const chunkToParagraph: number[] = [];
  const chunkOffsetInParagraph: number[] = [];

  const cleanTitle = chapterTitle.trim();
  const hasTitleChunk = cleanTitle.length > 0 && cleanTitle.length <= 500;
  if (hasTitleChunk) {
    chunks.push(cleanTitle);
    chunkToParagraph.push(-1);
    chunkOffsetInParagraph.push(0);
  }

  paragraphs.forEach((para, pIdx) => {
    paragraphToChunkStart.push(chunks.length);
    const subChunks = splitIntoChunks(para, maxLen);
    if (subChunks.length === 0) {
      chunks.push(para);
      chunkToParagraph.push(pIdx);
      chunkOffsetInParagraph.push(0);
    } else {
      let searchFrom = 0;
      for (const sc of subChunks) {
        const foundIdx = para.indexOf(sc.slice(0, Math.min(20, sc.length)), searchFrom);
        const offset = foundIdx >= 0 ? foundIdx : searchFrom;
        searchFrom = Math.min(para.length, offset + sc.length);
        chunks.push(sc);
        chunkToParagraph.push(pIdx);
        chunkOffsetInParagraph.push(offset);
      }
    }
  });

  return { chunks, paragraphToChunkStart, chunkToParagraph, chunkOffsetInParagraph, hasTitleChunk };
}

export interface PronunciationRule {
  id: string;
  original: string;
  spoken: string;
}

export type NumberPronunciationMode = 'digits' | 'vi_scale' | 'cn_scale';

const VI_DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];

function readDigitsIndividually(rawDigits: string): string {
  return rawDigits
    .split('')
    .map((d) => VI_DIGITS[Number(d)] ?? d)
    .join(' ');
}

function readUnder1000(num: number, forceHundreds: boolean): string {
  const hundreds = Math.floor(num / 100);
  const tens = Math.floor((num % 100) / 10);
  const units = num % 10;
  const parts: string[] = [];

  if (hundreds > 0 || forceHundreds) {
    parts.push(`${VI_DIGITS[hundreds]} trăm`);
  }

  if (tens > 1) {
    parts.push(`${VI_DIGITS[tens]} mươi`);
    if (units === 1) parts.push('mốt');
    else if (units === 5) parts.push('lăm');
    else if (units > 0) parts.push(VI_DIGITS[units]);
  } else if (tens === 1) {
    parts.push('mười');
    if (units === 5) parts.push('lăm');
    else if (units > 0) parts.push(VI_DIGITS[units]);
  } else if (units > 0) {
    if (hundreds > 0 || forceHundreds) parts.push('linh');
    parts.push(VI_DIGITS[units]);
  }

  return parts.join(' ');
}

function readUnder10000(num: number, forceThousands: boolean): string {
  const thousands = Math.floor(num / 1000);
  const rem = num % 1000;
  const parts: string[] = [];
  if (thousands > 0) {
    parts.push(`${VI_DIGITS[thousands]} nghìn`);
  } else if (forceThousands && rem > 0) {
    parts.push('không nghìn');
  }
  if (rem > 0) {
    parts.push(readUnder1000(rem, thousands > 0 || forceThousands));
  }
  return parts.join(' ');
}

function bigIntToViScale(val: bigint, rawDigits: string): string {
  if (val === BigInt(0)) return 'không';
  const tiers = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ', 'tỷ tỷ'];
  // Fallback cleanly if number exceeds highest tier (10^21 - 1)
  if (rawDigits.length > tiers.length * 3) {
    return readDigitsIndividually(rawDigits);
  }

  const groups: number[] = [];
  let temp = val;
  while (temp > BigInt(0)) {
    groups.push(Number(temp % BigInt(1000)));
    temp = temp / BigInt(1000);
  }

  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    const hasHigher = i < groups.length - 1;
    const text = readUnder1000(g, hasHigher);
    parts.push(tiers[i] ? `${text} ${tiers[i]}` : text);
  }
  return parts.join(' ');
}

function bigIntToCnScale(val: bigint, rawDigits: string): string {
  if (val === BigInt(0)) return 'không';
  const tiers = ['', 'vạn', 'ức', 'vạn ức', 'ức ức'];
  // Fallback cleanly if number exceeds highest 4-digit tier (10^20 - 1)
  if (rawDigits.length > tiers.length * 4) {
    return readDigitsIndividually(rawDigits);
  }

  const groups: number[] = [];
  let temp = val;
  while (temp > BigInt(0)) {
    groups.push(Number(temp % BigInt(10000)));
    temp = temp / BigInt(10000);
  }

  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    const hasHigher = i < groups.length - 1;
    const text = readUnder10000(g, hasHigher);
    parts.push(tiers[i] ? `${text} ${tiers[i]}` : text);
  }
  return parts.join(' ');
}

function formatIntegerByMode(rawDigits: string, mode: NumberPronunciationMode): string {
  if (mode === 'digits') return rawDigits;
  try {
    const val = BigInt(rawDigits);
    return mode === 'vi_scale' ? bigIntToViScale(val, rawDigits) : bigIntToCnScale(val, rawDigits);
  } catch {
    return readDigitsIndividually(rawDigits);
  }
}

function formatNumericToken(numToken: string, mode: NumberPronunciationMode): string {
  const isThousandGrouped =
    /^\d{1,3}(?:\.\d{3})+$/.test(numToken) || /^\d{1,3}(?:,\d{3})+$/.test(numToken);

  if (isThousandGrouped) {
    const cleanInt = numToken.replace(/[.,]/g, '');
    return formatIntegerByMode(cleanInt, mode);
  }

  const sepMatch = /^(\d+)[.,](\d+)$/.exec(numToken);
  if (sepMatch) {
    const intPart = sepMatch[1];
    const fracPart = sepMatch[2];
    const spokenInt = formatIntegerByMode(intPart, mode);
    const spokenFrac =
      fracPart.length > 1 && fracPart.startsWith('0')
        ? readDigitsIndividually(fracPart)
        : formatIntegerByMode(fracPart, mode);
    return `${spokenInt} phẩy ${spokenFrac}`;
  }

  return formatIntegerByMode(numToken, mode);
}

// Convert temperatures/degrees, percentages, and standalone integers for TTS according to selected number mode
export function formatNumbersForTTS(text: string, mode: NumberPronunciationMode): string {
  if (!text) return text;

  // 1. Convert temperature and degree patterns (e.g., -15°C, 20 °C, 20ºC, 90°) before symbol stripping
  const withDegrees = text.replace(
    /(?<![\d.,])([-−]\s*)?(\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+|\d+(?:[.,]\d+)?)\s*[°º]\s*([cC])?(?![\p{L}\d])/gu,
    (_match, negSign: string | undefined, numToken: string, celsius: string | undefined) => {
      const spokenNum = formatNumericToken(numToken, mode);
      const prefix = negSign ? 'âm ' : '';
      const unit = celsius ? 'độ xê' : 'độ';
      return `${prefix}${spokenNum} ${unit}`;
    }
  );

  // 2. Always convert percentages (e.g., 50%, 12.5%, 12,5%, 100 %, 100.000%) before any symbol stripping
  const withPercentages = withDegrees.replace(
    /(?<!\d)(\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+|\d+(?:[.,]\d+)?)\s*%/g,
    (_match, numToken: string) => `${formatNumericToken(numToken, mode)} phần trăm`
  );

  if (mode === 'digits') return withPercentages;

  // 2. Convert remaining standalone plain or thousand-separated integers
  const chapterPrefixRe = /(?:chương|hồi|chapter|phần|tập|trang|mục|quyển)\s+$/i;
  return withPercentages.replace(
    /(?<!\d)(?:\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+|\d+)(?!\d)/g,
    (match, offset: number, full: string) => {
      const prevChar = offset > 0 ? full[offset - 1] : '';
      const nextChar = offset + match.length < full.length ? full[offset + match.length] : '';
      const rawDigits = match.replace(/[.,]/g, '');

      // Skip decimals, dates, times, hyphenated ranges, and leading-zero codes
      if (
        (prevChar && /[.,/:\-]/.test(prevChar) && offset > 1 && /\d/.test(full[offset - 2])) ||
        (nextChar && /[.,/:\-]/.test(nextChar) && offset + match.length + 1 < full.length && /\d/.test(full[offset + match.length + 1])) ||
        (rawDigits.length > 1 && rawDigits.startsWith('0'))
      ) {
        return match;
      }

      // Preserve chapter/section numbers like "Chương 1171"
      const before = full.slice(Math.max(0, offset - 20), offset);
      if (chapterPrefixRe.test(before)) {
        return match;
      }

      return formatIntegerByMode(rawDigits, mode);
    }
  );
}

// Apply user pronunciation replacements ONLY to TTS input (case-insensitive whole-word)
export function applyPronunciationRules(text: string, rules: PronunciationRule[]): string {
  if (!rules || rules.length === 0) return text;
  let result = text;
  for (const rule of rules) {
    const orig = rule.original.trim();
    const spoken = rule.spoken.trim();
    if (!orig || !spoken) continue;
    const escaped = orig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      const regex = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'giu');
      result = result.replace(regex, spoken);
    } catch {
      const regex = new RegExp(`\\b${escaped}\\b`, 'gi');
      result = result.replace(regex, spoken);
    }
  }
  return result;
}

export interface SubChapterMarker {
  label: string;
  paragraphIndex: number;
  chunkIndex: number;
}

// Detect bundled sub-chapter headings inside a chapter (e.g. Chương 1, Hồi 2, Chapter 3)
export function detectSubChapters(
  paragraphs: string[],
  paragraphToChunkStart: number[]
): SubChapterMarker[] {
  const markers: SubChapterMarker[] = [];
  const headingPattern = /^(?:chương|hồi|chapter|phần|tập)\s+\d+(?:[\s:.\-–—]+[^\n]{0,60})?$/i;

  paragraphs.forEach((para, pIdx) => {
    const trimmed = para.trim();
    if (trimmed.length <= 90 && headingPattern.test(trimmed)) {
      markers.push({
        label: trimmed,
        paragraphIndex: pIdx,
        chunkIndex: paragraphToChunkStart[pIdx] ?? 0,
      });
    }
  });

  return markers;
}

// Split text along sentence boundaries (standalone ., !, ?) without splitting on ellipses (... / …), numbers, or abbreviations
function splitSentencesSafe(text: string): string[] {
  const abbrevRe = /(?:^|[\s(])(?:vd|tp|mr|mrs|ms|dr|prof|st|no|tr|ch)\.$/i;
  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') {
      const seg = text.slice(start, i).trim();
      if (seg) sentences.push(seg);
      start = i + 1;
      continue;
    }

    // Ignore Unicode ellipsis '…' completely
    if (ch === '…') {
      continue;
    }

    if (ch === '.' || ch === '!' || ch === '?' || ch === '。' || ch === '！' || ch === '？') {
      // Do not split on ellipses (".." or "...")
      if (ch === '.') {
        const prevIsDot = i > 0 && text[i - 1] === '.';
        const nextIsDot = i + 1 < text.length && text[i + 1] === '.';
        if (prevIsDot || nextIsDot) {
          while (i + 1 < text.length && text[i + 1] === '.') {
            i++;
          }
          continue;
        }
      }

      // Do not split mid-number (e.g., 3.14 or 150.000)
      const prev = i > 0 ? text[i - 1] : '';
      const next = i + 1 < text.length ? text[i + 1] : '';
      if (ch === '.' && /\d/.test(prev) && /\d/.test(next)) continue;

      // Consume consecutive ! or ? (e.g., "?!") without consuming trailing dots
      let end = i;
      while (end + 1 < text.length && /[!?！？。]/.test(text[end + 1])) {
        end++;
      }

      // Only split at whitespace or end-of-string
      if (end + 1 < text.length && !/\s/.test(text[end + 1])) {
        i = end;
        continue;
      }

      const candidate = text.slice(start, end + 1).trim();
      if (ch === '.' && end === i && abbrevRe.test(candidate)) {
        continue;
      }

      if (candidate) sentences.push(candidate);
      start = end + 1;
      i = end;
    }
  }

  const tail = text.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

// Keep each .-terminated sentence as its own chunk; only split excessively long sentences (> maxLen) on ; : - or spaces (never commas)
export function splitIntoChunks(text: string, maxLen = 280): string[] {
  const chunks: string[] = [];
  const sentences = splitSentencesSafe(text);

  for (const s of sentences) {
    if (s.length <= maxLen) {
      chunks.push(s);
      continue;
    }

    // Excessively long single sentence: split on strong non-comma clause breaks (; : — –) first, then word boundaries
    const clauses = s.split(/(?<=[;:\-–—])\s+/);
    let clauseBuf = '';
    for (const c of clauses) {
      const ct = c.trim();
      if (!ct) continue;
      if (clauseBuf.length + ct.length + 1 <= maxLen) {
        clauseBuf += (clauseBuf ? ' ' : '') + ct;
      } else {
        if (clauseBuf) chunks.push(clauseBuf);
        if (ct.length > maxLen) {
          const words = ct.split(/\s+/);
          let part = '';
          for (const w of words) {
            if (part.length + w.length + 1 <= maxLen) {
              part += (part ? ' ' : '') + w;
            } else {
              if (part) chunks.push(part);
              part = w;
            }
          }
          clauseBuf = part;
        } else {
          clauseBuf = ct;
        }
      }
    }
    if (clauseBuf) chunks.push(clauseBuf);
  }

  return chunks.filter((c) => /[\p{L}\p{N}]/u.test(c));
}

// Split into display sentences (for karaoke highlighting)
export function splitIntoSentences(text: string): string[] {
  const raw = text.split(/(?<=[.!?。！？\n])\s+|\n/);
  return raw.map((s) => s.trim()).filter(Boolean);
}

// Speed value to TTS rate string (+0%, +25%, -25%, etc.)
export function speedToRate(speed: number): string {
  const pct = Math.round((speed - 1) * 100);
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

// Pitch slider (-5 to +5) to TTS pitch string
export function pitchToHz(pitch: number): string {
  const hz = Math.round(pitch * 10);
  return hz >= 0 ? `+${hz}Hz` : `${hz}Hz`;
}

// Format seconds as mm:ss
export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// Estimate reading time (calibrated ~650 chars/min for Vietnamese msedge-tts at 1x, or dynamic observed rate)
export const DEFAULT_TTS_CHARS_PER_MIN = 650;

export function estimateMinutes(
  charCount: number,
  speed = 1,
  charsPerMin = DEFAULT_TTS_CHARS_PER_MIN
): number {
  if (charCount <= 0) return 0;
  const safeRate = Math.max(200, charsPerMin) * Math.max(0.25, speed);
  return Math.max(1, Math.ceil(charCount / safeRate));
}

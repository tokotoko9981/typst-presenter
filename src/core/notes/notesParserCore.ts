import { sanitizeQrUrl } from '../qr/qrUrl.ts';
import { parseValidHHMM } from '../timer/TimerEngine.ts';

export const MIN_NOTE_FONT_SIZE_PX = 12;
export const MAX_NOTE_FONT_SIZE_PX = 40;

export function clampParsedNoteFontSize(value: number): number {
  if (!Number.isFinite(value)) return 16;
  return Math.max(MIN_NOTE_FONT_SIZE_PX, Math.min(MAX_NOTE_FONT_SIZE_PX, Math.round(value)));
}

export function isValidPageNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

export function parsePositivePageNumber(raw: string): number | null {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

export interface MarkdownSegment {
  fenced: boolean;
  content: string;
}

export function splitByCodeFences(text: string): MarkdownSegment[] {
  if (text.length === 0) {
    return [];
  }
  const lines = text.split('\n');
  const segments: MarkdownSegment[] = [];
  let buffer: string[] = [];
  let activeFence: { char: '`' | '~'; length: number } | null = null;

  const flush = (fenced: boolean) => {
    if (buffer.length > 0) {
      segments.push({ fenced, content: buffer.join('\n') });
      buffer = [];
    }
  };

  for (const line of lines) {
    if (activeFence === null) {
      const fenceOpen = line.match(/^[ \t]*(`{3,}|~{3,})(.*)$/);
      if (fenceOpen) {
        const marker = fenceOpen[1]!;
        const fenceChar = marker[0] as '`' | '~';
        const rest = fenceOpen[2] ?? '';
        if (fenceChar === '~' || !rest.includes('`')) {
          flush(false);
          activeFence = { char: fenceChar, length: marker.length };
          buffer.push(line);
          continue;
        }
      }
      buffer.push(line);
    } else {
      buffer.push(line);
      const fenceClose = line.match(/^[ \t]*(`{3,}|~{3,})[ \t]*$/);
      if (fenceClose) {
        const marker = fenceClose[1]!;
        if (marker[0] === activeFence.char && marker.length >= activeFence.length) {
          flush(true);
          activeFence = null;
        }
      }
    }
  }

  flush(activeFence !== null);
  return segments;
}

export function getOutsideCodeFences(text: string): string {
  return splitByCodeFences(text)
    .filter((seg) => !seg.fenced)
    .map((seg) => seg.content)
    .join('\n');
}

export interface SlideMarkerBlock {
  pageNum: number;
  rawBlock: string;
}

/**
 * Splits a Markdown body by `<!-- slide: N -->` markers that appear strictly OUTSIDE
 * fenced code blocks (``` or ~~~). Returns null if no valid slide marker exists outside fences.
 */
export function splitMarkdownBySlideMarkersOutsideCodeFences(
  body: string,
): SlideMarkerBlock[] | null {
  const lines = body.split('\n');
  let activeFence: { char: '`' | '~'; length: number } | null = null;
  const markers: Array<{ lineIdx: number; pageNum: number | null }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (activeFence === null) {
      const fenceOpen = line.match(/^[ \t]*(`{3,}|~{3,})(.*)$/);
      if (fenceOpen) {
        const marker = fenceOpen[1]!;
        const fenceChar = marker[0] as '`' | '~';
        const rest = fenceOpen[2] ?? '';
        if (fenceChar === '~' || !rest.includes('`')) {
          activeFence = { char: fenceChar, length: marker.length };
          continue;
        }
      }
      const slideMatch = line.match(/^[ \t]*<!--\s*slide:\s*(\d+)\s*-->[ \t]*$/i);
      if (slideMatch) {
        markers.push({ lineIdx: i, pageNum: parsePositivePageNumber(slideMatch[1]!) });
      }
    } else {
      const fenceClose = line.match(/^[ \t]*(`{3,}|~{3,})[ \t]*$/);
      if (fenceClose) {
        const marker = fenceClose[1]!;
        if (marker[0] === activeFence.char && marker.length >= activeFence.length) {
          activeFence = null;
        }
      }
    }
  }

  if (markers.length === 0) {
    return null;
  }

  const blocks: SlideMarkerBlock[] = [];
  for (let i = 0; i < markers.length; i += 1) {
    const current = markers[i]!;
    if (current.pageNum === null) {
      continue;
    }
    const nextLineIdx = i + 1 < markers.length ? markers[i + 1]!.lineIdx : lines.length;
    let rawBlock = lines.slice(current.lineIdx + 1, nextLineIdx).join('\n').trim();
    rawBlock = rawBlock.replace(/(?:^|\n)[ \t]*---[ \t]*$/, '').trim();
    blocks.push({ pageNum: current.pageNum, rawBlock });
  }
  return blocks;
}

/**
 * Extracts `<!-- target: N -->` directives outside fenced code blocks.
 * When `stripDirectives` is true, returns the text with only outside-fence target comments removed.
 */
export function extractTargetDirectiveOutsideCodeFences(
  rawBlock: string,
  stripDirectives = true,
): { cleaned: string; targetSeconds?: number } {
  let targetSeconds: number | undefined;
  const segments = splitByCodeFences(rawBlock);
  const outSegments: string[] = [];

  for (const seg of segments) {
    if (seg.fenced) {
      outSegments.push(seg.content);
      continue;
    }
    const processed = seg.content.replace(
      /^[ \t]*<!--\s*target:\s*(\d+)\s*-->[ \t]*(?:\n|$)/gim,
      (fullMatch, secStr: string) => {
        const parsed = Number.parseInt(secStr, 10);
        if (Number.isSafeInteger(parsed) && parsed > 0) {
          targetSeconds = parsed;
        }
        return stripDirectives ? '' : fullMatch;
      },
    );
    outSegments.push(processed);
  }

  return {
    cleaned: outSegments.join('\n'),
    ...(targetSeconds !== undefined ? { targetSeconds } : {}),
  };
}

export interface NormalizedNotesConfig {
  durationMinutes?: number;
  lastMinutesWarning?: number;
  noteFontSizePx?: number;
  /** @deprecated Kept for backward-compatible .pdfpc / frontmatter round-trips; not applied to timer calculations. */
  endTimeHHMM?: string;
  qrUrl?: string;
  qrLabel?: string;
}

export function escapeFrontmatterString(value: string): string {
  // JSON.stringify safely escapes \, ", \n, \r, \t, and control chars into a single-line quoted scalar
  return JSON.stringify(value);
}

function unquoteFrontmatterScalar(rawVal: string): string {
  const trimmed = rawVal.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string') {
        return parsed.trim();
      }
    } catch {
      // Fallback to stripping surrounding quotes if legacy unescaped double-quoted scalar
    }
    return trimmed.slice(1, -1).trim();
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'").trim();
  }
  return trimmed;
}

function isLikelyYamlFrontmatterBlock(rawYaml: string): boolean {
  let sawKey = false;
  for (const line of rawYaml.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }
    if (/^[ \t]+\S/.test(line) || /^[ \t]*-\s+/.test(line)) {
      if (!sawKey) return false;
      continue;
    }
    if (/^[A-Za-z0-9_-]+[ \t]*:/.test(trimmed)) {
      sawKey = true;
      continue;
    }
    return false;
  }
  return sawKey;
}

export function parseFrontmatterConfig(text: string): {
  rawFrontmatter: string | null;
  body: string;
  config: NormalizedNotesConfig;
} {
  const m = text.match(/^---[ \t]*\n([\s\S]*?\n)?---[ \t]*(?:\n|$)/);
  if (!m) {
    return { rawFrontmatter: null, body: text, config: {} };
  }
  const rawYaml = m[1] ?? '';
  if (!isLikelyYamlFrontmatterBlock(rawYaml)) {
    return { rawFrontmatter: null, body: text, config: {} };
  }
  const body = text.slice(m[0].length);
  const config: NormalizedNotesConfig = {};

  for (const line of rawYaml.split('\n')) {
    const kv = line.match(/^[ \t]*([A-Za-z0-9_-]+)[ \t]*:[ \t]*(.+?)[ \t]*$/);
    if (!kv) continue;
    const key = kv[1]!.toLowerCase();
    const val = unquoteFrontmatterScalar(kv[2]!);
    if (key === 'duration' || key === 'durationminutes') {
      const num = Number.parseFloat(val);
      if (Number.isFinite(num) && num > 0) config.durationMinutes = num;
    } else if (key === 'lastminutes' || key === 'lastminuteswarning') {
      const num = Number.parseFloat(val);
      if (Number.isFinite(num) && num >= 0) config.lastMinutesWarning = num;
    } else if (key === 'notefontsize' || key === 'notefontsizepx') {
      const num = Number.parseFloat(val);
      if (Number.isFinite(num) && num > 0) {
        config.noteFontSizePx = clampParsedNoteFontSize(num);
      }
    } else if ((key === 'endtime' || key === 'endtimehhmm') && parseValidHHMM(val) !== null) {
      config.endTimeHHMM = val;
    } else if (key === 'qrurl' || key === 'qr_url' || key === 'qr') {
      const validQrUrl = sanitizeQrUrl(val);
      if (validQrUrl !== null) config.qrUrl = validQrUrl;
    } else if ((key === 'qrlabel' || key === 'qr_label') && val.length > 0) {
      config.qrLabel = val;
    }
  }

  return { rawFrontmatter: rawYaml, body, config };
}

export function extractNoteTextFromUnknown(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => extractNoteTextFromUnknown(item))
      .filter((part) => part.length > 0)
      .join('\n\n');
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const candidate = obj.markdown ?? obj.note ?? obj.notes ?? obj.text ?? obj.content;
    if (candidate !== undefined) {
      return extractNoteTextFromUnknown(candidate);
    }
  }
  return '';
}

export function extractTargetFromUnknown(value: unknown): number | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const obj = value as Record<string, unknown>;
  const candidate = obj.targetSeconds ?? obj.target;
  if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
    return Math.max(1, Math.round(candidate));
  }
  return undefined;
}

export interface ParsedJsonSlideEntry {
  markdown: string;
  targetSeconds?: number;
  updatedAt?: number;
}

export interface ParsedJsonOrPdfpcCoreResult {
  slides: Record<number, ParsedJsonSlideEntry>;
  config: NormalizedNotesConfig;
}

function extractConfigFromJsonObject(obj: Record<string, unknown>): NormalizedNotesConfig {
  const cfg: NormalizedNotesConfig = {};

  if (
    typeof obj.globalTargetSeconds === 'number' &&
    Number.isFinite(obj.globalTargetSeconds) &&
    obj.globalTargetSeconds > 0
  ) {
    cfg.durationMinutes = Math.max(1, Math.round(obj.globalTargetSeconds / 60));
  } else if (
    typeof obj.duration === 'number' &&
    Number.isFinite(obj.duration) &&
    obj.duration > 0
  ) {
    cfg.durationMinutes = obj.duration;
  }

  if (
    typeof obj.lastMinutesWarning === 'number' &&
    Number.isFinite(obj.lastMinutesWarning) &&
    obj.lastMinutesWarning >= 0
  ) {
    cfg.lastMinutesWarning = obj.lastMinutesWarning;
  } else if (
    typeof obj.lastMinutes === 'number' &&
    Number.isFinite(obj.lastMinutes) &&
    obj.lastMinutes >= 0
  ) {
    cfg.lastMinutesWarning = obj.lastMinutes;
  }

  if (
    typeof obj.noteFontSizePx === 'number' &&
    Number.isFinite(obj.noteFontSizePx) &&
    obj.noteFontSizePx > 0
  ) {
    cfg.noteFontSizePx = clampParsedNoteFontSize(obj.noteFontSizePx);
  } else if (
    typeof obj.noteFontSize === 'number' &&
    Number.isFinite(obj.noteFontSize) &&
    obj.noteFontSize > 0
  ) {
    cfg.noteFontSizePx = clampParsedNoteFontSize(obj.noteFontSize);
  }

  const rawEndTime =
    typeof obj.endTimeHHMM === 'string'
      ? obj.endTimeHHMM
      : typeof obj.endTime === 'string'
        ? obj.endTime
        : undefined;
  if (rawEndTime && parseValidHHMM(rawEndTime) !== null) {
    cfg.endTimeHHMM = rawEndTime.trim();
  }

  const validQrUrl = sanitizeQrUrl(obj.qrUrl);
  if (validQrUrl !== null) {
    cfg.qrUrl = validQrUrl;
  }

  if (typeof obj.qrLabel === 'string' && obj.qrLabel.trim().length > 0) {
    cfg.qrLabel = obj.qrLabel.trim();
  }

  return cfg;
}

/**
 * Shared JSON / `.pdfpc` parser core used by both sidecar imports (`strict`) and
 * embedded PDF attachment extraction (`lenient`).
 */
export function parseJsonOrPdfpcCore(
  text: string,
  fileName: string,
  mode: 'strict' | 'lenient',
): ParsedJsonOrPdfpcCoreResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err) {
    if (mode === 'strict') {
      throw new Error(
        `Invalid JSON in "${fileName}": ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return null;
  }

  const lowerName = fileName.toLowerCase();
  const presioMatch = lowerName.match(/notes-slide-(\d+)\.json$/i);

  if (!parsed || typeof parsed !== 'object') {
    if (mode === 'lenient' && presioMatch) {
      const pageNum = parsePositivePageNumber(presioMatch[1]!);
      const md = extractNoteTextFromUnknown(parsed);
      const slides: Record<number, ParsedJsonSlideEntry> = {};
      if (pageNum !== null && md.length > 0) {
        slides[pageNum] = { markdown: md };
      }
      return { slides, config: {} };
    }
    if (mode === 'strict') {
      throw new Error(`Invalid notes file structure in "${fileName}": expected JSON object.`);
    }
    return null;
  }

  if (Array.isArray(parsed)) {
    if (mode === 'lenient' && presioMatch) {
      const pageNum = parsePositivePageNumber(presioMatch[1]!);
      const md = extractNoteTextFromUnknown(parsed);
      const slides: Record<number, ParsedJsonSlideEntry> = {};
      if (pageNum !== null && md.length > 0) {
        slides[pageNum] = { markdown: md };
      }
      return { slides, config: {} };
    }
    if (mode === 'strict') {
      throw new Error(`Invalid notes file structure in "${fileName}": expected JSON object.`);
    }
    return { slides: {}, config: {} };
  }

  const obj = parsed as Record<string, unknown>;
  const slides: Record<number, ParsedJsonSlideEntry> = {};

  // 1. .pdfpc v2 JSON format (pages[] with 0-based idx)
  if ('pdfpcFormat' in obj || Array.isArray(obj.pages)) {
    const config = extractConfigFromJsonObject(obj);
    if (Array.isArray(obj.pages)) {
      for (const pageEntry of obj.pages) {
        if (!pageEntry || typeof pageEntry !== 'object') continue;
        const entry = pageEntry as Record<string, unknown>;
        if (
          typeof entry.idx === 'number' &&
          Number.isSafeInteger(entry.idx) &&
          entry.idx >= 0
        ) {
          const pageNum = entry.idx + 1;
          if (!isValidPageNumber(pageNum)) continue;
          const noteStr = extractNoteTextFromUnknown(entry.note ?? entry.notes ?? '');
          const targetSeconds = extractTargetFromUnknown(entry);
          if (noteStr.length > 0 || targetSeconds !== undefined) {
            slides[pageNum] = {
              markdown: noteStr,
              ...(targetSeconds !== undefined ? { targetSeconds } : {}),
            };
          }
        }
      }
    }
    return { slides, config };
  }

  // 2. Presio per-slide attachment: notes-slide-<N>.json (supported in lenient & strict modes)
  if (presioMatch && !('slides' in obj) && !('version' in obj)) {
    const pageNum = parsePositivePageNumber(presioMatch[1]!);
    if (pageNum !== null) {
      const md = extractNoteTextFromUnknown(parsed);
      const targetSeconds = extractTargetFromUnknown(parsed);
      if (md.length > 0 || targetSeconds !== undefined) {
        slides[pageNum] = {
          markdown: md,
          ...(targetSeconds !== undefined ? { targetSeconds } : {}),
        };
      }
      return { slides, config: extractConfigFromJsonObject(obj) };
    }
  }

  const config = extractConfigFromJsonObject(obj);

  // 3. Array-shaped slides: { slides: [...] } (strings or { page/slide/idx, markdown/note })
  if (Array.isArray(obj.slides)) {
    for (let idx = 0; idx < obj.slides.length; idx += 1) {
      const item = obj.slides[idx];
      let pageNum = idx + 1;
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const rec = item as Record<string, unknown>;
        if ('page' in rec && rec.page !== undefined) {
          if (isValidPageNumber(rec.page)) {
            pageNum = rec.page;
          } else {
            continue;
          }
        } else if ('slide' in rec && rec.slide !== undefined) {
          if (isValidPageNumber(rec.slide)) {
            pageNum = rec.slide;
          } else {
            continue;
          }
        } else if ('idx' in rec && rec.idx !== undefined) {
          if (
            typeof rec.idx === 'number' &&
            Number.isSafeInteger(rec.idx) &&
            rec.idx >= 0 &&
            isValidPageNumber(rec.idx + 1)
          ) {
            pageNum = rec.idx + 1;
          } else {
            continue;
          }
        }
      }
      if (!isValidPageNumber(pageNum)) continue;
      const md = extractNoteTextFromUnknown(item);
      const targetSeconds = extractTargetFromUnknown(item);
      const updatedAt =
        item && typeof item === 'object' && !Array.isArray(item)
          ? typeof (item as Record<string, unknown>).updatedAt === 'number'
            ? ((item as Record<string, unknown>).updatedAt as number)
            : undefined
          : undefined;
      if (md.length > 0 || targetSeconds !== undefined) {
        slides[pageNum] = {
          markdown: md,
          ...(targetSeconds !== undefined ? { targetSeconds } : {}),
          ...(updatedAt !== undefined ? { updatedAt } : {}),
        };
      }
    }
    return { slides, config };
  }

  // 4. DeckNotesBundle v1 or generic JSON: { slides: { "1": ... } } or { "1": ... }
  if ('slides' in obj && (obj.slides === null || typeof obj.slides !== 'object')) {
    if (mode === 'strict') {
      throw new Error(
        `Invalid notes JSON format in "${fileName}": "slides" must be an object or array.`,
      );
    }
    return { slides, config };
  }

  const rawSlides =
    obj.slides && typeof obj.slides === 'object' && !Array.isArray(obj.slides)
      ? (obj.slides as Record<string, unknown>)
      : obj;

  let foundAnySlideKey = 'slides' in obj || 'version' in obj;

  for (const [key, val] of Object.entries(rawSlides)) {
    const pageNum = parsePositivePageNumber(key);
    if (pageNum === null) continue;
    foundAnySlideKey = true;

    if (typeof val === 'string') {
      slides[pageNum] = { markdown: val.trim() };
    } else if (val && typeof val === 'object') {
      const rec = val as Record<string, unknown>;
      const md = extractNoteTextFromUnknown(rec);
      const targetSeconds = extractTargetFromUnknown(rec);
      const updatedAt = typeof rec.updatedAt === 'number' ? rec.updatedAt : undefined;
      slides[pageNum] = {
        markdown: md,
        ...(targetSeconds !== undefined ? { targetSeconds } : {}),
        ...(updatedAt !== undefined ? { updatedAt } : {}),
      };
    }
  }

  if (mode === 'strict' && !foundAnySlideKey) {
    throw new Error(`Invalid notes JSON format in "${fileName}".`);
  }

  return { slides, config };
}

import { sanitizeQrUrl } from '../qr/qrUrl.ts';
import { clampNoteFontSize, DEFAULT_PREFS } from '../storage/StorageService.ts';
import { parseValidHHMM } from '../timer/TimerEngine.ts';
import {
  escapeFrontmatterString,
  extractTargetDirectiveOutsideCodeFences,
  getOutsideCodeFences,
  parseFrontmatterConfig,
  parseJsonOrPdfpcCore,
  parsePositivePageNumber,
  splitByCodeFences,
  splitMarkdownBySlideMarkersOutsideCodeFences,
} from './notesParserCore.ts';
import type { DeckNotesBundle, SlideNoteEntry } from './types.ts';

export interface ParsedSidecarResult {
  slides: Record<number, SlideNoteEntry>;
  durationMinutes?: number;
  lastMinutesWarning?: number;
  noteFontSizePx?: number;
  /** @deprecated Kept for backward-compatible round-trips; not applied to timer calculations. */
  endTimeHHMM?: string;
  qrUrl?: string;
  qrLabel?: string;
  isMarpOrSlidev?: boolean;
}

export interface ParseMarkdownSidecarOptions {
  mode?: 'auto' | 'marp-slidev';
}

const MARP_SLIDEV_DIRECTIVE_KEY_RE =
  /^_?(?:paginate|theme|class|header|footer|backgroundColor|backgroundImage|backgroundPosition|backgroundRepeat|backgroundSize|color|marp|style|size|headingDivider|math|layout|transition|clicks|hide|disabled|level|zoom|preload|dragPos|routeAlias)\b/i;

const MARP_SLIDEV_FRONTMATTER_KEY_RE =
  /^[ \t]*(?:theme|paginate|headingDivider|layout|transition|highlighter|backgroundColor|backgroundImage|size|header|footer|clicks|mdc|colorSchema|canvasWidth|aspectRatio|lineNumbers)[ \t]*:[ \t]*\S/im;

const SLIDEV_PER_SLIDE_FRONTMATTER_KEY_RE =
  /^(?:layout|transition|clicks|hide|disabled|level|zoom|preload|dragPos|routeAlias|class|src|background|image)$/i;

function dedentCommentText(raw: string): string {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const startsOnNewLine = lines.length > 1 && lines[0]!.trim().length === 0;

  while (lines.length > 0 && lines[0]!.trim().length === 0) {
    lines.shift();
  }
  while (lines.length > 0 && lines[lines.length - 1]!.trim().length === 0) {
    lines.pop();
  }
  if (lines.length === 0) {
    return '';
  }

  if (!startsOnNewLine) {
    return lines.join('\n').trim();
  }

  let minIndent = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const match = line.match(/^[ \t]*/);
    const indentLen = match ? match[0].length : 0;
    if (indentLen < minIndent) {
      minIndent = indentLen;
    }
  }

  if (Number.isFinite(minIndent) && minIndent > 0) {
    return lines
      .map((line) => (line.trim().length === 0 ? '' : line.slice(minIndent)))
      .join('\n')
      .trim();
  }

  return lines.join('\n').trim();
}

function unwrapNoteComments(text: string): string {
  const segments = splitByCodeFences(text);
  return segments
    .map((seg) => {
      if (seg.fenced) {
        return seg.content;
      }
      return seg.content.replace(
        /<!--\s*note:[ \t]*([\s\S]*?)\s*-->/gi,
        (_m, inner: string) => dedentCommentText(inner),
      );
    })
    .join('\n');
}

function isMarpOrSlidevDirectiveComment(rawComment: string): boolean {
  const trimmed = dedentCommentText(rawComment);
  if (trimmed.length === 0) {
    return false;
  }
  if (/^note\s*:/i.test(trimmed)) {
    return false;
  }
  if (trimmed.toLowerCase() === 'fit') {
    return true;
  }

  const lines = trimmed.split('\n');
  const firstNonEmpty = lines.find((line) => line.trim().length > 0)?.trim() ?? '';
  if (/^_?style\s*:/i.test(firstNonEmpty)) {
    return true;
  }

  if (lines.length === 1) {
    const kv = firstNonEmpty.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:/);
    return kv !== null && MARP_SLIDEV_DIRECTIVE_KEY_RE.test(kv[1]!);
  }

  let sawDirectiveKey = false;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    // Allow indented continuation lines (YAML block scalars / arrays / nested maps)
    if (/^[ \t]+\S/.test(line)) {
      if (!sawDirectiveKey) return false;
      continue;
    }
    const trimmedLine = line.trim();
    if (trimmedLine.startsWith('#') || trimmedLine === '---' || trimmedLine === '...') {
      continue;
    }
    const kv = trimmedLine.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:/);
    if (!kv || !MARP_SLIDEV_DIRECTIVE_KEY_RE.test(kv[1]!)) {
      return false;
    }
    sawDirectiveKey = true;
  }

  return sawDirectiveKey;
}

function extractTargetDirective(rawBlock: string): {
  markdown: string;
  targetSeconds?: number;
} {
  const { cleaned, targetSeconds } = extractTargetDirectiveOutsideCodeFences(rawBlock, true);
  return {
    markdown: unwrapNoteComments(cleaned).trim(),
    ...(targetSeconds !== undefined ? { targetSeconds } : {}),
  };
}

function splitBodyByHr(body: string): string[] {
  if (body.length === 0) {
    return [];
  }

  const parts: string[] = [];
  let currentLines: string[] = [];

  for (const seg of splitByCodeFences(body)) {
    if (seg.fenced) {
      currentLines.push(seg.content);
      continue;
    }
    for (const line of seg.content.split('\n')) {
      if (/^[ \t]*---[ \t]*$/.test(line)) {
        parts.push(currentLines.join('\n'));
        currentLines = [];
      } else {
        currentLines.push(line);
      }
    }
  }

  parts.push(currentLines.join('\n'));
  return parts;
}

function isSlidevPerSlideFrontmatterBlock(part: string): boolean {
  if (part.includes('<!--') || /^#{1,6}[ \t]+/m.test(part)) {
    return false;
  }
  const lines = part.split('\n');
  let sawSlidevKey = false;
  let sawAnyKey = false;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    if (/^[ \t]+\S/.test(line) || /^[ \t]*-\s+/.test(line)) {
      if (!sawAnyKey) return false;
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) continue;
    const kv = trimmed.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:/);
    if (!kv) {
      return false;
    }
    sawAnyKey = true;
    if (SLIDEV_PER_SLIDE_FRONTMATTER_KEY_RE.test(kv[1]!)) {
      sawSlidevKey = true;
    }
  }
  return sawSlidevKey;
}

function collapseSlidevPerSlideFrontmatter(parts: string[]): string[] {
  const collapsed: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!;
    if (i >= 1 && i + 1 < parts.length && isSlidevPerSlideFrontmatterBlock(part)) {
      continue;
    }
    collapsed.push(part);
  }
  return collapsed;
}

export function extractMarpOrSlidevNotesFromSlides(
  parts: string[],
): Record<number, SlideNoteEntry> {
  const slides: Record<number, SlideNoteEntry> = {};
  const now = Date.now();

  parts.forEach((part, idx) => {
    const outsideFences = getOutsideCodeFences(part);

    const noteChunks: string[] = [];
    let targetSeconds: number | undefined;

    for (const match of outsideFences.matchAll(/<!--([\s\S]*?)-->/g)) {
      const rawInner = match[1] ?? '';
      const trimmed = rawInner.trim();
      if (trimmed.length === 0) {
        continue;
      }

      const targetMatch = trimmed.match(/^target:\s*(\d+)$/i);
      if (targetMatch) {
        const parsed = Number.parseInt(targetMatch[1]!, 10);
        if (Number.isFinite(parsed) && parsed > 0) {
          targetSeconds = parsed;
        }
        continue;
      }

      if (/^slide:\s*\d+$/i.test(trimmed)) {
        continue;
      }

      if (isMarpOrSlidevDirectiveComment(rawInner)) {
        continue;
      }

      const isExplicitNote = /^note:[ \t]*/i.test(trimmed);
      const cleaned = isExplicitNote
        ? dedentCommentText(rawInner.replace(/^\s*note:[ \t]*/i, ''))
        : dedentCommentText(rawInner);
      if (cleaned.length > 0) {
        noteChunks.push(cleaned);
      }
    }

    if (noteChunks.length > 0 || targetSeconds !== undefined) {
      slides[idx + 1] = {
        markdown: noteChunks.join('\n\n'),
        ...(targetSeconds !== undefined ? { targetSeconds } : {}),
        updatedAt: now,
        source: 'sidecar',
      };
    }
  });

  return slides;
}

function isLikelyMarpOrSlidevDocument(
  rawFrontmatter: string | null,
  parts: string[],
): boolean {
  if (rawFrontmatter !== null) {
    if (/^[ \t]*marp[ \t]*:[ \t]*true[ \t]*(?:#.*)?$/im.test(rawFrontmatter)) {
      return true;
    }
    if (MARP_SLIDEV_FRONTMATTER_KEY_RE.test(rawFrontmatter)) {
      return true;
    }
  }

  let hasDirectiveComment = false;
  let hasSlideWithContentAndComment = false;

  for (const part of parts) {
    const outsideFences = getOutsideCodeFences(part);

    let partHasNonTargetComment = false;
    for (const match of outsideFences.matchAll(/<!--([\s\S]*?)-->/g)) {
      const rawInner = match[1] ?? '';
      const trimmed = rawInner.trim();
      if (trimmed.length === 0) continue;
      if (/^target:\s*\d+$/i.test(trimmed) || /^slide:\s*\d+$/i.test(trimmed)) {
        continue;
      }
      if (isMarpOrSlidevDirectiveComment(rawInner)) {
        hasDirectiveComment = true;
      } else {
        partHasNonTargetComment = true;
      }
    }

    if (partHasNonTargetComment) {
      const visibleContent = outsideFences.replace(/<!--[\s\S]*?-->/g, '').trim();
      if (visibleContent.length > 0) {
        hasSlideWithContentAndComment = true;
      }
    }
  }

  if (hasDirectiveComment) {
    return true;
  }

  return parts.length >= 2 && hasSlideWithContentAndComment;
}

function parseLeadingFrontmatter(text: string): {
  rawFrontmatter: string | null;
  body: string;
  durationMinutes?: number;
  lastMinutesWarning?: number;
  noteFontSizePx?: number;
  endTimeHHMM?: string;
  qrUrl?: string;
  qrLabel?: string;
} {
  const { rawFrontmatter, body, config } = parseFrontmatterConfig(text);
  return {
    rawFrontmatter,
    body,
    ...config,
  };
}

export function parseMarkdownSidecar(
  text: string,
  options?: ParseMarkdownSidecarOptions,
): ParsedSidecarResult {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const { rawFrontmatter, body, ...frontmatterMeta } = parseLeadingFrontmatter(normalized);
  const slides: Record<number, SlideNoteEntry> = {};
  const now = Date.now();

  const markerBlocks = splitMarkdownBySlideMarkersOutsideCodeFences(body);

  if (markerBlocks !== null) {
    for (const { pageNum, rawBlock } of markerBlocks) {
      const extracted = extractTargetDirective(rawBlock);
      slides[pageNum] = {
        markdown: extracted.markdown,
        ...(extracted.targetSeconds !== undefined
          ? { targetSeconds: extracted.targetSeconds }
          : {}),
        updatedAt: now,
        source: 'sidecar',
      };
    }
    return { slides, ...frontmatterMeta, isMarpOrSlidev: false };
  }

  const rawParts = splitBodyByHr(body);
  const mode = options?.mode ?? 'auto';
  const useMarpSlidev =
    mode === 'marp-slidev' ||
    (mode === 'auto' && isLikelyMarpOrSlidevDocument(rawFrontmatter, rawParts));

  if (useMarpSlidev) {
    const normalizedParts = collapseSlidevPerSlideFrontmatter(rawParts);
    return {
      slides: extractMarpOrSlidevNotesFromSlides(normalizedParts),
      ...frontmatterMeta,
      isMarpOrSlidev: true,
    };
  }

  rawParts.forEach((part, idx) => {
    const extracted = extractTargetDirective(part);
    if (extracted.markdown.length > 0 || extracted.targetSeconds !== undefined) {
      slides[idx + 1] = {
        markdown: extracted.markdown,
        ...(extracted.targetSeconds !== undefined
          ? { targetSeconds: extracted.targetSeconds }
          : {}),
        updatedAt: now,
        source: 'sidecar',
      };
    }
  });

  return { slides, ...frontmatterMeta, isMarpOrSlidev: false };
}

export function parseJsonOrPdfpcSidecar(text: string, fileName: string): ParsedSidecarResult {
  const core = parseJsonOrPdfpcCore(text, fileName, 'strict')!;
  const now = Date.now();
  const slides: Record<number, SlideNoteEntry> = {};

  for (const [pageStr, entry] of Object.entries(core.slides)) {
    const pageNum = parsePositivePageNumber(pageStr);
    if (pageNum === null) continue;
    slides[pageNum] = {
      markdown: entry.markdown,
      ...(entry.targetSeconds !== undefined ? { targetSeconds: entry.targetSeconds } : {}),
      updatedAt: entry.updatedAt ?? now,
      source: 'sidecar',
    };
  }

  return {
    slides,
    ...core.config,
  };
}

export function parseSidecarFileContent(
  text: string,
  fileName: string,
  options?: ParseMarkdownSidecarOptions,
): ParsedSidecarResult {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.json') || lower.endsWith('.pdfpc')) {
    return parseJsonOrPdfpcSidecar(text, fileName);
  }
  return parseMarkdownSidecar(text, options);
}

function buildEmbeddedSlideEntries(
  extractedNotes?: Record<number, string>,
  extractedTargets?: Record<number, number>,
  now: number = Date.now(),
): Record<number, SlideNoteEntry> {
  const slides: Record<number, SlideNoteEntry> = {};
  const pageSet = new Set<number>();

  if (extractedNotes) {
    for (const pageStr of Object.keys(extractedNotes)) {
      const p = parsePositivePageNumber(pageStr);
      if (p !== null) pageSet.add(p);
    }
  }
  if (extractedTargets) {
    for (const pageStr of Object.keys(extractedTargets)) {
      const p = parsePositivePageNumber(pageStr);
      if (p !== null) pageSet.add(p);
    }
  }

  for (const pageNum of pageSet) {
    const rawNote = extractedNotes?.[pageNum] ?? '';
    const extracted = extractTargetDirective(rawNote);
    const explicitTarget = extractedTargets?.[pageNum];
    const targetSeconds =
      typeof explicitTarget === 'number' && Number.isFinite(explicitTarget) && explicitTarget > 0
        ? Math.round(explicitTarget)
        : extracted.targetSeconds;

    if (extracted.markdown.trim().length > 0 || targetSeconds !== undefined) {
      slides[pageNum] = {
        markdown: extracted.markdown,
        ...(targetSeconds !== undefined ? { targetSeconds } : {}),
        updatedAt: now,
        source: 'embedded',
      };
    }
  }

  return slides;
}

export function createEmptyNotesBundle(
  deckId: string,
  fileName: string,
  extractedNotes?: Record<number, string>,
  pdfpcConfig?: {
    durationMinutes?: number;
    lastMinutes?: number;
    noteFontSize?: number;
    endTimeHHMM?: string;
    qrUrl?: string;
    qrLabel?: string;
  },
  extractedTargets?: Record<number, number>,
): DeckNotesBundle {
  const slides = buildEmbeddedSlideEntries(extractedNotes, extractedTargets, Date.now());

  return {
    version: 1,
    deckId,
    fileName,
    globalTargetSeconds: (pdfpcConfig?.durationMinutes ?? DEFAULT_PREFS.countdownMinutes) * 60,
    lastMinutesWarning: pdfpcConfig?.lastMinutes ?? DEFAULT_PREFS.lastMinutesWarning,
    ...(pdfpcConfig?.endTimeHHMM ? { endTimeHHMM: pdfpcConfig.endTimeHHMM } : {}),
    ...(sanitizeQrUrl(pdfpcConfig?.qrUrl) ? { qrUrl: sanitizeQrUrl(pdfpcConfig?.qrUrl)! } : {}),
    ...(pdfpcConfig?.qrLabel ? { qrLabel: pdfpcConfig.qrLabel } : {}),
    noteFontSizePx: clampNoteFontSize(
      pdfpcConfig?.noteFontSize ?? DEFAULT_PREFS.noteFontSizePx,
    ),
    slides,
  };
}

export interface MergeHotReloadNotesOptions {
  deckId: string;
  fileName: string;
  numPages: number;
  extractedNotes?: Record<number, string>;
  extractedTargets?: Record<number, number>;
  extractedPdfpcConfig?: {
    durationMinutes?: number;
    lastMinutes?: number;
    noteFontSize?: number;
    endTimeHHMM?: string;
    qrUrl?: string;
    qrLabel?: string;
  };
}

export function mergeHotReloadNotesBundle(
  prevBundle: DeckNotesBundle | null,
  options: MergeHotReloadNotesOptions,
): DeckNotesBundle {
  const now = Date.now();
  const nextEmbeddedSlides = buildEmbeddedSlideEntries(
    options.extractedNotes,
    options.extractedTargets,
    now,
  );

  if (!prevBundle) {
    return createEmptyNotesBundle(
      options.deckId,
      options.fileName,
      options.extractedNotes,
      options.extractedPdfpcConfig,
      options.extractedTargets,
    );
  }

  const mergedSlides: Record<number, SlideNoteEntry> = {};

  for (const [pageStr, entry] of Object.entries(prevBundle.slides)) {
    const pageNum = parsePositivePageNumber(pageStr);
    if (pageNum === null) continue;
    const isProtected = entry.source === 'manual' || entry.source === 'sidecar';
    if (isProtected) {
      mergedSlides[pageNum] = entry;
    }
  }

  for (const [pageStr, embeddedEntry] of Object.entries(nextEmbeddedSlides)) {
    const pageNum = parsePositivePageNumber(pageStr);
    if (pageNum === null) continue;
    if (!mergedSlides[pageNum]) {
      mergedSlides[pageNum] = embeddedEntry;
    }
  }

  const hasSidecarSlides = Object.values(prevBundle.slides).some(
    (entry) => entry.source === 'sidecar',
  );
  const cfg = options.extractedPdfpcConfig;

  const globalTargetSeconds =
    !hasSidecarSlides && cfg?.durationMinutes !== undefined
      ? cfg.durationMinutes * 60
      : prevBundle.globalTargetSeconds;
  const lastMinutesWarning =
    !hasSidecarSlides && cfg?.lastMinutes !== undefined
      ? cfg.lastMinutes
      : prevBundle.lastMinutesWarning;
  const noteFontSizePx =
    !hasSidecarSlides && cfg?.noteFontSize !== undefined
      ? clampNoteFontSize(cfg.noteFontSize)
      : prevBundle.noteFontSizePx;
  const endTimeHHMM =
    !hasSidecarSlides && cfg?.endTimeHHMM !== undefined
      ? cfg.endTimeHHMM
      : prevBundle.endTimeHHMM;
  const rawQrUrl =
    !hasSidecarSlides && cfg?.qrUrl !== undefined ? cfg.qrUrl : prevBundle.qrUrl;
  const qrUrl = sanitizeQrUrl(rawQrUrl) ?? undefined;
  const qrLabel =
    !hasSidecarSlides && cfg?.qrLabel !== undefined ? cfg.qrLabel : prevBundle.qrLabel;

  const { qrUrl: _ignoredPrevQrUrl, ...restPrevBundle } = prevBundle;
  return {
    ...restPrevBundle,
    deckId: options.deckId,
    fileName: options.fileName,
    globalTargetSeconds,
    lastMinutesWarning,
    noteFontSizePx,
    ...(endTimeHHMM !== undefined ? { endTimeHHMM } : {}),
    ...(qrUrl !== undefined ? { qrUrl } : {}),
    ...(qrLabel !== undefined ? { qrLabel } : {}),
    slides: mergedSlides,
  };
}

export const MAX_EXPORT_SLIDE_PAGES = 10_000;

function collectExportPages(bundle: DeckNotesBundle, numPages: number): number[] {
  const safeNumPages = Math.min(
    MAX_EXPORT_SLIDE_PAGES,
    Math.max(0, Math.floor(Number.isFinite(numPages) ? numPages : 0)),
  );
  const pages: number[] = [];
  for (let p = 1; p <= safeNumPages; p += 1) {
    pages.push(p);
  }

  const extraPageSet = new Set<number>();
  for (const key of Object.keys(bundle.slides)) {
    const p = parsePositivePageNumber(key);
    if (p !== null && p > safeNumPages && p <= MAX_EXPORT_SLIDE_PAGES) {
      extraPageSet.add(p);
    }
  }
  const extraPages = Array.from(extraPageSet).sort((a, b) => a - b);

  for (const p of extraPages) {
    pages.push(p);
  }
  return pages;
}

export function exportNotesToMarkdown(bundle: DeckNotesBundle, numPages: number): string {
  const exportPages = collectExportPages(bundle, numPages);
  const blocks: string[] = [];
  for (const p of exportPages) {
    const entry = bundle.slides[p];
    const lines: string[] = [`<!-- slide: ${p} -->`];
    if (
      typeof entry?.targetSeconds === 'number' &&
      Number.isFinite(entry.targetSeconds) &&
      entry.targetSeconds > 0
    ) {
      lines.push(`<!-- target: ${Math.max(1, Math.round(entry.targetSeconds))} -->`);
    }
    if (entry?.markdown) {
      lines.push(entry.markdown.trim());
    }
    blocks.push(lines.join('\n'));
  }

  const trimmedEndTime =
    typeof bundle.endTimeHHMM === 'string' && parseValidHHMM(bundle.endTimeHHMM) !== null
      ? bundle.endTimeHHMM.trim()
      : undefined;
  const trimmedQrUrl = sanitizeQrUrl(bundle.qrUrl) ?? undefined;
  const trimmedQrLabel =
    typeof bundle.qrLabel === 'string' && bundle.qrLabel.trim().length > 0
      ? bundle.qrLabel.trim()
      : undefined;
  const hasCustomDuration =
    Number.isFinite(bundle.globalTargetSeconds) &&
    bundle.globalTargetSeconds > 0 &&
    bundle.globalTargetSeconds !== 900;
  const hasCustomLastMinutes =
    Number.isFinite(bundle.lastMinutesWarning) &&
    bundle.lastMinutesWarning >= 0 &&
    bundle.lastMinutesWarning !== 3;
  const hasCustomFontSize =
    Number.isFinite(bundle.noteFontSizePx) &&
    bundle.noteFontSizePx > 0 &&
    bundle.noteFontSizePx !== 16;

  const shouldEmitFrontmatter =
    hasCustomDuration ||
    hasCustomLastMinutes ||
    hasCustomFontSize ||
    trimmedEndTime !== undefined ||
    trimmedQrUrl !== undefined ||
    trimmedQrLabel !== undefined;

  const body = blocks.join('\n\n---\n\n');

  if (!shouldEmitFrontmatter) {
    return body + '\n';
  }

  const durationMinutes =
    Number.isFinite(bundle.globalTargetSeconds) && bundle.globalTargetSeconds > 0
      ? Number((bundle.globalTargetSeconds / 60).toFixed(4))
      : 15;
  const lastMinutes =
    Number.isFinite(bundle.lastMinutesWarning) && bundle.lastMinutesWarning >= 0
      ? bundle.lastMinutesWarning
      : DEFAULT_PREFS.lastMinutesWarning;
  const noteFontSize = clampNoteFontSize(bundle.noteFontSizePx);

  const frontmatterLines = [
    '---',
    `duration: ${durationMinutes}`,
    `lastMinutes: ${lastMinutes}`,
    `noteFontSize: ${noteFontSize}`,
  ];
  if (trimmedEndTime !== undefined) {
    frontmatterLines.push(`endTime: "${trimmedEndTime}"`);
  }
  if (trimmedQrUrl !== undefined) {
    frontmatterLines.push(`qrUrl: "${trimmedQrUrl}"`);
  }
  if (trimmedQrLabel !== undefined) {
    frontmatterLines.push(`qrLabel: ${escapeFrontmatterString(trimmedQrLabel)}`);
  }
  frontmatterLines.push('---');

  const frontmatter = frontmatterLines.join('\n');
  return body.length > 0 ? `${frontmatter}\n\n${body}\n` : `${frontmatter}\n`;
}

export function exportNotesToJson(bundle: DeckNotesBundle): string {
  return JSON.stringify(bundle, null, 2);
}

export function exportNotesToPdfpc(
  bundle: DeckNotesBundle,
  numPages: number,
  pageLabels?: string[] | null,
): string {
  const exportPages = collectExportPages(bundle, numPages);
  const pages: Array<{
    idx: number;
    label: string;
    overlay: number;
    forcedOverlay: boolean;
    hidden: boolean;
    note: string;
  }> = [];

  for (const p of exportPages) {
    const entry = bundle.slides[p];
    pages.push({
      idx: p - 1,
      label: pageLabels?.[p - 1] ?? String(p),
      overlay: 0,
      forcedOverlay: false,
      hidden: false,
      note: entry?.markdown ?? '',
    });
  }

  const safeDurationMinutes =
    Number.isFinite(bundle.globalTargetSeconds) && bundle.globalTargetSeconds > 0
      ? Math.max(1, Math.round(bundle.globalTargetSeconds / 60))
      : DEFAULT_PREFS.countdownMinutes;
  const safeLastMinutes =
    Number.isFinite(bundle.lastMinutesWarning) && bundle.lastMinutesWarning >= 0
      ? bundle.lastMinutesWarning
      : DEFAULT_PREFS.lastMinutesWarning;
  const safeNoteFontSize = clampNoteFontSize(bundle.noteFontSizePx);

  const payload = {
    pdfpcFormat: 2,
    disableMarkdown: false,
    duration: safeDurationMinutes,
    lastMinutes: safeLastMinutes,
    noteFontSize: safeNoteFontSize,
    pages,
  };

  return JSON.stringify(payload, null, 2);
}

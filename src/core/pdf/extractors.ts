import {
  extractTargetDirectiveOutsideCodeFences,
  isValidPageNumber,
  parseFrontmatterConfig,
  parseJsonOrPdfpcCore,
  parsePositivePageNumber,
  splitByCodeFences,
  splitMarkdownBySlideMarkersOutsideCodeFences,
  type NormalizedNotesConfig,
} from '../notes/notesParserCore.ts';
import type { LoadedDeckMeta, OutlineNode } from './types.ts';

export interface PdfOutlineItemLike {
  title?: unknown;
  dest?: unknown;
  items?: PdfOutlineItemLike[] | null;
}

export interface PdfAttachmentLike {
  filename?: unknown;
  rawFilename?: unknown;
  description?: unknown;
  content?: ArrayBufferView | ArrayBuffer | null;
}

export interface PdfAnnotationLike {
  subtype?: unknown;
  annotationType?: unknown;
  contentsObj?: { str?: unknown } | null;
  contents?: unknown;
  richText?: { str?: unknown; html?: unknown } | string | null;
  url?: unknown;
  dest?: unknown;
  rect?: unknown;
}

export interface PdfDocumentExtractLike {
  numPages: number;
  getPageLabels(): Promise<string[] | null>;
  getOutline(): Promise<PdfOutlineItemLike[] | null>;
  getDestination(id: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
  getAttachments?(): Promise<Map<string, PdfAttachmentLike> | Record<string, PdfAttachmentLike> | null>;
  getAttachmentContent?(id: string): Promise<Uint8Array | null>;
}

export interface PdfPageExtractLike {
  getAnnotations(params?: unknown): Promise<PdfAnnotationLike[]>;
}

const PDF_TEXT_ANNOTATION_TYPE = 1;
const PDF_LINK_ANNOTATION_TYPE = 2;
const PDF_FREETEXT_ANNOTATION_TYPE = 3;
const PDF_POPUP_ANNOTATION_TYPE = 16;
const PDF_WIDGET_ANNOTATION_TYPE = 20;

const IGNORED_NOTE_SUBTYPES = new Set(['Link', 'Widget', 'Popup']);
const IGNORED_NOTE_ANNOTATION_TYPES = new Set([
  PDF_LINK_ANNOTATION_TYPE,
  PDF_POPUP_ANNOTATION_TYPE,
  PDF_WIDGET_ANNOTATION_TYPE,
]);

export function normalizePageLabels(rawLabels: unknown): string[] | null {
  if (!Array.isArray(rawLabels) || rawLabels.length === 0) {
    return null;
  }
  return rawLabels.map((label, idx) =>
    typeof label === 'string' && label.length > 0 ? label : String(idx + 1),
  );
}

export async function resolveDestToPageNumber(
  doc: Pick<PdfDocumentExtractLike, 'numPages' | 'getDestination' | 'getPageIndex'>,
  dest: unknown,
): Promise<number | null> {
  if (!dest) {
    return null;
  }

  let resolvedDest: unknown = dest;
  if (typeof resolvedDest === 'string') {
    try {
      resolvedDest = await doc.getDestination(resolvedDest);
    } catch {
      return null;
    }
  }

  if (!Array.isArray(resolvedDest) || resolvedDest.length === 0) {
    return null;
  }

  const target = resolvedDest[0];
  if (typeof target === 'number' && Number.isInteger(target)) {
    return target >= 0 && target < doc.numPages ? target + 1 : null;
  }

  if (target && typeof target === 'object' && 'num' in target && 'gen' in target) {
    try {
      const idx = await doc.getPageIndex(target);
      return Number.isInteger(idx) && idx >= 0 && idx < doc.numPages ? idx + 1 : null;
    } catch {
      return null;
    }
  }

  return null;
}

export async function resolveOutlineTree(
  doc: Pick<PdfDocumentExtractLike, 'numPages' | 'getDestination' | 'getPageIndex'>,
  rawOutline: PdfOutlineItemLike[] | null | undefined,
  ancestors: Set<object> = new Set<object>(),
): Promise<OutlineNode[]> {
  if (!Array.isArray(rawOutline) || rawOutline.length === 0) {
    return [];
  }

  const result: OutlineNode[] = [];
  for (const item of rawOutline) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    if (ancestors.has(item)) {
      continue;
    }
    ancestors.add(item);

    try {
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      const pageNumber = await resolveDestToPageNumber(doc, item.dest);
      const items = await resolveOutlineTree(doc, item.items, ancestors);
      if (title.length === 0 && items.length === 0) {
        continue;
      }
      result.push({ title, pageNumber, items });
    } finally {
      ancestors.delete(item);
    }
  }
  return result;
}

export function mergePageNote(
  target: Record<number, string>,
  pageNumber: number,
  incoming: string,
): void {
  const trimmed = incoming.trim();
  if (!isValidPageNumber(pageNumber) || trimmed.length === 0) {
    return;
  }
  const existing = target[pageNumber];
  if (!existing) {
    target[pageNumber] = trimmed;
    return;
  }
  if (
    existing === trimmed ||
    existing.split(/\n{2,}/).some((block) => block.trim() === trimmed)
  ) {
    return;
  }
  target[pageNumber] = `${existing}\n\n${trimmed}`;
}

function toExtractedPdfpcConfig(
  cfg: NormalizedNotesConfig,
): LoadedDeckMeta['extractedPdfpcConfig'] | undefined {
  const out: NonNullable<LoadedDeckMeta['extractedPdfpcConfig']> = {};
  if (cfg.durationMinutes !== undefined) out.durationMinutes = cfg.durationMinutes;
  if (cfg.lastMinutesWarning !== undefined) out.lastMinutes = cfg.lastMinutesWarning;
  if (cfg.noteFontSizePx !== undefined) out.noteFontSize = cfg.noteFontSizePx;
  if (cfg.endTimeHHMM !== undefined) out.endTimeHHMM = cfg.endTimeHHMM;
  if (cfg.qrUrl !== undefined) out.qrUrl = cfg.qrUrl;
  if (cfg.qrLabel !== undefined) out.qrLabel = cfg.qrLabel;
  return Object.keys(out).length > 0 ? out : undefined;
}

function splitMarkdownByHr(body: string): string[] {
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

function extractTargetDirectiveFromText(
  rawText: string,
  pageNum: number,
  targets: Record<number, number>,
): void {
  if (!isValidPageNumber(pageNum)) return;
  const { targetSeconds } = extractTargetDirectiveOutsideCodeFences(rawText, false);
  if (targetSeconds !== undefined) {
    targets[pageNum] = targetSeconds;
  }
}

function parseMarkdownNotes(
  text: string,
  fileName: string,
  notes: Record<number, string>,
  targets: Record<number, number>,
): LoadedDeckMeta['extractedPdfpcConfig'] | undefined {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  const slideMatch = fileName.match(/notes-slide-(\d+)\.(?:md|markdown|txt)$/i);
  if (slideMatch) {
    const pageNum = parsePositivePageNumber(slideMatch[1]!);
    if (pageNum !== null) {
      extractTargetDirectiveFromText(normalized, pageNum, targets);
      mergePageNote(notes, pageNum, normalized);
    }
    return undefined;
  }

  const { body, config: rawConfig } = parseFrontmatterConfig(normalized);
  const config = toExtractedPdfpcConfig(rawConfig);

  const markerBlocks = splitMarkdownBySlideMarkersOutsideCodeFences(body);
  if (markerBlocks !== null) {
    for (const { pageNum, rawBlock } of markerBlocks) {
      extractTargetDirectiveFromText(rawBlock, pageNum, targets);
      mergePageNote(notes, pageNum, rawBlock);
    }
    return config;
  }

  const parts = splitMarkdownByHr(body);
  parts.forEach((part, idx) => {
    const pageNum = idx + 1;
    extractTargetDirectiveFromText(part, pageNum, targets);
    mergePageNote(notes, pageNum, part);
  });
  return config;
}

function toUint8Array(value: unknown): Uint8Array | null {
  if (!value) {
    return null;
  }
  if (value instanceof Uint8Array) {
    return value;
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (
    value instanceof ArrayBuffer ||
    (typeof value === 'object' &&
      Object.prototype.toString.call(value) === '[object ArrayBuffer]' &&
      'byteLength' in value &&
      typeof (value as ArrayBuffer).byteLength === 'number')
  ) {
    return new Uint8Array(value as ArrayBuffer);
  }
  return null;
}

export async function parseNotesAttachments(
  doc: Pick<PdfDocumentExtractLike, 'getAttachments' | 'getAttachmentContent'>,
): Promise<{
  notes: Record<number, string>;
  targets?: Record<number, number>;
  pdfpcConfig?: LoadedDeckMeta['extractedPdfpcConfig'];
}> {
  const notes: Record<number, string> = {};
  const targets: Record<number, number> = {};
  let pdfpcConfig: LoadedDeckMeta['extractedPdfpcConfig'] | undefined;

  const mergePdfpcConfig = (incoming?: LoadedDeckMeta['extractedPdfpcConfig']) => {
    if (!incoming || Object.keys(incoming).length === 0) return;
    pdfpcConfig = { ...pdfpcConfig, ...incoming };
  };

  if (typeof doc.getAttachments !== 'function') {
    return { notes };
  }

  const rawAttachments = await doc.getAttachments().catch(() => null);
  if (!rawAttachments) {
    return { notes };
  }

  const isMap =
    rawAttachments instanceof Map ||
    (Object.prototype.toString.call(rawAttachments) === '[object Map]' &&
      typeof (rawAttachments as unknown as { entries?: unknown }).entries === 'function');

  const entries: Array<[string, PdfAttachmentLike]> = isMap
    ? Array.from((rawAttachments as unknown as Map<string, PdfAttachmentLike>).entries())
    : Object.entries(rawAttachments);

  const decoder = new TextDecoder('utf-8', { fatal: false });

  for (const [id, attachment] of entries) {
    if (!attachment || typeof attachment !== 'object') {
      continue;
    }

    const fileName =
      (typeof attachment.filename === 'string' && attachment.filename) ||
      (typeof attachment.rawFilename === 'string' && attachment.rawFilename) ||
      id;
    const lowerName = fileName.toLowerCase();

    const isLikelyNoteFile =
      lowerName.endsWith('.pdfpc') ||
      lowerName.endsWith('.json') ||
      lowerName.endsWith('.md') ||
      lowerName.endsWith('.markdown') ||
      lowerName.endsWith('.txt');

    if (!isLikelyNoteFile) {
      continue;
    }

    let content = toUint8Array(attachment.content);
    if (!content && typeof doc.getAttachmentContent === 'function') {
      const fetched = await doc.getAttachmentContent(id).catch(() => null);
      content = toUint8Array(fetched);
    }
    if (!content || content.byteLength === 0) {
      continue;
    }

    const decoded = decoder.decode(content);

    if (lowerName.endsWith('.pdfpc') || lowerName.endsWith('.json')) {
      const parsedCore = parseJsonOrPdfpcCore(decoded, fileName, 'lenient');
      if (!parsedCore) {
        continue;
      }
      mergePdfpcConfig(toExtractedPdfpcConfig(parsedCore.config));
      for (const [pageStr, entry] of Object.entries(parsedCore.slides)) {
        const pageNum = parsePositivePageNumber(pageStr);
        if (pageNum === null) continue;
        if (entry.targetSeconds !== undefined) {
          targets[pageNum] = entry.targetSeconds;
        }
        if (entry.markdown.length > 0) {
          mergePageNote(notes, pageNum, entry.markdown);
        }
      }
      continue;
    }

    if (lowerName.endsWith('.md') || lowerName.endsWith('.markdown') || lowerName.endsWith('.txt')) {
      const mdConfig = parseMarkdownNotes(decoded, lowerName, notes, targets);
      mergePdfpcConfig(mdConfig);
    }
  }

  return {
    notes,
    ...(Object.keys(targets).length > 0 ? { targets } : {}),
    ...(pdfpcConfig ? { pdfpcConfig } : {}),
  };
}

function extractXfaHtmlText(node: unknown): string {
  if (typeof node === 'string') {
    return node;
  }
  if (Array.isArray(node)) {
    return node.map((child) => extractXfaHtmlText(child)).join('');
  }
  if (!node || typeof node !== 'object') {
    return '';
  }

  const obj = node as Record<string, unknown>;
  const tagName = typeof obj.name === 'string' ? obj.name.toLowerCase() : '';
  if (tagName === 'br') {
    return '\n';
  }

  let out = typeof obj.value === 'string' ? obj.value : '';
  if (Array.isArray(obj.children)) {
    out += obj.children.map((child) => extractXfaHtmlText(child)).join('');
  }
  if (tagName === 'p' || tagName === 'div' || tagName === 'li') {
    out += '\n';
  }
  return out;
}

function extractRichTextNote(richText: unknown): string {
  if (typeof richText === 'string') {
    if (/<\/?[a-zA-Z][^>]*>/.test(richText)) {
      return richText
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:p|div|li)>/gi, '\n')
        .replace(/<[^>]+>/g, '');
    }
    return richText;
  }
  if (richText && typeof richText === 'object') {
    const rec = richText as Record<string, unknown>;
    if (typeof rec.str === 'string' && rec.str.trim().length > 0) {
      return rec.str;
    }
    if (rec.html !== undefined) {
      return extractXfaHtmlText(rec.html);
    }
  }
  return '';
}

function normalizeNoteLines(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').trim();
}

function extractAnnotationNoteText(annot: PdfAnnotationLike): string {
  if (typeof annot.contentsObj?.str === 'string') {
    const normalized = normalizeNoteLines(annot.contentsObj.str);
    if (normalized.length > 0) {
      return normalized;
    }
  }
  if (typeof annot.contents === 'string') {
    const normalized = normalizeNoteLines(annot.contents);
    if (normalized.length > 0) {
      return normalized;
    }
  }
  if (annot.richText !== undefined && annot.richText !== null) {
    const normalized = normalizeNoteLines(extractRichTextNote(annot.richText));
    if (normalized.length > 0) {
      return normalized;
    }
  }
  return '';
}

export async function extractStickyNotesFromPage(
  page: PdfPageExtractLike,
  textAnnotationType: number = PDF_TEXT_ANNOTATION_TYPE,
  freeTextAnnotationType: number = PDF_FREETEXT_ANNOTATION_TYPE,
): Promise<string | null> {
  const annotations = await page.getAnnotations().catch(() => []);
  if (!Array.isArray(annotations) || annotations.length === 0) {
    return null;
  }

  const parts: string[] = [];
  const seen = new Set<string>();

  for (const annot of annotations) {
    if (!annot || typeof annot !== 'object') continue;
    if (typeof annot.subtype === 'string' && IGNORED_NOTE_SUBTYPES.has(annot.subtype)) {
      continue;
    }
    if (
      typeof annot.annotationType === 'number' &&
      IGNORED_NOTE_ANNOTATION_TYPES.has(annot.annotationType)
    ) {
      continue;
    }
    if (annot.url !== undefined && annot.url !== null) {
      continue;
    }
    if (annot.dest !== undefined && annot.dest !== null) {
      continue;
    }

    const isSticky =
      annot.subtype === 'Text' || annot.annotationType === textAnnotationType;
    const isFreeText =
      annot.subtype === 'FreeText' || annot.annotationType === freeTextAnnotationType;
    if (!isSticky && !isFreeText) continue;

    const noteText = extractAnnotationNoteText(annot);
    if (noteText.length > 0 && !seen.has(noteText)) {
      seen.add(noteText);
      parts.push(noteText);
    }
  }

  return parts.length > 0 ? parts.join('\n\n') : null;
}

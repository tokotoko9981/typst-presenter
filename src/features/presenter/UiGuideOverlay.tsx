import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Tag, X } from 'lucide-react';
import { useI18n } from '../../core/i18n/I18nContext.tsx';
import type { TranslationDict } from '../../core/i18n/translations.ts';

export type CoachmarkGroup = 'sys' | 'stage' | 'timer' | 'note';

export interface UiGuideOverlayProps {
  onClose: () => void;
}

interface AnchorItem {
  id: string;
  group: CoachmarkGroup;
  block: string;
  areaTag: string;
  label: string;
  keys: string[];
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface PillSize {
  width: number;
  height: number;
}

interface PlacedCallout extends AnchorItem {
  pillX: number;
  pillY: number;
  pillW: number;
  pillH: number;
  anchorX: number;
  anchorY: number;
  targetX: number;
  targetY: number;
  pathD: string;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function normalizeGroup(raw: string | undefined): CoachmarkGroup | null {
  if (raw === 'sys' || raw === 'row1') return 'sys';
  if (raw === 'stage' || raw === 'row2') return 'stage';
  if (raw === 'timer') return 'timer';
  if (raw === 'note' || raw === 'notes') return 'note';
  return null;
}

function clamp(v: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, v));
}

function boxesOverlap(a: Box, b: Box, padX: number, padY: number): boolean {
  return (
    a.left < b.right + padX &&
    a.right + padX > b.left &&
    a.top < b.bottom + padY &&
    a.bottom + padY > b.top
  );
}

function resolveBlockMeta(
  block: string,
  group: CoachmarkGroup,
  t: TranslationDict,
): { areaTag: string; label: string; keys: string[] } {
  const areaTag =
    group === 'sys' ? 'SYS' : group === 'stage' ? 'STAGE' : group === 'timer' ? 'TIMER' : 'NOTE';

  switch (block) {
    case 'sys-input':
      return { areaTag, label: t.uiGuideSysInput, keys: [] };
    case 'sys-nav':
      return { areaTag, label: t.uiGuideSysNav, keys: ['←', '→'] };
    case 'sys-output':
      return { areaTag, label: t.uiGuideSysOutput, keys: [] };
    case 'sys-util':
      return { areaTag, label: t.uiGuideSysUtil, keys: ['I', '?'] };
    case 'stage-curtain':
      return { areaTag, label: t.uiGuideStageCurtain, keys: ['B', 'W', 'F'] };
    case 'stage-pointer':
      return { areaTag, label: t.uiGuideStagePointer, keys: ['L', 'S', 'Z', 'D'] };
    case 'stage-views':
      return { areaTag, label: t.uiGuideStageViews, keys: ['Q', 'G', 'O', 'R'] };
    case 'timer-instrument':
      return { areaTag, label: t.uiGuideTimerInstrument, keys: [] };
    case 'note-controls':
      return { areaTag, label: t.uiGuideNoteControls, keys: ['E'] };
    // Legacy fallbacks for isolated unit test harnesses
    case 'deck-files':
      return { areaTag, label: t.uiGuideBlockDeckFiles, keys: [] };
    case 'audience-display':
      return { areaTag, label: t.uiGuideBlockAudienceDisplay, keys: [] };
    case 'app-settings':
      return { areaTag, label: t.uiGuideBlockAppSettings, keys: ['I', '?'] };
    case 'slide-nav':
      return { areaTag, label: t.uiGuideBlockSlideNav, keys: ['←', '→'] };
    default:
      return { areaTag, label: block, keys: [] };
  }
}

function collectAnchors(): Array<Omit<AnchorItem, 'areaTag' | 'label' | 'keys'>> {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-coachmark-group]'));
  const items: Array<Omit<AnchorItem, 'areaTag' | 'label' | 'keys'>> = [];

  nodes.forEach((el, idx) => {
    const group = normalizeGroup(el.dataset.coachmarkGroup);
    if (!group) return;

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    if (rect.right <= 0 || rect.left >= vw || rect.bottom <= 0 || rect.top >= vh) return;

    items.push({
      id: `${group}-${idx}`,
      group,
      block: el.dataset.coachmarkBlock || `${group}-${idx}`,
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
  });

  return items;
}

function buildBlockAnchors(
  rawAnchors: Array<Omit<AnchorItem, 'areaTag' | 'label' | 'keys'>>,
  t: TranslationDict,
): AnchorItem[] {
  const map = new Map<string, AnchorItem>();
  for (const item of rawAnchors) {
    const existing = map.get(item.block);
    if (!existing) {
      const meta = resolveBlockMeta(item.block, item.group, t);
      map.set(item.block, {
        ...item,
        id: `block-${item.block}`,
        areaTag: meta.areaTag,
        label: meta.label,
        keys: meta.keys,
      });
    } else {
      existing.left = Math.min(existing.left, item.left);
      existing.top = Math.min(existing.top, item.top);
      existing.right = Math.max(existing.right, item.right);
      existing.bottom = Math.max(existing.bottom, item.bottom);
      existing.width = existing.right - existing.left;
      existing.height = existing.bottom - existing.top;
    }
  }
  return Array.from(map.values());
}

function computeCalloutLayout(
  anchors: AnchorItem[],
  sizes: Record<string, PillSize>,
  vw: number,
  vh: number,
): PlacedCallout[] {
  if (anchors.length === 0) return [];

  const sysItems = anchors.filter((a) => a.group === 'sys').sort((a, b) => a.left - b.left);
  const stageItems = anchors.filter((a) => a.group === 'stage').sort((a, b) => a.left - b.left);
  const rightItems = anchors
    .filter((a) => a.group === 'timer' || a.group === 'note')
    .sort((a, b) => a.top - b.top);
  const timerAnchor = anchors.find((a) => a.group === 'timer');
  const sysObstacleBoxes: Box[] = rightItems.map((a) => ({
    left: a.left,
    top: a.top,
    right: a.right,
    bottom: a.bottom,
  }));

  const headerBottom = sysItems.length > 0 ? Math.max(...sysItems.map((a) => a.bottom)) : 40;
  const dockTop = stageItems.length > 0 ? Math.min(...stageItems.map((a) => a.top)) : vh - 36;
  const rightPaneLeft =
    rightItems.length > 0 ? Math.min(...rightItems.map((a) => a.left)) : Math.round(vw * 0.58);
  const sysMaxRight = timerAnchor ? Math.max(280, Math.floor(timerAnchor.left) - 12) : vw - 8;
  const sysRowStartY = Math.max(
    headerBottom + 10,
    timerAnchor ? Math.floor(timerAnchor.top) + 8 : headerBottom + 10,
  );

  const placed: PlacedCallout[] = [];
  const placedBoxes: Box[] = [
    // Reserve bottom-right HUD control strip (strictly inside right pane, away from Stage Dock)
    {
      left: Math.max(rightPaneLeft + 8, vw - 420),
      top: Math.max(0, vh - 46),
      right: vw - 4,
      bottom: vh,
    },
  ];
  const sysPillBoxes: Box[] = [];
  const placedSysLeaders: Array<{ x: number; top: number; bottom: number }> = [];
  const stagePillBoxes: Box[] = [];
  const placedStageLeaders: Array<{ x: number; top: number; bottom: number }> = [];

  const verticalLeaderCrossesBoxes = (x: number, y1: number, y2: number, boxes: Box[]): boolean => {
    const minY = Math.min(y1, y2) + 2;
    const maxY = Math.max(y1, y2) - 2;
    if (maxY <= minY) return false;
    return boxes.some((b) => x >= b.left - 4 && x <= b.right + 4 && maxY > b.top && minY < b.bottom);
  };

  const boxCrossesLeaders = (
    box: Box,
    leaders: Array<{ x: number; top: number; bottom: number }>,
  ): boolean =>
    leaders.some(
      (l) => box.left <= l.x + 4 && box.right >= l.x - 4 && box.bottom > l.top && box.top < l.bottom,
    );

  const getSize = (item: AnchorItem): PillSize =>
    sizes[item.id] ?? {
      width: Math.min(260, Math.max(96, item.label.length * 8 + item.keys.length * 22 + 52)),
      height: 24,
    };

  // 1. SYS (Top Master Bar -> callouts placed BELOW, kept clear of TIMER/NOTE panels)
  let shiftedAboveTimerCount = 0;
  for (let i = 0; i < sysItems.length; i++) {
    const item = sysItems[i]!;
    const { width: rawW, height: pillH } = getSize(item);
    const anchorX = clamp(item.left + item.width / 2, 8, vw - 8);
    const anchorY = item.bottom;
    const trailingShifted = sysItems
      .slice(i + 1)
      .filter((s) => clamp(s.left + s.width / 2, 8, vw - 8) > sysMaxRight).length;
    const pillW = Math.min(rawW, sysMaxRight - 8);
    const itemMaxRight = Math.max(8 + pillW, Math.min(sysMaxRight, sysMaxRight - trailingShifted * 16));
    const idealX = clamp(anchorX - pillW / 2, 8, itemMaxRight - pillW);

    let chosenX = idealX;
    let chosenY = sysRowStartY;
    let found = false;

    for (let row = 0; row < 4 && !found; row++) {
      const y = sysRowStartY + row * (pillH + 8);
      for (const dx of [0, -24, 24, -56, 56, -96, 96, -140, 140, -184, 184, -240, 240]) {
        const x = clamp(idealX + dx, 8, itemMaxRight - pillW);
        const candidate: Box = { left: x, top: y, right: x + pillW, bottom: y + pillH };
        const candidateDropX = clamp(anchorX, x + 8, x + pillW - 8);
        if (
          !placedBoxes.some((b) => boxesOverlap(candidate, b, 8, 6)) &&
          !sysObstacleBoxes.some((b) => boxesOverlap(candidate, b, 8, 6)) &&
          !verticalLeaderCrossesBoxes(candidateDropX, anchorY, y, sysPillBoxes) &&
          !boxCrossesLeaders(candidate, placedSysLeaders)
        ) {
          chosenX = x;
          chosenY = y;
          found = true;
          break;
        }
      }
    }
    if (!found) {
      for (let row = 0; row < 6 && !found; row++) {
        const y = sysRowStartY + row * (pillH + 8);
        for (const dx of [0, -24, 24, -56, 56, -96, 96, -140, 140, -184, 184, -240, 240, -300, 300]) {
          const x = clamp(idealX + dx, 8, itemMaxRight - pillW);
          const candidate: Box = { left: x, top: y, right: x + pillW, bottom: y + pillH };
          if (
            !placedBoxes.some((b) => boxesOverlap(candidate, b, 6, 4)) &&
            !sysObstacleBoxes.some((b) => boxesOverlap(candidate, b, 6, 4))
          ) {
            chosenX = x;
            chosenY = y;
            found = true;
            break;
          }
        }
      }
    }

    const chosenBox: Box = {
      left: chosenX,
      top: chosenY,
      right: chosenX + pillW,
      bottom: chosenY + pillH,
    };
    placedBoxes.push(chosenBox);
    sysPillBoxes.push(chosenBox);

    const targetX = clamp(anchorX, chosenX + 8, chosenX + pillW - 8);
    const targetY = chosenY;
    let elbowY = anchorY + Math.round((targetY - anchorY) * 0.55);
    if (timerAnchor && anchorX > timerAnchor.left - 8 && Math.abs(anchorX - targetX) >= 2) {
      const seamMinY = anchorY + 2;
      const seamMaxY = Math.max(seamMinY, Math.floor(timerAnchor.top) - 1);
      elbowY = Math.min(seamMaxY, seamMinY + shiftedAboveTimerCount * 2);
      shiftedAboveTimerCount += 1;
    }
    const pathD =
      Math.abs(anchorX - targetX) < 2
        ? `M ${anchorX} ${anchorY} L ${anchorX} ${targetY}`
        : `M ${anchorX} ${anchorY} L ${anchorX} ${elbowY} L ${targetX} ${elbowY} L ${targetX} ${targetY}`;
    placedSysLeaders.push({ x: targetX, top: elbowY, bottom: targetY });

    placed.push({
      ...item,
      pillX: chosenX,
      pillY: chosenY,
      pillW,
      pillH,
      anchorX,
      anchorY,
      targetX,
      targetY,
      pathD,
    });
  }

  const sysMaxBottom = placed
    .filter((p) => p.group === 'sys')
    .reduce((m, p) => Math.max(m, p.pillY + p.pillH), headerBottom);

  // 2. TIMER & NOTE (Right Pane -> callouts placed LEFT of right pane, strictly below SYS pills)
  const noteAnchorTop = rightItems.find((r) => r.group === 'note')?.top ?? vh - 96;
  const minRightCalloutY = sysMaxBottom + 18;
  for (const item of rightItems) {
    const { width: rawW, height: pillH } = getSize(item);
    const pillW = Math.min(rawW, Math.max(120, rightPaneLeft - 28));
    const anchorX = item.left;
    const anchorY =
      item.group === 'timer'
        ? clamp(item.bottom - 24, minRightCalloutY, Math.max(minRightCalloutY, noteAnchorTop - pillH - 12))
        : clamp(item.top + Math.min(20, item.height / 2), minRightCalloutY, vh - 56);
    const chosenX = clamp(rightPaneLeft - 16 - pillW, 8, rightPaneLeft - 14 - pillW);
    const baseY = clamp(anchorY - pillH / 2, minRightCalloutY, vh - 56 - pillH);
    let chosenY = baseY;

    for (const step of item.group === 'timer' ? [0, -1, 1, -2, 2, 3] : [0, 1, 2, -1, 3]) {
      const candidateY = clamp(baseY + step * (pillH + 8), minRightCalloutY, vh - 56 - pillH);
      const candidate: Box = {
        left: chosenX,
        top: candidateY,
        right: chosenX + pillW,
        bottom: candidateY + pillH,
      };
      if (!placedBoxes.some((b) => boxesOverlap(candidate, b, 8, 8))) {
        chosenY = candidateY;
        break;
      }
    }

    placedBoxes.push({
      left: chosenX,
      top: chosenY,
      right: chosenX + pillW,
      bottom: chosenY + pillH,
    });

    const targetX = chosenX + pillW;
    const targetY = chosenY + pillH / 2;
    const elbowX = anchorX - 10;
    const pathD =
      Math.abs(anchorY - targetY) < 2
        ? `M ${anchorX} ${anchorY} L ${targetX} ${anchorY}`
        : `M ${anchorX} ${anchorY} L ${elbowX} ${anchorY} L ${elbowX} ${targetY} L ${targetX} ${targetY}`;

    placed.push({
      ...item,
      pillX: chosenX,
      pillY: chosenY,
      pillW,
      pillH,
      anchorX,
      anchorY,
      targetX,
      targetY,
      pathD,
    });
  }

  // 3. STAGE (Bottom Left Dock -> callouts placed ABOVE dock, leaders point UP)
  const stageMaxRight =
    rightItems.length > 0 ? Math.max(260, rightPaneLeft - 12) : vw - 8;
  for (let i = 0; i < stageItems.length; i++) {
    const item = stageItems[i]!;
    const { width: rawW, height: pillH } = getSize(item);
    const pillW = Math.min(rawW, stageMaxRight - 8);
    const anchorX = clamp(item.left + item.width / 2, 8, stageMaxRight - 8);
    const anchorY = item.top;
    const idealX = clamp(anchorX - pillW / 2, 8, stageMaxRight - pillW);

    let chosenX = idealX;
    let chosenY = dockTop - 14 - pillH;
    let found = false;

    for (let row = 0; row < 5 && !found; row++) {
      const y = dockTop - 14 - pillH - row * (pillH + 10);
      if (y < sysMaxBottom + 14) break;
      for (const dx of [0, -24, 24, -56, 56, -96, 96, -140, 140]) {
        const x = clamp(idealX + dx, 8, stageMaxRight - pillW);
        const candidate: Box = { left: x, top: y, right: x + pillW, bottom: y + pillH };
        if (
          !placedBoxes.some((b) => boxesOverlap(candidate, b, 8, 6)) &&
          !verticalLeaderCrossesBoxes(anchorX, anchorY, y + pillH, stagePillBoxes) &&
          !boxCrossesLeaders(candidate, placedStageLeaders)
        ) {
          chosenX = x;
          chosenY = y;
          found = true;
          break;
        }
      }
    }
    if (!found) {
      for (let row = 0; row < 6 && !found; row++) {
        const y = dockTop - 14 - pillH - row * (pillH + 10);
        if (y < sysMaxBottom + 14) break;
        for (const dx of [0, -24, 24, -56, 56, -96, 96, -140, 140, -184, 184, -240, 240]) {
          const x = clamp(idealX + dx, 8, stageMaxRight - pillW);
          const candidate: Box = { left: x, top: y, right: x + pillW, bottom: y + pillH };
          if (!placedBoxes.some((b) => boxesOverlap(candidate, b, 6, 4))) {
            chosenX = x;
            chosenY = y;
            found = true;
            break;
          }
        }
      }
    }

    const chosenBox: Box = {
      left: chosenX,
      top: chosenY,
      right: chosenX + pillW,
      bottom: chosenY + pillH,
    };
    placedBoxes.push(chosenBox);
    stagePillBoxes.push(chosenBox);

    const targetX = clamp(anchorX, chosenX + 8, chosenX + pillW - 8);
    const targetY = chosenY + pillH;
    const elbowY = targetY + Math.round((anchorY - targetY) * 0.45);
    const pathD =
      Math.abs(anchorX - targetX) < 2
        ? `M ${anchorX} ${anchorY} L ${anchorX} ${targetY}`
        : `M ${anchorX} ${anchorY} L ${anchorX} ${elbowY} L ${targetX} ${elbowY} L ${targetX} ${targetY}`;
    placedStageLeaders.push({ x: anchorX, top: targetY, bottom: anchorY });

    placed.push({
      ...item,
      pillX: chosenX,
      pillY: chosenY,
      pillW,
      pillH,
      anchorX,
      anchorY,
      targetX,
      targetY,
      pathD,
    });
  }

  return placed;
}

export function UiGuideOverlay({ onClose }: UiGuideOverlayProps) {
  const { t } = useI18n();
  const [rawAnchors, setRawAnchors] = useState<
    Array<Omit<AnchorItem, 'areaTag' | 'label' | 'keys'>>
  >([]);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 1280, h: 800 });
  const [sizes, setSizes] = useState<Record<string, PillSize>>({});
  const measureRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  const refreshAnchors = useCallback(() => {
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    setRawAnchors(collectAnchors());
  }, []);

  useLayoutEffect(() => {
    refreshAnchors();
  }, [refreshAnchors]);

  useEffect(() => {
    window.addEventListener('resize', refreshAnchors);
    return () => window.removeEventListener('resize', refreshAnchors);
  }, [refreshAnchors]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const blockAnchors = useMemo(() => buildBlockAnchors(rawAnchors, t), [rawAnchors, t]);

  useLayoutEffect(() => {
    const nextSizes: Record<string, PillSize> = {};
    for (const item of blockAnchors) {
      const el = measureRefs.current[item.id];
      if (el) {
        const rect = el.getBoundingClientRect();
        nextSizes[item.id] = {
          width: Math.ceil(rect.width),
          height: Math.ceil(rect.height),
        };
      }
    }
    setSizes(nextSizes);
  }, [blockAnchors]);

  const placedCallouts = useMemo(
    () => computeCalloutLayout(blockAnchors, sizes, viewport.w, viewport.h),
    [blockAnchors, sizes, viewport.w, viewport.h],
  );

  const renderCalloutContent = (item: AnchorItem) => (
    <>
      <span className="rounded-[2px] border border-[#363C47] bg-[#22262D] px-1 py-0.2 font-mono text-[9px] font-semibold tracking-wider text-[#F2F4F7]">
        {item.areaTag}
      </span>
      <span className="truncate">{item.label}</span>
      {item.keys.length > 0 && (
        <span className="flex shrink-0 items-center gap-0.5">
          {item.keys.map((k) => (
            <kbd
              key={k}
              className="rounded-[2px] border border-[#363C47] bg-[#1A1D22] px-1 py-0 font-mono text-[9px] text-[#D1D5DB]"
            >
              {k}
            </kbd>
          ))}
        </span>
      )}
    </>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.uiGuideHeaderTitle}
      data-testid="ui-guide-overlay"
      onClick={onClose}
      className="fixed inset-0 z-50 cursor-pointer bg-black/75 select-none"
    >
      {/* Hidden pass for exact pixel measurement */}
      <div aria-hidden="true" className="pointer-events-none fixed top-0 left-0 opacity-0">
        {blockAnchors.map((item) => (
          <span
            key={item.id}
            ref={(el) => {
              measureRefs.current[item.id] = el;
            }}
            className="inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-[11px] leading-tight font-medium whitespace-nowrap"
          >
            {renderCalloutContent(item)}
          </span>
        ))}
      </div>

      {/* Orthogonal 1px Monochrome Leader Lines + 4px Anchor Dots */}
      <svg
        width={viewport.w}
        height={viewport.h}
        className="pointer-events-none fixed inset-0 h-full w-full"
        aria-hidden="true"
      >
        {placedCallouts.map((item) => (
          <g key={`line-${item.id}`}>
            <path
              d={item.pathD}
              fill="none"
              stroke="#D1D5DB"
              strokeWidth={1}
              strokeOpacity={0.85}
            />
            <circle cx={item.anchorX} cy={item.anchorY} r={2} fill="#F2F4F7" />
          </g>
        ))}
      </svg>

      {/* Monochrome 1px Target Framing Boxes */}
      {blockAnchors.map((item) => (
        <div
          key={`ring-${item.id}`}
          aria-hidden="true"
          style={{
            left: `${item.left - 1}px`,
            top: `${item.top - 1}px`,
            width: `${item.width + 2}px`,
            height: `${item.height + 2}px`,
          }}
          className="pointer-events-none fixed rounded-[2px] border border-white/75 bg-white/5"
        />
      ))}

      {/* Collision-Free Opaque Technical HUD Callouts */}
      {placedCallouts.map((item) => (
        <div
          key={`pill-${item.id}`}
          data-testid="ui-guide-pill"
          data-group={item.group}
          data-block={item.block}
          style={{
            left: `${item.pillX}px`,
            top: `${item.pillY}px`,
            maxWidth: `${item.pillW + 2}px`,
          }}
          className="pointer-events-none fixed inline-flex items-center gap-1.5 rounded-[2px] border border-[#363C47] bg-[#111317] px-2 py-0.5 text-[11px] leading-tight font-medium whitespace-nowrap text-[#F2F4F7]"
        >
          {renderCalloutContent(item)}
        </div>
      ))}

      {/* Bottom-Right 1-Line Sharp Technical Strip */}
      <div
        data-testid="ui-guide-footer"
        onClick={(e) => e.stopPropagation()}
        className="fixed right-3 bottom-2.5 z-30 flex max-w-[calc(100vw-24px)] items-center gap-2 rounded-[2px] border border-[#363C47] bg-[#111317] px-2.5 py-1 text-[11px] whitespace-nowrap text-[#F2F4F7]"
      >
        <span className="inline-flex shrink-0 items-center gap-1.5 font-mono font-semibold">
          <Tag className="h-3 w-3 text-[#8E95A2]" aria-hidden="true" />
          <span>{t.uiGuideHeaderTitle}</span>
        </span>
        <span className="hidden text-[#8E95A2] xl:inline">{t.uiGuideCloseHint}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.closeEsc}
          className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[#363C47] bg-[#1A1D22] px-1.5 py-0.5 font-mono text-[10px] text-[#F2F4F7] hover:bg-[#22262D]"
        >
          <X className="h-2.5 w-2.5" aria-hidden="true" />
          <span>Esc</span>
        </button>
      </div>
    </div>
  );
}

import React, { useMemo, useRef, useState } from 'react';
import {
  LayoutElement,
  MapFrameElement,
  PrintLayoutDocument,
} from '../types/printLayout';
import {
  fitExtentAspectToFrame,
  getPageDimensionsMm,
  panMapExtentByMmDelta,
} from '../utils/printLayoutStorage';
import {
  buildPageSvgString,
  PrintLayoutRenderContext,
} from '../utils/printLayoutSvgEngine';

export type LayoutCanvasTool = 'select' | 'move_extent' | 'add_map';

interface PrintLayoutPageViewProps {
  doc: PrintLayoutDocument;
  pageId: string;
  renderContext: PrintLayoutRenderContext;
  activeTool: LayoutCanvasTool;
  selectedElementId: string | null;
  zoom: number;
  pagePxWidth: number;
  onSelectElement: (id: string | null) => void;
  onPreviewUpdateElement: (elementId: string, updater: (el: LayoutElement) => LayoutElement) => void;
  onCommitElementChange: (elementId: string, updater: (el: LayoutElement) => LayoutElement) => void;
  onCreateMapFrameRect: (rectMm: { xMm: number; yMm: number; widthMm: number; heightMm: number }) => void;
}

type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';

export const PrintLayoutPageView: React.FC<PrintLayoutPageViewProps> = ({
  doc,
  pageId,
  renderContext,
  activeTool,
  selectedElementId,
  zoom,
  pagePxWidth,
  onSelectElement,
  onPreviewUpdateElement,
  onCommitElementChange,
  onCreateMapFrameRect,
}) => {
  const pageContainerRef = useRef<HTMLDivElement | null>(null);
  const { widthMm, heightMm } = useMemo(
    () => getPageDimensionsMm(doc.pageConfig),
    [doc.pageConfig]
  );

  const scaledWidthPx = Math.max(160, pagePxWidth * zoom);
  const scaledHeightPx = scaledWidthPx * (heightMm / Math.max(1, widthMm));
  const pxPerMm = scaledWidthPx / Math.max(1, widthMm);

  const [drawStartMm, setDrawStartMm] = useState<{ x: number; y: number } | null>(null);
  const [drawCurMm, setDrawCurMm] = useState<{ x: number; y: number } | null>(null);
  const [snapGuideLines, setSnapGuideLines] = useState<{
    xCenter?: boolean;
    yCenter?: boolean;
  }>({});

  const dragSessionRef = useRef<{
    kind: 'move' | 'resize' | 'pan_extent';
    elementId: string;
    handle?: ResizeHandle;
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastClientY: number;
    origEl: LayoutElement;
  } | null>(null);

  const pageElements = useMemo(
    () =>
      doc.elements
        .filter((el) => el.pageId === pageId && el.visible)
        .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1)),
    [doc.elements, pageId]
  );

  const svgMarkup = useMemo(
    () =>
      buildPageSvgString(doc, pageId, renderContext, {
        includeEditorGuides: true,
        allowDirectTileUrls: true,
      }),
    [doc, pageId, renderContext]
  );

  const clientToMm = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = pageContainerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    const x = ((clientX - rect.left) / rect.width) * widthMm;
    const y = ((clientY - rect.top) / rect.height) * heightMm;
    return {
      x: Math.max(0, Math.min(widthMm, x)),
      y: Math.max(0, Math.min(heightMm, y)),
    };
  };

  const handlePagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (activeTool === 'add_map') {
      e.preventDefault();
      e.stopPropagation();
      const pt = clientToMm(e.clientX, e.clientY);
      setDrawStartMm(pt);
      setDrawCurMm(pt);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Check if clicking empty canvas background -> deselect
    if (e.target === e.currentTarget || (e.target as HTMLElement)?.dataset?.canvasBg === 'true') {
      onSelectElement(null);
    }
  };

  const handleElementPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    el: LayoutElement
  ) => {
    if (activeTool === 'add_map') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    onSelectElement(el.id);

    if (el.locked) return;

    const isPanExtent = activeTool === 'move_extent' && el.type === 'map';
    dragSessionRef.current = {
      kind: isPanExtent ? 'pan_extent' : 'move',
      elementId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      origEl: JSON.parse(JSON.stringify(el)) as LayoutElement,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    el: LayoutElement,
    handle: ResizeHandle
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    if (el.locked) return;

    dragSessionRef.current = {
      kind: 'resize',
      elementId: el.id,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      origEl: JSON.parse(JSON.stringify(el)) as LayoutElement,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === 'add_map' && drawStartMm) {
      e.preventDefault();
      setDrawCurMm(clientToMm(e.clientX, e.clientY));
      return;
    }

    const sess = dragSessionRef.current;
    if (!sess) return;
    e.preventDefault();

    const dxMm = (e.clientX - sess.startClientX) / Math.max(0.2, pxPerMm);
    const dyMm = (e.clientY - sess.startClientY) / Math.max(0.2, pxPerMm);

    if (sess.kind === 'pan_extent' && sess.origEl.type === 'map') {
      const origMap = sess.origEl as MapFrameElement;
      if (!origMap.extent) return;
      const nextExtent = panMapExtentByMmDelta(
        origMap.extent,
        dxMm,
        dyMm,
        origMap.widthMm,
        origMap.heightMm
      );
      onPreviewUpdateElement(sess.elementId, (cur) =>
        cur.type === 'map' ? { ...cur, extent: nextExtent } : cur
      );
      return;
    }

    if (sess.kind === 'move') {
      let nx = sess.origEl.xMm + dxMm;
      let ny = sess.origEl.yMm + dyMm;

      // Subtle center & margin alignment snapping when enabled
      let xCenter = false;
      let yCenter = false;
      if (doc.pageConfig.showAlignmentGuides) {
        const snapThresh = 2.4;
        const m = doc.pageConfig.marginsMm;
        const midX = nx + sess.origEl.widthMm / 2;
        const midY = ny + sess.origEl.heightMm / 2;
        if (Math.abs(midX - widthMm / 2) < snapThresh) {
          nx = widthMm / 2 - sess.origEl.widthMm / 2;
          xCenter = true;
        } else if (Math.abs(nx - m.left) < snapThresh) {
          nx = m.left;
        }
        if (Math.abs(midY - heightMm / 2) < snapThresh) {
          ny = heightMm / 2 - sess.origEl.heightMm / 2;
          yCenter = true;
        } else if (Math.abs(ny - m.top) < snapThresh) {
          ny = m.top;
        }
      }
      setSnapGuideLines({ xCenter, yCenter });

      const clampedX = Math.max(-sess.origEl.widthMm + 10, Math.min(widthMm - 10, nx));
      const clampedY = Math.max(-sess.origEl.heightMm + 10, Math.min(heightMm - 10, ny));
      onPreviewUpdateElement(sess.elementId, (cur) => ({
        ...cur,
        xMm: +clampedX.toFixed(1),
        yMm: +clampedY.toFixed(1),
      }));
      return;
    }

    if (sess.kind === 'resize' && sess.handle) {
      const minW = sess.origEl.type === 'map' ? 25 : 10;
      const minH = sess.origEl.type === 'line' as never ? 4 : sess.origEl.type === 'map' ? 25 : 8;
      let nx = sess.origEl.xMm;
      let ny = sess.origEl.yMm;
      let nw = sess.origEl.widthMm;
      let nh = sess.origEl.heightMm;

      if (sess.handle === 'se') {
        nw = Math.max(minW, sess.origEl.widthMm + dxMm);
        nh = Math.max(minH, sess.origEl.heightMm + dyMm);
      } else if (sess.handle === 'sw') {
        const candidateW = Math.max(minW, sess.origEl.widthMm - dxMm);
        nx = sess.origEl.xMm + (sess.origEl.widthMm - candidateW);
        nw = candidateW;
        nh = Math.max(minH, sess.origEl.heightMm + dyMm);
      } else if (sess.handle === 'ne') {
        nw = Math.max(minW, sess.origEl.widthMm + dxMm);
        const candidateH = Math.max(minH, sess.origEl.heightMm - dyMm);
        ny = sess.origEl.yMm + (sess.origEl.heightMm - candidateH);
        nh = candidateH;
      } else if (sess.handle === 'nw') {
        const candidateW = Math.max(minW, sess.origEl.widthMm - dxMm);
        const candidateH = Math.max(minH, sess.origEl.heightMm - dyMm);
        nx = sess.origEl.xMm + (sess.origEl.widthMm - candidateW);
        ny = sess.origEl.yMm + (sess.origEl.heightMm - candidateH);
        nw = candidateW;
        nh = candidateH;
      }

      onPreviewUpdateElement(sess.elementId, (cur) => {
        const nextBase: LayoutElement = {
          ...cur,
          xMm: +nx.toFixed(1),
          yMm: +ny.toFixed(1),
          widthMm: +nw.toFixed(1),
          heightMm: +nh.toFixed(1),
        };
        if (nextBase.type === 'map' && nextBase.extent) {
          return {
            ...nextBase,
            extent: fitExtentAspectToFrame(nextBase.extent, nextBase.widthMm, nextBase.heightMm),
          };
        }
        return nextBase;
      });
    }
  };

  const handlePointerUp = () => {
    if (activeTool === 'add_map' && drawStartMm && drawCurMm) {
      const rx = Math.min(drawStartMm.x, drawCurMm.x);
      const ry = Math.min(drawStartMm.y, drawCurMm.y);
      const rw = Math.abs(drawCurMm.x - drawStartMm.x);
      const rh = Math.abs(drawCurMm.y - drawStartMm.y);
      setDrawStartMm(null);
      setDrawCurMm(null);

      // If user tapped quickly or dragged rectangle, ensure comfortable minimum size inside margins
      const m = doc.pageConfig.marginsMm;
      if (rw < 12 || rh < 12) {
        const defaultW = Math.max(50, +(widthMm - m.left - m.right).toFixed(1));
        const defaultH = Math.max(50, +((heightMm - m.top - m.bottom) * 0.62).toFixed(1));
        onCreateMapFrameRect({
          xMm: m.left,
          yMm: Math.max(m.top, Math.min(heightMm - defaultH - m.bottom, +(ry - defaultH / 2).toFixed(1))),
          widthMm: defaultW,
          heightMm: defaultH,
        });
      } else {
        onCreateMapFrameRect({
          xMm: +rx.toFixed(1),
          yMm: +ry.toFixed(1),
          widthMm: Math.max(25, +rw.toFixed(1)),
          heightMm: Math.max(25, +rh.toFixed(1)),
        });
      }
      return;
    }

    const sess = dragSessionRef.current;
    if (sess) {
      dragSessionRef.current = null;
      setSnapGuideLines({});
      const currentEl = doc.elements.find((e) => e.id === sess.elementId);
      if (currentEl) {
        onCommitElementChange(sess.elementId, () => currentEl);
      }
    }
  };

  const drawBox =
    drawStartMm && drawCurMm
      ? {
          x: Math.min(drawStartMm.x, drawCurMm.x),
          y: Math.min(drawStartMm.y, drawCurMm.y),
          w: Math.abs(drawCurMm.x - drawStartMm.x),
          h: Math.abs(drawCurMm.y - drawStartMm.y),
        }
      : null;

  return (
    <div
      ref={pageContainerRef}
      onPointerDown={handlePagePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        width: `${scaledWidthPx}px`,
        height: `${scaledHeightPx}px`,
      }}
      className={`relative bg-white shadow-[0_18px_48px_rgba(0,0,0,0.65)] select-none shrink-0 ${
        activeTool === 'add_map' ? 'cursor-crosshair' : 'cursor-default'
      }`}
    >
      {/* Pure WYSIWYG SVG Artwork */}
      <div
        data-canvas-bg="true"
        className="w-full h-full pointer-events-none [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />

      {/* Live Snap Alignment Guides */}
      {snapGuideLines.xCenter && (
        <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-[1.5px] bg-[#22c55e]/80 z-20" />
      )}
      {snapGuideLines.yCenter && (
        <div className="pointer-events-none absolute left-0 right-0 top-1/2 h-[1.5px] bg-[#22c55e]/80 z-20" />
      )}

      {/* Interactive Selection & Drag Overlay Boxes */}
      {pageElements.map((el) => {
        const isSel = el.id === selectedElementId;
        const leftPct = (el.xMm / widthMm) * 100;
        const topPct = (el.yMm / heightMm) * 100;
        const widthPct = (el.widthMm / widthMm) * 100;
        const heightPct = (el.heightMm / heightMm) * 100;

        return (
          <div
            key={el.id}
            onPointerDown={(e) => handleElementPointerDown(e, el)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
              width: `${widthPct}%`,
              height: `${heightPct}%`,
              touchAction: 'none',
            }}
            className={`absolute transition-shadow ${
              isSel
                ? activeTool === 'move_extent' && el.type === 'map'
                  ? 'ring-2 ring-amber-400 bg-amber-400/5 z-20 cursor-grab active:cursor-grabbing'
                  : 'ring-2 ring-[#22c55e] bg-[#22c55e]/5 z-20 cursor-move'
                : 'hover:ring-1 hover:ring-sky-400/60 z-10 cursor-pointer'
            }`}
          >
            {isSel && !el.locked && (
              <>
                <span className="pointer-events-none -top-5 left-0 absolute px-1.5 py-0.5 rounded bg-[#0a1220]/90 text-[10px] font-bold text-[#22c55e] whitespace-nowrap shadow">
                  {el.name}
                  {activeTool === 'move_extent' && el.type === 'map' ? ' · Jiid Khariidadda' : ''}
                </span>
                {(['nw', 'ne', 'sw', 'se'] as ResizeHandle[]).map((corner) => {
                  const posClass =
                    corner === 'nw'
                      ? '-top-2 -left-2 cursor-nwse-resize'
                      : corner === 'ne'
                      ? '-top-2 -right-2 cursor-nesw-resize'
                      : corner === 'sw'
                      ? '-bottom-2 -left-2 cursor-nesw-resize'
                      : '-bottom-2 -right-2 cursor-nwse-resize';
                  return (
                    <div
                      key={corner}
                      onPointerDown={(e) => handleResizePointerDown(e, el, corner)}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      style={{ touchAction: 'none' }}
                      className={`absolute w-4 h-4 rounded-full bg-white border-2 border-[#22c55e] shadow-md z-30 ${posClass}`}
                    />
                  );
                })}
              </>
            )}
          </div>
        );
      })}

      {/* Add Map Rectangle Rubber-Band Preview */}
      {drawBox && (
        <div
          style={{
            left: `${(drawBox.x / widthMm) * 100}%`,
            top: `${(drawBox.y / heightMm) * 100}%`,
            width: `${(drawBox.w / widthMm) * 100}%`,
            height: `${(drawBox.h / heightMm) * 100}%`,
          }}
          className="pointer-events-none absolute border-2 border-dashed border-[#22c55e] bg-[#22c55e]/15 z-30"
        >
          <span className="absolute -bottom-6 left-0 px-1.5 py-0.5 rounded bg-[#0a1220] text-[#22c55e] text-[10px] font-mono-numbers font-bold whitespace-nowrap">
            {Math.round(drawBox.w)} × {Math.round(drawBox.h)} mm
          </span>
        </div>
      )}
    </div>
  );
};

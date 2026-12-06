import { useEffect, useState, useMemo } from "react";

export interface VirtualWindowOptions {
  itemCount: number;
  rowHeight: number;
  columns?: number;
  overscanRows?: number;
  threshold?: number;
  enabled?: boolean;
  getScrollElement: () => HTMLElement | null;
  getContainerElement?: () => HTMLElement | null;
  layoutKey?: string;
}

export interface VirtualWindowResult {
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
  isVirtualized: boolean;
}

/**
 * Lightweight scroll windowing hook for large lists and grids.
 * Supports both top-level scroll lists and nested sections (via `getContainerElement`).
 * Uses an estimated viewport height before the first layout measurement so large lists
 * never mount all rows on frame 0, while still falling back to rendering the full slice
 * when below `threshold`, disabled, or when the measured scroll viewport has zero height
 * (e.g. headless DOM tests).
 */
export function useVirtualWindow({
  itemCount,
  rowHeight,
  columns = 1,
  overscanRows = 6,
  threshold = 80,
  enabled = true,
  getScrollElement,
  getContainerElement,
  layoutKey,
}: VirtualWindowOptions): VirtualWindowResult {
  const [scrollTop, setScrollTop] = useState(0);
  const [containerOffsetTop, setContainerOffsetTop] = useState(0);
  // `null` means not measured yet (use estimated height on initial render to avoid mounting all items);
  // `0` means measured in a zero-height viewport (e.g. headless DOM tests) -> fall back to full list.
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  const shouldObserve = enabled && itemCount > threshold && rowHeight > 0 && columns > 0;

  useEffect(() => {
    if (!shouldObserve) {
      setViewportHeight(null);
      setContainerOffsetTop(0);
      return;
    }

    let cleanup: (() => void) | null = null;
    let retryRafId = 0;
    let cancelled = false;

    const attach = (el: HTMLElement) => {
      const measureOffsetTop = () => {
        const container = getContainerElement?.();
        if (!container) return 0;
        return (
          container.getBoundingClientRect().top -
          el.getBoundingClientRect().top +
          el.scrollTop
        );
      };

      const updateMetrics = () => {
        setViewportHeight(el.clientHeight);
        setScrollTop(el.scrollTop);
        setContainerOffsetTop(measureOffsetTop());
      };

      let scrollRafId = 0;
      const onScroll = () => {
        if (scrollRafId) return;
        scrollRafId = requestAnimationFrame(() => {
          scrollRafId = 0;
          setScrollTop(el.scrollTop);
          if (getContainerElement) {
            setContainerOffsetTop(measureOffsetTop());
          }
        });
      };

      updateMetrics();
      el.addEventListener("scroll", onScroll, { passive: true });

      let observer: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(updateMetrics);
        observer.observe(el);
        const container = getContainerElement?.();
        if (container) {
          observer.observe(container);
        }
      }

      cleanup = () => {
        el.removeEventListener("scroll", onScroll);
        observer?.disconnect();
        if (scrollRafId) cancelAnimationFrame(scrollRafId);
      };
    };

    const el = getScrollElement();
    if (el) {
      attach(el);
    } else if (typeof requestAnimationFrame !== "undefined") {
      // If the scroll container ref mounts asynchronously, retry on the next frame;
      // if still missing, disable virtualization rather than stranding a static slice.
      retryRafId = requestAnimationFrame(() => {
        retryRafId = 0;
        if (cancelled) return;
        const retryEl = getScrollElement();
        if (retryEl) {
          attach(retryEl);
        } else {
          setViewportHeight(0);
        }
      });
    } else {
      setViewportHeight(0);
    }

    return () => {
      cancelled = true;
      if (retryRafId) cancelAnimationFrame(retryRafId);
      cleanup?.();
    };
  }, [shouldObserve, getScrollElement, getContainerElement, layoutKey]);

  return useMemo(() => {
    const effectiveViewportHeight =
      viewportHeight === null
        ? typeof window !== "undefined" && window.innerHeight > 0
          ? window.innerHeight
          : rowHeight * 12
        : viewportHeight;

    if (!shouldObserve || effectiveViewportHeight <= 0 || itemCount === 0) {
      return {
        startIndex: 0,
        endIndex: itemCount,
        topSpacerPx: 0,
        bottomSpacerPx: 0,
        isVirtualized: false,
      };
    }

    const safeCols = Math.max(1, columns);
    const totalRows = Math.ceil(itemCount / safeCols);
    const relativeScrollTop = scrollTop - containerOffsetTop;
    const firstVisibleRow = Math.floor(relativeScrollTop / rowHeight);
    const visibleRowCount = Math.ceil(effectiveViewportHeight / rowHeight);

    const startRow = Math.min(totalRows, Math.max(0, firstVisibleRow - overscanRows));
    const endRow = Math.max(
      startRow,
      Math.min(totalRows, firstVisibleRow + visibleRowCount + overscanRows)
    );

    const startIndex = startRow * safeCols;
    const endIndex = Math.min(itemCount, endRow * safeCols);
    const topSpacerPx = startRow * rowHeight;
    const bottomSpacerPx = Math.max(0, (totalRows - endRow) * rowHeight);

    return {
      startIndex,
      endIndex,
      topSpacerPx,
      bottomSpacerPx,
      isVirtualized: true,
    };
  }, [
    shouldObserve,
    viewportHeight,
    scrollTop,
    containerOffsetTop,
    itemCount,
    rowHeight,
    columns,
    overscanRows,
  ]);
}

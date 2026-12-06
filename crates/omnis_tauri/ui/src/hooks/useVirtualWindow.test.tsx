import { describe, it, expect, vi } from "vitest";
import { render, fireEvent, waitFor, act } from "@testing-library/react";
import React, { useCallback, useRef } from "react";
import { useVirtualWindow } from "./useVirtualWindow";

function ParentRefHarness({ itemCount }: { itemCount: number }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const getScrollElement = useCallback(() => scrollRef.current, []);

  return (
    <div ref={scrollRef} data-testid="scroll-parent">
      <ChildWindow itemCount={itemCount} getScrollElement={getScrollElement} />
    </div>
  );
}

function ChildWindow({
  itemCount,
  getScrollElement,
}: {
  itemCount: number;
  getScrollElement: () => HTMLElement | null;
}) {
  const win = useVirtualWindow({
    itemCount,
    rowHeight: 100,
    columns: 2,
    overscanRows: 1,
    threshold: 20,
    getScrollElement,
  });

  return (
    <div
      data-testid="window-state"
      data-start={win.startIndex}
      data-end={win.endIndex}
      data-virtualized={String(win.isVirtualized)}
      data-top={win.topSpacerPx}
      data-bottom={win.bottomSpacerPx}
    />
  );
}

describe("useVirtualWindow", () => {
  it("attaches scroll listener to parent-owned ref and updates slice on scroll", async () => {
    const origClientHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "clientHeight"
    );
    const origRaf = globalThis.requestAnimationFrame;
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 300,
    });
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof requestAnimationFrame;

    try {
      const { getByTestId } = render(<ParentRefHarness itemCount={100} />);
      const scrollEl = getByTestId("scroll-parent");
      const stateEl = getByTestId("window-state");

      expect(stateEl.dataset.virtualized).toBe("true");
      expect(Number(stateEl.dataset.start)).toBe(0);
      expect(Number(stateEl.dataset.end)).toBeLessThan(100);

      act(() => {
        scrollEl.scrollTop = 2000;
        fireEvent.scroll(scrollEl);
      });

      await waitFor(() => {
        expect(Number(stateEl.dataset.start)).toBeGreaterThan(0);
      });
      expect(Number(stateEl.dataset.start)).toBe(38); // (row 20 - 1 overscan) * 2 cols
      expect(Number(stateEl.dataset.end)).toBe(48); // (row 20 + 3 visible + 1 overscan) * 2 cols
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      if (origClientHeight) {
        Object.defineProperty(HTMLElement.prototype, "clientHeight", origClientHeight);
      }
    }
  });

  it("falls back to full list if scroll container never becomes available", async () => {
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof requestAnimationFrame;

    try {
      const getMissingScroll = vi.fn(() => null);
      const { getByTestId } = render(
        <ChildWindow itemCount={100} getScrollElement={getMissingScroll} />
      );
      const stateEl = getByTestId("window-state");

      await waitFor(() => {
        expect(stateEl.dataset.virtualized).toBe("false");
        expect(Number(stateEl.dataset.start)).toBe(0);
        expect(Number(stateEl.dataset.end)).toBe(100);
      });
    } finally {
      globalThis.requestAnimationFrame = origRaf;
    }
  });
});

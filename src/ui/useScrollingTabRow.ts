import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { REDUCED_MOTION_QUERY } from "./FinishEffect";

/** Which ends of a scrolling row have more of it hidden past them. */
export type HiddenEnds = { start: boolean; end: boolean };

/**
 * How far from the row's edge a revealed tab stops, in pixels: clear of the edge fade, so a bit of
 * the next tab shows that the row goes on.
 */
const EDGE_CLEARANCE = 32;

/**
 * Keeps a tab row that scrolls sideways on narrow screens usable: scrolls the tab `selectedTabId`
 * into view, at once on mount and smoothly (unless reduced motion is asked for) on each change,
 * moving only the row and never the page, and reports which ends hide more of the tabs `tabIds`.
 */
export function useScrollingTabRow(
  row: RefObject<HTMLElement | null>,
  selectedTabId: string,
  tabIds: readonly string[],
): HiddenEnds {
  const [hiddenEnds, setHiddenEnds] = useState<HiddenEnds>({ start: false, end: false });
  const mounted = useRef(false);
  const tabIdList = tabIds.join(" ");

  useLayoutEffect(() => {
    const element = row.current;
    const tab = element?.ownerDocument.getElementById(selectedTabId);
    if (!element || !tab) return;
    const smooth = mounted.current && !window.matchMedia?.(REDUCED_MOTION_QUERY).matches;
    mounted.current = true;
    const rowBox = element.getBoundingClientRect();
    const tabBox = tab.getBoundingClientRect();
    const fromStart = tabBox.left - rowBox.left - EDGE_CLEARANCE;
    const pastEnd = tabBox.right - rowBox.right + EDGE_CLEARANCE;
    const by = fromStart < 0 ? fromStart : pastEnd > 0 ? pastEnd : 0;
    // jsdom has no scrollBy.
    if (by !== 0) element.scrollBy?.({ left: by, behavior: smooth ? "smooth" : "auto" });
  }, [row, selectedTabId]);

  useEffect(() => {
    const element = row.current;
    if (!element) return;
    const measure = () => {
      const hiddenWidth = element.scrollWidth - element.clientWidth;
      const scrolled = Math.abs(element.scrollLeft);
      setHiddenEnds((current) => {
        const next = { start: scrolled > 1, end: scrolled < hiddenWidth - 1 };
        return next.start === current.start && next.end === current.end ? current : next;
      });
    };
    measure();
    element.addEventListener("scroll", measure, { passive: true });
    // jsdom has no ResizeObserver.
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    // The tabs too, as a late web font widens them without resizing the row.
    const tabs = tabIdList.split(" ").map((id) => element.ownerDocument.getElementById(id));
    for (const observed of [element, ...tabs]) if (observed) observer?.observe(observed);
    return () => {
      element.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [row, tabIdList]);

  return hiddenEnds;
}

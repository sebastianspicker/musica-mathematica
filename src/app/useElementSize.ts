import { useCallback, useState } from "react";

export type ElementSize = Readonly<{
  width: number;
  /** The `max-height` the styles give the drawing inside, or no limit. */
  room: number;
}>;

/** Width of an element in whole pixels and the height its drawing may take, followed as they change. */
export function useElementSize(initialWidth = 760): readonly [(element: HTMLElement | null) => (() => void) | undefined, ElementSize] {
  const [size, setSize] = useState<ElementSize>({ width: initialWidth, room: Infinity });
  const follow = useCallback((element: HTMLElement | null) => {
    if (!element) return undefined;
    const measure = (): void => {
      const width = element.clientWidth;
      if (width === 0) return;
      const limit = element.firstElementChild ? parseFloat(getComputedStyle(element.firstElementChild).maxHeight) : NaN;
      const room = limit > 0 ? limit : Infinity;
      setSize((current) => (current.width === width && current.room === room ? current : { width, room }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return [follow, size];
}

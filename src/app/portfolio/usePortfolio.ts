import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { LessonDefinition } from "../../curriculum/contracts";
import type { CurriculumRegistry } from "../../curriculum/registry";
import type { StoragePort } from "../../learning/portfolio/schema";
import { createPortfolioStore, type PortfolioSnapshot, type PortfolioStore } from "./portfolioStore";

export type UsePortfolioOptions = Readonly<{
  curriculum: CurriculumRegistry;
  storage: StoragePort | undefined;
  demoMode: boolean;
  /** Lesson named by the location, which takes precedence over the saved active lesson. */
  routedLesson: LessonDefinition | undefined;
}>;

export type PortfolioController = PortfolioSnapshot
  & Omit<PortfolioStore, "getSnapshot" | "subscribe" | "onStorageEvent">
  & Readonly<{ dismissMessage: () => void }>;

/** Connects the portfolio store of this tab to React and to the storage events of other tabs. */
export function usePortfolio({ curriculum, storage, demoMode, routedLesson }: UsePortfolioOptions): PortfolioController {
  const [store] = useState(() => createPortfolioStore({ curriculum, storage, demoMode, lesson: routedLesson }));
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  useEffect(() => {
    const onStorage = (event: StorageEvent): void => { store.onStorageEvent(event.key); };
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener("storage", onStorage); };
  }, [store]);

  return useMemo(() => ({ ...store, ...snapshot, dismissMessage: () => { store.setMessage(null); } }), [snapshot, store]);
}

import type { CurriculumRegistry } from "../../curriculum/registry";
import {
  portfolioBackupStorageKey,
  portfolioStorageKey,
  type StoragePort,
} from "../../learning/portfolio/schema";
import { browserStorage } from "../portfolio/browserStorage";
import { createDemoPortfolio } from "./demoPortfolio";

export const demoPortfolioStorageKey = "musicaMathematica.demo.learning.v2";
const demoPortfolioBackupStorageKey = "musicaMathematica.demo.learning.v2.backup";

/**
 * Gives the hosted demo its own persistent namespace and a deterministic seed.
 * The ordinary portfolio, its copy and the legacy migration key are never exposed.
 */
export function createDemoStorage(
  curriculum: CurriculumRegistry,
  backing: StoragePort | undefined = browserStorage(),
): StoragePort {
  const seed = JSON.stringify(createDemoPortfolio(curriculum));

  return {
    getItem(key) {
      if (key === portfolioBackupStorageKey) return read(backing, demoPortfolioBackupStorageKey);
      if (key !== portfolioStorageKey) return null;
      return read(backing, demoPortfolioStorageKey) ?? seed;
    },
    setItem(key, value) {
      if (key === portfolioBackupStorageKey) write(backing, demoPortfolioBackupStorageKey, value);
      if (key === portfolioStorageKey) write(backing, demoPortfolioStorageKey, value);
    },
    removeItem(key) {
      if (key === portfolioBackupStorageKey) backing?.removeItem(demoPortfolioBackupStorageKey);
      if (key === portfolioStorageKey) backing?.removeItem(demoPortfolioStorageKey);
    },
  };
}

function read(storage: StoragePort | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(storage: StoragePort | undefined, key: string, value: string): void {
  if (!storage) throw new Error("Demo storage backing is unavailable.");
  storage.setItem(key, value);
}

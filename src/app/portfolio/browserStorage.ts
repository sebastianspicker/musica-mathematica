import type { StoragePort } from "../../learning/portfolio/schema";

/** Storage of this browser, or undefined where it is blocked. */
export function browserStorage(): StoragePort | undefined {
  return storageNamed("localStorage");
}

/** Storage of this tab; it survives a reload and ends with the tab. */
export function tabStorage(): StoragePort | undefined {
  return storageNamed("sessionStorage");
}

function storageNamed(name: "localStorage" | "sessionStorage"): StoragePort | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window[name];
  } catch {
    return undefined;
  }
}

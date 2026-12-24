import { useCallback, useEffect, useState } from "react";
import { tabStorage } from "./portfolio/browserStorage";

const storageKey = "musicaMathematica.presentation";

/** Large view for a projector. It survives a reload of the tab and ends with the Escape key. */
export function usePresentationMode(): readonly [boolean, (on: boolean) => void] {
  const [presenting, setState] = useState(() => {
    try {
      return tabStorage()?.getItem(storageKey) === "on";
    } catch {
      return false;
    }
  });
  const setPresenting = useCallback((on: boolean): void => {
    setState(on);
    try {
      if (on) tabStorage()?.setItem(storageKey, "on");
      else tabStorage()?.removeItem(storageKey);
    } catch {
      // The mode then lasts until the page is reloaded.
    }
  }, []);
  useEffect(() => {
    if (!presenting) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      // Escape first closes an open dialog.
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) setPresenting(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("keydown", onKeyDown); };
  }, [presenting, setPresenting]);
  return [presenting, setPresenting];
}

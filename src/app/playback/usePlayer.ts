import { useEffect, useState } from "react";
import { createPlayer, type Player } from "./player";
import { createSoundOutput } from "./soundOutput";

export function usePlayer(duration: number): Player {
  const [player] = useState(() => createPlayer({
    duration,
    output: createSoundOutput(),
    moving: typeof window === "undefined" || !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    clock: {
      now: () => performance.now() / 1000,
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (frame) => { cancelAnimationFrame(frame); },
    },
  }));
  useEffect(() => {
    // A hidden page gets no frames, so sound would run on without its playhead.
    const pauseWhenHidden = (): void => { if (document.hidden) player.pause(); };
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      player.dispose();
    };
  }, [player]);
  return player;
}

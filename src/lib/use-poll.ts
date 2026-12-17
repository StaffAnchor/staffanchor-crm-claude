import { useEffect } from "react";

// Refreshes a header count now and then, but only while the tab is on screen. Every open CRM tab used to ask the
// database every 30 seconds, including the ones nobody was looking at. Coming back to a tab refreshes it at once.
export function usePoll(load: () => void, everyMs: number) {
  useEffect(() => {
    let last = 0;
    const run = () => {
      last = Date.now();
      load();
    };
    const tick = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= everyMs) run();
    };
    const onShow = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= 30_000) run();
    };
    run();
    const timer = setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [load, everyMs]);
}

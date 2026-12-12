"use client";

import { useEffect, useRef, useState } from "react";

// Keep the editor mounted in Home. A real navigation would restore the FEN as
// a game in progress, and incomplete positions don't have a shareable FEN.
export function useSetupSettings(enabled: boolean) {
  const [open, setOpen] = useState(false);
  const entry = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const returnScroll = useRef<number | null>(null);

  function show() {
    if (!enabled || open) return;
    returnScroll.current = window.scrollY;
    window.history.pushState({ setupSettings: true }, "", window.location.href);
    setOpen(true);
  }

  function close() {
    if (window.history.state?.setupSettings) window.history.back();
    else setOpen(false);
  }

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      if (!enabled && event.state?.setupSettings) {
        // A stale Forward entry must not replace the URL of a game already in play.
        window.history.back();
        return;
      }
      setOpen(Boolean(event.state?.setupSettings));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [enabled]);

  useEffect(() => {
    if (open && !enabled) {
      if (window.history.state?.setupSettings) window.history.back();
      return;
    }
    if (open) {
      returnScroll.current ??= window.scrollY;
      window.scrollTo(0, 0);
      back.current?.focus({ preventScroll: true });
      const escape = (event: KeyboardEvent) => {
        if (event.key === "Escape" && !document.querySelector('.coach-panel.open, .donate-overlay')) close();
      };
      // Check for a dialog before its own Escape handler unmounts it.
      window.addEventListener("keydown", escape, true);
      return () => window.removeEventListener("keydown", escape, true);
    }
    if (returnScroll.current !== null) {
      window.scrollTo(0, enabled ? returnScroll.current : 0);
      entry.current?.focus({ preventScroll: true });
      returnScroll.current = null;
    }
  }, [open, enabled]);

  return {
    settingsOpen: enabled && open,
    showSettings: show,
    closeSettings: close,
    entryRef: entry,
    backRef: back,
  };
}

"use client";

import { useEffect } from "react";

/** Registers the offline service worker and asks the browser to keep our data. */
export function AppShell() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    navigator.storage?.persist?.().catch(() => undefined);
  }, []);
  return null;
}

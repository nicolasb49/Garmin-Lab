import { useEffect } from "react";
import { api, today } from "./model";

// The server keeps one entry per view and day. Failing to count must never disturb a view.
const sent = new Set<string>();
export function recordUse(feature: string) {
  const key = today() + feature;
  if (sent.has(key)) return;
  sent.add(key);
  api("usefulness/use", "POST", { feature }).catch(() => sent.delete(key));
}

// Passing through a view is not using it.
export function useRecorded(feature?: string) {
  useEffect(() => {
    if (!feature) return;
    const timer = window.setTimeout(() => recordUse(feature), 5000);
    return () => clearTimeout(timer);
  }, [feature]);
}

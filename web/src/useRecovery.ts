import { useEffect, useState } from "react";
import { api } from "./model";

// Load sensitive data only while its view is open. Never show another day's
// form during a date switch, including when a slow request finishes last.
export function useRecovery<T>(path: string, version: unknown = 0) {
  return useLocalData<T>("recovery/" + path, version);
}

export function useLocalData<T>(path: string | null, version: unknown = 0) {
  const [result, setResult] = useState<{
    path: string;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!path) return;
    let stale = false;
    api<T>(path)
      .then((data) => {
        if (!stale) setResult({ path, data });
      })
      .catch((e) => {
        if (!stale) setResult({ path, error: e.message });
      });
    return () => {
      stale = true;
    };
  }, [path, version]);
  return result?.path === path ? result : { data: undefined, error: undefined };
}

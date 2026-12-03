import { useCallback } from "react";
import type { SrMode } from "@/lib/types";
import { useHydrated, useStoredValue, writeStored } from "@/hooks/useClientStore";

export const SR_MODE_KEY = "stock-sr-mode";

export function useSrMode() {
  const saved = useStoredValue(SR_MODE_KEY);
  const mode: SrMode = saved === "pivot" ? "pivot" : "swing";
  const loaded = useHydrated();
  const setMode = useCallback((next: SrMode) => writeStored(SR_MODE_KEY, next), []);
  return { mode, setMode, loaded };
}

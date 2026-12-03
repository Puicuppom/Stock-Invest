import { useCallback, useMemo } from "react";
import { useHydrated, useStoredValue, writeStored } from "@/hooks/useClientStore";

export const SR_TAG_SETTINGS_KEY = "stock-sr-tag-settings";

export interface SrTagSettings {
  tolerancePercent: number;
}

const DEFAULT_SETTINGS: SrTagSettings = {
  tolerancePercent: 1,
};

const TOLERANCE_OPTIONS = [0.5, 1, 1.5, 2] as const;

const LEGACY_KEY = "stock-sr-alert-settings";

function parseSettings(raw: string | null, legacy: string | null): SrTagSettings {
  try {
    if (!raw) {
      if (legacy) {
        const parsed = JSON.parse(legacy) as { tolerancePercent?: number };
        if (
          typeof parsed.tolerancePercent === "number" &&
          parsed.tolerancePercent > 0
        ) {
          return { tolerancePercent: parsed.tolerancePercent };
        }
      }
      return DEFAULT_SETTINGS;
    }
    const parsed = JSON.parse(raw) as Partial<SrTagSettings>;
    return {
      tolerancePercent:
        typeof parsed.tolerancePercent === "number" &&
        parsed.tolerancePercent > 0
          ? parsed.tolerancePercent
          : DEFAULT_SETTINGS.tolerancePercent,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useSrTagSettings() {
  const raw = useStoredValue(SR_TAG_SETTINGS_KEY);
  const legacy = useStoredValue(LEGACY_KEY);
  const settings = useMemo(() => parseSettings(raw, legacy), [raw, legacy]);
  const loaded = useHydrated();

  const setTolerance = useCallback((tolerancePercent: number) => {
    writeStored(SR_TAG_SETTINGS_KEY, JSON.stringify({ tolerancePercent }));
  }, []);

  return {
    settings,
    loaded,
    setTolerance,
    toleranceOptions: TOLERANCE_OPTIONS,
  };
}

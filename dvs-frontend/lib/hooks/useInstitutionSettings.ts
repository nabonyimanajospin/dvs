"use client";

import { useEffect, useState } from "react";

import { holderLabelPlural as pluralizeHolderLabel, normalizeHolderLabel } from "@/lib/holder-label";
import {
  getInstitutionSettings,
  type InstitutionSettings,
} from "@/lib/services/institutions";

let settingsCache: InstitutionSettings | null = null;
let settingsPromise: Promise<InstitutionSettings> | null = null;

export function clearInstitutionSettingsCache() {
  settingsCache = null;
  settingsPromise = null;
}

export function useInstitutionSettings() {
  const [settings, setSettings] = useState<InstitutionSettings | null>(settingsCache);
  const [loading, setLoading] = useState(!settingsCache);

  useEffect(() => {
    if (settingsCache) {
      setSettings(settingsCache);
      setLoading(false);
      return;
    }

    settingsPromise ??= getInstitutionSettings().then((data) => {
      settingsCache = data;
      return data;
    });

    void settingsPromise
      .then((data) => {
        setSettings(data);
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  }, []);

  const holderLabel = normalizeHolderLabel(settings?.holder_label);
  const holderLabelPlural = pluralizeHolderLabel(settings?.holder_label);

  return { settings, loading, holderLabel, holderLabelPlural };
}

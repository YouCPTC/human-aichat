import {useEffect, useState} from 'react';

const UI_SCALE_KEY = 'directlink_ui_scale_v1';
export const DEFAULT_UI_SCALE = 0.9;

export const UI_SCALE_OPTIONS = [
  {value: 0.8, label: '80%'},
  {value: 0.85, label: '85%'},
  {value: 0.9, label: '90%'},
  {value: 0.95, label: '95%'},
  {value: 1.0, label: '100%'},
  {value: 1.1, label: '110%'},
];

export function loadUiScale(): number {
  try {
    const raw = localStorage.getItem(UI_SCALE_KEY);
    if (!raw) return DEFAULT_UI_SCALE;
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0.75 && num <= 1.2) {
      return Number(num.toFixed(2));
    }
    return DEFAULT_UI_SCALE;
  } catch {
    return DEFAULT_UI_SCALE;
  }
}

export function saveUiScale(scale: number): void {
  try {
    localStorage.setItem(UI_SCALE_KEY, String(scale));
  } catch {
    // ignore storage errors
  }
}

/**
 * Controls root rem font-size so the entire Tailwind UI scales crisply
 * without CSS transform blur or broken viewport/keyboard metrics.
 */
export function useUiScale() {
  const [uiScale, setUiScale] = useState<number>(() => loadUiScale());

  useEffect(() => {
    saveUiScale(uiScale);
    document.documentElement.style.fontSize = `${(16 * uiScale).toFixed(2)}px`;
  }, [uiScale]);

  return {uiScale, setUiScale};
}

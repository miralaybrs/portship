import tr from './tr.json';
import en from './en.json';
import type { Language } from '../core/gameState';
import { PORT_MAP } from '../data/ports';

const DICTS: Record<Language, Record<string, string>> = { tr, en };

let currentLang: Language = 'tr';

export function setLanguage(lang: Language): void {
  currentLang = lang;
  document.documentElement.lang = lang;
}

export function getLanguage(): Language {
  return currentLang;
}

export function t(key: string, params?: Record<string, string | number>): string {
  const dict = DICTS[currentLang] ?? DICTS.tr;
  let text = dict[key] ?? DICTS.tr[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

export function portName(portId: string, lang: Language = currentLang): string {
  const p = PORT_MAP[portId];
  if (!p) return portId;
  return lang === 'en' ? p.nameEn : p.nameTr;
}

export function formatMoney(amount: number, lang: Language = currentLang): string {
  const locale = lang === 'en' ? 'en-US' : 'tr-TR';
  const sign = amount < 0 ? '-' : '';
  const abs = Math.round(Math.abs(amount));
  const formatted = abs.toLocaleString(locale);
  return lang === 'en' ? `${sign}$${formatted}` : `${sign}${formatted} $`;
}

export function formatNumber(val: number, decimals = 0, lang: Language = currentLang): string {
  const locale = lang === 'en' ? 'en-US' : 'tr-TR';
  return val.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatDateDay(day: number, lang: Language = currentLang): string {
  const base = new Date(Date.UTC(2026, 0, 1));
  base.setUTCDate(base.getUTCDate() + Math.max(0, Math.floor(day) - 1));
  const locale = lang === 'en' ? 'en-US' : 'tr-TR';
  return base.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

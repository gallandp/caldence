import { derived, writable } from 'svelte/store';
import { diffDays, type ISODate } from '../core/date';
import type { Settings } from '../core/model';
import de from './de.json';
import en from './en.json';
import { levelParams, levelWords, type LevelWords } from './levels';

export type Locale = 'de' | 'en';
type Params = Record<string, string | number>;

const catalogues: Record<Locale, Record<string, string>> = { de, en };

export function detectLocale(settings?: Settings, languages?: readonly string[]): Locale {
  if (settings) return settings.locale;
  const list = languages ?? (typeof navigator !== 'undefined' ? navigator.languages : []);
  for (const lang of list) {
    const primary = lang.toLowerCase().split('-')[0];
    if (primary === 'de' || primary === 'en') return primary;
  }
  return 'en';
}

/** `fallback` fills placeholders that `params` leaves open (the level names, see `translate`). */
export function t(locale: Locale, key: string, params?: Params, fallback?: Params): string {
  const text = catalogues[locale][key];
  if (text === undefined) return key;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (params && name in params) return String(params[name]);
    if (fallback && name in fallback) return String(fallback[name]);
    return whole;
  });
}

/**
 * Intl formatters are slow to create and big tables format thousands of values (#315 budget):
 * one per locale and options.
 */
const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
function numberFormat(locale: Locale, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `n${locale}${JSON.stringify(options)}`;
  let f = formatters.get(key) as Intl.NumberFormat | undefined;
  if (!f) formatters.set(key, (f = new Intl.NumberFormat(locale, options)));
  return f;
}
function dateFormat(locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `d${locale}${JSON.stringify(options)}`;
  let f = formatters.get(key) as Intl.DateTimeFormat | undefined;
  if (!f) formatters.set(key, (f = new Intl.DateTimeFormat(locale, options)));
  return f;
}

export function formatDisplayDate(locale: Locale, d: ISODate, style: 'short' | 'long'): string {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  const utc = new Date(Date.UTC(y, m - 1, day));
  const options: Intl.DateTimeFormatOptions =
    style === 'short'
      ? { year: 'numeric', month: '2-digit', day: '2-digit' }
      : { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' };
  return dateFormat(locale, { ...options, timeZone: 'UTC' }).format(utc);
}

/**
 * The planning horizon as cost labels name it: "2027, 52 Wo." for a full calendar year,
 * otherwise "01.03.2027–30.05.2027, 13 Wo.".
 */
export function formatHorizon(locale: Locale, horizon: { from: ISODate; to: ISODate }): string {
  const { from, to } = horizon;
  const year = from.slice(0, 4);
  const period =
    from === `${year}-01-01` && to === `${year}-12-31`
      ? year
      : `${formatDisplayDate(locale, from, 'short')}–${formatDisplayDate(locale, to, 'short')}`;
  const n = Math.max(1, Math.round((diffDays(to, from) + 1) / 7));
  return t(locale, n === 1 ? 'horizon.label.one' : 'horizon.label.other', { period, n });
}

export function formatNumber(locale: Locale, n: number, digits: number): string {
  return numberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

/** Euros without cents, in the locale's notation (1.234 € or €1,234). */
export function formatEuro(locale: Locale, n: number): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(n);
}

/** Percent of a fraction (0.5 -> 50%), by default without decimals, in the locale's notation. */
export function formatPercent(locale: Locale, fraction: number, maxDigits = 0): string {
  return numberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  }).format(fraction);
}

export const locale = writable<Locale>(detectLocale());
/** The workspace's names for the two levels; App keeps it in step with settings and locale. */
export const levels = writable<LevelWords>(levelWords(undefined, detectLocale()));
/** The workspace's planning horizon as `formatHorizon` names it; App keeps it in step. */
export const horizonLabel = writable('');
/**
 * Store of a translate function; import as `translate as t` in components and use `$t(key)`.
 * Every text can use the level names as `{levelTeam}`, `{levelTeamsLc}` and so on, and the
 * planning horizon as `{planningHorizon}`, so every long-term cost names its period (#278).
 */
export const translate = derived([locale, levels, horizonLabel], ([$locale, $levels, $horizon]) => {
  const defaults = { ...levelParams($levels), planningHorizon: $horizon };
  return (key: string, params?: Params) => t($locale, key, params, defaults);
});

/** A demand's period compactly (#563): "ab 01.03.2027", "bis 30.06.2027", "01.03.–30.06.2027". */
export function formatPeriod(locale: Locale, p: { from?: ISODate; to?: ISODate }): string {
  const short = (d: ISODate) => formatDisplayDate(locale, d, 'short');
  if (p.from !== undefined && p.to !== undefined)
    return t(locale, 'period.range', { from: short(p.from), to: short(p.to) });
  if (p.from !== undefined) return t(locale, 'period.from', { from: short(p.from) });
  if (p.to !== undefined) return t(locale, 'period.to', { to: short(p.to) });
  return '';
}

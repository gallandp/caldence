import { addDays, formatDate, type ISODate } from './date';

/**
 * An optional period of a demand or an assignment (#563): either end may be missing, both missing
 * is open-ended, as every file without dates.
 */
export interface Period {
  from?: ISODate;
  to?: ISODate;
}

/** Today's date in the viewer's time zone. */
export function today(): ISODate {
  const d = new Date();
  return formatDate(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

export const dated = (p: Period): boolean => p.from !== undefined || p.to !== undefined;

export const covers = (p: Period, date: ISODate): boolean =>
  (p.from === undefined || p.from <= date) && (p.to === undefined || p.to >= date);

/** Whether the period touches the week starting on `monday`. */
export const overlapsWeek = (p: Period, monday: ISODate): boolean =>
  (p.to === undefined || p.to >= monday) && (p.from === undefined || p.from <= addDays(monday, 6));

/** "abgelaufen": the period ended before `on`. */
export const ended = (p: Period, on: ISODate = today()): boolean => p.to !== undefined && p.to < on;

/** The part of `p` inside `outer`; the whole `outer` when they do not meet. */
export function clamp(p: Period, outer: Period): Period {
  const from =
    p.from === undefined
      ? outer.from
      : outer.from === undefined || p.from > outer.from
        ? p.from
        : outer.from;
  const to =
    p.to === undefined ? outer.to : outer.to === undefined || p.to < outer.to ? p.to : outer.to;
  if (from !== undefined && to !== undefined && from > to) return { ...pick(outer) };
  return pick({ from, to });
}

/** The period without missing ends, to spread on an object. */
export function pick(p: Period): Period {
  const out: Period = {};
  if (p.from !== undefined) out.from = p.from;
  if (p.to !== undefined) out.to = p.to;
  return out;
}

/** Sets `target`'s period to `p`, deleting missing ends. */
export function setPeriod(target: Period, p: Period): void {
  delete target.from;
  delete target.to;
  Object.assign(target, pick(p));
}

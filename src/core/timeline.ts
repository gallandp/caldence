import { addDays, diffDays, type ISODate } from './date';
import { contractFte, hoursInTeam } from './line';
import type { Workspace } from './model';

/**
 * The per-person timeline of a line team (#564): one row per person, one bar per assignment over
 * its own period (#563), cut to the visible range, and the load over time as segments. Team
 * memberships without an assignment and area hours count as before (`freeFte`): over the whole
 * range, as open bars.
 */
export interface Range {
  from: ISODate;
  to: ISODate;
}

export interface TimelineBar {
  id: string;
  team: string;
  fte: number;
  from: ISODate;
  to: ISODate;
  /** The assignment runs on before or after the range (or has no end there). */
  openStart: boolean;
  openEnd: boolean;
}

/** A stretch with the same load; `free` below 0 is overbooked. */
export interface TimelineSegment {
  from: ISODate;
  to: ISODate;
  used: number;
  free: number;
}

export interface TimelineRow {
  personId: string;
  name: string;
  contract: number;
  bars: TimelineBar[];
  segments: TimelineSegment[];
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function personTimeline(ws: Workspace, unitId: string, range: Range): TimelineRow[] {
  const hpw = ws.settings.hoursPerWeek;
  const teams = new Map(ws.teams.map((t) => [t.id, t.name]));
  return ws.people
    .filter((p) => p.lineUnitId === unitId)
    .map((p) => {
      const contract = contractFte(ws, p.id);
      const bars: TimelineBar[] = [];
      for (const a of ws.assignments ?? []) {
        if (a.personId !== p.id) continue;
        const from = a.from !== undefined && a.from > range.from ? a.from : range.from;
        const to = a.to !== undefined && a.to < range.to ? a.to : range.to;
        if (from > to) continue;
        bars.push({
          id: a.id,
          team: teams.get(a.teamId) ?? a.teamId,
          fte: a.fte,
          from,
          to,
          openStart: from !== a.from,
          openEnd: to !== a.to,
        });
      }
      const whole = (id: string, team: string, hours: number) =>
        bars.push({ id, team, fte: round2(hours / hpw), ...range, openStart: true, openEnd: true });
      for (const t of ws.teams)
        if (
          t.members.some((m) => m.personId === p.id) &&
          !(ws.assignments ?? []).some((a) => a.personId === p.id && a.teamId === t.id)
        )
          whole(`team:${t.id}`, t.name, hoursInTeam(ws, t, p.id));
      for (const a of ws.areas)
        if (Object.hasOwn(a.memberHours, p.id)) whole(`area:${a.id}`, a.name, a.memberHours[p.id]!);
      bars.sort((x, y) => x.from.localeCompare(y.from) || x.team.localeCompare(y.team));
      const cuts = new Set<ISODate>([range.from]);
      for (const b of bars) {
        cuts.add(b.from);
        if (b.to < range.to) cuts.add(addDays(b.to, 1));
      }
      const starts = [...cuts].sort();
      const segments = starts.map((from, i) => {
        const to = i + 1 < starts.length ? addDays(starts[i + 1]!, -1) : range.to;
        const used = round2(
          bars.reduce((s, b) => (b.from <= from && b.to >= from ? s + b.fte : s), 0),
        );
        return { from, to, used, free: round2(contract - used) };
      });
      return { personId: p.id, name: p.name, contract, bars, segments };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The share of the range before `d`, 0 to 1, for placing bars and ticks. */
export function position(range: Range, d: ISODate): number {
  const total = diffDays(range.to, range.from) + 1;
  return Math.min(1, Math.max(0, diffDays(d, range.from) / total));
}

/** First days of the months inside the range, for the axis. */
export function monthStarts(range: Range): ISODate[] {
  const out: ISODate[] = [];
  let y = Number(range.from.slice(0, 4));
  let m = Number(range.from.slice(5, 7));
  for (;;) {
    const d = `${y}-${String(m).padStart(2, '0')}-01`;
    if (d > range.to) return out;
    if (d >= range.from) out.push(d);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
}

import { isValidDate, isValidTime } from './date';
import { LEVEL_PRESETS } from './levels';
import { BUILT_IN_LINE_LEVELS, DEFAULT_LINE_LEVELS } from './lineLevels';
import { BUILT_IN_PRODUCT_LEVELS, DEFAULT_PRODUCT_LEVELS, TEAM_LEVEL } from './productLevels';
import { inYearRange, latestHorizonEnd, LIMITS } from './limits';
import { migrate } from './migrate';
import { CURRENT_SCHEMA, FORMAT2_SCHEMA_BASE, ORG_UNIT, type Workspace } from './model';
import { validateRegion } from './regionFile';
import { isBuiltinRegion } from './regions';

export type ValidationError = {
  path: string;
  key: string;
  params?: Record<string, string | number>;
};
export type Result<T> = { ok: true; value: T } | { ok: false; errors: ValidationError[] };

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/**
 * Ids are short ASCII tokens. They end up in calendar UIDs and object keys, so line breaks,
 * separators and quotes from a shared file must never get through (security #39).
 */
export const ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
export const isValidId = (v: unknown): v is string => typeof v === 'string' && ID_PATTERN.test(v);

class Checker {
  errors: ValidationError[] = [];

  err(path: string, key: string): void {
    this.errors.push({ path, key });
  }

  obj(v: unknown, path: string): Obj | undefined {
    if (v === undefined) this.err(path, 'error.required');
    else if (!isObj(v)) this.err(path, 'error.type');
    else return v;
    return undefined;
  }

  /** A list; longer than `max` is reported, and the list is still checked item by item. */
  arr(v: unknown, path: string, max?: number): unknown[] | undefined {
    if (v === undefined) this.err(path, 'error.required');
    else if (!Array.isArray(v)) this.err(path, 'error.type');
    else {
      if (max !== undefined && v.length > max) this.err(path, 'error.list.tooLong');
      return v;
    }
    return undefined;
  }

  str(o: Obj, k: string, path: string): void {
    if (o[k] === undefined) this.err(`${path}.${k}`, 'error.required');
    else if (!isStr(o[k])) this.err(`${path}.${k}`, 'error.type');
    else if (o[k].length > LIMITS.textChars) this.err(`${path}.${k}`, 'error.text.tooLong');
  }

  date(o: Obj, k: string, path: string): boolean {
    if (o[k] === undefined) this.err(`${path}.${k}`, 'error.required');
    else if (!isValidDate(o[k])) this.err(`${path}.${k}`, 'error.date.invalid');
    else if (!inYearRange(o[k])) this.err(`${path}.${k}`, 'error.date.range');
    else return true;
    return false;
  }

  time(o: Obj, k: string, path: string): void {
    if (o[k] === undefined) this.err(`${path}.${k}`, 'error.required');
    else if (!isValidTime(o[k])) this.err(`${path}.${k}`, 'error.time.invalid');
  }

  colour(o: Obj, k: string, path: string): void {
    if (o[k] === undefined) this.err(`${path}.${k}`, 'error.required');
    else if (typeof o[k] !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(o[k]))
      this.err(`${path}.${k}`, 'error.colour.invalid');
  }

  /** Number check; `min` is inclusive unless `exclusive` is set, `max` is inclusive; `int` demands an integer. */
  num(
    o: Obj,
    k: string,
    path: string,
    opts: { min?: number; max?: number; exclusive?: boolean; int?: boolean },
  ): void {
    const v = o[k];
    if (v === undefined) return this.err(`${path}.${k}`, 'error.required');
    if (!isNum(v) || (opts.int && !Number.isInteger(v)))
      return this.err(`${path}.${k}`, 'error.number.invalid');
    if (opts.min !== undefined && (opts.exclusive ? v <= opts.min : v < opts.min))
      this.err(`${path}.${k}`, 'error.number.invalid');
    else if (opts.max !== undefined && v > opts.max)
      this.err(`${path}.${k}`, 'error.number.invalid');
  }

  weekday(o: Obj, k: string, path: string): void {
    const v = o[k];
    if (v === undefined) this.err(`${path}.${k}`, 'error.required');
    else if (!isInt(v) || v < 1 || v > 7) this.err(`${path}.${k}`, 'error.weekday.range');
  }

  /** Validates the ids of a list of objects, reporting duplicates; returns the set of ids. */
  ids(list: unknown[], path: string): Set<string> {
    const seen = new Set<string>();
    list.forEach((item, i) => {
      if (!isObj(item)) return;
      const id = item.id;
      if (id === undefined) return this.err(`${path}.${i}.id`, 'error.required');
      if (!isStr(id)) return this.err(`${path}.${i}.id`, 'error.type');
      if (!isValidId(id)) return this.err(`${path}.${i}.id`, 'error.id.invalid');
      if (seen.has(id)) this.err(`${path}.${i}.id`, 'error.id.duplicate');
      seen.add(id);
    });
    return seen;
  }

  each(
    v: unknown,
    path: string,
    fn: (o: Obj, p: string, i: number) => void,
    max?: number,
  ): unknown[] {
    const list = this.arr(v, path, max) ?? [];
    list.forEach((item, i) => {
      const o = this.obj(item, `${path}.${i}`);
      if (o) fn(o, `${path}.${i}`, i);
    });
    return list;
  }

  ref(o: Obj, k: string, path: string, known: Set<string>): void {
    if (o[k] === undefined) this.err(`${path}.${k}`, 'error.required');
    else if (!isStr(o[k]) || !known.has(o[k])) this.err(`${path}.${k}`, 'error.ref.unknown');
  }
}

function checkSettings(c: Checker, v: unknown): void {
  const s = c.obj(v, 'settings');
  if (!s) return;
  const p = 'settings';
  if (s.locale === undefined) c.err('settings.locale', 'error.required');
  else if (s.locale !== 'de' && s.locale !== 'en') c.err('settings.locale', 'error.enum.invalid');
  c.str(s, 'region', p);
  // Any non-empty name loads: a zone this browser does not know is reported where it is used
  // (settings, calendar exchange), so a file or autosave from another browser never fails to load.
  c.str(s, 'timezone', p);
  if (s.workdays === undefined) c.err('settings.workdays', 'error.required');
  else if (Array.isArray(s.workdays) && s.workdays.length === 0)
    c.err('settings.workdays', 'error.workdays.empty');
  else if (
    !Array.isArray(s.workdays) ||
    !s.workdays.every((d) => isInt(d) && d >= 1 && d <= 7) ||
    new Set(s.workdays).size !== s.workdays.length
  )
    c.err('settings.workdays', 'error.weekday.range');
  c.num(s, 'hoursPerWeek', p, { min: 0, exclusive: true, max: LIMITS.hoursPerWeek });
  if (typeof s.skipHolidays !== 'boolean')
    c.err('settings.skipHolidays', s.skipHolidays === undefined ? 'error.required' : 'error.type');

  const h = c.obj(s.horizon, 'settings.horizon');
  if (h) {
    const fromOk = c.date(h, 'from', 'settings.horizon');
    const toOk = c.date(h, 'to', 'settings.horizon');
    if (fromOk && toOk && (h.to as string) < (h.from as string))
      c.err('settings.horizon.to', 'error.horizon.order');
    else if (fromOk && toOk) {
      if ((h.to as string) > latestHorizonEnd(h.from as string))
        c.err('settings.horizon.to', 'error.horizon.tooLong');
    }
  }
  const t = c.obj(s.thresholds, 'settings.thresholds');
  if (t) {
    c.num(t, 'warnFactor', 'settings.thresholds', {
      min: 0,
      exclusive: true,
      max: LIMITS.warnFactor,
    });
    c.num(t, 'maxFte', 'settings.thresholds', { min: 0, exclusive: true, max: LIMITS.maxFte });
    if (t.contextSwitch !== undefined)
      c.num(t, 'contextSwitch', 'settings.thresholds', { min: 2, max: LIMITS.teams, int: true });
  }
  if (s.hourlyRate !== undefined)
    c.num(s, 'hourlyRate', p, { min: 0, exclusive: true, max: LIMITS.hourlyRate });
  checkLineLevels(c, s);
  checkProductLevels(c, s);
  if (s.levelNames !== undefined) {
    const n = c.obj(s.levelNames, 'settings.levelNames');
    if (n && n.preset !== undefined) {
      if (!(LEVEL_PRESETS as readonly unknown[]).includes(n.preset))
        c.err('settings.levelNames.preset', 'error.enum.invalid');
    } else if (n) {
      for (const k of ['area', 'team']) {
        // A level needs a name; an emptied field reads as missing.
        if (typeof n[k] === 'string' && n[k].trim() === '')
          c.err(`settings.levelNames.${k}`, 'error.required');
        else c.str(n, k, 'settings.levelNames');
      }
      // The top level's own name is optional (#313); without it the organisation keeps its word.
      if (n.organisation !== undefined) {
        if (typeof n.organisation === 'string' && n.organisation.trim() === '')
          c.err('settings.levelNames.organisation', 'error.required');
        else c.str(n, 'organisation', 'settings.levelNames');
      }
    }
  }
}

function checkLineLevels(c: Checker, s: Obj): void {
  if (s.lineLevelNames !== undefined) {
    const n = c.obj(s.lineLevelNames, 'settings.lineLevelNames');
    if (n) for (const k of ['group', 'team']) c.str(n, k, 'settings.lineLevelNames');
    if (n?.company !== undefined) c.str(n, 'company', 'settings.lineLevelNames');
  }
  // Own line levels (#408): one or more, own levels named, a company level only at the top.
  if (s.lineLevels === undefined) return;
  const p = 'settings.lineLevels';
  const list = c.arr(s.lineLevels, p, LIMITS.lineLevels);
  if (!list) return;
  if (list.length === 0) c.err(p, 'error.required');
  c.ids(list, p);
  const names = new Set<string>();
  c.each(list, p, (o, q, i) => {
    const builtIn = (BUILT_IN_LINE_LEVELS as readonly unknown[]).includes(o.id);
    if (o.name !== undefined || !builtIn) c.str(o, 'name', q);
    if (isStr(o.name)) {
      const key = o.name.trim().toLowerCase();
      if (!builtIn && key === '') c.err(`${q}.name`, 'error.required');
      if (key !== '' && names.has(key)) c.err(`${q}.name`, 'error.name.duplicate');
      names.add(key);
    }
    if (o.company !== undefined && typeof o.company !== 'boolean')
      c.err(`${q}.company`, 'error.type');
    if (o.company === true && i !== 0) c.err(`${q}.company`, 'error.line.companyLevelTop');
  });
}

/** Own product levels (#541): named, at most LIMITS.productLevels, the last one the team level. */
function checkProductLevels(c: Checker, s: Obj): void {
  if (s.productLevels === undefined) return;
  const p = 'settings.productLevels';
  const list = c.arr(s.productLevels, p, LIMITS.productLevels);
  if (!list) return;
  c.ids(list, p);
  const last = list.at(-1);
  if (!isObj(last) || last.id !== TEAM_LEVEL) c.err(p, 'error.product.teamLevelLast');
  const names = new Set<string>();
  c.each(list, p, (o, q) => {
    const builtIn = (BUILT_IN_PRODUCT_LEVELS as readonly unknown[]).includes(o.id);
    if (o.name !== undefined || !builtIn) c.str(o, 'name', q);
    if (isStr(o.name)) {
      const key = o.name.trim().toLowerCase();
      if (!builtIn && key === '') c.err(`${q}.name`, 'error.required');
      if (key !== '' && names.has(key)) c.err(`${q}.name`, 'error.name.duplicate');
      names.add(key);
    }
  });
}

/** The area level ids of raw settings, top-down (#541): every level above the team level. */
function rawAreaLevels(settings: unknown): string[] {
  const own =
    isObj(settings) && Array.isArray(settings.productLevels) ? settings.productLevels : undefined;
  const list = own && own.length > 0 ? own : DEFAULT_PRODUCT_LEVELS;
  return list.map((l) => (isObj(l) && isStr(l.id) ? l.id : '')).filter((id) => id !== TEAM_LEVEL);
}

/**
 * Nested areas (#541): a parent is a known area, an area's level is a known area level and lower
 * than its parent's, and no area sits inside itself.
 */
function checkAreaNesting(c: Checker, areas: unknown[], settings: unknown): void {
  const levels = rawAreaLevels(settings);
  const byId = new Map<string, Obj>();
  for (const a of areas) if (isObj(a) && isStr(a.id)) byId.set(a.id, a);
  const levelOf = (a: Obj): number =>
    levels.indexOf(isStr(a.level) ? a.level : (levels.at(-1) ?? ''));
  areas.forEach((a, i) => {
    if (!isObj(a)) return;
    const p = `areas.${i}`;
    if (a.level !== undefined && !(isStr(a.level) && levels.includes(a.level)))
      c.err(`${p}.level`, 'error.product.levelUnknown');
    if (a.parentId === undefined) return;
    const above = isStr(a.parentId) ? byId.get(a.parentId) : undefined;
    if (!above) return c.err(`${p}.parentId`, 'error.ref.unknown');
    if (levelOf(above) >= levelOf(a)) c.err(`${p}.level`, 'error.product.levelOrder');
    let depth = 1;
    for (let at: Obj | undefined = above; at;) {
      if (at === a) return c.err(`${p}.parentId`, 'error.product.cycle');
      if (++depth > levels.length + 1) return c.err(`${p}.parentId`, 'error.product.cycle');
      at = isStr(at.parentId) ? byId.get(at.parentId) : undefined;
    }
  });
  // Role links (#338, #584) name a team of the area or of an area below it.
  areas.forEach((a, i) => {
    if (!isObj(a) || !Array.isArray(a.roleLinks)) return;
    const below = new Set<unknown>();
    const queue: Obj[] = [a];
    const seen = new Set<Obj>();
    while (queue.length > 0) {
      const at = queue.shift()!;
      if (seen.has(at)) continue;
      seen.add(at);
      if (Array.isArray(at.teamIds)) for (const id of at.teamIds) below.add(id);
      for (const x of areas)
        if (isObj(x) && isStr(x.parentId) && x.parentId === at.id) queue.push(x);
    }
    a.roleLinks.forEach((l, j) => {
      if (isObj(l) && isStr(l.teamId) && !below.has(l.teamId))
        c.err(`areas.${i}.roleLinks.${j}.teamId`, 'error.ref.unknown');
    });
  });
}

/** The line level ids of raw settings, top-down (#408); the built-in ones without own levels. */
function rawLineLevels(settings: unknown): string[] {
  const own =
    isObj(settings) && Array.isArray(settings.lineLevels) ? settings.lineLevels : undefined;
  const list = own && own.length > 0 ? own : DEFAULT_LINE_LEVELS;
  return list.map((l) => (isObj(l) && isStr(l.id) ? l.id : ''));
}

function checkRule(
  c: Checker,
  v: unknown,
  path: string,
  cycles: Map<string, Set<string>>,
  cadenceDays: number | undefined,
): void {
  const r = c.obj(v, path);
  if (!r) return;
  switch (r.type) {
    case 'weekly':
      c.weekday(r, 'weekday', path);
      break;
    case 'weekdays': {
      const days = r.weekdays;
      if (days === undefined) c.err(`${path}.weekdays`, 'error.required');
      else if (!Array.isArray(days)) c.err(`${path}.weekdays`, 'error.type');
      else if (days.length === 0) c.err(`${path}.weekdays`, 'error.required');
      else if (
        !days.every((d) => isInt(d) && d >= 1 && d <= 7) ||
        new Set(days).size !== days.length
      )
        c.err(`${path}.weekdays`, 'error.enum.invalid');
      break;
    }
    case 'every-n-weeks':
      c.weekday(r, 'weekday', path);
      c.num(r, 'n', path, { min: 1, int: true, max: LIMITS.everyNWeeks });
      c.date(r, 'anchor', path);
      break;
    case 'monthly-nth-weekday':
      c.weekday(r, 'weekday', path);
      if (r.nth === undefined) c.err(`${path}.nth`, 'error.required');
      else if (![1, 2, 3, 4, 5, -1].includes(r.nth as number))
        c.err(`${path}.nth`, 'error.enum.invalid');
      break;
    case 'cadence-day':
      c.num(r, 'day', path, { min: 0, int: true });
      if (cadenceDays !== undefined && isNum(r.day) && r.day >= cadenceDays)
        c.err(`${path}.day`, 'error.number.invalid');
      break;
    case 'cycle-milestone': {
      c.num(r, 'offsetDays', path, {
        int: true,
        min: -LIMITS.offsetDays,
        max: LIMITS.offsetDays,
      });
      c.ref(r, 'cycleId', path, new Set(cycles.keys()));
      const ms = isStr(r.cycleId) ? cycles.get(r.cycleId) : undefined;
      if (ms) c.ref(r, 'milestoneId', path, ms);
      else if (r.milestoneId === undefined) c.err(`${path}.milestoneId`, 'error.required');
      else c.err(`${path}.milestoneId`, 'error.ref.unknown');
      break;
    }
    case 'once':
      c.date(r, 'date', path);
      break;
    default:
      c.err(`${path}.type`, r.type === undefined ? 'error.required' : 'error.enum.invalid');
  }
}

function checkEvent(
  c: Checker,
  e: Obj,
  p: string,
  categoryIds: Set<string>,
  roleIds: Set<string>,
  personIds: Set<string>,
  cycles: Map<string, Set<string>>,
  cadenceDays: number | undefined,
  inArea: boolean,
): void {
  c.str(e, 'name', p);
  c.ref(e, 'categoryId', p, categoryIds);
  checkRule(c, e.rule, `${p}.rule`, cycles, cadenceDays);
  c.time(e, 'time', p);
  c.num(e, 'duration', p, { min: 0, exclusive: true, int: true, max: LIMITS.minutes });
  c.num(e, 'preparation', p, { min: 0, max: 1 });
  if (e.onSite !== undefined) {
    const os = c.obj(e.onSite, `${p}.onSite`);
    if (os) c.num(os, 'travel', `${p}.onSite`, { min: 0, int: true, max: LIMITS.minutes });
  }
  const fromOk = e.from === undefined || c.date(e, 'from', p);
  const toOk = e.to === undefined || c.date(e, 'to', p);
  if (fromOk && toOk && isStr(e.from) && isStr(e.to) && e.to < e.from)
    c.err(`${p}.to`, 'error.period.order');
  if (e.scaling !== undefined) {
    const sc = c.obj(e.scaling, `${p}.scaling`);
    if (sc) {
      const sp = `${p}.scaling`;
      c.num(sc, 'base', sp, { min: 0, max: LIMITS.minutes });
      c.num(sc, 'perUnit', sp, { min: 0, max: LIMITS.minutes });
      c.num(sc, 'grid', sp, { min: 0, exclusive: true, max: LIMITS.minutes });
      c.str(sc, 'assumption', sp);
    }
  }
  const named = new Set<string>();
  c.each(e.participants, `${p}.participants`, (pt, pp) => {
    // A participant is a role or one person invited by name (#285), never both.
    if (pt.personId !== undefined) {
      if (pt.roleId !== undefined) c.err(`${pp}.roleId`, 'error.participant.both');
      if (pt.fromTeams !== undefined) c.err(`${pp}.fromTeams`, 'error.participant.both');
      c.ref(pt, 'personId', pp, personIds);
      if (isStr(pt.personId)) {
        if (named.has(pt.personId)) c.err(`${pp}.personId`, 'error.id.duplicate');
        named.add(pt.personId);
      }
    } else c.ref(pt, 'roleId', pp, roleIds);
    if (pt.share === undefined) c.err(`${pp}.share`, 'error.required');
    else if (!isNum(pt.share) || pt.share <= 0 || pt.share > 1)
      c.err(`${pp}.share`, 'error.share.range');
    // "Role X from every team" exists only in an area, which has teams to invite from.
    if (pt.fromTeams !== undefined && pt.personId === undefined) {
      if (!inArea) c.err(`${pp}.fromTeams`, 'error.fromTeams.team');
      else if (typeof pt.fromTeams !== 'boolean') c.err(`${pp}.fromTeams`, 'error.type');
    }
  });
}

function checkCadence(c: Checker, v: unknown, p: string): number | undefined {
  const cad = c.obj(v, p);
  if (!cad) return undefined;
  if (cad.kind === undefined) c.err(`${p}.kind`, 'error.required');
  else if (!['sprint', 'flow', 'pi'].includes(cad.kind as string))
    c.err(`${p}.kind`, 'error.enum.invalid');
  c.num(cad, 'lengthWeeks', p, { min: 1, int: true, max: LIMITS.lengthWeeks });
  c.date(cad, 'start', p);
  return isNum(cad.lengthWeeks) && Number.isInteger(cad.lengthWeeks) && cad.lengthWeeks >= 1
    ? cad.lengthWeeks * 7
    : undefined;
}

/** Members (person + role, each pair once) and their weekly hours; shared by teams and areas. */
function checkMembers(
  c: Checker,
  t: Obj,
  p: string,
  roleIds: Set<string>,
  personIds: Set<string>,
): void {
  const pairs = new Set<string>();
  c.each(
    t.members,
    `${p}.members`,
    (m, mp) => {
      c.ref(m, 'personId', mp, personIds);
      c.ref(m, 'roleId', mp, roleIds);
      if (isStr(m.personId) && isStr(m.roleId)) {
        const pair = JSON.stringify([m.personId, m.roleId]);
        if (pairs.has(pair)) c.err(mp, 'error.id.duplicate');
        pairs.add(pair);
      }
    },
    LIMITS.membersPerTeam,
  );

  const mh = c.obj(t.memberHours, `${p}.memberHours`);
  if (mh) {
    for (const personId of Object.keys(mh)) {
      const hp = `${p}.memberHours.${personId}`;
      if (!personIds.has(personId)) c.err(hp, 'error.ref.unknown');
      else c.num(mh, personId, `${p}.memberHours`, { min: 0, max: LIMITS.hoursPerWeek });
    }
  }
}

/** Cycles with their milestones, then the events that may point at them. */
function checkCyclesAndEvents(
  c: Checker,
  t: Obj,
  p: string,
  roleIds: Set<string>,
  personIds: Set<string>,
  categoryIds: Set<string>,
  cadenceDays: number | undefined,
  inArea = false,
): void {
  const cycles = new Map<string, Set<string>>();
  const cycleList = c.arr(t.cycles, `${p}.cycles`, LIMITS.cyclesPerTeam) ?? [];
  c.ids(cycleList, `${p}.cycles`);
  c.each(cycleList, `${p}.cycles`, (cy, cp) => {
    c.str(cy, 'name', cp);
    const msList = c.arr(cy.milestones, `${cp}.milestones`, LIMITS.milestonesPerCycle) ?? [];
    const msIds = c.ids(msList, `${cp}.milestones`);
    c.each(msList, `${cp}.milestones`, (m, mp) => {
      c.str(m, 'name', mp);
      c.date(m, 'date', mp);
    });
    if (isStr(cy.id) && !cycles.has(cy.id)) cycles.set(cy.id, msIds);
  });

  const events = c.arr(t.events, `${p}.events`) ?? [];
  c.ids(events, `${p}.events`);
  c.each(events, `${p}.events`, (e, ep) =>
    checkEvent(c, e, ep, categoryIds, roleIds, personIds, cycles, cadenceDays, inArea),
  );
}

/** Overridden context-switch hints (#321): per known person, a team count and maybe a reason. */
function checkContextOverrides(c: Checker, t: Obj, p: string, personIds: Set<string>): void {
  if (t.contextOverrides === undefined) return;
  const path = `${p}.contextOverrides`;
  const o = c.obj(t.contextOverrides, path);
  if (!o) return;
  for (const [personId, v] of Object.entries(o)) {
    const op = `${path}.${personId}`;
    if (!personIds.has(personId)) {
      c.err(op, 'error.ref.unknown');
      continue;
    }
    const entry = c.obj(v, op);
    if (!entry) continue;
    c.num(entry, 'teams', op, { min: 2, max: LIMITS.teams, int: true });
    if (entry.reason !== undefined) {
      if (typeof entry.reason !== 'string') c.err(`${op}.reason`, 'error.type');
      else if (entry.reason.length > LIMITS.textChars) c.err(`${op}.reason`, 'error.text.tooLong');
    }
  }
}

function checkTeam(
  c: Checker,
  t: Obj,
  p: string,
  roleIds: Set<string>,
  personIds: Set<string>,
  categoryIds: Set<string>,
): void {
  c.str(t, 'name', p);
  if (t.templateId !== undefined && typeof t.templateId !== 'string')
    c.err(`${p}.templateId`, 'error.type');

  const cadenceDays = checkCadence(c, t.cadence, `${p}.cadence`);
  checkMembers(c, t, p, roleIds, personIds);
  checkContextOverrides(c, t, p, personIds);

  const a = c.obj(t.assumptions, `${p}.assumptions`);
  if (a) {
    const entries = Object.entries(a);
    if (entries.length > LIMITS.assumptionsPerTeam) c.err(`${p}.assumptions`, 'error.list.tooLong');
    for (const [k, v] of entries) {
      if (k.length > LIMITS.textChars) c.err(`${p}.assumptions`, 'error.text.tooLong');
      if (!isNum(v) || Math.abs(v) > LIMITS.assumptionValue)
        c.err(`${p}.assumptions.${k}`, 'error.number.invalid');
    }
  }

  checkCyclesAndEvents(c, t, p, roleIds, personIds, categoryIds, cadenceDays);
  checkOwnerMode(c, t, p);
}

/** The owner set-up of a team or area (#331): optional, one of three words. */
function checkOwnerMode(c: Checker, u: Obj, p: string): void {
  if (
    u.ownerMode !== undefined &&
    !['both', 'business', 'technical'].includes(u.ownerMode as string)
  )
    c.err(`${p}.ownerMode`, 'error.type');
}

/**
 * The line organisation and staffing (#315): line tree, skill families and skills, companies, the
 * line fields of people, team demands and the assignments that are mirrored into team members.
 */
function checkLine(c: Checker, w: Obj, ids: { roles: Set<string>; people: Set<string> }): void {
  const optList = (k: string, max: number): unknown[] =>
    w[k] === undefined ? [] : (c.arr(w[k], k, max) ?? []);
  /** Ids, and names unique per file regardless of case. */
  const named = (k: string, list: unknown[], extra?: (o: Obj, p: string) => void): Set<string> => {
    const known = c.ids(list, k);
    const names = new Set<string>();
    c.each(list, k, (o, p) => {
      c.str(o, 'name', p);
      if (isStr(o.name)) {
        const key = o.name.trim().toLowerCase();
        if (names.has(key)) c.err(`${p}.name`, 'error.name.duplicate');
        names.add(key);
      }
      extra?.(o, p);
    });
    return known;
  };
  const optRef = (o: Obj, k: string, p: string, known: Set<string>): void => {
    if (o[k] !== undefined) c.ref(o, k, p, known);
  };

  const families = named('skillFamilies', optList('skillFamilies', LIMITS.skillFamilies));
  const skills = named('skills', optList('skills', LIMITS.skills), (o, p) =>
    c.ref(o, 'familyId', p, families),
  );
  const xLevels = named('experienceLevels', optList('experienceLevels', LIMITS.experienceLevels));
  const companies = named('companies', optList('companies', LIMITS.companies));

  const unitList = optList('lineUnits', LIMITS.lineUnits);
  const units = c.ids(unitList, 'lineUnits');
  const parent = new Map<string, string>();
  const levels = rawLineLevels(w.settings);
  const ownLevels =
    isObj(w.settings) && Array.isArray(w.settings.lineLevels) ? w.settings.lineLevels : [];
  const companyLevels = new Set(
    (ownLevels.length > 0 ? ownLevels : DEFAULT_LINE_LEVELS).flatMap((l) =>
      isObj(l) && l.company === true && isStr(l.id) ? [l.id] : [],
    ),
  );
  const lowest = levels.at(-1);
  c.each(unitList, 'lineUnits', (o, p) => {
    c.str(o, 'name', p);
    optRef(o, 'parentId', p, units);
    optRef(o, 'managerPersonId', p, ids.people);
    if (o.leaders !== undefined) {
      const seen = new Set<unknown>();
      c.each(
        o.leaders,
        `${p}.leaders`,
        (l, lp) => {
          // Unknown people are left out when read (`unitLeaders` callers look names up), so a
          // build before #579 that removes a person does not make the file unreadable.
          c.str(l, 'personId', lp);
          if (l.role !== 'lead' && l.role !== 'deputy') c.err(`${lp}.role`, 'error.type');
          if (seen.has(l.personId)) c.err(`${lp}.personId`, 'error.id.duplicate');
          seen.add(l.personId);
        },
        LIMITS.leaders,
      );
    }
    optRef(o, 'skillFamilyId', p, families);
    optRef(o, 'companyId', p, companies);
    if (o.kind !== undefined && !(isStr(o.kind) && levels.includes(o.kind)))
      c.err(`${p}.kind`, 'error.line.levelUnknown');
    // A company sits at the top, below the organisation (#399).
    if (isStr(o.kind) && companyLevels.has(o.kind) && o.parentId !== undefined)
      c.err(`${p}.parentId`, 'error.line.companyTop');
    if (isStr(o.id) && isStr(o.parentId)) parent.set(o.id, o.parentId);
  });
  // A unit chosen on the lowest level has no units below it (#399), and a unit's chosen level is
  // never above its parent's (#408); a level may hold units below units of the same level.
  unitList.forEach((o, i) => {
    if (isObj(o) && isStr(o.parentId)) {
      const above = unitList.find((u) => isObj(u) && u.id === o.parentId);
      if (!isObj(above)) return;
      if (above.kind === lowest) c.err(`lineUnits.${i}.parentId`, 'error.line.teamParent');
      else if (
        isStr(o.kind) &&
        isStr(above.kind) &&
        levels.includes(o.kind) &&
        levels.includes(above.kind) &&
        levels.indexOf(above.kind) > levels.indexOf(o.kind)
      )
        c.err(`lineUnits.${i}.kind`, 'error.line.levelOrder');
    }
  });
  // At most as many levels as the file has, and no cycles: walk up from every unit.
  unitList.forEach((o, i) => {
    if (!isObj(o) || !isStr(o.id)) return;
    let depth = 1;
    for (let at = parent.get(o.id); at !== undefined; at = parent.get(at)) {
      if (at === o.id) return c.err(`lineUnits.${i}.parentId`, 'error.line.cycle');
      if (++depth > levels.length) return c.err(`lineUnits.${i}.parentId`, 'error.line.depth');
    }
  });

  (Array.isArray(w.people) ? w.people : []).forEach((o, i) => {
    if (!isObj(o)) return;
    const p = `people.${i}`;
    // Someone can sit directly at the line's root, e.g. the managing director.
    if (o.lineUnitId !== ORG_UNIT) optRef(o, 'lineUnitId', p, units);
    optRef(o, 'companyId', p, companies);
    if (o.contractFte !== undefined) c.num(o, 'contractFte', p, { min: 0.1, max: 1 });
    if (o.pseudonymous !== undefined) {
      if (o.pseudonymous !== true) c.err(`${p}.pseudonymous`, 'error.type');
      else if (o.lineUnitId === undefined) c.err(`${p}.lineUnitId`, 'error.required');
    }
    if (o.skillIds !== undefined) {
      const seen = new Set<unknown>();
      (c.arr(o.skillIds, `${p}.skillIds`, LIMITS.skills) ?? []).forEach((id, j) => {
        if (!isStr(id) || !skills.has(id)) c.err(`${p}.skillIds.${j}`, 'error.ref.unknown');
        else if (seen.has(id)) c.err(`${p}.skillIds.${j}`, 'error.id.duplicate');
        seen.add(id);
      });
    }
    if (o.skillLevels !== undefined) {
      if (!isObj(o.skillLevels)) c.err(`${p}.skillLevels`, 'error.type');
      else
        for (const [skill, level] of Object.entries(o.skillLevels)) {
          const held = Array.isArray(o.skillIds) && o.skillIds.includes(skill);
          if (!held || !isStr(level) || !xLevels.has(level))
            c.err(`${p}.skillLevels.${skill}`, 'error.ref.unknown');
        }
    }
  });

  (Array.isArray(w.areas) ? w.areas : []).forEach((o, i) => {
    if (isObj(o)) optRef(o, 'skillFamilyId', `areas.${i}`, families);
  });

  const teams = Array.isArray(w.teams) ? w.teams : [];
  // team id -> demand id -> role id and period
  const demands = new Map<string, Map<string, { roleId: string; from?: unknown; to?: unknown }>>();
  /** An optional from/to pair (#563): valid dates, to not before from; true when usable. */
  const period = (o: Obj, p: string): boolean => {
    const okFrom = o.from === undefined || c.date(o, 'from', p);
    const okTo = o.to === undefined || c.date(o, 'to', p);
    if (okFrom && okTo && isStr(o.from) && isStr(o.to) && o.to < o.from)
      c.err(`${p}.to`, 'error.period.order');
    return okFrom && okTo;
  };
  teams.forEach((t, i) => {
    if (!isObj(t) || t.demands === undefined) return;
    const p = `teams.${i}.demands`;
    const list = c.arr(t.demands, p, LIMITS.demandsPerTeam) ?? [];
    c.ids(list, p);
    const own = new Map<string, { roleId: string; from?: unknown; to?: unknown }>();
    c.each(list, p, (d, dp) => {
      optRef(d, 'skillId', dp, skills);
      c.num(d, 'fte', dp, { min: 0, exclusive: true, max: LIMITS.demandFte });
      c.ref(d, 'roleId', dp, ids.roles);
      const ok = period(d, dp);
      if (isStr(d.id) && isStr(d.roleId))
        own.set(d.id, ok ? { roleId: d.roleId, from: d.from, to: d.to } : { roleId: d.roleId });
    });
    if (isStr(t.id)) demands.set(t.id, own);
  });
  const teamById = new Map(teams.flatMap((t) => (isObj(t) && isStr(t.id) ? [[t.id, t]] : [])));

  const teamIds = new Set(teamById.keys());
  const list = optList('assignments', LIMITS.assignments);
  c.ids(list, 'assignments');
  const staffed = new Set<string>();
  c.each(list, 'assignments', (a, p) => {
    c.ref(a, 'personId', p, ids.people);
    c.ref(a, 'teamId', p, teamIds);
    const own = isStr(a.teamId) ? demands.get(a.teamId) : undefined;
    if (a.demandId === undefined) c.err(`${p}.demandId`, 'error.required');
    else if (!isStr(a.demandId) || !own?.has(a.demandId))
      c.err(`${p}.demandId`, 'error.ref.unknown');
    c.num(a, 'fte', p, { min: 0, max: LIMITS.maxFte });
    const d = isStr(a.demandId) ? own?.get(a.demandId) : undefined;
    // An assignment lies within its demand's period (#563).
    if (period(a, p) && d) {
      const from = isStr(a.from) ? a.from : undefined;
      const to = isStr(a.to) ? a.to : undefined;
      if (
        (isStr(d.from) && (from === undefined || from < d.from)) ||
        (isStr(d.to) && (to === undefined || to > d.to))
      )
        c.err(p, 'error.assignment.outsidePeriod');
    }
    if (!isStr(a.personId) || !isStr(a.teamId)) return;
    // One assignment per person and team (v1).
    const pair = JSON.stringify([a.personId, a.teamId]);
    if (staffed.has(pair)) c.err(p, 'error.assignment.duplicate');
    staffed.add(pair);
    // The mirror: the person is a member of the team in the demand's role.
    const roleId = d?.roleId;
    const members = teamById.get(a.teamId)?.members;
    if (
      roleId !== undefined &&
      Array.isArray(members) &&
      !members.some((m) => isObj(m) && m.personId === a.personId && m.roleId === roleId)
    )
      c.err(p, 'error.assignment.notMember');
  });
}

/**
 * An area: like a team without assumptions, with an optional cadence and a list of member teams.
 * `claimed` maps a team id to the area that already lists it, so a team in two areas is reported.
 */
function checkArea(
  c: Checker,
  a: Obj,
  p: string,
  ids: { roles: Set<string>; people: Set<string>; categories: Set<string>; teams: Set<string> },
  claimed: Set<string>,
): void {
  c.str(a, 'name', p);
  if (isStr(a.id) && ids.teams.has(a.id)) c.err(`${p}.id`, 'error.id.duplicate');

  const teamIds = c.arr(a.teamIds, `${p}.teamIds`, LIMITS.teams) ?? [];
  const own = new Set<string>();
  teamIds.forEach((id, i) => {
    const tp = `${p}.teamIds.${i}`;
    if (!isStr(id) || !ids.teams.has(id)) return c.err(tp, 'error.ref.unknown');
    if (own.has(id)) return c.err(tp, 'error.id.duplicate');
    if (claimed.has(id)) return c.err(tp, 'error.area.teamTaken');
    own.add(id);
    claimed.add(id);
  });

  // Area roles a team calls by another name (#338): one link per team and area role.
  if (a.roleLinks !== undefined) {
    const linked = new Set<string>();
    c.each(
      a.roleLinks,
      `${p}.roleLinks`,
      (l, lp) => {
        // A team of this area or of an area below it (#584); checked in checkAreaNesting.
        c.ref(l, 'teamId', lp, ids.teams);
        c.ref(l, 'roleId', lp, ids.roles);
        c.ref(l, 'teamRoleId', lp, ids.roles);
        if (!isStr(l.teamId) || !isStr(l.roleId)) return;
        if (l.roleId === l.teamRoleId) c.err(`${lp}.teamRoleId`, 'error.id.duplicate');
        const key = JSON.stringify([l.teamId, l.roleId]);
        if (linked.has(key)) c.err(lp, 'error.id.duplicate');
        linked.add(key);
      },
      LIMITS.teams * LIMITS.roles,
    );
  }

  const cadenceDays =
    a.cadence === undefined ? undefined : checkCadence(c, a.cadence, `${p}.cadence`);
  checkMembers(c, a, p, ids.roles, ids.people);
  // A cadence-day rule needs a cadence: without one any day is out of range. A broken cadence is
  // reported once, at the cadence, like in a team.
  checkCyclesAndEvents(
    c,
    a,
    p,
    ids.roles,
    ids.people,
    ids.categories,
    a.cadence === undefined ? 0 : cadenceDays,
    true,
  );
  checkOwnerMode(c, a, p);
}

/** Checks imported regions: valid shape, no built-in id, no duplicate id. */
function checkCustomRegions(c: Checker, v: unknown): void {
  const ids = new Set<string>();
  (c.arr(v, 'customRegions', LIMITS.customRegions) ?? []).forEach((r, i) => {
    const p = `customRegions.${i}`;
    const result = validateRegion(r);
    if (!result.ok) {
      for (const e of result.errors) c.err(e.path ? `${p}.${e.path}` : p, e.key);
      return;
    }
    const id = result.value.id;
    if (isBuiltinRegion(id)) c.err(`${p}.id`, 'error.region.builtin');
    else if (ids.has(id)) c.err(`${p}.id`, 'error.region.duplicate');
    else ids.add(id);
  });
}

/** Optional and forward-compatible: only the types are checked, unknown values are ignored on open. */
/**
 * The saved view (Q5) is only a convenience: a malformed one, for example from a hand-edited file,
 * is dropped instead of keeping the file from opening.
 */
function cleanView(w: Record<string, unknown>): void {
  const v = w.view;
  if (v === undefined) return;
  if (!isObj(v)) {
    delete w.view;
    return;
  }
  for (const k of ['unit', 'page', 'areaPage'] as const)
    if (v[k] !== undefined && (typeof v[k] !== 'string' || v[k].length > 64)) delete v[k];
}

export function validate(input: unknown): Result<Workspace> {
  const c = new Checker();
  const w = c.obj(input, '');
  if (!w) return { ok: false, errors: c.errors };

  if (w.schemaVersion !== CURRENT_SCHEMA) {
    const v = w.schemaVersion;
    c.err(
      'schemaVersion',
      typeof v === 'number' && v > CURRENT_SCHEMA
        ? v >= FORMAT2_SCHEMA_BASE
          ? 'error.schema.v2'
          : 'error.schema.newer'
        : 'error.schema.unknown',
    );
  }

  if (w.id === undefined) c.err('id', 'error.required');
  else if (!isStr(w.id)) c.err('id', 'error.type');
  else if (!isValidId(w.id)) c.err('id', 'error.id.invalid');

  checkSettings(c, w.settings);

  const roles = c.arr(w.roles, 'roles', LIMITS.roles) ?? [];
  const roleIds = c.ids(roles, 'roles');
  c.each(roles, 'roles', (r, p) => {
    c.str(r, 'name', p);
    c.colour(r, 'colour', p);
    if (r.owner !== undefined && r.owner !== 'business' && r.owner !== 'technical')
      c.err(`${p}.owner`, 'error.type');
  });

  const people = c.arr(w.people, 'people', LIMITS.people) ?? [];
  const personIds = c.ids(people, 'people');
  c.each(people, 'people', (o, p) => {
    c.str(o, 'name', p);
  });

  const cats = c.arr(w.categories, 'categories', LIMITS.categories) ?? [];
  const categoryIds = c.ids(cats, 'categories');
  c.each(cats, 'categories', (o, p) => {
    c.str(o, 'name', p);
    c.colour(o, 'colour', p);
  });

  const teams = c.arr(w.teams, 'teams', LIMITS.teams) ?? [];
  const areas = c.arr(w.areas, 'areas', LIMITS.areas) ?? [];
  const count = (list: unknown[]): number =>
    list.reduce<number>(
      (n, t) => n + (isObj(t) && Array.isArray(t.events) ? t.events.length : 0),
      0,
    );
  const teamEvents = count(teams);
  // The limit is for teams and areas together; name the list that pushed it over.
  if (teamEvents > LIMITS.events) c.err('teams', 'error.list.tooLong');
  else if (teamEvents + count(areas) > LIMITS.events) c.err('areas', 'error.list.tooLong');
  const teamIds = c.ids(teams, 'teams');
  c.each(teams, 'teams', (t, p) => checkTeam(c, t, p, roleIds, personIds, categoryIds));

  c.ids(areas, 'areas');
  const claimed = new Set<string>();
  const known = { roles: roleIds, people: personIds, categories: categoryIds, teams: teamIds };
  c.each(areas, 'areas', (a, p) => checkArea(c, a, p, known, claimed));
  checkAreaNesting(c, areas, w.settings);

  if (w.organisation !== undefined) {
    const o = c.obj(w.organisation, 'organisation');
    // An emptied name reads as missing; the app removes the entry instead (renameOrganisation).
    if (o && typeof o.name === 'string' && o.name.trim() === '')
      c.err('organisation.name', 'error.required');
    else if (o) c.str(o, 'name', 'organisation');
  }

  // The line's own root name (#417); an emptied one reads as missing, like the organisation's.
  if (w.lineName !== undefined) {
    if (!isStr(w.lineName)) c.err('lineName', 'error.type');
    else if (w.lineName.trim() === '') c.err('lineName', 'error.required');
    else if (w.lineName.length > LIMITS.textChars) c.err('lineName', 'error.text.tooLong');
  }

  checkLine(c, w, { roles: roleIds, people: personIds });

  // An unknown settings.region still loads (no holidays); Settings flags it, like an unknown zone.
  checkCustomRegions(c, w.customRegions);
  cleanView(w);

  if (c.errors.length > 0) return { ok: false, errors: c.errors };
  return { ok: true, value: input as Workspace };
}

export function loadWorkspace(text: string): Result<Workspace> {
  if (text.length > LIMITS.fileChars)
    return { ok: false, errors: [{ path: '', key: 'error.file.tooLarge' }] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, errors: [{ path: '', key: 'error.file.json' }] };
  }
  // A template file (see template.ts) is not a workspace; say where it belongs.
  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    (parsed as Record<string, unknown>).kind === 'caldence-template'
  )
    return { ok: false, errors: [{ path: 'kind', key: 'file.error.isTemplate' }] };
  const m = migrate(parsed);
  if (!m.ok) return { ok: false, errors: [{ path: 'schemaVersion', key: m.key }] };
  return validate(m.value);
}

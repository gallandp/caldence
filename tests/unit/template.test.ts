import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA, emptyWorkspace } from '../../src/core/model';
import {
  applyTemplate,
  areaRoleIds,
  loadTemplate,
  teamToTemplate,
  templateStart,
  validateTemplate,
  type Template,
} from '../../src/core/template';
import { BUILTIN_TEMPLATES, builtinTemplate } from '../../src/data/templates';
import { exampleWorkspace } from '../../src/data/examples';
import { occurrences } from '../../src/core/recurrence';
import { workspaceIndex } from '../../src/core/views';
import { addDays, weekday } from '../../src/core/date';

const IDS = ['scrum', 'kanban', 'safe'] as const;
const LOCALES = ['de', 'en'] as const;

function stripText(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripText);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v)
        .filter(([k]) => k !== 'name' && k !== 'description')
        .map(([k, x]) => [k, stripText(x)]),
    );
  }
  return v;
}

const noIds = (events: unknown[]): unknown =>
  JSON.parse(JSON.stringify(events, (k, v) => (k === 'id' ? undefined : v)));

describe('built-in templates', () => {
  for (const id of IDS)
    for (const loc of LOCALES) {
      it(`${id}.${loc} is valid`, () => {
        const t = BUILTIN_TEMPLATES[id][loc];
        expect(validateTemplate(structuredClone(t)).ok).toBe(true);
        expect(builtinTemplate(id, loc)).toBe(t);
        expect(t.id).toBe(id);
      });
    }
  for (const id of IDS)
    it(`${id}: de and en differ only in text`, () => {
      expect(stripText(BUILTIN_TEMPLATES[id].de)).toEqual(stripText(BUILTIN_TEMPLATES[id].en));
    });
});

describe('applyTemplate', () => {
  const scrum = BUILTIN_TEMPLATES.scrum.en;

  it('adds one team, roles, categories and events and shifts the cadence', () => {
    const r = applyTemplate(emptyWorkspace('2027-02-10'), scrum, {
      name: 'Alpha',
      today: '2027-02-10',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [ws, teamId] = r.value;
    expect(ws.teams).toHaveLength(1);
    expect(ws.roles).toHaveLength(3);
    expect(ws.categories).toHaveLength(2);
    const team = ws.teams[0]!;
    expect(team.id).toBe(teamId);
    expect(team.name).toBe('Alpha');
    expect(team.templateId).toBe('scrum');
    expect(team.events).toHaveLength(5);
    expect(team.members).toEqual([]);
    expect(team.memberHours).toEqual({});
    expect(team.cadence.start).toBe('2027-02-15');
  });

  it('keeps the start when today is already that weekday', () => {
    const r = applyTemplate(emptyWorkspace('2027-02-15'), scrum, {
      name: 'A',
      today: '2027-02-15',
    });
    expect(r.ok && r.value[0].teams[0]!.cadence.start).toBe('2027-02-15');
  });

  it('reuses roles and categories when applied twice', () => {
    const first = applyTemplate(emptyWorkspace('2027-02-10'), scrum, {
      name: 'A',
      today: '2027-02-10',
    });
    if (!first.ok) throw new Error('first');
    const second = applyTemplate(first.value[0], scrum, { name: 'B', today: '2027-02-10' });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const ws = second.value[0];
    expect(ws.teams).toHaveLength(2);
    expect(ws.roles).toHaveLength(3);
    expect(ws.categories).toHaveLength(2);
    expect(ws.teams[1]!.id).not.toBe(ws.teams[0]!.id);
  });

  it('matches existing roles by trimmed, case-insensitive name and remaps references', () => {
    const base = emptyWorkspace('2027-02-10');
    base.roles.push({ id: 'x', name: '  product owner ', colour: '#112233' });
    const r = applyTemplate(base, scrum, { name: 'A', today: '2027-02-10' });
    if (!r.ok) throw new Error('apply');
    const ws = r.value[0];
    expect(ws.roles).toHaveLength(3);
    const planning = ws.teams[0]!.events.find((e) => e.name === 'Sprint Planning')!;
    expect(planning.participants.some((p) => p.roleId === 'x')).toBe(true);
  });

  it('SAFe creates a Release Train area above the team with the PI events', () => {
    const safe = BUILTIN_TEMPLATES.safe.en;
    const r = applyTemplate(emptyWorkspace('2027-02-10'), safe, {
      name: 'ART',
      today: '2027-02-10',
    });
    if (!r.ok) throw new Error('apply');
    const [ws, teamId] = r.value;
    expect(ws.settings.levelNames).toEqual({ preset: 'train' });
    expect(ws.areas).toHaveLength(1);
    const area = ws.areas[0]!;
    const team = ws.teams[0]!;
    expect(team.id).toBe(teamId);
    expect(area.id).not.toBe(team.id);
    expect(area.name).toBe('Release Train');
    expect(area.teamIds).toEqual([teamId]);
    expect(area.members).toEqual([]);
    expect(area.memberHours).toEqual({});
    expect(area.cadence).toEqual({ kind: 'pi', lengthWeeks: 10, start: '2027-02-15' });
    expect(team.cadence).toEqual({ kind: 'sprint', lengthWeeks: 2, start: '2027-02-15' });
    expect(area.cycles[0]!.milestones.map((m) => m.date)).toEqual(['2027-04-22', '2027-04-26']);
    expect(team.cycles).toEqual([]);

    const roleName = (id: string) => ws.roles.find((x) => x.id === id)!.name;
    expect(area.events.map((e) => e.name)).toEqual([
      'PI Planning day 1',
      'PI Planning day 2',
      'ART Sync',
      'System Demo',
      'Inspect & Adapt',
      'PI Planning preparation',
    ]);
    expect(team.events.map((e) => e.name)).toEqual([
      'Iteration Planning',
      'Team Sync',
      'Iteration Review',
      'Iteration Retrospective',
    ]);
    // Area roles are invited as themselves, team roles "from every team".
    const areaRoles = new Set(['Release Train Engineer', 'Product Management']);
    for (const e of area.events)
      for (const p of e.participants)
        expect((p as { fromTeams?: boolean }).fromTeams, `${e.name}/${roleName(p.roleId!)}`).toBe(
          areaRoles.has(roleName(p.roleId!)) ? undefined : true,
        );
    // RTE and Product Management are no longer stuffed into the team.
    for (const e of team.events)
      for (const p of e.participants) expect(areaRoles.has(roleName(p.roleId!))).toBe(false);
    for (const e of [...team.events, ...area.events])
      if (e.rule.type === 'every-n-weeks')
        expect(e.rule.anchor).toBe(
          ['Iteration Review', 'Iteration Retrospective', 'System Demo'].includes(e.name)
            ? '2027-02-22'
            : '2027-02-15',
        );
  });

  it('SAFe puts a second team into the same area, in step with its increments', () => {
    const safe = BUILTIN_TEMPLATES.safe.en;
    const first = applyTemplate(emptyWorkspace('2027-02-10'), safe, {
      name: 'A',
      today: '2027-02-10',
    });
    if (!first.ok) throw new Error('first');
    const second = applyTemplate(first.value[0], safe, { name: 'B', today: '2027-03-03' });
    if (!second.ok) throw new Error('second');
    const [ws, teamId] = second.value;
    expect(ws.areas).toHaveLength(1);
    expect(ws.areas[0]!.teamIds).toEqual([ws.teams[0]!.id, teamId]);
    expect(ws.areas[0]!.events).toHaveLength(6);
    expect(ws.teams[1]!.cadence.start).toBe('2027-04-26');
    expect(ws.roles).toHaveLength(5);
  });

  it('SAFe starts a joining team with the first increment on or after today', () => {
    const safe = BUILTIN_TEMPLATES.safe.en;
    const first = applyTemplate(emptyWorkspace('2027-02-10'), safe, {
      name: 'A',
      today: '2027-02-10',
    });
    if (!first.ok) throw new Error('first');
    // Area starts 2027-02-15 with 10-week increments: the next one after 2027-05-01 is 2027-07-05.
    const r = applyTemplate(first.value[0], safe, { name: 'B', today: '2027-05-01' });
    expect(r.ok && r.value[0].teams[1]!.cadence.start).toBe('2027-07-05');
    const exact = applyTemplate(first.value[0], safe, { name: 'C', today: '2027-04-26' });
    expect(exact.ok && exact.value[0].teams[1]!.cadence.start).toBe('2027-04-26');
  });

  it('SAFe takes the empty Release Train again after its teams were removed', () => {
    const safe = BUILTIN_TEMPLATES.safe.en;
    const first = applyTemplate(emptyWorkspace('2027-02-10'), safe, {
      name: 'A',
      today: '2027-02-10',
    });
    if (!first.ok) throw new Error('first');
    const ws = first.value[0];
    ws.teams = [];
    ws.areas[0]!.teamIds = [];
    const r = applyTemplate(ws, safe, { name: 'B', today: '2027-02-10' });
    if (!r.ok) throw new Error('second');
    expect(r.value[0].areas).toHaveLength(1);
    expect(r.value[0].areas[0]!.teamIds).toEqual([r.value[1]]);
  });

  it('counts as area roles only those the area invites as themselves', () => {
    const safe = structuredClone(BUILTIN_TEMPLATES.safe.en);
    safe.roles.push({ id: 'r-arch', name: 'Architect', colour: '#334155' });
    safe.area!.events[0]!.participants.push({
      roleId: 'r-arch',
      share: 1,
      fromTeams: true,
    } as never);
    expect([...areaRoleIds(safe)].sort()).toEqual(['r-pm', 'r-rte']);
    expect(areaRoleIds(BUILTIN_TEMPLATES.scrum.en).size).toBe(0);
  });

  it('SAFe keeps level names the workspace already has', () => {
    const base = emptyWorkspace('2027-02-10');
    base.settings.levelNames = { preset: 'department' };
    const r = applyTemplate(base, BUILTIN_TEMPLATES.safe.en, { name: 'A', today: '2027-02-10' });
    expect(r.ok && r.value[0].settings.levelNames).toEqual({ preset: 'department' });
  });

  it('Scrum and Kanban create no area', () => {
    for (const id of ['scrum', 'kanban'] as const) {
      expect(BUILTIN_TEMPLATES[id].en.area).toBeUndefined();
      const r = applyTemplate(emptyWorkspace('2027-02-10'), BUILTIN_TEMPLATES[id].en, {
        name: 'A',
        today: '2027-02-10',
      });
      expect(r.ok && r.value[0].areas).toEqual([]);
    }
  });

  for (const loc of LOCALES)
    it(`SAFe.${loc}: review and retrospective first fall in the iteration's second week`, () => {
      const r = applyTemplate(emptyWorkspace('2027-02-10'), BUILTIN_TEMPLATES.safe[loc], {
        name: 'ART',
        today: '2027-02-10',
      });
      if (!r.ok) throw new Error('apply');
      const ws = r.value[0];
      const team = ws.teams[0]!;
      const start = team.cadence.start;
      const occ = occurrences(team, ws.settings, workspaceIndex(ws));
      const ids = ['e-itreview', 'e-itretro'];
      for (const id of ids) {
        const first = occ.find((o) => o.eventId === id)!;
        expect(first, id).toBeDefined();
        // Second week of the first 2-week iteration, still on Friday.
        expect(first.date, id).toBe(addDays(start, 11));
        expect(weekday(first.date), id).toBe(5);
        const second = occ.filter((o) => o.eventId === id)[1]!;
        expect(second.date, id).toBe(addDays(start, 25));
      }
      const planning = occ.find((o) => o.eventId === 'e-itplan')!;
      expect(planning.date).toBe(start);
    });

  it('does not mutate its inputs', () => {
    const ws = emptyWorkspace('2027-02-10');
    const before = JSON.stringify(ws);
    const tBefore = JSON.stringify(scrum);
    applyTemplate(ws, scrum, { name: 'A', today: '2027-02-10' });
    expect(JSON.stringify(ws)).toBe(before);
    expect(JSON.stringify(scrum)).toBe(tBefore);
  });
});

describe('teamToTemplate', () => {
  const example = exampleWorkspace();
  const opts = { id: 'mine', name: 'Mine', description: 'My team' };

  it('contains no personal data and validates', () => {
    const t = teamToTemplate(example, 'team-alpha', opts);
    const json = JSON.stringify(t);
    for (const p of example.people) expect(json).not.toContain(p.name);
    expect(t).not.toHaveProperty('people');
    expect(t.team).not.toHaveProperty('members');
    expect(t.team).not.toHaveProperty('memberHours');
    expect(t.team).not.toHaveProperty('id');
    expect(validateTemplate(structuredClone(t)).ok).toBe(true);
    const usedCats = new Set(example.teams[0]!.events.map((e) => e.categoryId));
    expect(t.categories.map((c) => c.id).sort()).toEqual([...usedCats].sort());
  });

  it('round-trips through applyTemplate', () => {
    const t = teamToTemplate(example, 'team-alpha', opts);
    const start = example.teams[0]!.cadence.start;
    const r = applyTemplate(emptyWorkspace(start), t, { name: 'Copy', today: start });
    if (!r.ok) throw new Error('apply');
    const copy = r.value[0].teams[0]!;
    const orig = example.teams[0]!;
    const resolve = (ws: typeof example, e: (typeof orig.events)[number]): unknown => ({
      ...e,
      id: undefined,
      categoryId: ws.categories.find((c) => c.id === e.categoryId)!.name,
      participants: e.participants.map((p) => ({
        share: p.share,
        role: ws.roles.find((x) => x.id === p.roleId)!.name,
      })),
    });
    expect(copy.events.map((e) => noIds([resolve(r.value[0], e)]))).toEqual(
      orig.events.map((e) => noIds([resolve(example, e)])),
    );
  });
});

describe('teamToTemplate with an area (#246)', () => {
  const start = '2026-11-09';
  const safe = () => {
    const tpl = builtinTemplate('safe', 'en');
    const r = applyTemplate(emptyWorkspace(start), tpl, { name: 'ART Team', today: start });
    if (!r.ok) throw new Error('apply');
    const [ws, teamId] = r.value;
    // People and hours that must never reach the template.
    ws.people.push({ id: 'p-lea', name: 'Lea Secret' });
    ws.areas[0]!.members.push({ personId: 'p-lea', roleId: ws.roles[0]!.id });
    ws.areas[0]!.memberHours['p-lea'] = 8;
    ws.settings.levelNames = { preset: 'train' };
    return { ws, teamId };
  };
  const opts = { id: 'mine', name: 'Mine', description: '' };

  it('writes the area part with its meetings, roles and level names, but no people', () => {
    const { ws, teamId } = safe();
    const t = teamToTemplate(ws, teamId, opts);
    const area = ws.areas[0]!;
    expect(t.area?.name).toBe(area.name);
    expect(t.area?.cadence).toEqual(area.cadence);
    expect(t.area?.events.map((e) => e.name)).toEqual(area.events.map((e) => e.name));
    expect(t.area?.events.some((e) => e.participants.some((p) => p.fromTeams))).toBe(
      area.events.some((e) => e.participants.some((p) => p.fromTeams)),
    );
    expect(t.area?.levelNames).toEqual({ preset: 'train' });
    const roles = new Set(t.roles.map((r) => r.id));
    for (const e of t.area!.events)
      for (const p of e.participants) expect(roles).toContain(p.roleId);
    const cats = new Set(t.categories.map((c) => c.id));
    for (const e of t.area!.events) expect(cats).toContain(e.categoryId);
    const json = JSON.stringify(t);
    expect(json).not.toContain('Lea Secret');
    expect(t.area).not.toHaveProperty('members');
    expect(t.area).not.toHaveProperty('memberHours');
    expect(t.area).not.toHaveProperty('teamIds');
    expect(t.area).not.toHaveProperty('id');
    expect(validateTemplate(structuredClone(t)).ok).toBe(true);
  });

  it('round-trips: applying creates the area with the team, a second time joins it', () => {
    const { ws, teamId } = safe();
    const t = teamToTemplate(ws, teamId, opts);
    const first = applyTemplate(emptyWorkspace(start), t, { name: 'One', today: start });
    if (!first.ok) throw new Error('apply 1');
    const [ws1, one] = first.value;
    expect(ws1.areas).toHaveLength(1);
    expect(ws1.areas[0]!.name).toBe(ws.areas[0]!.name);
    expect(ws1.areas[0]!.teamIds).toEqual([one]);
    expect(ws1.areas[0]!.events.map((e) => e.name)).toEqual(ws.areas[0]!.events.map((e) => e.name));
    expect(ws1.settings.levelNames).toEqual({ preset: 'train' });
    const second = applyTemplate(ws1, t, { name: 'Two', today: start });
    if (!second.ok) throw new Error('apply 2');
    const [ws2, two] = second.value;
    expect(ws2.areas).toHaveLength(1);
    expect(ws2.areas[0]!.teamIds).toEqual([one, two]);
  });

  it('round-trips an area without its own cadence and a meeting on an area milestone', () => {
    const { ws, teamId } = safe();
    const area = ws.areas[0]!;
    delete area.cadence;
    area.events = area.events.filter((e) => e.rule.type !== 'cadence-day');
    area.cycles.push({
      id: 'cy',
      name: 'Release',
      milestones: [{ id: 'm', name: 'Go', date: start }],
    });
    area.events.push({
      ...structuredClone(area.events[0]!),
      id: 'ev-go',
      name: 'Go/No-Go',
      rule: { type: 'cycle-milestone', cycleId: 'cy', milestoneId: 'm', offsetDays: -1 },
    });
    const t = teamToTemplate(ws, teamId, opts);
    // The format needs an area cadence: the team's stands in.
    expect(t.area?.cadence).toEqual(ws.teams.find((x) => x.id === teamId)!.cadence);
    const r = applyTemplate(emptyWorkspace(start), t, { name: 'One', today: start });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const copy = r.value[0].areas[0]!;
    const release = copy.cycles.find((c) => c.name === 'Release');
    expect(release?.milestones[0]?.name).toBe('Go');
    expect(copy.events.find((e) => e.name === 'Go/No-Go')?.rule).toMatchObject({
      type: 'cycle-milestone',
      cycleId: release!.id,
    });
  });

  it('writes no area for a team without one', () => {
    const t = teamToTemplate(exampleWorkspace(), 'team-alpha', opts);
    expect(t).not.toHaveProperty('area');
  });
});

describe('wrong files', () => {
  const tpl = (): Record<string, unknown> => structuredClone(BUILTIN_TEMPLATES.scrum.en) as never;
  const keys = (r: ReturnType<typeof loadTemplate>): string[] =>
    r.ok ? [] : r.errors.map((e) => e.key);

  it('rejects a workspace file as not a template', () => {
    expect(keys(loadTemplate(JSON.stringify(exampleWorkspace())))).toContain(
      'template.error.notTemplate',
    );
  });
  it('rejects settings', () => {
    expect(keys(validateTemplate({ ...tpl(), settings: {} }))).toContain(
      'template.error.notTemplate',
    );
  });
  it('rejects people and members', () => {
    expect(keys(validateTemplate({ ...tpl(), people: [] }))).toContain('template.error.personal');
    const t = tpl();
    (t.team as Record<string, unknown>).members = [];
    expect(keys(validateTemplate(t))).toContain('template.error.personal');
  });
  it('rejects newer schema and bad JSON', () => {
    expect(keys(loadTemplate(JSON.stringify({ ...tpl(), schemaVersion: 99 })))).toEqual([
      'error.schema.newer',
    ]);
    expect(keys(loadTemplate('{nope'))).toEqual(['error.file.json']);
  });
  it('maps error paths to team.', () => {
    const t = tpl();
    (t.team as { events: { time: string }[] }).events[0]!.time = 'x';
    const r = validateTemplate(t);
    expect(!r.ok && r.errors[0]!.path).toBe('team.events.0.time');
  });
  it('checks an area and maps its error paths to area.', () => {
    const safe = (): Record<string, unknown> => structuredClone(BUILTIN_TEMPLATES.safe.en) as never;
    type A = { events: { time: string }[]; cadence?: unknown; levelNames?: unknown };
    const errs = (t: Record<string, unknown>) => {
      const r = validateTemplate(t);
      return r.ok ? [] : r.errors.map((e) => `${e.path} ${e.key}`);
    };
    let t = safe();
    (t.area as A).events[0]!.time = 'x';
    expect(errs(t)[0]).toMatch(/^area\.events\.0\.time /);
    t = safe();
    delete (t.area as A).cadence;
    expect(errs(t)).toContain('area.cadence error.required');
    t = safe();
    (t.area as A).levelNames = { preset: 'nope' };
    expect(errs(t)).toContain('area.levelNames.preset error.enum.invalid');
    t = safe();
    t.area = 5;
    expect(errs(t)).toContain('area error.type');
    t = safe();
    (t.area as Record<string, unknown>).members = [];
    expect(errs(t)).toEqual(['area.members template.error.personal']);
    t = safe();
    (t.area as Record<string, unknown>).teamIds = [];
    expect(errs(t)).toEqual(['area.teamIds template.error.notTemplate']);
  });
  it('rejects ids with line breaks or other unsafe characters (security #39)', () => {
    const t = tpl();
    t.id = 'scrum\r\nX-INJECT:1';
    (t.team as { events: { id: string }[] }).events[0]!.id = 'e\nBEGIN:VEVENT';
    const r = validateTemplate(t);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors).toContainEqual({ path: 'id', key: 'error.id.invalid' });
    expect(!r.ok && r.errors).toContainEqual({ path: 'team.events.0.id', key: 'error.id.invalid' });
  });
  it('rejects areas', () => {
    expect(keys(validateTemplate({ ...tpl(), areas: [] }))).toContain('template.error.notTemplate');
  });

  it('rejects customRegions', () => {
    expect(keys(validateTemplate({ ...tpl(), customRegions: [] }))).toContain(
      'template.error.notTemplate',
    );
  });
  it('applies a schema 2 template without picking up customRegions', () => {
    const t = { ...tpl(), schemaVersion: 2 };
    const r = validateTemplate(t);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.value).not.toHaveProperty('customRegions');
    const applied = applyTemplate(emptyWorkspace('2026-11-09'), r.value, {
      name: 'Team',
      today: '2026-11-09',
    });
    expect(applied.ok).toBe(true);
  });
  it('exports templates with the current schema and no customRegions', () => {
    const t = teamToTemplate(exampleWorkspace(), 'team-alpha', {
      id: 'x',
      name: 'X',
      description: '',
    });
    expect(t.schemaVersion).toBe(CURRENT_SCHEMA);
    expect(t).not.toHaveProperty('customRegions');
  });
  it('accepts a template as loaded text', () => {
    const r: ReturnType<typeof loadTemplate> = loadTemplate(JSON.stringify(tpl()));
    expect(r.ok).toBe(true);
    const v: Template | undefined = r.ok ? r.value : undefined;
    expect(v?.kind).toBe('caldence-template');
  });
});

describe('template limits (security #41)', () => {
  it('rejects text above 5 MB before parsing it', () => {
    const r = loadTemplate(`{"x":"${'a'.repeat(5 * 1024 * 1024)}"}`);
    expect(!r.ok && r.errors).toEqual([{ path: '', key: 'error.file.tooLarge' }]);
  });
  it('rejects a description above 2000 characters', () => {
    const t = structuredClone(BUILTIN_TEMPLATES.scrum.en) as unknown as Record<string, unknown>;
    t.description = 'x'.repeat(2001);
    const r = validateTemplate(t);
    expect(!r.ok && r.errors).toContainEqual({ path: 'description', key: 'error.text.tooLong' });
  });
});

describe('templateStart', () => {
  it('names the date the Scrum cadence starts on when the picked day is not a Monday', () => {
    const scrum = builtinTemplate('scrum', 'en');
    const ws = emptyWorkspace('2026-11-17');
    // Tuesday 17 Nov 2026 moves to Monday 23 Nov 2026, as applyTemplate does.
    expect(templateStart(ws, scrum, '2026-11-17')).toEqual({ start: '2026-11-23' });
    expect(templateStart(ws, scrum, '2026-11-23')).toEqual({ start: '2026-11-23' });
    const r = applyTemplate(ws, scrum, { name: 'A', today: '2026-11-17' });
    expect(r.ok && r.value[0].teams[0]!.cadence.start).toBe('2026-11-23');
  });

  it('names the area a joining SAFe team keeps in step with', () => {
    const safe = BUILTIN_TEMPLATES.safe.en;
    const first = applyTemplate(emptyWorkspace('2027-02-10'), safe, {
      name: 'A',
      today: '2027-02-10',
    });
    if (!first.ok) throw new Error('first');
    const area = first.value[0].areas[0]!.name;
    expect(templateStart(first.value[0], safe, '2027-05-01')).toEqual({
      start: '2027-07-05',
      area,
    });
  });
});

describe('applyTemplateToTeam (empty product)', () => {
  it('gives a team without meetings the template meetings and keeps its id and name', async () => {
    const { applyTemplateToTeam } = await import('../../src/core/template');
    const { addTeam } = await import('../../src/core/edit');
    const [ws, id] = addTeam(emptyWorkspace('2027-02-10'), 'Orbit', '2027-02-10');
    const scrum = builtinTemplate('scrum', 'en');
    const r = applyTemplateToTeam(ws, scrum, id, '2027-02-10');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.teams).toHaveLength(1);
    const team = r.value.teams[0]!;
    expect(team.id).toBe(id);
    expect(team.name).toBe('Orbit');
    expect(team.events.length).toBe(scrum.team.events.length);
    expect(r.value.categories.length).toBeGreaterThan(0);
    expect(r.value.areas).toHaveLength(0);
  });

  it('refuses a team that already has meetings', async () => {
    const { applyTemplateToTeam } = await import('../../src/core/template');
    const scrum = builtinTemplate('scrum', 'en');
    const made = applyTemplate(emptyWorkspace('2027-02-10'), scrum, {
      name: 'A',
      today: '2027-02-10',
    });
    if (!made.ok) throw new Error('setup');
    const [ws, id] = made.value;
    expect(applyTemplateToTeam(ws, scrum, id, '2027-02-10').ok).toBe(false);
  });
});

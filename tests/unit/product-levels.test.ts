import { describe, expect, it } from 'vitest';
import valid from '../fixtures/valid-workspace.json';
import {
  holders,
  unitLoadIds,
  unitTeamIds,
  type Area,
  type Team,
  type Workspace,
} from '../../src/core/model';
import { addArea, removeArea } from '../../src/core/edit';
import { setAreaParent, setProductLevels } from '../../src/core/productEdit';
import { areaPath, teamAreas, teamsBelow } from '../../src/core/productLevels';
import { capacity } from '../../src/core/load';
import { scopeUnits } from '../../src/core/views';
import { validate } from '../../src/core/validate';

const area = (id: string, name: string, teamIds: string[], more: Partial<Area> = {}): Area => ({
  id,
  name,
  teamIds,
  members: [],
  memberHours: {},
  cycles: [],
  events: [],
  ...more,
});

/**
 * Portfolio "Norden" (pf) holds the train "Kestrel" (tr) with Team A and Team B; Team C sits
 * directly in the portfolio. Levels: portfolio › train › team.
 */
function nested(): Workspace {
  const ws = structuredClone(valid) as unknown as Workspace;
  const a = ws.teams[0]!;
  const b: Team = { ...structuredClone(a), id: 't2', name: 'Team B' };
  const c: Team = { ...structuredClone(a), id: 't3', name: 'Team C' };
  b.members = [{ personId: 'p1', roleId: 'r1' }];
  c.members = [];
  ws.teams.push(b, c);
  ws.settings.productLevels = [
    { id: 'pl1', name: 'Portfolio' },
    { id: 'pl2', name: 'Train' },
    { id: 'team' },
  ];
  ws.areas = [
    area('pf', 'Norden', ['t3'], { level: 'pl1' }),
    area('tr', 'Kestrel', [a.id, 't2'], { level: 'pl2', parentId: 'pf' }),
  ];
  return ws;
}

describe('nested areas (#541)', () => {
  it('a nested file is valid', () => {
    const v = validate(nested());
    expect(v.ok ? [] : v.errors).toEqual([]);
  });

  it('an area stands for every team below it', () => {
    const ws = nested();
    const pf = ws.areas[0]!;
    expect(teamsBelow(ws, pf).sort()).toEqual(['t1', 't2', 't3']);
    expect(unitTeamIds(ws, 'pf').sort()).toEqual(['t1', 't2', 't3']);
    expect(unitTeamIds(ws, 'tr')).toEqual(['t1', 't2']);
    expect(unitLoadIds(ws, 'pf').sort()).toEqual(['pf', 't1', 't2', 't3', 'tr']);
    expect(unitLoadIds(ws, 'tr').sort()).toEqual(['t1', 't2', 'tr']);
  });

  it('a selected area brings the meetings of the areas below it, never those above', () => {
    const ws = nested();
    expect(scopeUnits(ws, { teamId: 'pf' }).map((u) => u.id)).toEqual(
      expect.arrayContaining(['pf', 'tr']),
    );
    expect(scopeUnits(ws, { teamId: 'tr' }).map((u) => u.id)).not.toContain('pf');
  });

  it('"from every team" at an upper level reaches every team below it', () => {
    const ws = nested();
    const p = { roleId: 'r1', fromTeams: true, share: 1 } as const;
    expect(holders(ws, 'pf', p)).toContain('p1');
  });

  it('paths and chains go up through the levels', () => {
    const ws = nested();
    expect(teamAreas(ws, 't1').map((a) => a.id)).toEqual(['tr', 'pf']);
    expect(areaPath(ws, 't1').map((a) => a.name)).toEqual(['Norden', 'Kestrel']);
    expect(areaPath(ws, 'tr').map((a) => a.name)).toEqual(['Norden']);
  });

  it('the validator refuses cycles, wrong level order and unknown levels', () => {
    const cyc = nested();
    cyc.areas[0]!.parentId = 'tr';
    expect(validate(cyc).ok).toBe(false);
    const order = nested();
    order.areas[1]!.level = 'pl1';
    expect(validate(order).ok).toBe(false);
    const unknown = nested();
    unknown.areas[1]!.level = 'nope';
    expect(validate(unknown).ok).toBe(false);
    const teamNotLast = nested();
    teamNotLast.settings.productLevels!.reverse();
    expect(validate(teamNotLast).ok).toBe(false);
  });

  it('a file without levels and nesting stays valid and unchanged', () => {
    const ws = structuredClone(valid) as unknown as Workspace;
    expect(validate(ws).ok).toBe(true);
  });

  it('setProductLevels keeps every area on its level and refuses removing a used level', () => {
    const ws = structuredClone(valid) as unknown as Workspace;
    ws.areas = [area('a1', 'Hafen', [ws.teams[0]!.id])];
    const r = setProductLevels(ws, [
      { id: 'pl1', name: 'Portfolio' },
      { id: 'area' },
      { id: 'team' },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.areas[0]!.level).toBe('area');
    expect(setProductLevels(r.value, [{ id: 'pl1', name: 'Portfolio' }, { id: 'team' }]).ok).toBe(
      false,
    );
  });

  it('setAreaParent nests an area and refuses an area inside itself', () => {
    const ws = nested();
    expect(setAreaParent(ws, 'pf', 'tr').ok).toBe(false);
    const top = setAreaParent(ws, 'tr', undefined);
    expect(top.ok && top.value.areas[1]!.parentId).toBe(undefined);
  });

  it('addArea can create an area inside another; removing an area lifts its children', () => {
    const ws = nested();
    const r = addArea(ws, 'Osprey', [], { parentId: 'pf', level: 'pl2' });
    expect(r.ok).toBe(true);
    const out = removeArea(ws, 'pf');
    expect(out.areas.map((a) => [a.id, a.parentId])).toEqual([['tr', undefined]]);
  });

  it('an upper area counts the area hours of the areas below it, never the other way', () => {
    const ws = nested();
    ws.areas[1]!.memberHours = { p1: 4 };
    ws.areas[1]!.members = [{ personId: 'p1', roleId: 'r1' }];
    const inTrain = capacity(ws, 'p1', 'tr');
    expect(capacity(ws, 'p1', 'pf')).toBe(inTrain);
    ws.areas[0]!.memberHours = { p1: 2 };
    expect(capacity(ws, 'p1', 'pf')).toBe(inTrain + 2);
    expect(capacity(ws, 'p1', 'tr')).toBe(inTrain);
  });
});

describe('nested areas in the matrix and the export (#541)', () => {
  it('matrix columns group by the chosen product level', async () => {
    const { buildMatrix } = await import('../../src/core/matrix');
    const ws = nested();
    const own = buildMatrix(ws, 'pf', 'product');
    expect(own.groups.map((g) => g.area?.id)).toEqual(['pf', 'tr']);
    const top = buildMatrix(ws, 'pf', 'product', '', 'pl1');
    expect(top.groups.map((g) => [g.area?.id, g.columns.length])).toEqual([['pf', 3]]);
  });

  it('the structure export has one column per area level', async () => {
    const { structureSheets } = await import('../../src/core/structureSheets');
    const ws = nested();
    const sheets = structureSheets(ws, {
      t: (k) => k,
      repeats: () => '',
      percent: (n) => String(n),
      levelWord: (id) => ({ pl1: 'Portfolio', pl2: 'Train' })[id] ?? id,
    });
    expect(sheets[0]!.columns.slice(0, 3)).toEqual(['Portfolio', 'Train', 'xlsx.col.team']);
    const teamA = sheets[0]!.rows.find((r) => r[2] === ws.teams[0]!.name)!;
    expect(teamA.slice(0, 2)).toEqual(['Norden', 'Kestrel']);
    const teamC = sheets[0]!.rows.find((r) => r[2] === 'Team C')!;
    expect(teamC.slice(0, 2)).toEqual(['Norden', null]);
  });
});

describe('templates into an upper level (#541)', () => {
  it('a SAFe template creates its train inside an existing portfolio', async () => {
    const { applyTemplate } = await import('../../src/core/template');
    const { BUILTIN_TEMPLATES } = await import('../../src/data/templates');
    const { emptyWorkspace } = await import('../../src/core/model');
    let ws = emptyWorkspace('2027-01-04');
    const lv = setProductLevels(ws, [
      { id: 'pl1', name: 'Portfolio' },
      { id: 'area' },
      { id: 'team' },
    ]);
    expect(lv.ok).toBe(true);
    if (!lv.ok) return;
    const pf = addArea(lv.value, 'Norden', [], { level: 'pl1' });
    expect(pf.ok).toBe(true);
    if (!pf.ok) return;
    [ws] = pf.value;
    const r = applyTemplate(ws, BUILTIN_TEMPLATES.safe.en, {
      name: 'Star',
      today: '2027-01-04',
      inArea: pf.value[1],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const train = r.value[0].areas.find((a) => a.teamIds.includes(r.value[1]))!;
    expect(train.parentId).toBe(pf.value[1]);
    expect(train.members).toEqual([]);
  });
});

describe('teamsBelow cache (#541)', () => {
  it('notices edits in place anywhere in the area list', () => {
    const ws = nested();
    const pf = ws.areas[0]!;
    expect(teamsBelow(ws, pf).length).toBe(3);
    ws.areas.push(area('x', 'Extra', ['tx']));
    ws.teams.push({ ...structuredClone(ws.teams[0]!), id: 'tx', name: 'X' });
    expect(teamsBelow(ws, pf)).not.toContain('tx');
    ws.areas[2]!.parentId = 'pf';
    expect(teamsBelow(ws, pf)).toContain('tx');
    ws.areas[2]!.teamIds.push('t9');
    expect(teamsBelow(ws, pf)).toContain('t9');
    ws.areas[1] = { ...ws.areas[1]!, teamIds: ['t1'] };
    expect(teamsBelow(ws, pf)).not.toContain('t2');
  });
});

describe('role links into nested areas (#584)', () => {
  function linked() {
    const ws = nested();
    ws.roles.push({ id: 'r-dev', name: 'Developer', colour: '#555555' });
    ws.teams[0]!.members.push({ personId: 'p1', roleId: 'r-dev' });
    ws.areas[0]!.roleLinks = [{ teamId: ws.teams[0]!.id, roleId: 'r1', teamRoleId: 'r-dev' }];
    return ws;
  }

  it('an upper area links a role of a team in an area below it', () => {
    const ws = linked();
    const v = validate(ws);
    expect(v.ok ? [] : v.errors).toEqual([]);
    expect(holders(ws, 'pf', { roleId: 'r1', fromTeams: true, share: 1 })).toContain('p1');
  });

  it('a link to a team outside the area is refused', () => {
    const ws = linked();
    ws.areas[1]!.roleLinks = [{ teamId: 't3', roleId: 'r1', teamRoleId: 'r-dev' }];
    expect(validate(ws).ok).toBe(false);
  });

  it('moving the nested area out drops the link', () => {
    const r = setAreaParent(linked(), 'tr', undefined);
    expect(r.ok && r.value.areas[0]!.roleLinks).toBeFalsy();
  });
});

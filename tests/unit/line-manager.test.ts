import { describe, expect, it } from 'vitest';
import valid from '../fixtures/valid-workspace.json';
import { forgetPerson } from '../../src/core/line';
import { addLineUnit, managerByName, updateLineUnit } from '../../src/core/lineEdit';
import { unitLeaders, type LineLeader, type Workspace } from '../../src/core/model';
import { validate } from '../../src/core/validate';

const base = (): Workspace => structuredClone(valid) as unknown as Workspace;

describe('managerByName (#578)', () => {
  it('reuses a person with the same name, ignoring case and spaces', () => {
    const ws = base();
    const p = ws.people[0]!;
    const [out, id] = managerByName(ws, `  ${p.name.toUpperCase()} `, 'x');
    expect(id).toBe(p.id);
    expect(out.people).toHaveLength(ws.people.length);
  });

  it('adds a new person to the line unit when nobody has the name', () => {
    const added = addLineUnit(base(), 'Kestrel');
    if (!added.ok) throw new Error('add failed');
    const [ws, unitId] = added.value;
    const [out, id] = managerByName(ws, ' Mira Holt ', unitId);
    expect(out.people.at(-1)).toEqual({ id, name: 'Mira Holt', lineUnitId: unitId });
    expect(out.people).toHaveLength(ws.people.length + 1);
  });

  it('keeps the current manager when someone else has the same name', () => {
    const ws = base();
    const a = ws.people[0]!;
    ws.people.push({ id: 'p-twin', name: a.name });
    expect(managerByName(ws, a.name, 'x', 'p-twin')[1]).toBe('p-twin');
    expect(managerByName(ws, a.name, 'x')[1]).toBe(a.id);
  });

  it('returns no one for a blank name', () => {
    const ws = base();
    expect(managerByName(ws, '  ', 'x')).toEqual([ws, undefined]);
  });
});

describe('leaders of a line unit (#579)', () => {
  const twoPeople = () => {
    const ws = base();
    ws.people.push({ id: 'p-dep', name: 'Ines Varga' }, { id: 'p-co', name: 'Tomas Reek' });
    const added = addLineUnit(ws, 'Kestrel');
    if (!added.ok) throw new Error('add failed');
    return added.value;
  };

  it('reads an older file with only a manager as one lead', () => {
    expect(unitLeaders({ id: 'u', name: 'U', managerPersonId: 'p1' })).toEqual([
      { personId: 'p1', role: 'lead' },
    ]);
    expect(unitLeaders({ id: 'u', name: 'U' })).toEqual([]);
  });

  it('stores several leads and deputies and keeps the first lead as manager', () => {
    const [ws, id] = twoPeople();
    const lead = ws.people[0]!.id;
    const leaders: LineLeader[] = [
      { personId: 'p-dep', role: 'deputy' },
      { personId: lead, role: 'lead' },
      { personId: 'p-co', role: 'lead' },
    ];
    const r = updateLineUnit(ws, id, { leaders });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const unit = r.value.lineUnits!.find((u) => u.id === id)!;
    expect(unit.leaders).toEqual(leaders);
    expect(unit.managerPersonId).toBe(lead);
  });

  it('refuses an unknown person, a wrong role and the same person twice', () => {
    const [ws, id] = twoPeople();
    const bad = structuredClone(ws);
    const unit = bad.lineUnits!.find((u) => u.id === id)!;
    unit.leaders = [
      { personId: 'nobody', role: 'lead' },
      { personId: 'p-co', role: 'lead' },
      { personId: 'p-dep', role: 'boss' as 'lead' },
      { personId: 'p-dep', role: 'deputy' },
    ];
    const v = validate(bad);
    expect(v.ok).toBe(false);
    const keys = v.ok ? [] : v.errors.map((e) => e.key);
    expect(keys).toEqual(expect.arrayContaining(['error.type', 'error.id.duplicate']));
    expect(keys).not.toContain('error.ref.unknown');
  });

  it('drops a removed person from the leaders and moves the manager on', () => {
    const [ws, id] = twoPeople();
    const r = updateLineUnit(ws, id, {
      leaders: [
        { personId: 'p-co', role: 'lead' },
        { personId: 'p-dep', role: 'lead' },
      ],
    });
    if (!r.ok) throw new Error('update failed');
    const out = structuredClone(r.value);
    forgetPerson(out, 'p-co');
    const unit = out.lineUnits!.find((u) => u.id === id)!;
    expect(unitLeaders(unit)).toEqual([{ personId: 'p-dep', role: 'lead' }]);
    expect(unit.leaders).toBeUndefined();
    expect(unit.managerPersonId).toBe('p-dep');
  });

  it('follows a manager changed by an older build and keeps the others', () => {
    expect(
      unitLeaders({
        id: 'u',
        name: 'U',
        managerPersonId: 'p9',
        leaders: [
          { personId: 'p1', role: 'lead' },
          { personId: 'p2', role: 'deputy' },
        ],
      }),
    ).toEqual([
      { personId: 'p9', role: 'lead' },
      { personId: 'p1', role: 'lead' },
      { personId: 'p2', role: 'deputy' },
    ]);
  });

  it('changing only the manager keeps the deputies, and a person twice is a lead once', () => {
    const [ws, id] = twoPeople();
    const lead = ws.people[0]!.id;
    const r1 = updateLineUnit(ws, id, {
      leaders: [
        { personId: 'p-dep', role: 'deputy' },
        { personId: lead, role: 'lead' },
        { personId: 'p-dep', role: 'lead' },
      ],
    });
    if (!r1.ok) throw new Error('update failed');
    expect(r1.value.lineUnits!.find((u) => u.id === id)!.leaders).toEqual([
      { personId: 'p-dep', role: 'lead' },
      { personId: lead, role: 'lead' },
    ]);
    const r2 = updateLineUnit(r1.value, id, { managerPersonId: 'p-co' });
    if (!r2.ok) throw new Error('update failed');
    const unit = r2.value.lineUnits!.find((u) => u.id === id)!;
    expect(unit.managerPersonId).toBe('p-co');
    expect(unit.leaders).toEqual([
      { personId: 'p-co', role: 'lead' },
      { personId: lead, role: 'lead' },
    ]);
  });
});

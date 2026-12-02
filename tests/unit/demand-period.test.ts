import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/valid-workspace.json';
import type { Workspace } from '../../src/core/model';
import { addDemand, openOver, updateDemand } from '../../src/core/demand';
import {
  assign,
  freeFte,
  setAssignmentFte,
  setAssignmentPeriod,
  unassign,
} from '../../src/core/line';
import { clamp, ended } from '../../src/core/period';
import { openDemands } from '../../src/core/staffing';
import { productStaffing } from '../../src/core/staffingMap';
import { validate } from '../../src/core/validate';

const ok = <T>(r: { ok: true; value: T } | { ok: false; errors: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
};

/** One product "Lumen" with a Kotlin demand of 1 FTE from March to June 2027, and Anna. */
function ws(period: { from?: string; to?: string } = { from: '2027-03-01', to: '2027-06-30' }) {
  const w = structuredClone(fixture) as unknown as Workspace;
  w.settings.horizon = { from: '2027-01-01', to: '2027-12-31' };
  w.people.push({ id: 'anna', name: 'Anna', skillIds: ['k'] });
  w.skillFamilies = [{ id: 'f', name: 'Mobile' }];
  w.skills = [{ id: 'k', name: 'Kotlin', familyId: 'f' }];
  w.teams = [
    { ...structuredClone(w.teams[0]!), id: 'lumen', name: 'Lumen', members: [], memberHours: {} },
  ];
  w.areas = [];
  const [out] = ok(
    addDemand(w, 'lumen', { skillId: 'k', fte: 1, roleId: w.roles[0]!.id, ...period }),
  );
  return out;
}

describe('demand periods (#563)', () => {
  it('keeps a file without dates as today', () => {
    const [w] = ok(assign(ws({}), { personId: 'anna', teamId: 'lumen', demandId: 'd1', fte: 0.5 }));
    expect(w.assignments![0]).not.toHaveProperty('from');
    expect(freeFte(w, 'anna')).toBe(0.5);
    expect(openOver(w.teams[0]!.demands![0]!, w.assignments!, '2027-01-04')).toEqual({ open: 0.5 });
    expect(productStaffing(w, w.teams[0]!).demand).toBe(1);
  });

  it('validates the order and keeps assignments within the demand', () => {
    const w = ws();
    w.teams[0]!.demands![0]!.to = '2027-02-01';
    expect(validate(w).ok).toBe(false);
    const [v] = ok(assign(ws(), { personId: 'anna', teamId: 'lumen', demandId: 'd1', fte: 1 }));
    v.assignments![0]!.from = '2027-01-01';
    expect(validate(v).ok).toBe(false);
    expect(clamp({ from: '2027-01-01' }, { from: '2027-03-01', to: '2027-06-30' })).toEqual({
      from: '2027-03-01',
      to: '2027-06-30',
    });
  });

  it('gives an assignment the demand period and frees the person outside it', () => {
    const w = ok(assign(ws(), { personId: 'anna', teamId: 'lumen', demandId: 'd1', fte: 1 }))[0];
    expect(w.assignments![0]).toMatchObject({ from: '2027-03-01', to: '2027-06-30' });
    expect(freeFte(w, 'anna', { from: '2027-01-04', to: '2027-01-31' })).toBe(1);
    expect(freeFte(w, 'anna', { from: '2027-01-04', to: '2027-12-31' })).toBe(0);
    expect(freeFte(w, 'anna', { from: '2027-07-01' })).toBe(1);
  });

  it('changes the period of an existing assignment (#581)', () => {
    const w = ok(assign(ws(), { personId: 'anna', teamId: 'lumen', demandId: 'd1', fte: 1 }))[0];
    const later = ok(setAssignmentPeriod(w, 'as1', { from: '2027-05-01', to: '2027-05-31' }));
    expect(later.assignments![0]).toMatchObject({ from: '2027-05-01', to: '2027-05-31' });
    expect(freeFte(later, 'anna', { from: '2027-03-01', to: '2027-03-31' })).toBe(1);
    expect(w.assignments![0]!.from).toBe('2027-03-01');
    // Empty ends take the demand's dates.
    expect(ok(setAssignmentPeriod(later, 'as1', {})).assignments![0]).toMatchObject({
      from: '2027-03-01',
      to: '2027-06-30',
    });
    expect(setAssignmentPeriod(w, 'as1', { from: '2027-05-01', to: '2027-04-01' }).ok).toBe(false);
    expect(setAssignmentPeriod(w, 'as1', { from: '2027-02-01' }).ok).toBe(false);
    expect(setAssignmentPeriod(w, 'nope', {}).ok).toBe(false);
  });

  it('changes the FTE of an assignment and removes it (#601)', () => {
    const w = ok(assign(ws(), { personId: 'anna', teamId: 'lumen', demandId: 'd1', fte: 1 }))[0];
    const less = ok(setAssignmentFte(w, 'as1', 0.4));
    expect(less.assignments![0]!.fte).toBe(0.4);
    expect(less.assignments![0]).toMatchObject({ from: '2027-03-01', to: '2027-06-30' });
    expect(setAssignmentFte(w, 'as1', 0).ok).toBe(false);
    expect(setAssignmentFte(w, 'nope', 0.5).ok).toBe(false);
    const gone = unassign(less, 'as1');
    expect(gone.assignments).toEqual([]);
    expect(
      gone.teams.find((t) => t.id === 'lumen')!.members.some((m) => m.personId === 'anna'),
    ).toBe(false);
  });

  it('moves assignments that follow the demand when its period changes', () => {
    const w = ok(assign(ws(), { personId: 'anna', teamId: 'lumen', demandId: 'd1', fte: 1 }))[0];
    const moved = ok(updateDemand(w, 'lumen', 'd1', { from: '2027-04-01', to: undefined }));
    expect(moved.assignments![0]!.from).toBe('2027-04-01');
    expect(moved.assignments![0]).not.toHaveProperty('to');
  });

  it('computes open FTE over time and leaves ended demands out', () => {
    const w = ok(assign(ws(), { personId: 'anna', teamId: 'lumen', demandId: 'd1', fte: 1 }))[0];
    w.assignments![0]!.from = '2027-05-01';
    const d = w.teams[0]!.demands![0]!;
    expect(openOver(d, w.assignments!, '2027-01-04')).toEqual({ open: 1, fullFrom: '2027-05-01' });
    expect(openOver(d, w.assignments!, '2027-07-01')).toBeUndefined();
    expect(ended(d, '2027-07-01')).toBe(true);
    expect(openDemands(w, { on: '2027-07-01' })).toEqual([]);
    expect(openDemands(w, { on: '2027-01-04', weeks: 4 })).toEqual([]);
    expect(openDemands(w, { on: '2027-01-04', weeks: 12 })[0]!.rows[0]!.fullFrom).toBe(
      '2027-05-01',
    );
  });

  it('counts a dated demand on the map only for its weeks', () => {
    const p = productStaffing(ws(), ws().teams[0]!);
    expect(p.demand).toBeGreaterThan(0.3);
    expect(p.demand).toBeLessThan(0.4);
  });
});

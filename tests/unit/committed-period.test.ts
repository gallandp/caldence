import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/valid-workspace.json';
import type { Workspace } from '../../src/core/model';
import { addDemand, demandRows } from '../../src/core/demand';
import { assign, freeFte } from '../../src/core/line';
import { commitments } from '../../src/core/lineStaff';

const ok = <T>(r: { ok: true; value: T } | { ok: false; errors: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
};

/** Lumen asks for 1 FTE Kotlin all year; Anna covers the first half, Ben the second. */
function ws(): Workspace {
  const w = structuredClone(fixture) as unknown as Workspace;
  w.settings.horizon = { from: '2027-01-01', to: '2027-12-31' };
  w.people.push(
    { id: 'anna', name: 'Anna', skillIds: ['k'] },
    { id: 'ben', name: 'Ben', skillIds: ['k'] },
  );
  w.skillFamilies = [{ id: 'f', name: 'Mobile' }];
  w.skills = [{ id: 'k', name: 'Kotlin', familyId: 'f' }];
  w.teams = [
    { ...structuredClone(w.teams[0]!), id: 'lumen', name: 'Lumen', members: [], memberHours: {} },
  ];
  w.areas = [];
  let [out] = ok(addDemand(w, 'lumen', { skillId: 'k', fte: 1, roleId: w.roles[0]!.id }));
  [out] = ok(
    assign(out, {
      personId: 'anna',
      teamId: 'lumen',
      demandId: 'd1',
      fte: 1,
      from: '2027-01-01',
      to: '2027-06-30',
    }),
  );
  [out] = ok(
    assign(out, {
      personId: 'ben',
      teamId: 'lumen',
      demandId: 'd1',
      fte: 1,
      from: '2027-07-01',
      to: '2027-12-31',
    }),
  );
  return out;
}

describe('committed FTE follows assignment periods', () => {
  it('counts on a demand only who is staffed on the day', () => {
    const w = ws();
    expect(demandRows(w, w.teams[0]!, '2027-03-01')[0]!.committed).toBe(1);
    expect(demandRows(w, w.teams[0]!, '2027-09-01')[0]!.committed).toBe(1);
  });

  it('lists on the staff page only commitments running on the day, as free FTE does', () => {
    const w = ws();
    expect(freeFte(w, 'anna', { from: '2027-09-01', to: '2027-09-01' })).toBe(1);
    expect(commitments(w, 'anna', [], '2027-09-01')).toEqual([]);
    expect(commitments(w, 'anna', [], '2026-12-02')).toHaveLength(1);
  });

  it('counts a commitment that starts later before it starts (Philipp: people showed as free)', () => {
    const w = ws();
    expect(demandRows(w, w.teams[0]!, '2026-12-02')[0]!.committed).toBe(1);
    expect(freeFte(w, 'ben', { from: '2026-12-02' })).toBe(0);
  });

  it('keeps a team listed while one of the person’s assignments there still runs', () => {
    const w = ws();
    w.assignments!.push({ ...w.assignments![0]!, id: 'old', from: '2026-01-01', to: '2026-06-30' });
    expect(commitments(w, 'anna', [], '2027-03-01')).toHaveLength(1);
  });
});

import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/valid-workspace.json';
import type { Workspace } from '../../src/core/model';
import { monthStarts, personTimeline, position } from '../../src/core/timeline';

const range = { from: '2027-01-01', to: '2027-12-31' };

function ws(): Workspace {
  const w = structuredClone(fixture) as unknown as Workspace;
  w.lineUnits = [{ id: 'u', name: 'Mobile', kind: 'team' } as never];
  w.people.push(
    { id: 'anna', name: 'Anna', lineUnitId: 'u', contractFte: 0.8 },
    { id: 'ben', name: 'Ben', lineUnitId: 'u' },
  );
  w.teams = [
    { ...structuredClone(w.teams[0]!), id: 'lumen', name: 'Lumen' },
    { ...structuredClone(w.teams[0]!), id: 'nova', name: 'Nova' },
  ];
  w.assignments = [
    {
      id: 'a1',
      personId: 'anna',
      teamId: 'lumen',
      demandId: 'd',
      fte: 0.5,
      from: '2027-03-01',
      to: '2027-06-30',
    },
    { id: 'a2', personId: 'anna', teamId: 'nova', demandId: 'd', fte: 0.5, from: '2027-05-01' },
  ];
  return w;
}

describe('person timeline (#564)', () => {
  it('gives one row per person with bars cut to the range', () => {
    const [anna, ben] = personTimeline(ws(), 'u', range);
    expect(ben!.bars).toEqual([]);
    expect(ben!.segments).toEqual([{ from: '2027-01-01', to: '2027-12-31', used: 0, free: 1 }]);
    expect(anna!.bars.map((b) => [b.team, b.from, b.to, b.openStart, b.openEnd])).toEqual([
      ['Lumen', '2027-03-01', '2027-06-30', false, false],
      ['Nova', '2027-05-01', '2027-12-31', false, true],
    ]);
  });

  it('shows gaps and overbooking as load segments', () => {
    const [anna] = personTimeline(ws(), 'u', range);
    expect(anna!.segments).toEqual([
      { from: '2027-01-01', to: '2027-02-28', used: 0, free: 0.8 },
      { from: '2027-03-01', to: '2027-04-30', used: 0.5, free: 0.3 },
      { from: '2027-05-01', to: '2027-06-30', used: 1, free: -0.2 },
      { from: '2027-07-01', to: '2027-12-31', used: 0.5, free: 0.3 },
    ]);
  });

  it('counts memberships without an assignment over the whole range, as freeFte does', () => {
    const w = ws();
    w.teams[1]!.members.push({ personId: 'ben', roleId: w.roles[0]!.id });
    w.teams[1]!.memberHours = { ben: w.settings.hoursPerWeek / 2 };
    const ben = personTimeline(w, 'u', range)[1]!;
    expect(ben.bars).toMatchObject([{ team: 'Nova', fte: 0.5, openStart: true, openEnd: true }]);
    expect(ben.segments).toEqual([{ from: '2027-01-01', to: '2027-12-31', used: 0.5, free: 0.5 }]);
  });

  it('places dates and month ticks', () => {
    expect(position(range, '2027-01-01')).toBe(0);
    expect(position(range, '2028-01-01')).toBe(1);
    expect(monthStarts({ from: '2027-11-15', to: '2028-02-01' })).toEqual([
      '2027-12-01',
      '2028-01-01',
      '2028-02-01',
    ]);
  });

  it('handles 60 people with 200 assignments quickly', () => {
    const w = ws();
    for (let i = 0; i < 60; i++) w.people.push({ id: `p${i}`, name: `P${i}`, lineUnitId: 'u' });
    for (let i = 0; i < 200; i++)
      w.assignments!.push({
        id: `x${i}`,
        personId: `p${i % 60}`,
        teamId: 'lumen',
        demandId: 'd',
        fte: 0.2,
        from: `2027-0${(i % 9) + 1}-01`,
      });
    const t = performance.now();
    expect(personTimeline(w, 'u', range)).toHaveLength(62);
    expect(performance.now() - t).toBeLessThan(200);
  });
});

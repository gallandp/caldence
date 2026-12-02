import { describe, expect, it } from 'vitest';
import valid from '../fixtures/valid-workspace.json';
import { setSkillHolders, skillFigures } from '../../src/core/lineEdit';
import type { Workspace } from '../../src/core/model';

/** Three people, two skills; Team A asks for Data twice (one demand already ended). */
function ws(): Workspace {
  const w = structuredClone(valid) as unknown as Workspace;
  w.people.push({ id: 'p2', name: 'Ines', contractFte: 0.5, skillIds: ['s1'] });
  w.people.push({ id: 'p3', name: 'Kai', skillIds: ['s1', 's2'] });
  w.skillFamilies = [{ id: 'f1', name: 'Data' }];
  w.skills = [
    { id: 's1', name: 'SQL', familyId: 'f1' },
    { id: 's2', name: 'PyTorch', familyId: 'f1' },
  ];
  w.teams[0]!.demands = [
    { id: 'd1', skillId: 's2', fte: 1.5, roleId: 'r1' },
    { id: 'd2', skillId: 's2', fte: 3, roleId: 'r1', to: '2020-01-31' },
    { id: 'd3', skillId: 's1', fte: 1, roleId: 'r1' },
  ];
  return w;
}

describe('skills area (#592)', () => {
  it('counts holders, their contract FTE and the current demand per skill', () => {
    const f = skillFigures(ws(), '2026-12-02');
    expect(f.get('s1')).toEqual({ people: 2, supply: 1.5, demand: 1 });
    // The ended demand no longer counts; 1.5 asked against 1 FTE held.
    expect(f.get('s2')).toEqual({ people: 1, supply: 1, demand: 1.5 });
  });

  it('assigns a skill to several people at once and removes it again', () => {
    const w = ws();
    const ids = w.people.map((p) => p.id);
    const on = setSkillHolders(w, 's2', ids, true);
    expect(on.ok && on.value.people.every((p) => p.skillIds?.includes('s2'))).toBe(true);
    if (!on.ok) return;
    expect(on.value.people.find((p) => p.id === 'p3')!.skillIds).toEqual(['s1', 's2']);
    // A holder keeps their order: giving s1 again to p3 leaves ['s1', 's2'] as it is.
    const again = setSkillHolders(on.value, 's1', ['p3'], true);
    expect(again.ok && again.value.people.find((p) => p.id === 'p3')!.skillIds).toEqual([
      's1',
      's2',
    ]);
    const off = setSkillHolders(on.value, 's2', ids, false);
    expect(off.ok && off.value.people.some((p) => p.skillIds?.includes('s2'))).toBe(false);
    if (!off.ok) return;
    // A person left without skills has no empty list.
    expect(off.value.people[0]!.skillIds).toBeUndefined();
  });

  it('refuses an unknown skill', () => {
    expect(setSkillHolders(ws(), 'nope', ['p2'], true).ok).toBe(false);
  });
});

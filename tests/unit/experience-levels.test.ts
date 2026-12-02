import { describe, expect, it } from 'vitest';
import valid from '../fixtures/valid-workspace.json';
import { removeSkill } from '../../src/core/line';
import {
  addExperienceLevel,
  experienceLevelUsage,
  levelSpread,
  mergeSkill,
  moveExperienceLevel,
  removeExperienceLevel,
  renameExperienceLevel,
  setSkillHolders,
  setSkillLevel,
  updateLinePerson,
} from '../../src/core/lineEdit';
import type { Workspace } from '../../src/core/model';
import { structureSheets } from '../../src/core/structureSheets';
import { reviewStaff, staffTable } from '../../src/core/staffImport';
import { validate } from '../../src/core/validate';
import { lineExampleWorkspace } from '../../src/data/examples/line-example';

/** Two skills, three levels; Ines is a Practitioner in SQL, Kai a Lead in SQL. */
function ws(): Workspace {
  const w = structuredClone(valid) as unknown as Workspace;
  w.skillFamilies = [{ id: 'f1', name: 'Data' }];
  w.skills = [
    { id: 's1', name: 'SQL', familyId: 'f1' },
    { id: 's2', name: 'PyTorch', familyId: 'f1' },
  ];
  w.experienceLevels = [
    { id: 'x1', name: 'Trainee' },
    { id: 'x2', name: 'Practitioner' },
    { id: 'x3', name: 'Lead' },
  ];
  w.people.push({ id: 'p2', name: 'Ines', skillIds: ['s1'], skillLevels: { s1: 'x2' } });
  w.people.push({ id: 'p3', name: 'Kai', skillIds: ['s1', 's2'], skillLevels: { s1: 'x3' } });
  return w;
}
const person = (w: Workspace, id: string) => w.people.find((p) => p.id === id)!;
const ok = <T>(r: { ok: true; value: T } | { ok: false }): T => {
  if (!r.ok) throw new Error('not ok');
  return r.value;
};

describe('experience levels (#593)', () => {
  it('a file with levels is valid; a level for a skill not held or unknown is not', () => {
    expect(validate(ws()).ok).toBe(true);
    const w = ws();
    person(w, 'p2').skillLevels = { s2: 'x1' };
    expect(validate(w).ok).toBe(false);
    const u = ws();
    person(u, 'p2').skillLevels = { s1: 'nope' };
    expect(validate(u).ok).toBe(false);
  });

  it('a file without levels stays valid and unchanged', () => {
    const w = structuredClone(valid) as unknown as Workspace;
    expect(validate(w).ok).toBe(true);
    expect(w.experienceLevels).toBeUndefined();
  });

  it('adds, renames, moves and deletes levels', () => {
    let w = ok(addExperienceLevel(ws(), ' Expert '))[0];
    expect(w.experienceLevels!.map((l) => l.name)).toEqual([
      'Trainee',
      'Practitioner',
      'Lead',
      'Expert',
    ]);
    expect(addExperienceLevel(w, 'lead').ok).toBe(false); // names unique regardless of case
    w = ok(renameExperienceLevel(w, 'x1', 'Junior'));
    w = moveExperienceLevel(w, 'x1', 1);
    expect(w.experienceLevels!.map((l) => l.id)).toEqual(['x2', 'x1', 'x3', 'xl1']);
    expect(moveExperienceLevel(w, 'x2', -1)).toBe(w);
    expect(experienceLevelUsage(w, 'x3')).toBe(1);
    w = removeExperienceLevel(w, 'x3');
    expect(person(w, 'p3').skillLevels).toBeUndefined();
    expect(person(w, 'p3').skillIds).toEqual(['s1', 's2']);
    expect(validate(w).ok).toBe(true);
  });

  it('sets a level for several people; only holders get one', () => {
    const w = ok(setSkillLevel(ws(), 's1', ['p1', 'p2', 'p3'], 'x1'));
    expect(person(w, 'p2').skillLevels).toEqual({ s1: 'x1' });
    expect(person(w, 'p1').skillLevels).toBeUndefined();
    const cleared = ok(setSkillLevel(w, 's1', ['p2'], null));
    expect(person(cleared, 'p2').skillLevels).toBeUndefined();
  });

  it('shows the spread per skill in level order', () => {
    expect(levelSpread(ws(), 's1')).toEqual([
      { name: 'Practitioner', n: 1 },
      { name: 'Lead', n: 1 },
    ]);
    expect(levelSpread(ws(), 's2')).toEqual([]);
  });

  it('a skill taken away, deleted or merged keeps the file valid', () => {
    const off = ok(setSkillHolders(ws(), 's1', ['p2'], false));
    expect(person(off, 'p2').skillLevels).toBeUndefined();
    const edited = ok(updateLinePerson(ws(), 'p3', { skillIds: ['s2'] }));
    expect(person(edited, 'p3').skillLevels).toBeUndefined();
    const gone = removeSkill(ws(), 's1');
    expect(validate(gone).ok).toBe(true);
    expect(person(gone, 'p2').skillLevels).toBeUndefined();
    // Merging s1 into s2: Kai's s1 level moves over, as s2 had none.
    const merged = ok(mergeSkill(ws(), 's1', 's2'));
    expect(person(merged, 'p3').skillLevels).toEqual({ s2: 'x3' });
  });

  it('staff export writes "Skill (Level)" and the import reads it back', () => {
    const w = ws();
    w.lineUnits = [{ id: 'l1', name: 'Data Team' }];
    person(w, 'p3').lineUnitId = 'l1';
    const text = { t: (k: string) => k, repeats: () => '', percent: (s: number) => `${s}` };
    const sheet = structureSheets(w, text, { lineData: true }).at(-1)!;
    expect(sheet.rows.find((r) => r[0] === 'Kai')![4]).toBe('SQL (Lead); PyTorch');

    const head = ['Name', 'Linienteam', 'Vertrag FTE', 'Skills'];
    const review = reviewStaff(
      w,
      staffTable([head, ['Kai', 'Data Team', 1, 'SQL; PyTorch (Expert)']]),
      {},
      { family: (u) => `Skills ${u}` },
    );
    const kai = person(review.ws, 'p3');
    const expert = review.ws.experienceLevels!.find((l) => l.name === 'Expert')!;
    // SQL without a level keeps Lead; PyTorch gets the new level Expert.
    expect(kai.skillLevels).toEqual({ s1: 'x3', s2: expert.id });
    expect(review.rows[0]!.notes).toContainEqual({ key: 'newLevel', name: 'Expert' });
    expect(validate(review.ws).ok).toBe(true);
  });

  it('the Velmora example has levels and stays valid', () => {
    const w = lineExampleWorkspace('en');
    expect(w.experienceLevels!.map((l) => l.name)).toEqual(['Trainee', 'Practitioner', 'Lead']);
    expect(w.people.some((p) => p.skillLevels)).toBe(true);
    expect(validate(w).ok).toBe(true);
  });
});

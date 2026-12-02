import { describe, expect, it } from 'vitest';
import valid from '../fixtures/valid-workspace.json';
import { addLineUnit, managerByName } from '../../src/core/lineEdit';
import type { Workspace } from '../../src/core/model';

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

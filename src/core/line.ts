import type { ISODate } from './date';
import {
  setUnitLeaders,
  unitLeaders,
  type Assignment,
  type Person,
  type Team,
  type Workspace,
} from './model';
import { clamp, covers, dated, pick, setPeriod, today, type Period } from './period';
import { record } from './record';
import { validate, type Result } from './validate';

/**
 * Line organisation and staffing (#315). An assignment is a normal team membership: assigning
 * writes the member (person + the demand's role) and their hours, and `syncAssignments` keeps the
 * assignments in line with the members after any edit of a team. Members are the one source of
 * truth for hours; an assignment's FTE follows them.
 */

const fail = <T>(path: string, key: string): Result<T> => ({ ok: false, errors: [{ path, key }] });
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The person's contract share of a full week; missing means a full week. */
export function contractFte(ws: Workspace, personId: string): number {
  return ws.people.find((p) => p.id === personId)?.contractFte ?? 1;
}

/** The person's weekly limit: contract FTE × the Settings weekly hours (#291/#301). */
export function weeklyLimit(ws: Workspace, personId: string): number {
  return contractFte(ws, personId) * ws.settings.hoursPerWeek;
}

/** The person's weekly hours in a team; without an entry the full weekly hours. */
export const hoursInTeam = (ws: Workspace, team: Team, personId: string): number =>
  Object.hasOwn(team.memberHours, personId)
    ? team.memberHours[personId]!
    : ws.settings.hoursPerWeek;

/**
 * Drops assignments whose team, person or demand is gone or whose member was removed, and sets
 * each remaining FTE from the member's hours in the team. Run after every edit that can touch
 * members, hours, demands or the weekly hours.
 */
export function syncAssignments(ws: Workspace): Workspace {
  if (!ws.assignments) return ws;
  const people = new Set(ws.people.map((p) => p.id));
  const hpw = ws.settings.hoursPerWeek;
  ws.assignments = ws.assignments.flatMap((a) => {
    const team = ws.teams.find((t) => t.id === a.teamId);
    const demand = team?.demands?.find((d) => d.id === a.demandId);
    const roleId = demand?.roleId;
    if (!team || !demand || roleId === undefined || !people.has(a.personId)) return [];
    if (!team.members.some((m) => m.personId === a.personId && m.roleId === roleId)) return [];
    // The period stays within the demand's (#563).
    const next = { ...a, fte: round2(hoursInTeam(ws, team, a.personId) / hpw) };
    setPeriod(next, clamp(a, demand));
    return [next];
  });
  return ws;
}

/** Staffs a person on a team's demand; refused when they already have an assignment there. */
export function assign(ws: Workspace, data: Omit<Assignment, 'id'>): Result<[Workspace, string]> {
  const list = ws.assignments ?? [];
  if (list.some((a) => a.personId === data.personId && a.teamId === data.teamId))
    return fail(`assignments.${list.length}`, 'error.assignment.duplicate');
  // A member already has hours in the team; staffing them would overwrite those (one number per
  // person and team), and unassigning would remove a membership it did not add.
  if (ws.teams.find((t) => t.id === data.teamId)?.members.some((m) => m.personId === data.personId))
    return fail(`assignments.${list.length}.personId`, 'error.assignment.member');
  const out = structuredClone(ws);
  const team = out.teams.find((t) => t.id === data.teamId);
  const demand = team?.demands?.find((d) => d.id === data.demandId);
  if (!team || !demand) return fail(`assignments.${list.length}.demandId`, 'error.ref.unknown');
  const taken = new Set(list.map((a) => a.id));
  let n = 1;
  while (taken.has(`as${n}`)) n++;
  const id = `as${n}`;
  team.members.push({ personId: data.personId, roleId: demand.roleId });
  team.memberHours = Object.assign(record<number>(), team.memberHours, {
    [data.personId]: round2(data.fte * out.settings.hoursPerWeek),
  });
  // A dated demand gives its period to the assignment by default (#563).
  const made: Assignment = { ...structuredClone(data), id };
  setPeriod(made, dated(data) ? data : demand);
  out.assignments = [...(out.assignments ?? []), made];
  syncAssignments(out);
  const v = validate(out);
  return v.ok ? { ok: true, value: [out, id] } : v;
}

/**
 * Changes an assignment's period (#581); missing ends take the demand's dates. Refused when the
 * end is before the start or the period leaves the demand's (via `validate`).
 */
export function setAssignmentPeriod(
  ws: Workspace,
  assignmentId: string,
  period: Period,
): Result<Workspace> {
  const out = structuredClone(ws);
  const i = out.assignments?.findIndex((x) => x.id === assignmentId) ?? -1;
  const a = out.assignments?.[i];
  const demand = out.teams
    .find((t) => t.id === a?.teamId)
    ?.demands?.find((d) => d.id === a?.demandId);
  if (!a || !demand) return fail(`assignments.${i}`, 'error.ref.unknown');
  setPeriod(a, { from: period.from ?? demand.from, to: period.to ?? demand.to });
  const v = validate(out);
  return v.ok ? { ok: true, value: out } : v;
}

/**
 * Changes an assignment's FTE (#601): the person's hours in the team follow, as with `assign`.
 * Refused below 0.1 FTE.
 */
export function setAssignmentFte(
  ws: Workspace,
  assignmentId: string,
  fte: number,
): Result<Workspace> {
  const out = structuredClone(ws);
  const i = out.assignments?.findIndex((x) => x.id === assignmentId) ?? -1;
  const a = out.assignments?.[i];
  const team = out.teams.find((t) => t.id === a?.teamId);
  if (!a || !team) return fail(`assignments.${i}`, 'error.ref.unknown');
  if (!Number.isFinite(fte) || fte < 0.1)
    return fail(`assignments.${i}.fte`, 'error.number.invalid');
  team.memberHours = Object.assign(record<number>(), team.memberHours, {
    [a.personId]: round2(fte * out.settings.hoursPerWeek),
  });
  syncAssignments(out);
  const v = validate(out);
  return v.ok ? { ok: true, value: out } : v;
}

/**
 * Ends an assignment: the person leaves the demand's role in the team, and with their last role
 * there also their hours.
 */
export function unassign(ws: Workspace, assignmentId: string): Workspace {
  const out = structuredClone(ws);
  const a = out.assignments?.find((x) => x.id === assignmentId);
  if (!a) return out;
  const team = out.teams.find((t) => t.id === a.teamId);
  const roleId = team?.demands?.find((d) => d.id === a.demandId)?.roleId;
  if (team) {
    team.members = team.members.filter((m) => !(m.personId === a.personId && m.roleId === roleId));
    if (!team.members.some((m) => m.personId === a.personId)) delete team.memberHours[a.personId];
  }
  out.assignments = out.assignments!.filter((x) => x.id !== assignmentId);
  return out;
}

/** The assignment behind a member (person in a role) of a team, if the membership is staffed. */
export function assignmentOf(
  ws: Workspace,
  teamId: string,
  personId: string,
  roleId: string,
): Assignment | undefined {
  const team = ws.teams.find((t) => t.id === teamId);
  return ws.assignments?.find(
    (a) =>
      a.teamId === teamId &&
      a.personId === personId &&
      team?.demands?.find((d) => d.id === a.demandId)?.roleId === roleId,
  );
}

/** The person's dated assignments by team (#563): outside the period the team does not count. */
function datedTeams(ws: Workspace, personId: string): Map<string, Period> {
  const out = new Map<string, Period>();
  for (const a of ws.assignments ?? [])
    if (a.personId === personId && dated(a)) out.set(a.teamId, pick(a));
  return out;
}

/**
 * Free FTE: the contract minus all of the person's hours in all teams and areas ÷ the weekly
 * hours, whether they come from an assignment or not. A member without an hours entry counts the
 * weekly hours, as everywhere. Below 0 the person is overbooked (shown as "überbucht").
 * A dated assignment (#563) counts only within its period: the result is the least free FTE
 * within `within` (default: today).
 */
export function freeFte(ws: Workspace, personId: string, within: Period = {}): number {
  const hpw = ws.settings.hoursPerWeek;
  const periods = datedTeams(ws, personId);
  const start = within.from ?? today();
  const end = within.to ?? (within.from === undefined ? start : undefined);
  // Free FTE only falls where an assignment starts: those days and the start are enough.
  const days = new Set<ISODate>([start]);
  for (const p of periods.values())
    if (p.from !== undefined && p.from > start && (end === undefined || p.from <= end))
      days.add(p.from);
  let least = Infinity;
  for (const day of days) {
    let used = 0;
    for (const t of ws.teams) {
      if (!t.members.some((m) => m.personId === personId)) continue;
      const p = periods.get(t.id);
      if (p === undefined || covers(p, day)) used += hoursInTeam(ws, t, personId);
    }
    for (const a of ws.areas)
      if (Object.hasOwn(a.memberHours, personId)) used += a.memberHours[personId]!;
    least = Math.min(least, contractFte(ws, personId) - used / hpw);
  }
  return round2(least);
}

// ---------- deleting line data without orphans ----------

/** Deletes a team's demand and its assignments, with their memberships. */
export function removeDemand(ws: Workspace, teamId: string, demandId: string): Workspace {
  let out = ws;
  for (const a of ws.assignments ?? [])
    if (a.teamId === teamId && a.demandId === demandId) out = unassign(out, a.id);
  out = structuredClone(out);
  const team = out.teams.find((t) => t.id === teamId);
  if (team?.demands) team.demands = team.demands.filter((d) => d.id !== demandId);
  return out;
}

/** Deletes a skill: people lose it, demands keep their role and FTE without it. */
export function removeSkill(ws: Workspace, skillId: string): Workspace {
  const out = structuredClone(ws);
  out.skills = out.skills?.filter((s) => s.id !== skillId);
  for (const p of out.people) {
    if (p.skillIds) p.skillIds = p.skillIds.filter((id) => id !== skillId);
    dropSkillLevel(p, skillId);
  }
  for (const t of out.teams)
    for (const d of t.demands ?? []) if (d.skillId === skillId) delete d.skillId;
  return out;
}

/** Deletes a skill family with its skills; platforms and line units no longer name it. */
export function removeSkillFamily(ws: Workspace, familyId: string): Workspace {
  let out = ws;
  for (const s of ws.skills ?? []) if (s.familyId === familyId) out = removeSkill(out, s.id);
  out = structuredClone(out);
  out.skillFamilies = out.skillFamilies?.filter((f) => f.id !== familyId);
  for (const a of out.areas) if (a.skillFamilyId === familyId) delete a.skillFamilyId;
  for (const u of out.lineUnits ?? []) if (u.skillFamilyId === familyId) delete u.skillFamilyId;
  return out;
}

/**
 * Deletes a company; its people stay, without a company. A company unit for it (#399) stays as a
 * unit whose level is derived again.
 */
export function removeCompany(ws: Workspace, companyId: string): Workspace {
  const out = structuredClone(ws);
  out.companies = out.companies?.filter((c) => c.id !== companyId);
  for (const p of out.people) if (p.companyId === companyId) delete p.companyId;
  for (const u of out.lineUnits ?? [])
    if (u.companyId === companyId) {
      delete u.companyId;
      delete u.kind;
    }
  return out;
}

/**
 * Deletes a line unit: its sub-units move up to its parent, its people keep working in their
 * teams without a line unit, and a pseudonymous person (who only exists through a line file)
 * stops being pseudonymous.
 */
export function removeLineUnit(ws: Workspace, unitId: string): Workspace {
  const out = structuredClone(ws);
  const gone = out.lineUnits?.find((u) => u.id === unitId);
  if (!gone) return out;
  out.lineUnits = out.lineUnits!.filter((u) => u.id !== unitId);
  for (const u of out.lineUnits) {
    if (u.parentId !== unitId) continue;
    if (gone.parentId === undefined) delete u.parentId;
    else u.parentId = gone.parentId;
  }
  for (const p of out.people) {
    if (p.lineUnitId !== unitId) continue;
    delete p.lineUnitId;
    delete p.pseudonymous;
  }
  return out;
}

/** What a person's removal also deletes from the line data: assignments and manager entries. */
export function forgetPerson(ws: Workspace, personId: string): void {
  if (ws.assignments) ws.assignments = ws.assignments.filter((a) => a.personId !== personId);
  for (const u of ws.lineUnits ?? [])
    if (unitLeaders(u).some((l) => l.personId === personId))
      setUnitLeaders(
        u,
        unitLeaders(u).filter((l) => l.personId !== personId),
      );
}

/** True when the file holds line data that exports leave out unless asked (#315 data rules). */
export function hasLineData(ws: Workspace): boolean {
  return (
    (ws.skills?.length ?? 0) > 0 ||
    (ws.companies?.length ?? 0) > 0 ||
    ws.people.some((p) => p.contractFte !== undefined || (p.skillIds?.length ?? 0) > 0)
  );
}

/** Takes the experience level of one skill from a person (#593); drops the empty map. */
export function dropSkillLevel(p: Person, skillId: string): void {
  if (!p.skillLevels || !(skillId in p.skillLevels)) return;
  delete p.skillLevels[skillId];
  if (Object.keys(p.skillLevels).length === 0) delete p.skillLevels;
}

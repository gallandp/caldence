import {
  areaAncestors,
  areaLevel,
  areaLevels,
  childAreas,
  parentArea,
  teamsBelow,
} from './productLevels';
import { personCompanyId } from './lineStaff';
import { effectiveDuration } from './recurrence';
import {
  areaAsTeam,
  areaOf,
  lineRootName,
  ORG_UNIT,
  participantName,
  type Area,
  type CalEvent,
  type Participant,
  type Team,
  type Workspace,
} from './model';
import type { Cell, Sheet } from './xlsx';

type Translate = (key: string, params?: Record<string, string | number>) => string;

export interface SheetText {
  t: Translate;
  /** How a meeting repeats, in words (the meetings table's summary). */
  repeats: (event: CalEvent, unit: Team) => string;
  /** A share of a meeting, e.g. 0.5 → "50%". */
  percent: (share: number) => string;
  /** The word of a product level (#541), for one column per area level. */
  levelWord?: (id: string) => string;
}

/** A unit in file order: each area followed by its teams, then the teams outside any area. */
interface Row {
  area: Area | undefined;
  team: Team | undefined;
}

function unitsInOrder(ws: Workspace): Row[] {
  const out: Row[] = [];
  // Areas depth-first (#541): each area, the areas inside it, then its own teams.
  const visit = (area: Area) => {
    out.push({ area, team: undefined });
    for (const child of childAreas(ws, area.id)) visit(child);
    for (const id of area.teamIds) {
      const team = ws.teams.find((x) => x.id === id);
      if (team) out.push({ area, team });
    }
  };
  for (const area of childAreas(ws)) visit(area);
  const grouped = new Set(ws.areas.flatMap((a) => a.teamIds));
  for (const team of ws.teams) if (!grouped.has(team.id)) out.push({ area: undefined, team });
  return out;
}

/** People of a unit in member order, each once, with all their roles. */
function peopleOf(
  ws: Workspace,
  members: { personId: string; roleId: string }[],
): { personId: string; roles: string[] }[] {
  const out = new Map<string, string[]>();
  for (const m of members) {
    const role = ws.roles.find((r) => r.id === m.roleId)?.name ?? '';
    const roles = out.get(m.personId) ?? [];
    if (role && !roles.includes(role)) roles.push(role);
    out.set(m.personId, roles);
  }
  return [...out].map(([personId, roles]) => ({ personId, roles }));
}

function participantText(ws: Workspace, p: Participant, text: SheetText): string {
  const name = participantName(ws, p);
  const who = p.fromTeams ? text.t('area.fromTeams', { role: name }) : name;
  return p.share >= 1 ? who : `${who} (${text.percent(p.share)})`;
}

/**
 * The structure of a file as three flat tables for a spreadsheet: people per unit, the units, and
 * the meetings. Headers use the level names; hours follow the app (a team member without own
 * hours has the file's weekly hours, an area member 0). Skills, contracts, line units and
 * companies only go in when asked (`lineData`, #315): a fourth sheet, one row per person.
 */
export function structureSheets(
  ws: Workspace,
  text: SheetText,
  opts: { lineData?: boolean } = {},
): Sheet[] {
  const { t } = text;
  const units = unitsInOrder(ws);
  const personName = (id: string) => ws.people.find((p) => p.id === id)?.name ?? id;
  // One column per area level (#541); a file with one area level keeps its single area column.
  const levels = areaLevels(ws.settings);
  const nested = levels.length > 1;
  const areaCells = (r: Row): Cell[] => {
    if (!nested) return [r.area?.name ?? null];
    const chain = r.area ? [r.area, ...areaAncestors(ws, r.area)] : [];
    return levels.map((l) => chain.find((a) => areaLevel(ws.settings, a) === l.id)?.name ?? null);
  };
  const labels = (r: Row): Cell[] => [...areaCells(r), r.team?.name ?? null];
  const areaHeads = nested
    ? levels.map((l) => text.levelWord?.(l.id) ?? l.name ?? l.id)
    : [t('xlsx.col.area')];

  const structure: Cell[][] = [];
  for (const r of units) {
    const unit = r.team ?? r.area!;
    const people = peopleOf(ws, unit.members);
    // An area's own row only when it has people or no teams, so empty rows do not pile up.
    if (people.length === 0 && (r.team || teamsBelow(ws, r.area!).length === 0)) {
      structure.push([...labels(r), null, null, null]);
      continue;
    }
    for (const p of people) {
      const own = unit.memberHours[p.personId];
      const hours = own ?? (r.team ? ws.settings.hoursPerWeek : 0);
      structure.push([...labels(r), personName(p.personId), p.roles.join(', '), hours]);
    }
  }

  const unitRows: Cell[][] = units.map((r) => {
    const unit = r.team ?? r.area!;
    const cadence = r.team?.cadence ?? r.area!.cadence;
    return [
      r.team ? (r.area?.name ?? null) : (r.area && parentArea(ws, r.area)?.name) || null,
      unit.name,
      r.team || !nested
        ? t(r.team ? 'xlsx.level.team' : 'xlsx.level.area')
        : (text.levelWord?.(areaLevel(ws.settings, r.area!)) ?? t('xlsx.level.area')),
      cadence ? t('team.cadence.kind.' + cadence.kind) : null,
      cadence ? cadence.lengthWeeks : null,
      cadence ? cadence.start : null,
      peopleOf(ws, unit.members).length,
      unit.events.length,
    ];
  });

  const meetings: Cell[][] = [];
  for (const r of units) {
    const unit = r.team ?? areaAsTeam(r.area!);
    for (const e of r.team?.events ?? r.area!.events) {
      meetings.push([
        ...labels(r),
        e.name,
        ws.categories.find((c) => c.id === e.categoryId)?.name ?? null,
        text.repeats(e, unit),
        e.time,
        effectiveDuration(e, unit),
        Math.round(e.preparation * 100),
        e.participants.map((p) => participantText(ws, p, text)).join(', '),
      ]);
    }
  }

  const line: Sheet[] = opts.lineData
    ? [
        {
          name: t('xlsx.sheet.line'),
          columns: [
            t('xlsx.col.person'),
            t('xlsx.col.lineUnit'),
            t('xlsx.col.company'),
            t('xlsx.col.contractFte'),
            t('xlsx.col.skills'),
          ],
          rows: ws.people.map((p) => [
            p.name,
            p.lineUnitId === ORG_UNIT
              ? lineRootName(ws, t('level.org'))
              : (ws.lineUnits?.find((u) => u.id === p.lineUnitId)?.name ?? null),
            ws.companies?.find((c) => c.id === personCompanyId(ws, p))?.name ?? null,
            p.contractFte ?? 1,
            (p.skillIds ?? [])
              .map((id) => {
                const name = ws.skills?.find((s) => s.id === id)?.name ?? id;
                // As the staff import reads it (#593): "Java (Senior)".
                const level = ws.experienceLevels?.find((l) => l.id === p.skillLevels?.[id]);
                return level ? `${name} (${level.name})` : name;
              })
              .join('; '),
          ]),
        },
      ]
    : [];

  // Demands with their period (#563), with the line data.
  const demandRows: Cell[][] = opts.lineData
    ? ws.teams.flatMap((team) =>
        (team.demands ?? []).map((d) => [
          areaOf(ws, team.id)?.name ?? null,
          team.name,
          ws.skills?.find((s) => s.id === d.skillId)?.name ?? null,
          ws.roles.find((r) => r.id === d.roleId)?.name ?? d.roleId,
          d.fte,
          Math.round(
            (ws.assignments ?? [])
              .filter((a) => a.teamId === team.id && a.demandId === d.id)
              .reduce((sum, a) => sum + a.fte, 0) * 100,
          ) / 100,
          d.from ?? null,
          d.to ?? null,
        ]),
      )
    : [];
  const demands: Sheet[] = [];
  if (demandRows.length > 0)
    demands.push({
      name: t('xlsx.sheet.demands'),
      columns: [
        t('xlsx.col.area'),
        t('xlsx.col.team'),
        t('xlsx.col.skill'),
        t('xlsx.col.role'),
        t('xlsx.col.demandFte'),
        t('xlsx.col.committedFte'),
        t('xlsx.col.from'),
        t('xlsx.col.to'),
      ],
      rows: demandRows,
    });

  return [
    {
      name: t('xlsx.sheet.structure'),
      columns: [
        ...areaHeads,
        t('xlsx.col.team'),
        t('xlsx.col.person'),
        t('xlsx.col.roles'),
        t('xlsx.col.hours'),
      ],
      rows: structure,
    },
    {
      name: t('xlsx.sheet.units'),
      columns: [
        t('xlsx.col.area'),
        t('xlsx.col.name'),
        t('xlsx.col.level'),
        t('xlsx.col.cadence'),
        t('xlsx.col.cadenceWeeks'),
        t('xlsx.col.cadenceStart'),
        t('xlsx.col.people'),
        t('xlsx.col.meetings'),
      ],
      rows: unitRows,
    },
    {
      name: t('xlsx.sheet.meetings'),
      columns: [
        ...areaHeads,
        t('xlsx.col.team'),
        t('xlsx.col.meeting'),
        t('xlsx.col.category'),
        t('xlsx.col.repeats'),
        t('xlsx.col.start'),
        t('xlsx.col.duration'),
        t('xlsx.col.preparation'),
        t('xlsx.col.participants'),
      ],
      rows: meetings,
    },
    ...demands,
    ...line,
  ];
}

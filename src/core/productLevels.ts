import type { Area, ProductLevel, Settings, Workspace } from './model';

/** What the level helpers read: the file's own product levels, if any. */
type Levels = Pick<Settings, 'productLevels'>;

/**
 * The levels of the product organisation (#541), top-down below the organisation. The lowest one
 * is always the team (product) level `team`; all levels above it are areas, which may nest. A
 * file without own levels has today's two: area and team, named by `levelNames`.
 */
export const DEFAULT_PRODUCT_LEVELS: readonly ProductLevel[] = [{ id: 'area' }, { id: 'team' }];

/** The ids whose word comes from `levelNames` or the language while a level has no name. */
export const BUILT_IN_PRODUCT_LEVELS = ['area', 'team'] as const;

/** The id of the lowest level: teams (products) are on it. */
export const TEAM_LEVEL = 'team';

export const productLevels = (settings: Levels): readonly ProductLevel[] =>
  settings.productLevels && settings.productLevels.length > 0
    ? settings.productLevels
    : DEFAULT_PRODUCT_LEVELS;

/** The area levels, top-down: every level above the team level. */
export const areaLevels = (settings: Levels): readonly ProductLevel[] =>
  productLevels(settings).filter((l) => l.id !== TEAM_LEVEL);

/** The position of a level, from 0 at the top; -1 for an unknown id. */
export const productLevelIndex = (settings: Levels, id: string): number =>
  productLevels(settings).findIndex((l) => l.id === id);

/** The level an area without a stored one is on: the lowest area level. */
export const defaultAreaLevel = (settings: Levels): string =>
  areaLevels(settings).at(-1)?.id ?? 'area';

/** The level of an area: its stored one, else the lowest area level. */
export const areaLevel = (settings: Levels, area: Pick<Area, 'level'>): string =>
  area.level ?? defaultAreaLevel(settings);

/** The parent of an area, if it exists. */
export function parentArea(ws: Pick<Workspace, 'areas'>, area: Area): Area | undefined {
  return area.parentId === undefined ? undefined : ws.areas.find((a) => a.id === area.parentId);
}

/** The areas directly below an area, or the top areas for none. */
export function childAreas(ws: Pick<Workspace, 'areas'>, parentId?: string): Area[] {
  const known = new Set(ws.areas.map((a) => a.id));
  return ws.areas.filter(
    (a) =>
      (a.parentId !== undefined && known.has(a.parentId) ? a.parentId : undefined) === parentId,
  );
}

/** The areas above an area, nearest first. Guarded against a broken file with a cycle. */
export function areaAncestors(ws: Pick<Workspace, 'areas'>, area: Area): Area[] {
  const out: Area[] = [];
  for (let at = parentArea(ws, area); at && out.length < ws.areas.length; at = parentArea(ws, at))
    out.push(at);
  return out;
}

/** The area and every area below it, the area first. */
export function areaSubtree(ws: Pick<Workspace, 'areas'>, area: Area): Area[] {
  const out: Area[] = [area];
  const seen = new Set([area.id]);
  for (let i = 0; i < out.length; i++)
    for (const a of ws.areas)
      if (a.parentId === out[i]!.id && !seen.has(a.id)) {
        seen.add(a.id);
        out.push(a);
      }
  return out;
}

/**
 * Every team below an area (#541): its own teams and the teams of the areas below it, in area
 * order. Without nesting this is the area's own list, as before.
 */
export function teamsBelow(ws: Pick<Workspace, 'areas'>, area: Area): string[] {
  if (!ws.areas.some((a) => a.parentId === area.id)) return area.teamIds;
  // Views ask this thousands of times per update (holders, scopes): kept per area list and
  // checked against a snapshot of every area (object, parent, team list and its length), so an
  // edit in place anywhere in the list is noticed too.
  let byArea = belowCache.get(ws.areas);
  if (!byArea) belowCache.set(ws.areas, (byArea = new Map()));
  const known = byArea.get(area.id);
  if (known && sameSnapshot(ws.areas, known.snap)) return known.ids;
  const ids = [...new Set(areaSubtree(ws, area).flatMap((a) => a.teamIds))];
  byArea.set(area.id, { snap: snapshot(ws.areas), ids });
  return ids;
}

type Snap = { area: Area; parentId: string | undefined; teamIds: string[]; count: number }[];
const snapshot = (areas: Area[]): Snap =>
  areas.map((a) => ({
    area: a,
    parentId: a.parentId,
    teamIds: a.teamIds,
    count: a.teamIds.length,
  }));
const sameSnapshot = (areas: Area[], snap: Snap): boolean =>
  areas.length === snap.length &&
  areas.every((a, i) => {
    const s = snap[i]!;
    return (
      s.area === a &&
      s.parentId === a.parentId &&
      s.teamIds === a.teamIds &&
      s.count === a.teamIds.length
    );
  });
const belowCache = new WeakMap<Area[], Map<string, { snap: Snap; ids: string[] }>>();

/** The areas a team sits in, nearest first: its area and the areas above it. */
export function teamAreas(ws: Pick<Workspace, 'areas'>, teamId: string): Area[] {
  const own = ws.areas.find((a) => a.teamIds.includes(teamId));
  return own ? [own, ...areaAncestors(ws, own)] : [];
}

/** The unit names above a team or area, top-down, e.g. ["Portfolio", "Train"]. */
export function areaPath(ws: Pick<Workspace, 'areas'>, unitId: string): Area[] {
  const area = ws.areas.find((a) => a.id === unitId);
  const chain = area ? areaAncestors(ws, area) : teamAreas(ws, unitId);
  return chain.reverse();
}

import { dropStaleLinks, newId } from './edit';
import type { ProductLevel, Workspace } from './model';
import {
  areaLevel,
  areaSubtree,
  BUILT_IN_PRODUCT_LEVELS,
  productLevels,
  TEAM_LEVEL,
} from './productLevels';
import { validate, type Result } from './validate';

const fail = <T>(path: string, key: string): Result<T> => ({
  ok: false,
  errors: [{ path, key }],
});

function checked<T>(ws: Workspace, value: T): Result<T> {
  const v = validate(ws);
  return v.ok ? { ok: true, value } : v;
}

/**
 * Sets the product organisation's own levels (#541), top-down, the team level last. Every area
 * keeps the level it shows (a derived one is stored), so the organisation looks as before. A level
 * that areas are still on cannot be removed; the team level always stays.
 */
export function setProductLevels(ws: Workspace, levels: ProductLevel[]): Result<Workspace> {
  if (levels.at(-1)?.id !== TEAM_LEVEL)
    return fail('settings.productLevels', 'error.product.teamLevelLast');
  const keep = new Set(levels.map((l) => l.id));
  const shown = new Map(ws.areas.map((a) => [a.id, areaLevel(ws.settings, a)] as const));
  if ([...shown.values()].some((l) => !keep.has(l)))
    return fail('settings.productLevels', 'error.product.levelInUse');
  const out = structuredClone(ws);
  out.settings.productLevels = levels.map((l) => {
    const builtIn = (BUILT_IN_PRODUCT_LEVELS as readonly string[]).includes(l.id);
    const name = l.name?.trim();
    return { id: l.id, ...(name ? { name } : builtIn ? {} : { name: '' }) };
  });
  for (const a of out.areas) a.level = shown.get(a.id)!;
  return checked(out, out);
}

/** A new level id that is none of the levels' ids. */
export const newProductLevelId = (ws: Workspace): string =>
  newId(
    'pl',
    productLevels(ws.settings).map((l) => l.id),
  );

/**
 * Moves an area into another area, or to the top for none (#541), optionally onto another level.
 * The validator refuses an area inside itself or below it, and a level not lower than the parent's.
 */
export function setAreaParent(
  ws: Workspace,
  areaId: string,
  parentId: string | undefined,
  level?: string,
): Result<Workspace> {
  const area = ws.areas.find((a) => a.id === areaId);
  if (!area) return fail(`areas.${areaId}`, 'error.ref.unknown');
  if (parentId !== undefined && areaSubtree(ws, area).some((a) => a.id === parentId))
    return fail(`areas.${areaId}.parentId`, 'error.product.cycle');
  const out = structuredClone(ws);
  const a = out.areas.find((x) => x.id === areaId)!;
  if (parentId === undefined) delete a.parentId;
  else a.parentId = parentId;
  if (level !== undefined) a.level = level;
  // Links of the areas the area left to its teams go (#584).
  dropStaleLinks(out);
  return checked(out, out);
}

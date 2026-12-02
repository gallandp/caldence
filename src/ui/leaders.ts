import { unitLeaders, type LineUnit, type Workspace } from '../core/model';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** "Led by A, B · Deputy: C" for a line unit (#579); empty without leaders. */
export function leadersText(ws: Workspace, unit: LineUnit, t: Translate): string {
  const names = (role: 'lead' | 'deputy') =>
    unitLeaders(unit)
      .filter((l) => l.role === role)
      .flatMap((l) => ws.people.find((p) => p.id === l.personId)?.name ?? [])
      .join(', ');
  const leads = names('lead');
  const deputies = names('deputy');
  return [
    leads ? t('line.tile.manager', { name: leads }) : '',
    deputies ? t('line.tile.deputies', { names: deputies }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

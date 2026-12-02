import { unitLeaders, type LineUnit, type Workspace } from '../core/model';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** "Led by A, B · Deputy: C" for a line unit (#579); empty without leaders. */
export function leadersText(ws: Workspace, unit: LineUnit, t: Translate): string {
  const names = (role: 'lead' | 'deputy') =>
    unitLeaders(unit)
      .filter((l) => l.role === role)
      .flatMap((l) => ws.people.find((p) => p.id === l.personId)?.name ?? []);
  const leads = names('lead');
  const deputies = names('deputy');
  return [
    leads.length > 0 ? t('line.tile.manager', { name: leads.join(', ') }) : '',
    deputies.length > 0
      ? t(deputies.length === 1 ? 'line.tile.deputies.one' : 'line.tile.deputies.other', {
          names: deputies.join(', '),
        })
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

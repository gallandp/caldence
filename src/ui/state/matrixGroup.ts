// The level the matrix groups its rows by (#542), remembered per browser like the sidebar.
import { writable } from 'svelte/store';

const KEY = 'caldence.matrixGroup';

/** The saved level id; '' (no grouping) when nothing is saved or storage is blocked. */
export function loadMatrixGroup(storage?: Pick<Storage, 'getItem'>): string {
  try {
    return (storage ?? globalThis.localStorage)?.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export const matrixGroup = writable<string>(loadMatrixGroup());

/** Sets and remembers the level; storage errors only mean it is not remembered. */
export function setMatrixGroup(
  value: string,
  storage?: Pick<Storage, 'setItem' | 'removeItem'>,
): void {
  matrixGroup.set(value);
  try {
    const target = storage ?? globalThis.localStorage;
    if (value) target?.setItem(KEY, value);
    else target?.removeItem(KEY);
  } catch {
    // Private mode or blocked storage: the choice lasts until the page is closed.
  }
}

// The product level the matrix groups its columns by (#541), remembered per browser.
import { writable } from 'svelte/store';

const KEY = 'caldence.matrixColumns';

/** The saved level id; '' (each product's own area) when nothing is saved or storage is blocked. */
export function loadMatrixColumns(storage?: Pick<Storage, 'getItem'>): string {
  try {
    return (storage ?? globalThis.localStorage)?.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export const matrixColumns = writable<string>(loadMatrixColumns());

/** Sets and remembers the level; storage errors only mean it is not remembered. */
export function setMatrixColumns(
  value: string,
  storage?: Pick<Storage, 'setItem' | 'removeItem'>,
): void {
  matrixColumns.set(value);
  try {
    const target = storage ?? globalThis.localStorage;
    if (value) target?.setItem(KEY, value);
    else target?.removeItem(KEY);
  } catch {
    // Private mode or blocked storage: the choice lasts until the page is closed.
  }
}

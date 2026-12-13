/**
 * Privacy for group counts: a group of fewer than MIN_GROUP people is never shown on its own.
 *
 * Primary suppression hides each small group. Secondary suppression then hides the next smallest
 * groups too, until the hidden groups add up to at least MIN_GROUP, so nobody can work a hidden
 * group out by subtracting the visible ones from a published total. Groups of zero are shown:
 * they reveal no one.
 */
export const MIN_GROUP = 10;

export interface GroupCount { label: string; n: number }
export interface SuppressedCounts {
  /** Groups shown with their exact count, largest first. */
  shown: GroupCount[];
  /** Groups combined into one "other" line (never fewer than MIN_GROUP people in total). */
  combined: { groups: number; n: number } | null;
  /** Whether the overall total may be published. False when even all groups together are too few. */
  totalShown: boolean;
  total: number;
}

export function suppressSmallGroups(rows: GroupCount[], k = MIN_GROUP): SuppressedCounts {
  const total = rows.reduce((s, r) => s + r.n, 0);
  if (total < k) return { shown: rows.filter((r) => r.n === 0), combined: null, totalShown: false, total: 0 };
  const visible = rows.filter((r) => r.n >= k || r.n === 0).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
  const hidden = rows.filter((r) => r.n > 0 && r.n < k);
  let hiddenSum = hidden.reduce((s, r) => s + r.n, 0);
  // Secondary suppression: pull the smallest non-zero visible groups into the hidden set.
  while (hidden.length && hiddenSum < k) {
    let i = -1;
    for (let j = visible.length - 1; j >= 0; j--) if (visible[j].n > 0) { i = j; break; }
    if (i < 0) break;
    const [r] = visible.splice(i, 1);
    hidden.push(r);
    hiddenSum += r.n;
  }
  return {
    shown: visible,
    combined: hidden.length ? { groups: hidden.length, n: hiddenSum } : null,
    totalShown: true,
    total,
  };
}

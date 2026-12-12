/** Text utilities shared by server and client. No Node APIs here. */

export type DiffOp = { t: "=" | "-" | "+"; text: string };

/** Word-level diff (LCS). Fine for clause-sized text. */
export function diffWords(a: string, b: string): DiffOp[] {
  const x = a.split(/\s+/).filter(Boolean), y = b.split(/\s+/).filter(Boolean);
  const n = x.length, m = y.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops: DiffOp[] = [];
  const push = (t: DiffOp["t"], w: string) => {
    const last = ops[ops.length - 1];
    if (last && last.t === t) last.text += " " + w;
    else ops.push({ t, text: w });
  };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { push("=", x[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) push("-", x[i++]);
    else push("+", y[j++]);
  }
  while (i < n) push("-", x[i++]);
  while (j < m) push("+", y[j++]);
  return ops;
}

function tokens(s: string): Set<string> {
  return new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3));
}

/** Word-overlap similarity, used for duplicate-proposal hints. */
export function similarity(a: string, b: string): number {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach((w) => { if (B.has(w)) inter++; });
  return inter / (A.size + B.size - inter);
}

/**
 * Split clause text into subsection paragraphs: "(1) ... (2) ...". A number in brackets only starts
 * a subsection at the start or after the end of a sentence, so "contravenes subsection (1) commits"
 * stays in one paragraph.
 */
export function subsections(text: string): string[] {
  return text.split(/(?<=^|[.;:]\s)(?=\(\d+\)\s)/).map((s) => s.trim()).filter(Boolean);
}

export function normaliseSpace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export function daysBetween(from: Date, to: Date): number {
  return Math.ceil((to.getTime() - from.getTime()) / 86_400_000);
}

export function fmtNum(n: number): string {
  return n.toLocaleString("en-GB");
}

export function fmtDate(d: Date | string): string {
  return new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

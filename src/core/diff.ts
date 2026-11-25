/** A region where two versions differ: `a[aStart, aEnd)` was replaced by `b[bStart, bEnd)`. Either side may be empty. */
export interface Hunk {
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

/** Regions up to this many cells (old lines × new lines) without unique lines are matched exactly. */
const DP_LIMIT = 250_000;

/**
 * Line diff of two versions of a file, given as per-line fingerprints. Patience diff: lines that occur exactly
 * once on each side anchor the match (in order), recursively; common prefixes and suffixes are matched first.
 * Stretches with no unique lines (repeated `}` or blank lines) are matched with an exact LCS when small, and
 * otherwise reported as changed.
 */
export function diffHunks(a: readonly string[], b: readonly string[]): Hunk[] {
  const pairs: number[] = []; // flattened (i, j) pairs, increasing in both
  match(a, b, 0, a.length, 0, b.length, pairs);
  const hunks: Hunk[] = [];
  let pi = -1;
  let pj = -1;
  for (let k = 0; k <= pairs.length; k += 2) {
    const i = k < pairs.length ? pairs[k] : a.length;
    const j = k < pairs.length ? pairs[k + 1] : b.length;
    if (i > pi + 1 || j > pj + 1) hunks.push({ aStart: pi + 1, aEnd: i, bStart: pj + 1, bEnd: j });
    pi = i;
    pj = j;
  }
  return hunks;
}

function match(a: readonly string[], b: readonly string[], a0: number, a1: number, b0: number, b1: number, out: number[]): void {
  while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) {
    out.push(a0++, b0++);
  }
  const tail: number[] = [];
  while (a1 > a0 && b1 > b0 && a[a1 - 1] === b[b1 - 1]) {
    a1--;
    b1--;
    tail.push(a1, b1);
  }
  if (a0 < a1 && b0 < b1) {
    const anchors = longestIncreasing(uniqueCommon(a, b, a0, a1, b0, b1));
    if (anchors.length > 0) {
      let pa = a0;
      let pb = b0;
      for (const [i, j] of anchors) {
        match(a, b, pa, i, pb, j, out);
        out.push(i, j);
        pa = i + 1;
        pb = j + 1;
      }
      match(a, b, pa, a1, pb, b1, out);
    } else if ((a1 - a0) * (b1 - b0) <= DP_LIMIT) {
      lcs(a, b, a0, a1, b0, b1, out);
    }
  }
  for (let k = tail.length - 2; k >= 0; k -= 2) out.push(tail[k], tail[k + 1]);
}

/** Lines occurring exactly once in `a[a0, a1)` and once in `b[b0, b1)`, as [i, j] in order of i. */
function uniqueCommon(a: readonly string[], b: readonly string[], a0: number, a1: number, b0: number, b1: number): [number, number][] {
  const seen = new Map<string, { na: number; nb: number; i: number; j: number }>();
  for (let i = a0; i < a1; i++) {
    const s = seen.get(a[i]);
    if (s) s.na++;
    else seen.set(a[i], { na: 1, nb: 0, i, j: -1 });
  }
  for (let j = b0; j < b1; j++) {
    const s = seen.get(b[j]);
    if (s) {
      s.nb++;
      s.j = j;
    }
  }
  const out: [number, number][] = [];
  for (const s of seen.values()) if (s.na === 1 && s.nb === 1) out.push([s.i, s.j]);
  return out.sort((x, y) => x[0] - y[0]);
}

/** Longest subsequence of pairs (sorted by i) that is also increasing in j. */
function longestIncreasing(pairs: [number, number][]): [number, number][] {
  const tails: number[] = []; // index into pairs of the smallest tail for each length
  const prev: number[] = new Array(pairs.length).fill(-1);
  for (let k = 0; k < pairs.length; k++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][1] < pairs[k][1]) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[k] = tails[lo - 1];
    tails[lo] = k;
  }
  const out: [number, number][] = [];
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) out.push(pairs[k]);
  return out.reverse();
}

/** Exact longest common subsequence of two small ranges. */
function lcs(a: readonly string[], b: readonly string[], a0: number, a1: number, b0: number, b1: number, out: number[]): void {
  const n = a1 - a0;
  const m = b1 - b0;
  const w = m + 1;
  // L[i][j]: LCS length of a[a0+i, a1) and b[b0+j, b1).
  const L = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      L[i * w + j] = a[a0 + i] === b[b0 + j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[a0 + i] === b[b0 + j]) {
      out.push(a0 + i, b0 + j);
      i++;
      j++;
    } else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) i++;
    else j++;
  }
}

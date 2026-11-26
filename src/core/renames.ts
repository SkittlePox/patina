import { hashLine } from './hash';
import { FileMarks } from './marks';

/** Below this similarity, a new file isn't taken to be a missing file under another name. */
export const RENAME_THRESHOLD = 0.5;

const BLANK = hashLine('');

/** The distinct non-blank line fingerprints a file's marks know about: its baseline, else its marked lines. */
function knownLines(fm: FileMarks): Set<string> {
  const out = new Set<string>();
  if (fm.base) {
    for (const h of fm.base) if (h !== BLANK) out.add(h);
  } else {
    for (const [, m] of fm.entries()) if (m.h !== BLANK) out.add(m.h);
  }
  return out;
}

/**
 * How much a file (fingerprints `lines`) looks like the one `fm` was recorded for, from 0 to 1: the share of
 * distinct non-blank lines they have in common, out of the larger of the two. Without a baseline only the marked
 * lines are known, so it's the share of those found in the file.
 */
export function similarity(fm: FileMarks, lines: readonly string[]): number {
  const known = knownLines(fm);
  if (known.size === 0) return 0;
  const now = new Set<string>();
  for (const h of lines) if (h !== BLANK) now.add(h);
  let common = 0;
  for (const h of known) if (now.has(h)) common++;
  return fm.base ? common / Math.max(known.size, now.size) : common / known.size;
}

export interface RenameCandidate {
  key: string;
  /** File name without its folder, to prefer moves that keep the name. */
  name: string;
}

/**
 * Pairs missing files with new files they were most likely renamed or moved to: best similarity first, each file
 * used once, at least `threshold` similar. On equal similarity, a candidate with the same file name wins.
 */
export function matchRenames(
  missing: readonly (RenameCandidate & { marks: FileMarks })[],
  created: readonly (RenameCandidate & { lines: readonly string[] })[],
  threshold = RENAME_THRESHOLD,
): { from: string; to: string; score: number }[] {
  const pairs: { from: string; to: string; score: number; sameName: boolean }[] = [];
  for (const m of missing) {
    for (const c of created) {
      const score = similarity(m.marks, c.lines);
      if (score >= threshold) pairs.push({ from: m.key, to: c.key, score, sameName: m.name === c.name });
    }
  }
  pairs.sort((a, b) => b.score - a.score || Number(b.sameName) - Number(a.sameName));
  const usedFrom = new Set<string>();
  const usedTo = new Set<string>();
  const out: { from: string; to: string; score: number }[] = [];
  for (const p of pairs) {
    if (usedFrom.has(p.from) || usedTo.has(p.to)) continue;
    usedFrom.add(p.from);
    usedTo.add(p.to);
    out.push({ from: p.from, to: p.to, score: p.score });
  }
  return out;
}

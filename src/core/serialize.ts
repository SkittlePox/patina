import { FileMarks, LineMark } from './marks';

/** A run of consecutive lines sharing category, timestamp and stale state. */
interface StoredRun {
  /** First line (0-based). */
  l: number;
  cat: string;
  t: number;
  /** Space-separated line fingerprints, one per line. */
  h: string;
  /** Space-separated context fingerprints, one per line. */
  x: string;
  st?: number;
  /** Most recent further change outside the editor (`staleLatest`). */
  sl?: number;
  rm?: number;
  /** Read by the user's own typing. */
  ed?: 1;
  /** Note on the run's first line. A line with a note always starts a run. */
  n?: string;
}

export interface StoredFile {
  version: 1;
  files: Record<string, StoredRun[]>;
  /** Tracked files' baselines: space-separated fingerprints of every line. (Older versions ignore this.) */
  base?: Record<string, string>;
  /** Files and folders never to track, relative to the workspace folder. (Older versions ignore this.) */
  neverTrack?: string[];
}

export function serialize(files: Map<string, FileMarks>, neverTrack: readonly string[] = []): string {
  const paths = [...files.keys()].filter((p) => !files.get(p)!.isEmpty).sort();
  const out: string[] = ['{', '  "version": 1,'];
  if (neverTrack.length) out.push(`  "neverTrack": ${JSON.stringify([...neverTrack].sort())},`);
  out.push('  "files": {');
  paths.forEach((path, pi) => {
    const runs = toRuns(files.get(path)!);
    const comma = pi < paths.length - 1 ? ',' : '';
    if (runs.length === 0) {
      out.push(`    ${JSON.stringify(path)}: []${comma}`);
      return;
    }
    out.push(`    ${JSON.stringify(path)}: [`);
    runs.forEach((r, ri) => out.push(`      ${JSON.stringify(r)}${ri < runs.length - 1 ? ',' : ''}`));
    out.push(`    ]${comma}`);
  });
  const tracked = paths.filter((p) => files.get(p)!.base !== undefined);
  if (tracked.length === 0) {
    out.push('  }', '}', '');
    return out.join('\n');
  }
  out.push('  },', '  "base": {');
  tracked.forEach((path, pi) => {
    out.push(`    ${JSON.stringify(path)}: ${JSON.stringify(files.get(path)!.base!.join(' '))}${pi < tracked.length - 1 ? ',' : ''}`);
  });
  out.push('  }', '}', '');
  return out.join('\n');
}

export function deserialize(text: string): Map<string, FileMarks> {
  return deserializeAll(text).files;
}

/** Marks by file, and the files and folders never to track. */
export function deserializeAll(text: string): { files: Map<string, FileMarks>; neverTrack: string[] } {
  const data = JSON.parse(text) as StoredFile;
  if (!data || typeof data !== 'object' || data.version !== 1 || typeof data.files !== 'object') {
    throw new Error('unrecognised Patina storage format');
  }
  const result = new Map<string, FileMarks>();
  const bases = data.base && typeof data.base === 'object' ? data.base : {};
  for (const [path, runs] of Object.entries(data.files)) {
    const fm = new FileMarks();
    const base = bases[path];
    if (typeof base === 'string' && base !== '') fm.base = base.split(' ');
    for (const r of runs) {
      const hs = r.h.split(' ');
      const xs = r.x.split(' ');
      hs.forEach((h, i) => {
        const m: LineMark = { cat: r.cat, t: r.t, h, c: xs[i] ?? '' };
        if (r.st !== undefined) m.stale = r.st;
        if (r.sl !== undefined) m.staleLatest = r.sl;
        if (r.rm !== undefined) m.removed = r.rm;
        if (r.ed) m.edited = true;
        if (i === 0 && typeof r.n === 'string' && r.n !== '') m.note = r.n;
        fm.lines[r.l + i] = m;
      });
    }
    if (!fm.isEmpty) result.set(path, fm);
  }
  const neverTrack = Array.isArray(data.neverTrack) ? data.neverTrack.filter((p): p is string => typeof p === 'string' && p !== '') : [];
  return { files: result, neverTrack };
}

function toRuns(fm: FileMarks): StoredRun[] {
  const runs: StoredRun[] = [];
  let cur: { run: StoredRun; hs: string[]; xs: string[]; next: number } | undefined;
  const flush = () => {
    if (!cur) return;
    cur.run.h = cur.hs.join(' ');
    cur.run.x = cur.xs.join(' ');
    runs.push(cur.run);
    cur = undefined;
  };
  for (const [line, m] of fm.entries()) {
    const continues =
      cur &&
      cur.next === line &&
      cur.run.cat === m.cat &&
      cur.run.t === m.t &&
      cur.run.st === m.stale &&
      cur.run.sl === m.staleLatest &&
      !!cur.run.ed === !!m.edited &&
      cur.run.rm === undefined &&
      m.removed === undefined &&
      m.note === undefined;
    if (!continues) {
      flush();
      const run: StoredRun = { l: line, cat: m.cat, t: m.t, h: '', x: '' };
      if (m.stale !== undefined) run.st = m.stale;
      if (m.staleLatest !== undefined) run.sl = m.staleLatest;
      if (m.removed !== undefined) run.rm = m.removed;
      if (m.edited) run.ed = 1;
      if (m.note !== undefined) run.n = m.note;
      cur = { run, hs: [], xs: [], next: line };
    }
    cur!.hs.push(m.h);
    cur!.xs.push(m.c);
    cur!.next = line + 1;
  }
  flush();
  return runs;
}

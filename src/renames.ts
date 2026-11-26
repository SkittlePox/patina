import * as vscode from 'vscode';
import { FileMarks, hashAll, linesFromText } from './core/marks';
import { matchRenames, similarity } from './core/renames';
import { excludeGlob, MarkStore } from './store';
import { ChangeTracker, decodeText } from './tracker';

/** Quiet time after the last delete or create before looking for renames (a `git mv` fires both, in any order). */
const SETTLE_MS = 1000;
/** New files are considered as rename targets for this long after they appear. */
const RECENT_MS = 2 * 60 * 1000;
const MAX_DIR_FILES = 2000;
/** Recently created files remembered at most (a build or package install can create thousands). */
const MAX_RECENT = 500;
/** Missing files looked for by name at startup (each is a workspace search). */
const MAX_STARTUP_SEARCHES = 50;

const basename = (uri: vscode.Uri) => uri.path.slice(uri.path.lastIndexOf('/') + 1);

/**
 * Follows renames and moves made outside the editor (`git mv`, `mv`, an agent): a tracked file disappears and a
 * new, untracked file with mostly the same lines appears, so its marks move to the new path. The editor reports
 * its own renames separately (see the store's `rename`).
 */
export class RenameDetector implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  /** Tracked files deleted on disk whose marks haven't found a new home. */
  private readonly missing = new Set<string>();
  /** Files (or folders) created recently, with when. */
  private readonly created = new Map<string, { uri: vscode.Uri; at: number }>();
  /** Line fingerprints of recently created files, read once (undefined: not text). */
  private readonly linesCache = new Map<string, string[] | undefined>();
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly store: MarkStore,
    private readonly tracker: ChangeTracker,
    private readonly log: vscode.OutputChannel,
  ) {}

  start(): void {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*', false, true, false);
    this.disposables.push(
      watcher,
      watcher.onDidDelete((u) => this.onDelete(u)),
      watcher.onDidCreate((u) => this.onCreate(u)),
    );
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.disposables.forEach((d) => d.dispose());
  }

  private onDelete(uri: vscode.Uri): void {
    const k = uri.toString();
    let any = false;
    for (const f of this.store.files()) {
      const fk = f.toString();
      if (fk === k || fk.startsWith(k + '/')) {
        this.missing.add(fk);
        any = true;
      }
    }
    if (any) this.schedule();
  }

  private onCreate(uri: vscode.Uri): void {
    if (uri.scheme !== 'file' || uri.path.includes('/.git/') || this.store.isStorageFile(uri)) return;
    if (!vscode.workspace.getWorkspaceFolder(uri)) return;
    const k = uri.toString();
    this.created.delete(k);
    this.linesCache.delete(k);
    this.created.set(k, { uri, at: Date.now() });
    if (this.created.size > MAX_RECENT) this.forget(this.created.keys().next().value!);
    if (this.missing.size > 0) this.schedule();
  }

  private forget(key: string): void {
    this.created.delete(key);
    this.linesCache.delete(key);
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.serialize(() => this.resolve());
    }, SETTLE_MS);
  }

  private async serialize(fn: () => Promise<void>): Promise<void> {
    const prev = this.running;
    const next = (async () => {
      await prev;
      await fn();
    })();
    this.running = next;
    await next;
  }

  /** Pair files that went missing with recently created ones and move their marks. */
  private async resolve(): Promise<void> {
    const now = Date.now();
    for (const [k, c] of this.created) if (now - c.at > RECENT_MS) this.forget(k);
    const missing = await this.stillMissing([...this.missing].map((k) => vscode.Uri.parse(k)));
    this.missing.clear();
    missing.forEach((u) => this.missing.add(u.toString()));
    if (missing.length === 0 || this.created.size === 0) return;
    const candidates: vscode.Uri[] = [];
    for (const { uri } of this.created.values()) candidates.push(...(await this.filesAt(uri)));
    await this.follow(missing, candidates, 'moved outside the editor');
  }

  /**
   * At startup: tracked files that are gone may have been moved while the editor was closed. Look for untracked
   * files with the same name in the same workspace folder.
   */
  async scanAtStartup(): Promise<void> {
    await this.serialize(async () => {
      const missing = await this.stillMissing(this.store.files());
      if (missing.length === 0) return;
      missing.forEach((u) => this.missing.add(u.toString()));
      const candidates = new Map<string, vscode.Uri>();
      for (const m of missing.slice(0, MAX_STARTUP_SEARCHES)) {
        const folder = vscode.workspace.getWorkspaceFolder(m);
        if (!folder) continue;
        const found = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, `**/${escapeGlob(basename(m))}`), excludeGlob(), 50);
        for (const f of found) candidates.set(f.toString(), f);
      }
      await this.follow(missing, [...candidates.values()], 'moved while the editor was closed');
    });
  }

  /** Move marks from missing files to the untracked candidates they match. */
  private async follow(missing: vscode.Uri[], candidates: vscode.Uri[], why: string): Promise<void> {
    const created: { key: string; name: string; lines: string[]; uri: vscode.Uri }[] = [];
    for (const uri of candidates) {
      if (this.store.get(uri) || this.store.isExcluded(uri) || this.store.isStorageFile(uri)) continue;
      const key = uri.toString();
      const lines = this.linesCache.has(key) ? this.linesCache.get(key) : await readLines(uri);
      if (this.created.has(key)) this.linesCache.set(key, lines);
      if (lines) created.push({ key: uri.toString(), name: basename(uri), lines, uri });
    }
    const gone = missing
      .map((uri) => ({ key: uri.toString(), name: basename(uri), marks: this.store.get(uri), uri }))
      .filter((m): m is { key: string; name: string; marks: FileMarks; uri: vscode.Uri } => m.marks !== undefined);
    const moved: vscode.Uri[] = [];
    for (const p of matchRenames(gone, created)) {
      const from = vscode.Uri.parse(p.from);
      const to = vscode.Uri.parse(p.to);
      if (this.store.get(to)) continue; // got marks of its own meanwhile
      this.store.rename(from, to);
      this.missing.delete(p.from);
      this.forget(p.to);
      this.log.appendLine(
        `${vscode.workspace.asRelativePath(from)} → ${vscode.workspace.asRelativePath(to)}: marks followed the file (${why}, ${Math.round(p.score * 100)}% similar)`,
      );
      await this.tracker.validateUri(to, why);
      moved.push(to);
    }
    if (moved.length === 1) vscode.window.setStatusBarMessage(`Patina: marks followed ${vscode.workspace.asRelativePath(moved[0])}`, 4000);
    else if (moved.length > 1) vscode.window.setStatusBarMessage(`Patina: marks followed ${moved.length} moved files`, 4000);
  }

  /** Tracked files that no longer exist on disk, most similar to `target` first (for the manual command). */
  async missingFiles(target?: vscode.Uri): Promise<{ uri: vscode.Uri; score?: number }[]> {
    const missing = await this.stillMissing(this.store.files().filter((u) => u.toString() !== target?.toString()));
    const lines = target && (await readLines(target));
    const out = missing.map((uri) => ({ uri, score: lines ? similarity(this.store.get(uri)!, lines) : undefined }));
    return out.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.uri.path.localeCompare(b.uri.path));
  }

  /** Move a missing file's marks to `to` (replacing any marks it has), then check them against its content. */
  async moveMarks(from: vscode.Uri, to: vscode.Uri): Promise<void> {
    await this.serialize(async () => {
      if (this.store.get(to)) this.store.removeUnder([to]);
      this.store.rename(from, to);
      this.missing.delete(from.toString());
      this.log.appendLine(`${vscode.workspace.asRelativePath(from)} → ${vscode.workspace.asRelativePath(to)}: marks moved by hand`);
      await this.tracker.validateUri(to, 'marks moved from another file');
    });
  }

  private async stillMissing(uris: vscode.Uri[]): Promise<vscode.Uri[]> {
    const out: vscode.Uri[] = [];
    await Promise.all(
      uris.map(async (u) => {
        try {
          await vscode.workspace.fs.stat(u);
        } catch {
          out.push(u);
        }
      }),
    );
    return out;
  }

  /** The file itself, or the files inside a created folder (a moved folder may be reported as one event). */
  private async filesAt(uri: vscode.Uri): Promise<vscode.Uri[]> {
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.type & vscode.FileType.Directory) {
        return await vscode.workspace.findFiles(new vscode.RelativePattern(uri, '**/*'), excludeGlob(), MAX_DIR_FILES);
      }
      return [uri];
    } catch {
      return [];
    }
  }
}

/** Line fingerprints of a file's current text: its open document if there is one, else its content on disk. */
async function readLines(uri: vscode.Uri): Promise<string[] | undefined> {
  const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (doc) return hashAll({ lineCount: doc.lineCount, lineAt: (i) => doc.lineAt(i).text });
  try {
    const text = decodeText(await vscode.workspace.fs.readFile(uri));
    return text === undefined ? undefined : hashAll(linesFromText(text));
  } catch {
    return undefined;
  }
}

function escapeGlob(name: string): string {
  return name.replace(/[*?[\]{}!]/g, (c) => `[${c}]`);
}

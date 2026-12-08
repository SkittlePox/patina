import * as vscode from 'vscode';
import { FileMarks, FileStats } from './core/marks';
import { deserializeAll, serialize } from './core/serialize';
import { PatinaConfig } from './config';

interface Entry {
  uri: vscode.Uri;
  folder: vscode.WorkspaceFolder;
  rel: string;
  marks: FileMarks;
  stats?: FileStats;
}

interface FolderState {
  folder: vscode.WorkspaceFolder;
  storage: vscode.Uri;
  /** The storage file exists but couldn't be parsed: never overwrite it. */
  broken: boolean;
  existed: boolean;
  /** Files and folders (relative paths) the user asked never to track. */
  neverTrack: Set<string>;
}

/** Why a file isn't tracked when it could be: the user's never-track list, or a `patina.exclude` pattern. */
export type Exclusion = 'neverTrack' | 'setting';

const SAVE_DELAY_MS = 1500;

/** All marks for all workspace folders, persisted per folder as JSON. */
export class MarkStore implements vscode.Disposable {
  private readonly entries = new Map<string, Entry>();
  private readonly folders = new Map<string, FolderState>();
  private readonly saveTimers = new Map<string, NodeJS.Timeout>();
  private readonly _onDidChangeMarks = new vscode.EventEmitter<vscode.Uri[]>();
  private readonly _onDidChangeStats = new vscode.EventEmitter<vscode.Uri[]>();
  /** Fired when marks for the given files changed (positions, categories, staleness, tracking). */
  readonly onDidChangeMarks = this._onDidChangeMarks.event;
  /** Fired when per-file statistics (explorer decorations) changed. */
  readonly onDidChangeStats = this._onDidChangeStats.event;
  private readonly _onDidChangeNeverTrack = new vscode.EventEmitter<void>();
  /** Fired when the never-track list of any folder changed (or was loaded). */
  readonly onDidChangeNeverTrack = this._onDidChangeNeverTrack.event;

  constructor(
    private readonly getConfig: () => PatinaConfig,
    private readonly log: vscode.OutputChannel,
    private readonly memento: vscode.Memento,
  ) {}

  dispose(): void {
    for (const t of this.saveTimers.values()) clearTimeout(t);
    this._onDidChangeMarks.dispose();
    this._onDidChangeStats.dispose();
    this._onDidChangeNeverTrack.dispose();
  }

  async loadAll(): Promise<void> {
    for (const folder of vscode.workspace.workspaceFolders ?? []) await this.loadFolder(folder);
  }

  async loadFolder(folder: vscode.WorkspaceFolder): Promise<void> {
    const storage = vscode.Uri.joinPath(folder.uri, this.getConfig().storageFile);
    const state: FolderState = { folder, storage, broken: false, existed: false, neverTrack: new Set() };
    this.folders.set(folder.uri.toString(), state);
    let text: string;
    try {
      text = new TextDecoder().decode(await vscode.workspace.fs.readFile(storage));
    } catch {
      return; // no marks yet
    }
    state.existed = true;
    try {
      const { files, neverTrack } = deserializeAll(text);
      for (const [rel, marks] of files) {
        const uri = vscode.Uri.joinPath(folder.uri, rel);
        this.entries.set(uri.toString(), { uri, folder, rel, marks });
      }
      neverTrack.forEach((p) => state.neverTrack.add(p));
      if (neverTrack.length) this._onDidChangeNeverTrack.fire();
      this.log.appendLine(`Loaded marks for ${this.filesIn(folder).length} file(s) from ${storage.fsPath}`);
    } catch (err) {
      state.broken = true;
      const msg = `Patina: couldn't read ${storage.fsPath} (${err instanceof Error ? err.message : err}). Marks for this folder won't be saved until it's fixed.`;
      this.log.appendLine(msg);
      void vscode.window.showErrorMessage(msg);
    }
  }

  unloadFolder(folder: vscode.WorkspaceFolder): void {
    const key = folder.uri.toString();
    this.flushFolder(key);
    this.folders.delete(key);
    for (const [k, e] of this.entries) if (e.folder.uri.toString() === key) this.entries.delete(k);
  }

  isStorageFile(uri: vscode.Uri): boolean {
    const s = uri.toString();
    for (const f of this.folders.values()) if (f.storage.toString() === s) return true;
    return false;
  }

  /** Marks for a file. Excluded files have none as far as the rest of Patina is concerned. */
  get(uri: vscode.Uri): FileMarks | undefined {
    return this.visible(uri)?.marks;
  }

  /** Whether a file is inside a workspace folder but never to be tracked (see `exclusion`). */
  isExcluded(uri: vscode.Uri): boolean {
    return this.exclusion(uri) !== undefined;
  }

  /** Why a file inside a workspace folder is never tracked, if it isn't: the never-track list or `patina.exclude`. */
  exclusion(uri: vscode.Uri): Exclusion | undefined {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    const rel = folder && relativePath(folder.uri, uri);
    return rel ? this.exclusionOf(folder.uri.toString(), rel) : undefined;
  }

  private exclusionOf(folderKey: string, rel: string): Exclusion | undefined {
    const never = this.folders.get(folderKey)?.neverTrack;
    if (never?.size) {
      for (const p of never) if (rel === p || rel.startsWith(p + '/')) return 'neverTrack';
    }
    return this.getConfig().isExcluded(rel) ? 'setting' : undefined;
  }

  private excluded(e: Entry): boolean {
    return this.exclusionOf(e.folder.uri.toString(), e.rel) !== undefined;
  }

  /** Whether a file or folder is on its workspace folder's never-track list itself (not just inside a listed folder). */
  isListedNeverTrack(uri: vscode.Uri): boolean {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    const rel = folder && relativePath(folder.uri, uri);
    return !!rel && !!this.folders.get(folder.uri.toString())?.neverTrack.has(rel);
  }

  /** Every listed never-track path, as absolute file system paths (for menus). */
  neverTrackPaths(): string[] {
    const out: string[] = [];
    for (const f of this.folders.values()) for (const p of f.neverTrack) out.push(vscode.Uri.joinPath(f.folder.uri, p).fsPath);
    return out;
  }

  /**
   * Never track these files or folders: forget their marks and keep them from being tracked again (by typing,
   * marking or following a rename). Returns how many were newly listed.
   */
  neverTrack(targets: vscode.Uri[]): number {
    let added = 0;
    for (const t of targets) {
      const folder = vscode.workspace.getWorkspaceFolder(t);
      const state = folder && this.folders.get(folder.uri.toString());
      const rel = folder && relativePath(folder.uri, t);
      if (!state || !rel || state.neverTrack.has(rel)) continue;
      state.neverTrack.add(rel);
      this.scheduleSave(folder.uri.toString());
      added++;
    }
    this.removeUnder(targets);
    if (added) {
      this._onDidChangeNeverTrack.fire();
      this._onDidChangeStats.fire(targets);
    }
    return added;
  }

  /** Take files or folders off the never-track list (and any listed paths inside a folder). Returns how many were removed. */
  allowTracking(targets: vscode.Uri[]): number {
    let removed = 0;
    for (const t of targets) {
      const folder = vscode.workspace.getWorkspaceFolder(t);
      const state = folder && this.folders.get(folder.uri.toString());
      const rel = folder && relativePath(folder.uri, t);
      if (!state || !rel) continue;
      for (const p of [...state.neverTrack]) {
        if (p !== rel && !p.startsWith(rel + '/')) continue;
        state.neverTrack.delete(p);
        removed++;
      }
      this.scheduleSave(folder.uri.toString());
    }
    if (removed) {
      this._onDidChangeNeverTrack.fire();
      this._onDidChangeStats.fire(targets);
    }
    return removed;
  }

  /** The entry for a file unless it's excluded. Entries excluded by a pattern stay in storage, hidden, in case the pattern is removed. */
  private visible(uri: vscode.Uri): Entry | undefined {
    const e = this.entries.get(uri.toString());
    return e && !this.excluded(e) ? e : undefined;
  }

  /** Marks for a file, created on demand. Undefined if the file isn't inside a workspace folder, or is excluded. */
  getOrCreate(uri: vscode.Uri): FileMarks | undefined {
    const existing = this.entries.get(uri.toString());
    if (existing) return this.excluded(existing) ? undefined : existing.marks;
    if (uri.scheme !== 'file') return undefined;
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (!folder || !this.folders.has(folder.uri.toString())) return undefined;
    const rel = relativePath(folder.uri, uri);
    if (!rel || this.isStorageFile(uri) || this.exclusionOf(folder.uri.toString(), rel)) return undefined;
    const entry: Entry = { uri, folder, rel, marks: new FileMarks() };
    this.entries.set(uri.toString(), entry);
    return entry.marks;
  }

  files(): vscode.Uri[] {
    return [...this.entries.values()].filter((e) => !this.excluded(e)).map((e) => e.uri);
  }

  stats(uri: vscode.Uri): FileStats | undefined {
    return this.visible(uri)?.stats;
  }

  setStats(uri: vscode.Uri, stats: FileStats | undefined, fire = true): void {
    const e = this.entries.get(uri.toString());
    if (!e) return;
    e.stats = stats;
    if (fire) this._onDidChangeStats.fire([uri]);
  }

  fireStats(uris: vscode.Uri[]): void {
    if (uris.length) this._onDidChangeStats.fire(uris);
  }

  /** Record that marks for these files changed: re-render and schedule a save. */
  changed(uris: vscode.Uri[]): void {
    if (!uris.length) return;
    const touchedFolders = new Set<string>();
    const removed: vscode.Uri[] = [];
    for (const uri of uris) {
      const e = this.entries.get(uri.toString());
      if (!e) continue;
      touchedFolders.add(e.folder.uri.toString());
      if (e.marks.isEmpty) {
        this.entries.delete(uri.toString());
        removed.push(uri);
      }
    }
    for (const f of touchedFolders) this.scheduleSave(f);
    this._onDidChangeMarks.fire(uris);
    if (removed.length) this._onDidChangeStats.fire(removed);
  }

  /** Remove all marks for the given files and/or everything under the given folders, and stop tracking them. Returns affected files. */
  removeUnder(targets: vscode.Uri[]): vscode.Uri[] {
    const affected: vscode.Uri[] = [];
    for (const [k, e] of this.entries) {
      if (targets.some((t) => k === t.toString() || k.startsWith(t.toString() + '/'))) {
        e.marks.lines = [];
        e.marks.base = undefined;
        affected.push(e.uri);
      }
    }
    this.changed(affected);
    return affected;
  }

  countUnder(target: vscode.Uri): number {
    const t = target.toString();
    let n = 0;
    for (const k of this.entries.keys()) if (k === t || k.startsWith(t + '/')) n++;
    return n;
  }

  /** Follow a file or folder rename done inside the editor. */
  rename(oldUri: vscode.Uri, newUri: vscode.Uri): void {
    this.renameNeverTrack(oldUri, newUri);
    const o = oldUri.toString();
    const moved: vscode.Uri[] = [];
    for (const [k, e] of [...this.entries]) {
      if (k !== o && !k.startsWith(o + '/')) continue;
      const target = vscode.Uri.parse(newUri.toString() + k.slice(o.length));
      this.entries.delete(k);
      const folder = vscode.workspace.getWorkspaceFolder(target);
      if (!folder || !this.folders.has(folder.uri.toString())) {
        moved.push(e.uri); // moved out of the workspace: drop
        this.scheduleSave(e.folder.uri.toString());
        continue;
      }
      this.scheduleSave(e.folder.uri.toString());
      const entry: Entry = { uri: target, folder, rel: relativePath(folder.uri, target)!, marks: e.marks, stats: e.stats };
      this.entries.set(target.toString(), entry);
      this.scheduleSave(folder.uri.toString());
      moved.push(e.uri, target);
    }
    if (moved.length) {
      this._onDidChangeMarks.fire(moved);
      this._onDidChangeStats.fire(moved);
    }
  }

  /** A never-tracked file or folder renamed inside the editor stays never-tracked under its new name. */
  private renameNeverTrack(oldUri: vscode.Uri, newUri: vscode.Uri): void {
    const from = vscode.workspace.getWorkspaceFolder(oldUri);
    const to = vscode.workspace.getWorkspaceFolder(newUri);
    const fromState = from && this.folders.get(from.uri.toString());
    const oldRel = from && relativePath(from.uri, oldUri);
    if (!fromState?.neverTrack.size || !oldRel) return;
    const toState = to && this.folders.get(to.uri.toString());
    const newRel = to && relativePath(to.uri, newUri);
    let changed = false;
    for (const p of [...fromState.neverTrack]) {
      if (p !== oldRel && !p.startsWith(oldRel + '/')) continue;
      fromState.neverTrack.delete(p);
      if (toState && newRel) toState.neverTrack.add(newRel + p.slice(oldRel.length));
      changed = true;
    }
    if (!changed) return;
    this.scheduleSave(from.uri.toString());
    if (to) this.scheduleSave(to.uri.toString());
    this._onDidChangeNeverTrack.fire();
  }

  async flush(): Promise<void> {
    await Promise.all([...this.saveTimers.keys()].map((k) => this.flushFolder(k)));
  }

  private scheduleSave(folderKey: string): void {
    const existing = this.saveTimers.get(folderKey);
    if (existing) clearTimeout(existing);
    this.saveTimers.set(
      folderKey,
      setTimeout(() => void this.flushFolder(folderKey), SAVE_DELAY_MS),
    );
  }

  private async flushFolder(folderKey: string): Promise<void> {
    const timer = this.saveTimers.get(folderKey);
    if (timer) clearTimeout(timer);
    this.saveTimers.delete(folderKey);
    const state = this.folders.get(folderKey);
    if (!state || state.broken) return;
    const files = new Map<string, FileMarks>();
    for (const e of this.filesIn(state.folder)) files.set(e.rel, e.marks);
    if (files.size === 0 && state.neverTrack.size === 0 && !state.existed) return;
    try {
      await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(state.storage, '..'));
      await vscode.workspace.fs.writeFile(state.storage, new TextEncoder().encode(serialize(files, [...state.neverTrack])));
      if (!state.existed) {
        state.existed = true;
        void this.suggestIgnore(state);
      }
    } catch (err) {
      this.log.appendLine(`Failed to save ${state.storage.fsPath}: ${err}`);
    }
  }

  private filesIn(folder: vscode.WorkspaceFolder): Entry[] {
    const key = folder.uri.toString();
    return [...this.entries.values()].filter((e) => e.folder.uri.toString() === key);
  }

  /** First time a storage file is created in a git repo, offer to keep it out of version control. */
  private async suggestIgnore(state: FolderState): Promise<void> {
    const memKey = `patina.ignorePrompted:${state.folder.uri.toString()}`;
    if (this.memento.get(memKey)) return;
    const root = state.folder.uri;
    const gitDir = vscode.Uri.joinPath(root, '.git');
    try {
      const stat = await vscode.workspace.fs.stat(gitDir);
      if (!(stat.type & vscode.FileType.Directory)) return;
    } catch {
      return;
    }
    const rel = relativePath(root, state.storage);
    if (!rel) return;
    const read = async (u: vscode.Uri) => {
      try {
        return new TextDecoder().decode(await vscode.workspace.fs.readFile(u));
      } catch {
        return '';
      }
    };
    const exclude = vscode.Uri.joinPath(gitDir, 'info', 'exclude');
    const gitignore = vscode.Uri.joinPath(root, '.gitignore');
    const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    const covers = (text: string) =>
      text.split(/\r?\n/).some((l) => {
        const p = l.trim().replace(/^\//, '').replace(/\/$/, '');
        return p === rel || p === rel.split('/').pop() || (dir !== '' && p === dir);
      });
    if (covers(await read(exclude)) || covers(await read(gitignore))) return;

    const privateOpt = 'Add to .git/info/exclude (private)';
    const sharedOpt = 'Add to .gitignore';
    const never = "Don't ask again";
    const choice = await vscode.window.showInformationMessage(
      `Patina saves your reading marks in ${rel}. Keep it out of git?`,
      privateOpt,
      sharedOpt,
      never,
    );
    if (!choice) return;
    await this.memento.update(memKey, true);
    if (choice === never) return;
    const target = choice === privateOpt ? exclude : gitignore;
    const existing = await read(target);
    const line = '/' + rel;
    const text = existing + (existing && !existing.endsWith('\n') ? '\n' : '') + line + '\n';
    try {
      if (choice === privateOpt) await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(gitDir, 'info'));
      await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(text));
    } catch (err) {
      void vscode.window.showErrorMessage(`Patina: couldn't update ${target.fsPath}: ${err}`);
    }
  }
}

/** Glob of what file searches skip: `files.exclude`, `search.exclude`, `.git` and the storage file. */
export function excludeGlob(): string {
  const keys = new Set<string>(['**/.git/**']);
  for (const section of ['files.exclude', 'search.exclude']) {
    const obj = vscode.workspace.getConfiguration().get<Record<string, unknown>>(section) ?? {};
    for (const [k, v] of Object.entries(obj)) if (v === true) keys.add(k);
  }
  const storageFile = vscode.workspace.getConfiguration('patina').get<string>('storageFile');
  if (storageFile) keys.add(`**/${storageFile}`);
  return `{${[...keys].join(',')}}`;
}

export function relativePath(base: vscode.Uri, uri: vscode.Uri): string | undefined {
  const b = base.path.endsWith('/') ? base.path : base.path + '/';
  return uri.path.startsWith(b) ? uri.path.slice(b.length) : undefined;
}

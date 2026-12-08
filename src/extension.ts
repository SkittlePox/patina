import * as vscode from 'vscode';
import { registerCommands } from './commands';
import { PatinaConfig, readConfig } from './config';
import { DecorationRenderer } from './decorations';
import { ExplorerDecorations } from './explorer';
import { MarkHoverProvider } from './hover';
import { RenameDetector } from './renames';
import { MarkStore } from './store';
import { ChangeTracker } from './tracker';

let store: MarkStore | undefined;

/** Exposed for integration tests. */
export interface PatinaApi {
  store: MarkStore;
  tracker: ChangeTracker;
  renderer: DecorationRenderer;
}

export async function activate(context: vscode.ExtensionContext): Promise<PatinaApi> {
  let cfg = readConfig();
  const getConfig = (): PatinaConfig => cfg;
  const log = vscode.window.createOutputChannel('Patina');

  store = new MarkStore(getConfig, log, context.workspaceState);
  await store.loadAll();

  const tracker = new ChangeTracker(store, log);
  tracker.start();
  const renames = new RenameDetector(store, tracker, log);
  renames.start();
  const renderer = new DecorationRenderer(store, cfg, vscode.Uri.joinPath(context.globalStorageUri, 'gutter').fsPath);
  const explorer = new ExplorerDecorations(store, getConfig);
  // Shown only while highlights are hidden, as a reminder and a way back.
  const hiddenItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  hiddenItem.text = '$(eye-closed) Patina';
  hiddenItem.tooltip = 'Patina highlights are hidden (marks are still tracked). Click to show them.';
  hiddenItem.command = 'patina.toggleHighlights';
  const updateHiddenItem = () => (cfg.highlightsEnabled ? hiddenItem.hide() : hiddenItem.show());
  updateHiddenItem();
  // For menus: "Allow Tracking" only on files and folders set to never be tracked.
  const updateNeverTrackContext = () => void vscode.commands.executeCommand('setContext', 'patina.neverTrackPaths', store!.neverTrackPaths());
  updateNeverTrackContext();

  context.subscriptions.push(
    log,
    store,
    tracker,
    renames,
    renderer,
    explorer,
    hiddenItem,
    vscode.window.registerFileDecorationProvider(explorer),
    store.onDidChangeNeverTrack(() => {
      updateNeverTrackContext();
      renderer.renderAll();
    }),
    vscode.languages.registerHoverProvider({ scheme: 'file' }, new MarkHoverProvider(store, getConfig)),
    ...registerCommands(store, tracker, renames, getConfig),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('patina')) return;
      const storageChanged = e.affectsConfiguration('patina.storageFile');
      const excludeChanged = e.affectsConfiguration('patina.exclude');
      cfg = readConfig();
      renderer.applyConfig(cfg);
      updateHiddenItem();
      explorer.refreshAll();
      // Files that just stopped being excluded may have changed while hidden.
      if (excludeChanged) void tracker.validateAll('exclusions changed').then(() => renderer.renderAll());
      if (storageChanged) {
        void vscode.window.showInformationMessage('Patina: reload the window to use the new storage file location.');
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(async (e) => {
      e.removed.forEach((f) => store!.unloadFolder(f));
      for (const f of e.added) await store!.loadFolder(f);
      await tracker.validateAll('workspace folder added');
      renderer.renderAll();
    }),
  );

  // Anything that changed while the editor wasn't watching is foreign: validate everything now.
  const r = await tracker.validateAll('changed while editor was closed');
  log.appendLine(`Validated ${r.files} file(s); ${r.stale} line(s) newly stale.`);
  renderer.renderAll();
  // Files that went missing while the editor was closed may have been renamed or moved.
  void renames.scanAtStartup();
  return { store, tracker, renderer };
}

export async function deactivate(): Promise<void> {
  await store?.flush();
}

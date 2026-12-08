# Patina reference

- [Commands](#commands)
- [Marks](#marks)
- [Categories and keybindings](#categories-and-keybindings)
- [Colors](#colors)
- [Notes](#notes)
- [Settings](#settings)
- [What gets tracked](#what-gets-tracked)
- [Renames and moves](#renames-and-moves)
- [How change detection works](#how-change-detection-works)
- [Known limitations](#known-limitations)
- [Storage](#storage)
- [Development](#development)

## Commands

| Action | Default key | Command |
| --- | --- | --- |
| Mark selected lines as read | `ctrl+alt+r` | `Patina: Mark Lines as Read` |
| Mark as attend-to-next | `ctrl+alt+n` | `Patina: Mark Lines as Attend To Next` |
| Mark as question | `ctrl+alt+q` | `Patina: Mark Lines as Question` |
| Mark as any category (picker) | — | `Patina: Mark Lines As…` |
| Add or edit a note on the line | `ctrl+alt+m` | `Patina: Add or Edit Note on Line…` |
| Remove the line's note | — | `Patina: Remove Note on Line` |
| Clear marks on selected lines | `ctrl+alt+u` | `Patina: Clear Marks on Lines` |
| Hide or show highlights in every editor | `ctrl+alt+h` | `Patina: Toggle Highlights` |
| Mark whole file(s)/folder(s) | explorer menu → Patina | `Patina: Mark Whole File(s) as Read` / `…As…` |
| Track file(s)/folder(s) without marking them | explorer menu → Patina | `Patina: Track Changes in File(s)` |
| Clear file(s)/folder(s) and stop tracking them (until edited or marked again) | explorer menu → Patina | `Patina: Clear All Marks in File(s)` |
| Clear file(s)/folder(s) and never track them again | explorer menu → Patina | `Patina: Never Track File(s)` |
| Undo "never track" | explorer menu → Patina | `Patina: Allow Tracking File(s) Again` |
| Give a file the marks of a tracked file that's gone | explorer or editor menu → Patina | `Patina: Move Marks Here from a Missing File…` |
| Re-check everything | — | `Patina: Re-check All Marks Against Current File Contents` |

The editor's right-click menu has a **Patina** submenu with the same actions.

## Marks

- Each line holds one mark, so marking a line again replaces its mark.
- Re-marking also clears stale state. That's how you acknowledge a change once you've reread it.
- In a [tracked file](#what-gets-tracked), a line without a mark that changes outside the editor gets a stale mark of its own. Mark it, or clear its mark, to dismiss it.
- **Read** marks fade over `patina.read.fadeDays`. Other categories keep a fixed color.
- Lines you type on become read, dated now. Their hover and end-of-line note say **Edited** (`patina.edited.label`) instead of **Read**. Marking such a line explicitly turns it back into Read.
- **Notes:** any marked line can hold a note. See [Notes](#notes).
- **Hover** a marked line to see its category, when it was marked and how far it has faded. If it's stale, the hover also says when the change was first detected and, if it changed again, most recently.
- **Explorer badges:**
  - `✓` means the whole file is read.
  - `!` means it has stale lines.

  Badges use the normal text color, and file names aren't recolored, so git's colors stay unambiguous. Hover a file to see its read percentage and how long ago it was read on average.
- **Marking a folder** skips files excluded by `files.exclude`, `search.exclude` or `patina.exclude`. It also skips binary files and files over 5 MB.

## Categories and keybindings

```jsonc
// settings.json
"patina.categories": {
  "next":     { "label": "Attend to next" },
  "question": { "label": "Question", "plural": "Questions" },
  "todo":     { "label": "Todo", "plural": "Todos", "color": "rgba(255, 150, 0, 0.22)" }
}
```

`plural` is used in counts other than one, such as `2 Questions` in a folded block's summary. Without it, counts use the label as written (`2 Attend to next`).

```jsonc
// keybindings.json
{ "key": "ctrl+alt+t", "command": "patina.mark", "args": { "category": "todo" }, "when": "editorTextFocus" }
```

Categories without colors take them from the palette. Custom categories get the palette's extra colors in order.

## Colors

| `patina.palette` | |
| --- | --- |
| `default` | Green → yellow → gray for read, red for stale, blue/purple categories |
| `muted` | Soft, low-contrast tones |
| `supermuted` | Barely-there tints, close to gray |
| `vivid` | Saturated, high-contrast colors |
| `colorblind` | Okabe–Ito colors: blue → sky → gray for read, vermillion for stale, no red/green distinctions |

**Two sets per palette:** translucent colors for line backgrounds, and stronger ones for gutter bars.

**Your own colors:** any color setting you set overrides the palette, and the rest still come from it. Colors can be any CSS color, such as `rgba(r, g, b, a)` or `#rrggbbaa`.

```jsonc
"patina.palette": "muted",
"patina.read.fadeColors": ["rgba(46, 160, 67, 0.22)", "rgba(210, 180, 40, 0.18)", "rgba(128, 128, 128, 0.12)"],
"patina.read.gutterFadeColors": ["rgba(46, 160, 67, 1)", "rgba(210, 180, 40, 0.8)", "rgba(128, 128, 128, 0.5)"],
"patina.stale.color": "rgba(230, 60, 60, 0.28)",
"patina.stale.gutterColor": "#e63c3c",
"patina.categories": {
  "next": { "label": "Attend to next", "color": "rgba(64, 140, 255, 0.22)", "gutterColor": "rgba(64, 140, 255, 0.9)" }
}
```

**Gutter fallback:** if you set a background color but not its gutter version, the gutter uses a more opaque version of the background color.

**Gutter bar placement:** the bar shares its column with breakpoints and other extensions' gutter icons, and needs `editor.glyphMargin` turned on (it is by default). There's no left-edge stripe option: extensions can only draw on the code layer, so a stripe would cover the first character of each line.

## Notes

Press `ctrl+alt+m` (**Patina: Add or Edit Note on Line…**) to write a note on the cursor line, or click **Add note** in a marked line's hover. With several lines selected, the note goes on the first one. If that line has no mark yet, Patina asks which mark to give the selection, since notes live on marks. To change a note, run the command again or click **Edit note** in the hover. Clear the text, or click **Remove note**, to remove it.

- The note shows at the end of its line, wherever the cursor is: `✎ why does this retry twice?`. On the cursor line it follows the mark's own note: `Question · 2h ago · ✎ why does this retry twice?`. Turn off `patina.notes.allLines` to show notes on the cursor line only.
- Notes longer than `patina.notes.maxLength` (default 80) are cut short with `…`. The hover shows the whole note.
- A note stays with its line when the line is marked again with any category, typed on, moved, or changed outside the editor (it goes stale with its note).
- Clearing a line's mark removes its note.
- Splitting a line keeps the note on the part where it started; the new line gets none. Joining a noted line onto the one above (backspace at its start) moves the note there. Deleting the line deletes the note.
- A folded block's summary lists the notes inside it, its first line included: `✎ why twice? | check bounds +2 more`.
- The explorer tooltip counts a file's notes.

`patina.notes.format` sets the text, with a `{note}` placeholder (default `✎ {note}`). The `{note}` placeholder also works in `patina.annotations.format`. A kind of mark whose template uses `{note}` places the note itself, instead of having it appended.

## Folded blocks

When you fold a block, the end of its first line shows a summary of the marks inside it, for example:

```
Contents 60% read · avg 3h ago · 2 Questions · ⚠ 1 line changed outside editor · most recently 2h ago · ✎ why twice?
```

The summary replaces the first line's own end-of-line note. Its note, if any, is listed with the block's notes. Blocks that hide fewer than `patina.fold.summaryMinLines` lines (default 5), such as a short loop or argument list, show their summary only while the cursor is on their first line. They still get the blended highlight.

Folded definitions are the exception: a folded class, function, method, constructor, struct, interface or enum always shows its summary, however short it is, so a small dataclass still gets one. A fold counts as a definition when the language reports one named on its first line, or just below the decorators it starts with. Right after the window opens, the language's extension may need a few seconds before it reports definitions; Patina keeps asking for about half a minute. Turn off `patina.fold.definitions` to apply the size limit to them too.

Folded parameter lists of function and method definitions are treated the same way, whatever their size. Turn on `patina.fold.parameterLists` to treat them like any other block. A fold counts as a parameter list when its first line ends inside an open `(` and the language reports a function, method or constructor named on that line. That excludes folded call arguments, but it needs the language's extension to provide document symbols (Python, TypeScript and most others do). Set `patina.fold.summary` to `cursorLine` to show summaries only on the cursor line, or `off` to hide them. Summaries appear only in files Patina tracks.

The text comes from `patina.fold.summaryFormat`, a set of named segments joined with ` · ` in this order: `read`, `readAge`, `edited`, `categories`, `stale`, `staleAge`, `notes`, then any keys you add. Set a segment to an empty string to hide it. Keys you leave out keep their defaults. A segment is also left out when any placeholder in it has nothing to report (a count of zero, or an age with no lines to measure):

```jsonc
"patina.fold.summaryFormat": {
  "read": "Contents {readPercent}% read",
  "readAge": "avg {readAge} ago",
  "edited": "",   // hidden by default; e.g. "{edited:line} edited, most recently {editedNewest} ago"
  "categories": "{categories}",
  "stale": "⚠ {stale:line} changed outside editor",
  "staleAge": "most recently {staleNewest} ago",
  "notes": "✎ {noteList}"
}
```

| Placeholder | |
| --- | --- |
| `{lines}`, `{read}`, `{unread}`, `{readPercent}` | Non-blank lines, read lines (including lines you typed on), unread lines, read percentage |
| `{readAge}`, `{readNewest}`, `{readOldest}` | Average, most recent and oldest read age (`5m`, `3h`, `2d`) |
| `{edited}`, `{editedAge}`, `{editedNewest}` | Lines you typed on, their average and most recent age |
| `{stale}`, `{staleNewest}` | Lines changed outside the editor, and how long ago the most recent change was detected |
| `{categories}` | Per-category counts, such as `2 Questions, 1 Attend to next` (see `plural` under [Categories](#categories-and-keybindings)) |
| `{cat.<id>}` | Count for one category, such as `{cat.question}` |
| `{notes}`, `{noteList}` | Number of [notes](#notes) in the block (first line included), and the notes joined with ` \| `, as many as fit in `patina.notes.maxLength`, then `+N more` |

`{name:word}` on a count adds a pluralised word: `{edited:line}` gives `1 line` or `14 lines`.

Add `|lower`, `|upper` or `|capitalize` to any placeholder to change its case, such as `{categories|lower}`. This works in end-of-line note templates too.

**Highlight:** while a block is folded, its first line takes the average color of all non-blank lines in the block, the first line included. Read lines add their fade color, stale lines the stale color, category lines their category color, and unmarked lines nothing. So a mostly unread block gets a faint tint. Each stale line counts as `patina.fold.staleWeight` lines (default 10), so even a few stale lines make the folded line stand out. Turn this off with `patina.fold.highlight`. Set `"editor.foldingHighlight": false` too, or the editor's own tint on folded lines covers this color.

Clicking the summary unfolds the block, just like clicking the editor's `⋯`.

Patina detects folds from the editor's visible lines, so it updates as you fold, unfold and scroll. A block folded right at the bottom edge of the window gets its summary once the line after it scrolls into view.

## End-of-line notes

The cursor line shows a faint note about its mark (turn this off with `patina.annotations.cursorLine`). Turn on `patina.annotations.staleLines` to show the note on every stale line, wherever the cursor is. `patina.annotations.format` sets the text for each kind of mark. Missing keys keep their defaults, and an empty string hides the note for that kind:

```jsonc
"patina.annotations.format": {
  "read": "{label} · {age} ago",
  "edited": "{label} · {age} ago",
  "stale": ["⚠ changed outside editor {staleAge} ago", "most recently {staleLatestAge} ago", "was last {label|lower} {age} ago"],
  "staleUnmarked": ["⚠ changed outside editor {staleAge} ago", "most recently {staleLatestAge} ago", "{removed:line} deleted nearby"],
  "category": "{label} · {age} ago",
  "question": "❓ {date}"   // a category id gives that category its own text
}
```

`stale` is for marked lines that changed outside the editor. `staleUnmarked` is for lines that had no mark before they changed, in a tracked file. A stale line that changes outside the editor again keeps the time of the first change and also records the latest one: `⚠ changed outside editor 17m ago · most recently 1m ago`.

Each value is a string, or a list of segments joined with ` · `, using the same rules as the folded-block summary. A segment is left out when any placeholder in it has nothing to report. For example, `["⚠ changed {staleAge} ago", "{removed:line} deleted nearby"]` mentions deleted lines only when there are some. `"⚠ changed outside editor {staleAge} ago · was last {label|lower} {age} ago"` ends with `was last read 5h ago`.

| Placeholder | |
| --- | --- |
| `{label}` | The mark's label, such as `Read`, `Edited` or `Question` |
| `{staleLabel}` | `patina.stale.label` (stale only) |
| `{age}`, `{date}` | When the line was marked (`5h`, `2026-11-04 14:30`) |
| `{faded}` | How far a read mark has faded, in percent |
| `{note}` | The line's [note](#notes). Without it in the template, a note is appended |
| `{staleAge}`, `{staleDate}` | When a change outside the editor was first detected (stale only) |
| `{staleLatestAge}`, `{staleLatestDate}` | When a further change was most recently detected, if the line changed again after going stale |
| `{removed}` | Lines deleted next to this one outside the editor (stale only) |

**Labels:** `patina.read.label`, `patina.edited.label` and `patina.stale.label` name the three built-in kinds of mark. Categories get their labels from `patina.categories`. Labels appear in notes, hovers, the explorer tooltip and the **Mark Lines As…** picker.

The end-of-line note uses the theme color `patina.annotationForeground`, which you can override in `workbench.colorCustomizations`.

## Settings

| Setting | Default | |
| --- | --- | --- |
| `patina.palette` | `supermuted` | Built-in palette |
| `patina.highlights.enabled` | `true` | Draw highlights, scrollbar marks and end-of-line text. Off: everything is still tracked, explorer badges and hovers still work, and a status-bar item offers to turn them back on. `ctrl+alt+h` toggles it |
| `patina.highlightStyle` | `background` | `background`: tint the line. `gutter`: bar left of the line numbers. `gutterAndBackground`: both |
| `patina.categories` | `next`, `question` | Static categories: label, optional `plural`, `color` and `gutterColor` |
| `patina.read.label` | `Read` | |
| `patina.edited.label` | `Edited` | Label for lines read by typing on them |
| `patina.read.fadeDays` | `30` | How long a read mark takes to fully fade |
| `patina.read.fadeColors` | from palette | Background fade stops, evenly spaced over the fade duration |
| `patina.read.gutterFadeColors` | from palette | Gutter fade stops |
| `patina.stale.label` | `Stale` | Label for lines changed outside the editor |
| `patina.stale.color` | from palette | Background for stale lines |
| `patina.stale.gutterColor` | from palette | Gutter bar for stale lines |
| `patina.annotations.cursorLine` | `true` | Faint end-of-line note on the cursor line |
| `patina.annotations.staleLines` | `false` | Show the note on every stale line, not just the cursor line |
| `patina.annotations.format` | see [End-of-line notes](#end-of-line-notes) | Text of those notes for each kind of mark |
| `patina.notes.allLines` | `true` | Show your [notes](#notes) on every line that has one, not just the cursor line |
| `patina.notes.format` | `✎ {note}` | Text of a note at the end of its line |
| `patina.notes.maxLength` | `80` | Longer notes are cut short at the end of the line and in fold summaries |
| `patina.fold.summary` | `always` | Summary of a folded block's marks on its first line: `always`, `cursorLine` or `off` |
| `patina.fold.summaryFormat` | see [Folded blocks](#folded-blocks) | Named segments of that summary, with placeholders |
| `patina.fold.highlight` | `true` | Tint a folded block's first line with the average color of its lines |
| `patina.fold.summaryMinLines` | `5` | Smaller folded blocks show their summary only on the cursor line |
| `patina.fold.parameterLists` | `false` | Treat folded parameter lists like other blocks instead of like small ones |
| `patina.fold.definitions` | `true` | Always summarize folded classes, functions, methods and other definitions, whatever their size |
| `patina.fold.staleWeight` | `10` | How many lines each stale line counts as in the blended highlight |
| `patina.showInOverviewRuler` | `true` | Show marks in the scrollbar |
| `patina.explorer.enabled` | `true` | |
| `patina.exclude` | `[]` | Glob patterns for files and folders never to track |
| `patina.storageFile` | `.vscode/patina.json` | Relative to each workspace folder |

## What gets tracked

Patina tracks a file once:
- you mark lines or the whole file
- you type in it
- you mark a folder that contains it
- you add it, or a folder that contains it, with **Patina: Track Changes in File(s)** (explorer menu → Patina). It's tracked without any marks.

In a tracked file, every line that changes outside the editor goes stale, whether it was marked or not. A tracked file without marks shows no badge in the explorer; its tooltip says it's tracked.

Files with marks saved by a version of Patina from before this tracking existed start being tracked the next time Patina checks them (on activation). Changes made before then only affect marked lines.

Opening and reading a file never tracks it. Neither does an agent or any other process creating or rewriting it. Clearing individual marks doesn't stop tracking a file; **Patina: Clear All Marks in File(s)** does, but only until the file is edited in the editor or marked again. Edits an agent makes through the editor can count as typing, so a cleared file the agent keeps changing is soon tracked again.

### Never tracking a file

To keep a file or folder out for good, choose **Patina → Never Track File(s)** in the explorer or editor menu, or run **Patina: Never Track File(s)** from the command palette.
- Its marks are forgotten, and it isn't tracked again when you type in it, an agent edits it, or it's renamed in the editor (the setting follows it to the new name).
- The list is saved per workspace folder in the marks file, as `"neverTrack"`. A never-tracked file's explorer tooltip says so.
- Marking its lines shows a warning with an **Allow Tracking** button.
- **Patina: Allow Tracking File(s) Again** removes it from the list. Marking the file or folder from the explorer, or tracking it with **Track Changes in File(s)**, also does, since that asks for tracking explicitly.
- A never-tracked file renamed outside the editor (for example by `git mv`) isn't followed: the new path can be tracked.

To keep generated files out by pattern instead, list them in `patina.exclude`, ideally in the workspace's `.vscode/settings.json`:

```jsonc
"patina.exclude": ["logs", "**/*.log", "tmp/debug", "**/__pycache__"]
```

**Pattern syntax:**
- Patterns are relative to the workspace folder.
- `*` matches within one path segment, and `**` matches across segments.
- `{a,b}` and `[0-9]` also work.
- A pattern that matches a folder excludes everything inside it.
- A bare name like `logs` matches only at the top level. Use `**/logs` for any depth.

**Effect:** excluded files never get marks from typing, mark commands or folder marking. Marks they already have are hidden but kept, so they come back if you remove the pattern.

## Renames and moves

Renames and moves made inside the editor (the explorer, refactorings) are followed directly.

Renames made outside it, such as `git mv`, `mv` or an agent's, look like a tracked file being deleted and a new file appearing. Patina pairs them up by content:
- **While the editor is open:** when a tracked file disappears, Patina compares it with files created within the last two minutes that aren't tracked. If at least half of their distinct non-blank lines are the same, the marks move to the new path. The file is then checked like any other outside change, so lines edited along with the move go stale. If two new files match equally well, the one with the same name wins.
- **At startup:** for tracked files that went missing while the editor was closed, Patina looks for untracked files with the same name in the same workspace folder and pairs them the same way.
- **By hand:** if a rename wasn't recognised, open the new file (or right-click it in the explorer) and run **Patina: Move Marks Here from a Missing File…**. It lists tracked files that no longer exist, most similar first, and replaces any marks the file already has (after asking).

The Patina output channel logs each move. Marks of a deleted file that never reappears stay in storage, so they can still be moved later.

## How change detection works

Each marked line stores a fingerprint of its own text and a fingerprint of the lines around it. Each tracked file also has a baseline: a fingerprint of every line, as of the last content Patina accepted. Your edits in the editor update the baseline as you make them. Every change is classified as one of three kinds.

**Typed by you.** The edit is in the active editor, and every change is on a line with a cursor or selection. That covers typing, paste, delete, autocomplete and multi-cursor edits.
- Every line whose text you change, or that you add, becomes read, dated now, and is labeled Edited.
- Lines whose text stays the same keep their marks. For example, deleting a block or a line break doesn't re-date the line above it.
- To tell which lines changed, Patina keeps a 4-byte fingerprint per line of the active file only, rebuilt when you switch files.

**Tool edits.** These are:
- rename symbol
- formatting, including format-on-save
- quick fixes
- Replace All
- edits in files other than the active one
- undo and redo

Marks follow their lines and are re-fingerprinted. They keep their category and date and don't go stale.

**Foreign changes.** These come from outside the editor: agents, `git`, scripts. Patina detects them in two ways:
- A clean open document that the editor reloads from disk fires a change event and stays clean.
- A file that isn't open, or is open and clean, gets a file-watcher event, and Patina validates it against its content.

**Lines that can't be found** in the new content go stale.

**Unmarked lines** in a tracked file are compared with the baseline using a line diff:
- Lines that changed or were added go stale.
- Lines deleted with nothing in their place are counted on the line now in their place (or the last line, if they were at the end). That line goes stale, and its hover says how many lines were removed.
- Changes that only add or remove blank lines are ignored.

The baseline is then updated to the new content.

**Validation** re-anchors marks by content:
1. It anchors lines whose content is unique.
2. It matches repeated lines, like `}` and blank lines, by position and context, in order.
3. Marks that still can't be found go stale at their old position.
4. If a fully marked block is rewritten, the whole new block goes stale.
5. If marked lines are deleted outright, the neighboring mark goes stale, and its hover says how many lines were removed.

Every mark is validated on activation and when a file is opened, so changes made while the editor wasn't watching count as foreign.

**The first edit after you open or save a file** reaches the extension before the editor reports the file as dirty. Patina applies it as an in-editor edit and confirms it once the dirty notice arrives. If the file is still clean after a second, the change was a reload from disk, and Patina treats it as foreign.

The invariant: a line changed by a foreign edit is never shown as freshly read.

## Known limitations

- **Typed vs tool depends on where the edit lands.** A tool edit that only touches the cursor's line, such as a formatter fixing just that line, counts as typed.
- **Claude Code edits are foreign changes,** whether Claude runs in a terminal or through the Claude Code extension. In both cases Claude Code writes the file to disk. In the extension, the proposed change sits in a temporary diff document until you accept it.
- **Some AI edits count as tool edits.** Edits applied directly to the editor's in-memory copy of a file, as Cursor's own AI features may do, keep their dates and don't go stale.
- **Unsaved edits block disk changes.** If an agent writes a file while you have unsaved edits to it, the editor keeps your version and doesn't reload. Patina sees the agent's change only if you then take the version on disk.
- **Closing without saving.** If you edit a file and close it without saving, your typed changes look foreign on the next open, so those lines go stale.
- **Encodings.** Closed files are checked by decoding their bytes as UTF-8. A file in another encoding with non-ASCII characters may show false stale lines.
- **New files aren't tracked.** A file an agent creates, even inside a tracked folder, isn't tracked until you mark it, type in it or track it.
- **Moved blocks.** When code is moved outside the editor, the diff shows one side of the move as deleted and the other as added, so the moved lines go stale.
- **Renames outside the editor are matched by content.** See [Renames and moves](#renames-and-moves). A file that's renamed and heavily rewritten at once isn't recognised; use **Move Marks Here from a Missing File…**.
- **Multi-cursor edits** mark every line they touch as read. The changed-content check only applies to single edits.

## Storage

Marks are saved as JSON in `.vscode/patina.json`, with one line per run of marks. A line with a note starts its own run, with the note in `n`. Tracked files' baselines are kept under `base`, one string of line fingerprints per file; a tracked file without marks has an empty list of runs. Notes are stored as plain text, so anyone you share the file with can read them. The first time the file is created in a git repo, Patina offers to add it to `.git/info/exclude` (private) or to `.gitignore`.

## Development

```sh
npm install
npm test                  # unit tests: fingerprinting, re-anchoring, edit tracking, storage, palettes, globs
npm run test:integration  # scenarios in a real VS Code extension host (opens a window; uses VS Code.app, or set VSCODE_PATH)
npm run package           # builds patina-<version>.vsix
```

To try changes, open this folder in Cursor or VS Code and press **F5** to launch an Extension Development Host. The Patina output channel logs every stale detection and its cause.

Manual scenarios:

1. Mark some lines and reload the window. The marks persist.
2. Type inside a read block. The lines you change become Edited, dated now. The rest keep their dates.
3. `git checkout` a different version of a file. The changed lines go stale.
4. Run `sed -i '' 's/foo/bar/' file` from the terminal. The changed lines go stale.
5. Insert lines above a mark, in the editor or externally. The mark moves with its line.
6. Close the editor, change the file externally and reopen it. The changed lines are stale.
7. Rename a symbol with `F2`. Marks keep their dates and don't go stale.

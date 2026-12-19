<p align="center">
  <a href="https://github.com/k03mad/pi-cmd-btw">cmd-btw</a> · <a href="https://github.com/k03mad/pi-cmd-context">cmd-context</a><br>
  <a href="https://github.com/k03mad/pi-prompt-code-audit">prompt-code-audit</a> · <a href="https://github.com/k03mad/pi-prompt-codex-image">prompt-codex-image</a> · <a href="https://github.com/k03mad/pi-prompt-deps-rollout">prompt-deps-rollout</a><br>
  <a href="https://github.com/k03mad/pi-tool-background">tool-background</a> · <a href="https://github.com/k03mad/pi-tool-recall">tool-recall</a> · <a href="https://github.com/k03mad/pi-tool-reload">tool-reload</a> · <a href="https://github.com/k03mad/pi-tool-todo">tool-todo</a> · <a href="https://github.com/k03mad/pi-tool-web">tool-web</a><br>
  <a href="https://github.com/k03mad/pi-ui-bell">ui-bell</a> · <a href="https://github.com/k03mad/pi-ui-clean-copy">ui-clean-copy</a> · <a href="https://github.com/k03mad/pi-ui-edit">ui-edit</a> · <a href="https://github.com/k03mad/pi-ui-footer">ui-footer</a> · <a href="https://github.com/k03mad/pi-ui-rounded">ui-rounded</a> · <a href="https://github.com/k03mad/pi-ui-shell">ui-shell</a> · <strong><code>ui-sidebar</code></strong> · <a href="https://github.com/k03mad/pi-ui-timer">ui-timer</a><br>
  <a href="https://github.com/k03mad/pi-session-name">session-name</a> · <a href="https://github.com/k03mad/pi-session-temp">session-temp</a><br>
  <a href="https://github.com/k03mad/pi-agents-md">agents-md</a> · <a href="https://github.com/k03mad/pi-config-backup">config-backup</a> · <a href="https://github.com/k03mad/pi-openai-fast">openai-fast</a>
</p>

# Pi UI Sidebar

Track files changed by [Pi](https://pi.dev)’s `edit` and `write` tools in the current session.

![Pi showing the files changed for a shopping cart feature alongside the conversation](./screenshot.svg)

## Install

```bash
pi install npm:@k03mad/pi-ui-sidebar
```

## Usage

The sidebar appears after the first successful edit in fullscreen mode with at least 114 columns and 16 rows.

Directories are sorted alphabetically by path. Within each directory, files are sorted by extension, then by name. Files without an extension come first.

- Click a file or directory to open it in terminals that support links. Click the line counts to compare the original and current file in your editor.
- Run `/sidebar clear` or click × next to **Edits** to clear the sidebar’s edit history immediately. Tracking restarts with the next edit. Your files do not change.
- Use `/sidebar` to toggle the panel, or `/sidebar on` and `/sidebar off` to set its visibility. Hiding the panel does not stop tracking.

Line counts compare each file with its contents before the first tracked change. The sidebar ignores temporary files and changes made through `bash`. Pi stores the file list and original text snapshots under `$PI_SESSION_TEMP/pi-ui-sidebar` or in a per-session directory under the system temp folder. Clearing that data resets the history.

## Configuration

Both settings are optional in `~/.pi/agent/ext-config.json`:

```json
{
  "ui-sidebar": {
    "marker": "branches",
    "diffCommand": "code --diff {original} {current}"
  }
}
```

`marker` sets the same neutral style for new and modified files. Choose a preset or use a single symbol such as `"✦"`. Run `/sidebar off` then `/sidebar on` to apply a new marker.

| Marker               | Files | Last file in a directory |
| -------------------- | ----- | ------------------------ |
| `branches` (default) | `├`   | `└`                      |
| `dot`                | `·`   | `·`                      |
| `bullet`             | `•`   | `•`                      |
| `chevron`            | `›`   | `›`                      |
| `tree`               | `├─`  | `╰─`                     |
| `vertical`           | `│`   | `╰`                      |

`diffCommand` opens comparisons in VS Code by default. Both placeholders must be separate arguments. The command runs without a shell. Comparisons require UTF-8 text files up to 1 MiB and 12,000 lines.

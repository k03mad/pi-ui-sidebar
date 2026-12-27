[cmd-btw](https://github.com/k03mad/pi-cmd-btw/blob/master/README.md) · [cmd-context](https://github.com/k03mad/pi-cmd-context/blob/master/README.md)\
[prompt-code-audit](https://github.com/k03mad/pi-prompt-code-audit/blob/master/README.md) · [prompt-codex-image](https://github.com/k03mad/pi-prompt-codex-image/blob/master/README.md) · [prompt-deps-rollout](https://github.com/k03mad/pi-prompt-deps-rollout/blob/master/README.md)\
[tool-background](https://github.com/k03mad/pi-tool-background/blob/master/README.md) · [tool-reload](https://github.com/k03mad/pi-tool-reload/blob/master/README.md) · [tool-subagent](https://github.com/k03mad/pi-tool-subagent/blob/master/README.md) · [tool-todo](https://github.com/k03mad/pi-tool-todo/blob/master/README.md) · [tool-web](https://github.com/k03mad/pi-tool-web/blob/master/README.md)\
[ui-bell](https://github.com/k03mad/pi-ui-bell/blob/master/README.md) · [ui-clean-copy](https://github.com/k03mad/pi-ui-clean-copy/blob/master/README.md) · [ui-edit](https://github.com/k03mad/pi-ui-edit/blob/master/README.md) · [ui-editor](https://github.com/k03mad/pi-ui-editor/blob/master/README.md) · [ui-footer](https://github.com/k03mad/pi-ui-footer/blob/master/README.md) · [ui-rounded](https://github.com/k03mad/pi-ui-rounded/blob/master/README.md) · [ui-shell](https://github.com/k03mad/pi-ui-shell/blob/master/README.md) · **`ui-sidebar`**\
[session-memory](https://github.com/k03mad/pi-session-memory/blob/master/README.md) · [session-name](https://github.com/k03mad/pi-session-name/blob/master/README.md) · [session-temp](https://github.com/k03mad/pi-session-temp/blob/master/README.md)\
[agents-md](https://github.com/k03mad/pi-agents-md/blob/master/README.md) · [config-backup](https://github.com/k03mad/pi-config-backup/blob/master/README.md) · [openai-fast](https://github.com/k03mad/pi-openai-fast/blob/master/README.md)

# [Pi UI Sidebar](https://pi.dev/packages/@k03mad/pi-ui-sidebar)

Resume saved [Pi](https://pi.dev) sessions by project and track files read or changed in the current session.

![Pi showing saved sessions and files read and changed for a shopping cart feature](https://raw.githubusercontent.com/k03mad/pi-ui-sidebar/master/screenshot.svg)

## Install

```bash
pi install npm:@k03mad/pi-ui-sidebar
```

## Usage

In fullscreen mode with an empty prompt, press ← for sessions or → for files. One panel needs 34 columns, both need 68.

In the sessions panel, use ↑/↓ and Enter or click to open a session or toggle a folder. Like `/resume`, switching replaces the current session and restores its working directory. Finish any running tasks first.

The file panel opens automatically after the first successful `read`, `edit` or `write`. Tracking continues while hidden. Files listed in **Edits** are hidden from **Reads** until you clear or revert the edits.

- Click a file or directory to open it in terminals that support links. Click the line counts to compare the original and current file in your editor.
- Click × to clear a section without changing your files.

Line counts compare each file with its contents before the first tracked change. The sidebar ignores temporary files and `bash` commands. Pi stores the file list and original text snapshots under `$PI_SESSION_TEMP/pi-ui-sidebar` or in a per-session directory under the system temp folder.

## Configuration

All settings are optional in `~/.pi/agent/ext-config.json`:

```json
{
  "ui-sidebar": {
    "edits": true,
    "reads": true,
    "marker": "",
    "diffCommand": "code --diff {original} {current}"
  }
}
```

Set `edits` or `reads` to `false` to disable tracking for that section. `marker` sets the prefix for each file name. Run `/reload` to apply these settings.

`diffCommand` opens comparisons in VS Code by default. Both placeholders must be separate arguments. The command runs without a shell. Comparisons require UTF-8 text files up to 1 MiB and 12,000 lines.

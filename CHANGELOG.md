# Changelog

## [0.7.0]

### Changed

- The file panel stays closed until you press →, even when files are tracked. Press → to open it even with no tracked files.

## [0.6.0]

### Added

- Press ← with an empty prompt to browse saved sessions grouped by project, most recently active first. Use ↑/↓ and Enter or click to resume a session in its working directory.
- Both sidebars slide in and out and scroll independently. One fits in 34 columns and both fit in 68, with no minimum terminal height.

### Changed

- **Breaking:** Removed the `/sidebar` commands. Press → with an empty prompt to toggle the file panel. Click × to clear **Edits** or **Reads**.
- The file panel opens automatically when files first appear. Closing it keeps tracking active without reopening it on each new file.

## [0.5.5]

### Changed

- Updated `diff` to 10.0.1.
- Updated development dependencies.
- Adjusted the timeout test to use reordered lines so it still exercises the timeout in `diff` 10.

## [0.5.4]

### Fixed

- The sidebar warns and disables tracking when settings are unreadable or invalid. After fixing `ext-config.json`, run `/sidebar on` to resume tracking.
- After an interrupted session, line counts now use the same saved original as the editor diff even if the change index was not saved.

## [0.5.3]

### Fixed

- Chat images no longer disappear when you scroll their top edge out of view with the sidebar open.

## [0.5.2]

### Fixed

- Images in the chat no longer leave a blank row in the sidebar.

## [0.5.1]

### Fixed

- The sidebar now tracks the same files as Pi 1.11.0 when paths start with `@` or contain Unicode spaces.

## [0.5.0]

### Added

- **Reads** lists files Pi reads with `read`. Files already shown in **Edits** stay hidden from **Reads** until you clear or revert the edits.
- Both sections are enabled by default. Set `ui-sidebar.edits` or `ui-sidebar.reads` to `false` to disable tracking for that section.

### Changed

- Both sections and their headings scroll together.
- Click × to clear one section or run `/sidebar clear` to clear both histories.

## [0.4.0]

### Changed

- **Breaking:** `ui-sidebar.marker` is now a literal prefix. Replace preset names with the text you want, including any trailing spaces. Remove the setting to show file names without a marker or indentation.

## [0.3.1]

### Changed

- Updated the README menu, package link and screenshot so they work on GitHub, npm and pi.dev.

## [0.3.0]

### Added

- Run `/sidebar clear` to clear the sidebar’s edit history even when the panel is hidden.
- Set `ui-sidebar.marker` to `branches`, `dot`, `bullet`, `chevron`, `tree`, `vertical` or a custom symbol.

### Changed

- Neutral branches (`├` and `└`) replace the colored `A` and `M` labels by default. Zero line counts are hidden.
- Clicking × next to **Edits** or running `/sidebar clear` now clears the history immediately, without confirmation. Your files stay untouched.

## [0.2.1]

### Removed

- The standalone file count above the editor is gone. Nothing appears when the sidebar is hidden or does not fit.

## [0.2.0]

### Added

- Click × next to **Edits** and confirm to clear saved diffs without changing your files. Tracking starts again with the next edit.

### Changed

- The header shows directory and file counts. Directories are sorted by path, files by extension and name, and line counts are aligned.
- The sidebar now requires at least 114 columns and 16 rows in fullscreen mode. Smaller terminals show a file count instead of a narrow panel.

## [0.1.2]

### Changed

- Updated `diff` to 9.0.0 and refreshed development dependencies.

## [0.1.1]

### Changed

- Long folder paths now start with `…` instead of `...`, leaving two more columns for the path.

## [0.1.0]

- Initial release.

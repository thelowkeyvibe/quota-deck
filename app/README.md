# Quota Deck app

A Windows widget that shows 5-hour and weekly allowances for Codex, Claude Code and Antigravity. It implements the design in the parent folder.

## Run

Open `dist/Quota Deck-win32-x64/Quota Deck.exe`. Keep the exe in its folder, because it needs the files next to it.

| Command | Purpose |
|---|---|
| `npm install`, then `npx install-electron` | Set up after a fresh copy |
| `npm start` | Run from source |
| `npm test` | Logic tests with coverage |
| `npm run e2e` | Drive the real app with sample data |
| `npm run build` | Rebuild the exe |

## Where the figures come from

| Agent | Source |
|---|---|
| Codex | `account/rateLimits/read` from `codex app-server`. Uses a CLI on PATH, or the copy inside the Codex desktop app. |
| Claude Code | `claude -p /usage`, which runs locally without calling a model. The report format is marked experimental, so a Claude Code update may require a fix in `src/providers/claude.js`. If a check is ever treated as a prompt, automatic checks stop. |
| Antigravity | A file you save yourself. Google does not support other apps running `agy` on personal plans, so the widget never does. |

To update Antigravity, use **Copy Antigravity command** in the tray menu and run it in PowerShell. It needs Antigravity CLI 1.5.22 or later. The parser follows public examples and has not been tried with a real account.

The widget checks every five minutes, on wake, on unlock and shortly after a reset. After failures it waits up to 30 minutes. It stores settings and quota summaries only, never credentials.

## Code map

- `src/core`: calculations with no window code (colors, pace, snapping, settings)
- `src/providers`: one file per agent
- `src/renderer`: HTML, CSS and scripts for both windows. Colors are at the top of `theme.css`.
- `src/main`: windows, tray and wiring

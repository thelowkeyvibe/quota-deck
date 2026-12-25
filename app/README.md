# Quota Deck app

A Windows widget that shows 5-hour and weekly allowances for Codex, Claude Code and Antigravity. It implements the design in the parent folder.

## Run

Open `dist/Quota Deck-win32-x64/Quota Deck.exe`. Keep the exe in its folder, because it needs the files next to it.

To update, choose **Quit** in the tray menu, replace the whole `Quota Deck-win32-x64` folder and open the exe again. Settings are kept in `%APPDATA%\Quota Deck`, so they survive. Version 0.1.0 scales of 75% and 125% become 80% and 130%. If Start with Windows is on and the folder moved, turn it on again from the new place.

| Command | Purpose |
|---|---|
| `npm install`, then `npx install-electron` | Set up after a fresh copy |
| `npm start` | Run from source |
| `npm test` | Logic tests with coverage |
| `npm run e2e` | Drive the real app with sample data. `node test/e2e.js <folder> 1.5` saves screenshots and tries another display scale |
| `npm run build` | Rebuild the exe |

## Where the figures come from

| Agent | Source |
|---|---|
| Codex | `account/rateLimits/read` from `codex app-server`. Uses a CLI on PATH, or the newest copy the Codex desktop app unpacks to `%LOCALAPPDATA%\OpenAI\Codex\bin`. |
| Claude Code | `claude -p /usage`, which runs locally without calling a model. The report format is marked experimental, so a Claude Code update may require a fix in `src/providers/claude.js`. If a check is ever treated as a prompt, automatic checks stop. |
| Antigravity | A file you save yourself. Google does not support other apps running `agy` on personal plans, so the widget never does. |

To update Antigravity, use **Copy Antigravity command** in the tray menu and run it in PowerShell. It needs Antigravity CLI 1.5.22 or later. The parser follows public examples and has not been tried with a real account.

The widget checks every five minutes, on wake, on unlock and shortly after a reset. After failures it waits up to 30 minutes. It stores settings and quota summaries only, never credentials. The Codex summary includes a short one-way code that tells accounts apart.

## When Codex shows no figures

Press **Refresh Codex** in its row once. The row then shows new figures or one of these reasons. The tooltip adds a short error code where there is one.

| Row | Meaning | Next step |
|---|---|---|
| Not installed | No Codex program was found | Install Codex |
| Can’t start | Windows blocked every copy found | Open the Codex app once, so it unpacks its own copy |
| Sign in | Codex is signed out | Sign in to Codex |
| Timed out | No answer within 30 seconds | Check the connection |
| Codex closed, Codex error | Codex stopped or refused the request | Open or update Codex |
| No limits | The account reports no 5-hour or weekly limit | Check usage inside Codex |
| Bad response | The answer has an unknown form | Update Quota Deck or Codex |

Figures with an asterisk are older values. Figures from an account that signed out or changed are removed.

## When the widget is missing

With Always on top on, the widget stays while Win+D shows the desktop. If something minimizes or hides it, it comes back by itself, up to three times in ten seconds. If its page crashes, the page is loaded again.

Choose **Show widget** in the tray menu, or open the exe again, to bring it back by hand. Position, scale, click-through and Always on top stay as they are.

Peeking at the desktop (Win+comma) still hides the widget until the peek ends.

`%APPDATA%\Quota Deck\window-log.json` keeps the last 60 events of the widget window, such as minimized or crashed, with its position. It holds nothing about other windows, accounts or quotas.

## Start with Windows

The switch is in Settings and works only in the packaged app. It adds one entry named `Quota Deck` for the current user. Windows keeps the setting, so turning the entry off in the Windows startup list shows here too.

## Code map

- `src/core`: calculations with no window code (colors, pace, snapping, settings)
- `src/providers`: one file per agent
- `src/renderer`: HTML, CSS and scripts for both windows. Colors are at the top of `theme.css`.
- `src/main`: windows, tray and wiring

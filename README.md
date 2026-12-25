# Quota Deck

A Windows desktop widget for comparing 5-hour and weekly allowances across Codex, Claude Code, and Antigravity. Antigravity uses a manually exported usage file.

[Download for Windows x64](https://github.com/thelowkeyvibe/quota-deck/releases/latest) · [Setup and troubleshooting](app/README.md)

Extract the entire ZIP and run **Quota Deck.exe** from the extracted folder. Keep all files together.

## Widget preview

Quota Deck v0.2.1 with sample data and an opaque background. Double-click an empty area to switch between Standard and Compact.

| Standard | Compact |
|:---:|:---:|
| <img src="docs/screenshots/standard-dark.png" width="634" alt="Standard layout in dark mode with Codex refresh and reset times"> | <img src="docs/screenshots/compact-dark.png" width="290" alt="Compact layout in dark mode"> |
| <img src="docs/screenshots/standard-light.png" width="634" alt="Standard layout in light mode with Codex refresh and reset times"> | <img src="docs/screenshots/compact-light.png" width="290" alt="Compact layout in light mode"> |

## Run from source

With Node.js and npm installed on Windows, run these commands from the repository root.

```powershell
cd app
npm ci
npx install-electron
npm start
```

## Reading the widget

Each row keeps a fixed position. Read down a column to compare agents without scanning six separate graphs. The small colored line identifies the agent. Bar colors indicate remaining capacity independently of agent colors.

- **Standard** (634 × 336 DIP) shows the next local reset time next to each percentage. Show the full date, time remaining, quota scope, pace and last successful update in the tooltip.
- **Compact** (290 × 197 DIP) keeps the six figures and the selected Antigravity group. Preserve the nearest corner when resizing.
- **Switching** works both ways. Double-click empty space in either layout, or use the tray menu. Double-clicking other controls or dragging the widget keeps the current layout.
- **Refresh Codex** is a small button in the Codex row. It reads only the Codex limits, at once, even while an automatic retry is waiting. Compact shows it only when Codex has a problem.
- **Footer** uses three unboxed 24 DIP outline icons in order. Circular arrow refreshes, inward arrows switch to Compact, gear opens Settings. Give each a 40 × 40 DIP target, keyboard focus ring, accessible name and matching hover tooltip (Refresh, Compact, Settings). Show a subtle background only on hover or focus. Disable duplicate refresh requests.

## Settings

| Dark | Light |
|:---:|:---:|
| [![Dark settings with scale, background color and Windows startup](docs/screenshots/settings-dark.png)](docs/screenshots/settings-dark.png) | [![Light settings with scale, background color and Windows startup](docs/screenshots/settings-light.png)](docs/screenshots/settings-light.png) |

Preview appearance changes immediately. Apply saves and closes. Cancel, Escape or closing the window restores the last saved state. Reset defaults stages factory values until Apply. Keep Settings opaque and interactive at all times. Scroll its content on short screens while keeping actions visible.

| Control | Behavior |
|---|---|
| Theme | System by default. Follow Windows changes unless Light or Dark is selected. |
| Show | Remaining by default. Used flips the number, fill and pace tick together. Warning colors always follow remaining capacity. |
| Background color | Follows the theme by default. A chosen six-digit HEX color applies to the widget panel only and stays when the theme changes. Text and warning colors switch to the shades that stay readable on it. Theme color in the picker restores the default. |
| Background opacity | 0–100%, default 85%. Affects only the panel surface. |
| Window opacity | 20–100%, default 100%. Multiplies the entire widget including text. Sliders support 1% keyboard steps and 5% page steps. |
| Scale | 50–150% in steps of 10, default 100%. The tray menu offers the same list. A preview resizes the widget without saving its position. |
| Always on top | On by default. Applies only to the widget. While on, the widget stays through Show desktop (Win+D), cannot be minimized and comes back if something hides it. While off, Windows decides. |
| Snap to screen edges | On by default. Rules below. |
| Click-through | Off by default. Enable only after Apply. Pass input through the widget. Keep Restore mouse input first in the tray menu. Disable this feature if the tray is unavailable. |
| Fade in on hover | On by default. Raise both opacity values to 100% over 140 ms. Restore on exit. Suspend during click-through and honor reduced motion. |
| Start with Windows | Off by default. Changes the Windows startup list only on Apply. Shows off when the entry was turned off in Windows or blocked by policy. |
| Agent colors | Select a swatch to open a color picker with editable six-digit HEX, live preview and per-agent reset. Reject invalid input. Defaults Codex #539BFF, Claude Code #F18C62, Antigravity #AE8AFF. |

Tray menu also offers Standard / Compact, Settings, Lock position, Scale (50–150%), visible agents, Show widget, Refresh, Reset position and Quit. Show widget repairs a missing widget without changing a valid position, any setting or the keyboard focus. Keep at least one agent visible. Persist preferences per Windows user.

### Edge snapping

Drag empty space. Compare each edge to the current monitor's usable work area excluding the taskbar. Use logical pixels scaled for the monitor. Within 12 DIP, align flush to that edge. Resolve both axes independently for corners. Release beyond 20 DIP to avoid jitter. Shift bypasses snapping during a drag. Allow crossing between monitors. Preserve snapped edges after theme, scale or layout changes. If a saved monitor disappears, restore the entire widget inside the primary work area. Lock position prevents dragging.

### Visual details

Use Segoe UI with tabular figures, 20 DIP panel corners and 172 × 6 DIP tracks. Theme colors follow the SVG sources. Above 50% use green, above 20% through 50% amber, otherwise red. At zero show Depleted in details. Display positive amounts under 1% as <1%. State must remain readable without color.

The tick represents time remaining divided by window duration, clamped to 0–100%. Hide it for rolling recovery or unknown timing. In Remaining mode, a bar ending before the tick indicates faster than even consumption. Reverse the comparison in Used mode.

## Data contracts to verify before implementation

Use official interfaces and validate each against its own usage screen. Quotas may be shared across products. Never infer a token count from a quota percentage.

| Agent | Integration check |
|---|---|
| [Codex](https://learn.chatgpt.com/docs/app-server) | Check account/rateLimits/read. Match 300 and 10,080 minute windows by duration. Label shared scope only when confirmed. |
| [Claude Code](https://support.claude.com/en/articles/11647753) | Prefer the all-model allowance. Verify a supported unattended source before promising background updates. Keep model-specific limits separate. |
| [Antigravity](https://antigravity.google/docs/cli/commands/usage/) | Verify agy usage --json for the current login. Let the user choose a group from the row or tray. Show Select group until chosen. Never combine groups. Preserve counts if percentages are unavailable. Explain API-key limitations. |

Refresh independently on startup, wake and request. Prefer events, otherwise propose five-minute polling where permitted. Respect retry intervals. Store only settings and quota summaries. Never store credentials or conversation content.

Show an em dash for unsupported windows, an ellipsis while loading, Sign in for expired sessions and a short reason with the next step for Codex errors, or Unavailable for other first-load errors. Mark cached stale values with an asterisk and show age in details. After a reset boundary show Pending until confirmed. Never substitute 0% or 100%. The footer shows the oldest successful refresh across visible agents or names a failing agent.

## Acceptance checks for implementation

- [ ] Compare all six figures without clicking. Verify a weekly-only account and a single failed provider.
- [ ] Switch 18% remaining to 82% used. Keep the red warning and mirror a 45% tick to 55%.
- [ ] Change model group and restart. Both windows retain the same selected group.
- [ ] Check all corners, taskbar positions, Shift bypass, mixed DPI and monitor removal at 100%, 150% and 200% display scaling.
- [ ] With Always on top on, press Win+D twice, then press it once and open another app. The widget stays in place each time.
- [ ] Recover from click-through using only the tray. Confirm that Cancel restores colors and opacity.
- [ ] Tab through the footer in visual order and activate each icon using Enter or Space.

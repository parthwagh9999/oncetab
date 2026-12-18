# OnceTab — Real-Time Duplicate Tab Eliminator

> Stops duplicate tabs before they multiply and teleports you straight to the tab you already have open.

**Manifest V3 (`v1.0.0`)** · Local-First · Zero Login · Zero Tracking

![OnceTab Preview](docs/preview.png)

## What It Can Do (Screenshots)

| 1. Duplicate Radar | 2. Match Modes & Whitelist |
| :---: | :---: |
| ![1. Duplicate Radar](docs/01-overview.png)<br>_Shows open tabs count and auto-deduplication toggle._ | ![2. Match Modes & Whitelist](docs/02-action.png)<br>_Exact vs Ignore Hash matching with excluded domain rules._ |

| 3. Sweep Completed | 4. Dark Theme & Counters |
| :---: | :---: |
| ![3. Sweep Completed](docs/03-controls.png)<br>_Dedupes matching tabs safely preserving active & pinned tabs._ | ![4. Dark Theme & Counters](docs/04-result.png)<br>_Dark UI with tracker-param strip toggle and reset controls._ |

## Overview
Silently prevents duplicate tabs and teleports you to the existing tab with 1-click undo. Built using `Toolbar Action Popup, Background Service Worker` with `chrome.storage.local` persistence and zero external dependencies.

## Features
- Real-time Auto-Guard with 4 matching modes (Exact, Ignore Hash, Ignore Query, Domain-Only)
- Scope (`All Windows` vs `Current Window`) and Keep Policy (`Keep Older`, `Keep Newer`, `Keep Active`) controls
- Live Duplicate Tabs inspector with 1-click Focus, Close, and Sweep Duplicates
- Tracking-parameter normalization (strips `utm_*`, `fbclid`, `gclid` during comparison)
- Opt-in Singleton App Mode (safe around compose/OAuth popups) + Shadow DOM Undo Teleport Toast
- Whitelist & Singleton management with Reset/Clear controls and temporary 15-minute pause

## Reset & Data Controls
Dedicated recovery and reset actions are built into the UI so you can clear state cleanly at any point:

- `Reset`
- `Clear`
- `Reset Defaults`

## Keyboard Shortcuts
- `Alt+Shift+D` — Sweep all duplicate tabs

_Shortcuts can be customized anytime at `chrome://extensions/shortcuts`._

## Permissions & Privacy
**Permissions declared in `manifest.json`:** `tabs, storage, scripting`

- **`tabs`**: Reads/manages open browser tabs, URLs, or titles only when performing user-initiated tab actions.
- **`storage`**: Persists user preferences, rules, and local data inside `chrome.storage` without external servers.
- **`scripting`**: Injects local styles or reader/helper scripts into pages when requested.

- **Host access (`<all_urls>`)**: Used solely for local DOM integration without sending page data off-device.

All data stays inside your browser profile. See [PRIVACY.md](PRIVACY.md).

## Install Locally (Developer Mode)
1. Clone or download this repository:
   ```bash
   git clone https://github.com/parthwagh9999/oncetab.git
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the cloned `oncetab` folder.

## Project Structure
```text
oncetab/
.gitignore
LICENSE.md
PRIVACY.md
README.md
background.js
manifest.json
docs/
  preview.png
  01-overview.png
  02-action.png
  03-controls.png
  04-result.png
icons/
  icon128.png
  icon16.png
  icon48.png
popup/
  popup.css
  popup.html
  popup.js
```

## License
Source-Available for **Personal, Non-Commercial Use Only**. See [LICENSE.md](LICENSE.md).

# Deadline Countdown (`deadline-countdown@getowa.xyz`)

A GNOME Shell Extension (GNOME 45–50+ ESModule architecture) that renders one or more persistent, customizable deadline countdown indicators directly inside the Ubuntu/GNOME top bar.

## Features

- **Multiple Independent Timers**: Add, edit, toggle visibility, and delete multiple named countdown timers simultaneously. Each timer uses its own `PanelMenu.Button` indicator so timers can live in separate top bar boxes (`left`, `center`, `right`).
- **Dynamic Status Emojis & Color Overrides**:
  - **Normal (`remaining > warningThreshold`)**: Renders `😎` in your configured custom hex color.
  - **Close to Elapsing (`0 < remaining <= warningThreshold`)**: Renders `😱` in Yellow (`#FACC15`).
  - **Elapsed / Overdue (`remaining <= 0`)**: Renders `😱` in Red (`#EF4444`) with `0h` / `0d` / `0m`.
- **Per-Timer Unit Switching (`h` / `d` / `m`)**: Switch between total remaining hours (`30h`), days (`30d`), or calendar/fractional months (`3m`, `1.5m`) from either the top bar popup menu or the Libadwaita Preferences window.
- **Live Top Bar Placement (`left` / `center` / `right`)**: Move individual timers between the Left, Center, or Right top panel boxes in real time without restarting GNOME Shell.
- **Empty-State Placeholder (`⏱ +`)**: If you delete or hide all timers, a compact `⏱ +` button automatically appears in the right box of the top bar so you can always click it to open Settings and add a new timer. It disappears automatically once at least one timer is active.
- **Persistent GSettings Storage**: Stored under `org.gnome.shell.extensions.deadline-countdown` (`timers-json`), so timers survive reboots and logout/login cycles.

---

## First-Time Installation

### 1. Run the installer

```bash
chmod +x install.sh
./install.sh
```

This validates `metadata.json`, compiles the GSettings schema with `glib-compile-schemas`, copies the extension to `~/.local/share/gnome-shell/extensions/deadline-countdown@getowa.xyz/`, and checks ESModule syntax.

### 2. Reload GNOME Shell (Wayland vs. X11)

GNOME Shell only scans newly installed extensions when it starts:

- **Wayland (default on modern Ubuntu/GNOME):** Log out and log back in once so GNOME Shell discovers the new extension.
- **X11:** Press `Alt+F2`, type `r`, and press `Enter`.

### 3. Enable the extension

```bash
gnome-extensions enable deadline-countdown@getowa.xyz
```

A default timer (set 30 days in the future) will appear in the top bar immediately.

---

## Adding & Managing Timers

You can open the Preferences window at any time using any of these methods:

1. **From any timer in the top bar:** Click a countdown indicator and select **Open All Timer Settings**.
2. **When all timers are deleted or hidden:** Click the `⏱ +` placeholder button in the top bar and select **Add New Timer (Open Settings)**.
3. **From the terminal:**
   ```bash
   gnome-extensions prefs deadline-countdown@getowa.xyz
   ```
4. **From the Extensions app:** Open **Extensions** (or **Extension Manager**), locate **Deadline Countdown**, and click its **Settings** (gear) button.

Inside Preferences, click **Add New Timer** and configure:
- **Deadline Title** & whether to display the title next to the emoji in the top bar.
- **Target Date & Time** in `YYYY-MM-DD HH:MM` format (local time).
- **Time Unit Readout** (`Hours (h)`, `Days (d)`, or `Months (m)`).
- **Top Bar Panel Box Position** (`Left Box`, `Center Box`, or `Right Box`).
- **Normal State Text Color** via the color picker.
- **Warning Threshold** in hours (default `24`) or `10%` of total timer duration.

All changes apply live to the top bar without restarting GNOME Shell.

---

## Updating / Reinstalling After Code Changes

If you pull updates or edit `extension.js` / `prefs.js`, re-run:

```bash
./install.sh
```

> **Important (Wayland users):** On GNOME 45+ under Wayland, GNOME Shell caches imported ESModules (`extension.js`) in memory for the lifetime of the session. Running `gnome-extensions disable` / `enable` will re-run the previously cached module rather than loading the updated file from disk. To load code changes to `extension.js`, **log out and log back in**.

---

## Troubleshooting

### Extension does not appear in the top bar

1. **Check the extension state:**
   ```bash
   gnome-extensions info deadline-countdown@getowa.xyz
   ```
   Confirm both `Enabled: Yes` and `State: ACTIVE`.

2. **If `Enabled: Yes` but `State: INACTIVE`:**
   Running `disable && enable` immediately back-to-back can occasionally leave the extension in `INACTIVE` state. Pause for a second between commands:
   ```bash
   gnome-extensions disable deadline-countdown@getowa.xyz
   sleep 1
   gnome-extensions enable deadline-countdown@getowa.xyz
   ```

3. **If you deleted all timers and don't see `⏱ +` yet:**
   Open Preferences directly via `gnome-extensions prefs deadline-countdown@getowa.xyz` to add a timer immediately, or log out and log back in on Wayland so GNOME Shell loads the latest `extension.js`.

4. **Inspect stored timer configuration:**
   ```bash
   gsettings --schemadir ~/.local/share/gnome-shell/extensions/deadline-countdown@getowa.xyz/schemas \
     get org.gnome.shell.extensions.deadline-countdown timers-json
   ```

5. **Check GNOME Shell logs for errors:**
   ```bash
   journalctl /usr/bin/gnome-shell -n 40 --no-pager
   ```

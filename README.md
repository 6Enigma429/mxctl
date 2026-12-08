# mxctl – Logitech MX Master 4 on Linux

![mxctl action ring](docs/cover.png)

A small daemon that unlocks the extra features of the **Logitech MX Master 4** on Linux:

- **Remap the extra buttons** (gesture button, haptic thumb panel, back/forward, …) to key combos,
  mouse buttons, shell commands or scrolling
- **Gestures**: hold a button and move the mouse up/down/left/right
- **Haptic feedback**: play the mouse's built-in waveforms, set the strength, use them as feedback
  for gestures and actions
- **Action ring** (like the one in Logi Options+): hold the haptic thumb button and a radial menu
  appears at the pointer. Move towards an item and release to run it. Each new selection gives a
  haptic tick. On GNOME the ring is drawn by a small shell extension (on KDE Plasma and other
  layer-shell desktops by an experimental overlay): a tilting 3D disc with a
  direction vector, and all items are connected by a line.
- **Ring editor** (`mxctl edit`): a GTK app with a live preview.
  - Place items on 2–12 positions by clicking or dragging.
  - Choose a full circle or an arc. Positions always stay mirror-symmetric to the vertical axis
    and evenly spaced.
  - Change colors, transparency, item and icon size, shapes, labels and the 3D effect.
- **Ring pages**: up to ten sets of items on one ring, added and removed in the editor. While the ring is open, scroll the wheel (2 notches by default) to switch
  pages; it wraps around. Dots on the ring show which page you are on. Outside the ring the
  wheel scrolls as usual.
- **Ring modes**: save complete rings (layout, look and items) as modes and switch between them
  in the editor, with `mxctl mode NAME`, or straight from the ring (`@next-mode`). Style presets
  (Classic, Midnight, Glass, Neon, Minimal, Arc) restyle the ring and keep your items.
- **Actions** for buttons and ring items:
  - key combos, mouse buttons and shell commands
  - **your own scripts** from `~/.config/mxmaster/scripts/`
  - launching apps and opening URLs, files or folders
  - built-ins: lock screen, suspend, dark mode, night light, do-not-disturb, media keys,
    screenshots and more
- **Thumb wheel** remapping (optional)
- Works over the **Bolt receiver** and over **Bluetooth**, and switches between them automatically

It talks HID++ 2.0 directly via `/dev/hidraw*` and injects input via `/dev/uinput`.
It needs only Python ≥ 3.11 from the standard library, with no other dependencies.

> Tested on Ubuntu 26.04 with GNOME 50 (Wayland). The daemon itself is desktop-independent.
> The visual ring needs GNOME Shell 47–50, or – **experimental and untested** – a Wayland
> desktop with layer-shell such as KDE Plasma 6, Hyprland or Sway (see below). Without a ring
> display, the ring still works "blind" with haptic feedback.

## Install

```sh
git clone https://github.com/6Enigma429/mxctl.git
cd mxctl
./install.sh          # udev rule (sudo), systemd user services, ring display, mxctl + editor
mxctl info            # should show your mouse, battery, buttons and haptics
systemctl --user enable --now mxmaster
```

After the first install, log out and back in once so GNOME Shell picks up the extension. Then run:

```sh
gnome-extensions enable mxctl-ring@mxmaster.local
```

### KDE Plasma and other desktops (experimental)

> ⚠️ Not tested yet. Feedback and bug reports from KDE, Hyprland or Sway users are very welcome.

There the ring is drawn by `mxctl-overlay`, a small GTK 4 program using
[gtk4-layer-shell](https://github.com/wmww/gtk4-layer-shell). Install the library first:

```sh
sudo apt install gir1.2-gtk4layershell-1.0     # Debian / Ubuntu
sudo pacman -S gtk4-layer-shell                # Arch
sudo dnf install gtk4-layer-shell              # Fedora
```

`./install.sh` enables the overlay service automatically when you are not on GNOME. By hand:
`systemctl --user enable --now mxctl-overlay`.

Known limitations:
- Wayland does not tell programs where the pointer is, so the ring appears in the **middle of
  the active screen** instead of at the pointer.
- On KDE the built-in actions use Plasma's own tools (Spectacle, KWin shortcuts,
  `plasma-apply-colorscheme`, …). "Notifications" does nothing there.
- The overlay needs about 40–70 MB of memory, which the GNOME extension does not.

## Connecting the mouse via Bluetooth (no receiver needed)

mxctl works the same over Bluetooth and over the Bolt receiver. When the mouse moves from one
connection to the other, the daemon follows it automatically.

1. Make sure Bluetooth is on:

   ```sh
   sudo systemctl enable --now bluetooth
   rfkill unblock bluetooth
   ```

2. On the mouse, press the **Easy-Switch button** (underneath) to pick a free channel. Then hold
   it for about 3 seconds until the channel LED **blinks fast**. The mouse is now in pairing mode.

3. Pair it in **Settings → Bluetooth** by clicking "MX Master 4". If that fails with an
   authentication error, pair it in a terminal instead. The `NoInputNoOutput` agent is the part
   that matters, because the mouse cannot confirm a PIN:

   ```text
   bluetoothctl
   agent NoInputNoOutput
   default-agent
   scan on                  # wait until "MX Master 4" shows up, note its address
   pair  XX:XX:XX:XX:XX:XX
   trust XX:XX:XX:XX:XX:XX
   connect XX:XX:XX:XX:XX:XX
   scan off
   quit
   ```

4. Check it: `mxctl info` should now say `Connection: Bluetooth`. The udev rule from `install.sh`
   already covers Bluetooth devices, so no extra setup is needed.

To go back to the receiver, press the Easy-Switch button to select the receiver's channel.

## Usage

```text
mxctl info [--features]          device, connection, battery, buttons (CIDs), haptics
mxctl watch                      show button presses, gestures and the thumb wheel live
mxctl haptic                     list haptic waveforms
mxctl haptic play HAPPY_ALERT    play one
mxctl haptic level 60            set the strength (0 = off)
mxctl haptic demo                play all of them
mxctl run [-c CONFIG]            run the daemon (normally done by the systemd service)
mxctl edit                       open the graphical ring editor ("MX Master Ring" in the app menu)
mxctl mode [NAME|next|previous]  list saved ring modes, or switch to one
mxctl init-config [--force]      write the example config
```

`-v` logs actions and `-vv` logs raw HID++ packets. `-m NAME` selects another device by part of its name.

## Configuration

Everything lives in `~/.config/mxmaster/` and is created on first start:

| File | Contents |
|---|---|
| `config.toml` | Device, buttons, gestures and thumb wheel. Has comments that explain every option. |
| `ring.toml` | The action ring. Easiest to change with `mxctl edit`, which also restarts the service. |
| `scripts/` | Your own scripts, selectable as actions. |
| `modes/` | Saved ring modes (same format as `ring.toml`). |

After editing a file by hand, run `systemctl --user restart mxmaster`.

```toml
# config.toml
[buttons.gesture]            # hold the gesture button and move
tap   = "@overview"
left  = "@workspace-left"
right = "@workspace-right"

[buttons.back]
press = { script = "backup.sh", haptic = "HAPPY_ALERT" }
```

```toml
# ring.toml
[ring.layout]
slots = 6                    # positions, mirror-symmetric to the vertical axis
shape = "arc"                # circle | arc
start = "top"

[[ring.items]]
slot   = 0
label  = "Lock"
icon   = "system-lock-screen-symbolic"
action = "@lock"

# a second page: hold the ring button and scroll to get here
[[ring.pages]]
name   = "Media"
layout = { slots = 4 }

[[ring.pages.items]]
slot   = 0
label  = "Play/Pause"
icon   = "media-playback-start-symbolic"
action = "@play-pause"
```

Page switching is set with `scroll_steps` (notches per switch, `0` = off), `scroll_invert` and
`page_haptic` under `[ring]`.

An action can be any of the following:

| Form | Example |
|---|---|
| Key combo | `"ctrl+shift+t"` |
| Built-in action | `"@lock"`, `"@dark-mode"`, `"@play-pause"`, `"@next-mode"` |
| Table with fields | `{ key = …, button = …, command = …, script = …, app = …, open = …, mode = …, haptic = …, scroll = … }` |

`mxctl edit` and the comments in `config.toml` list all built-in actions.

## How it works

| Part | What it does |
|---|---|
| `mxctl` | HID++ 2.0 client. It diverts buttons via `REPROG_CONTROLS_V4` (0x1B04), reads raw XY for gestures, plays haptics via 0x19B0 and diverts the thumb wheel via 0x2150. While a ring with several pages is open, it diverts the main wheel via 0x2121 and gives it back on release. Input is injected via uinput. |
| `mxctl-editor` | GTK 4 / libadwaita editor for `ring.toml`. It reuses the parsing code from `mxctl` and can show the ring on screen for a quick check. |
| `mxctl-overlay` | Experimental ring display for layer-shell desktops (KDE Plasma, Hyprland, Sway). Same socket and protocol as the GNOME extension, drawn with GTK 4 and Cairo. |
| `gnome-extension/` | Listens on `$XDG_RUNTIME_DIR/mxctl-ring.sock` for JSON lines and draws the ring with St/Clutter. `ring.js` is hot-reloaded when it changes, so you don't have to log out. |
| `70-mxmaster.rules` | Gives the logged-in user access to Logitech hidraw nodes and `/dev/uinput` (`uaccess`). |

## Disclaimer

This is an independent project. It is not affiliated with, endorsed by or supported by
Logitech. "Logitech", "MX Master" and "Logi Options+" are trademarks of Logitech. They are used
here only to describe which hardware this software works with. The HID++ protocol details come
from publicly available documentation and open-source projects such as
[Solaar](https://github.com/pwr-Solaar/Solaar) and from observing the device. No Logitech code
or assets are included.

Use at your own risk. mxctl only changes runtime settings such as button diversion and haptic
strength. It does not write firmware.

## License

MIT, see [LICENSE](LICENSE).

#!/bin/sh
# Installs the udev rule (needs sudo), the systemd user service and the GNOME extension.
set -e
DIR=$(cd "$(dirname "$0")" && pwd)
U=${SUDO_USER:-$USER}

echo "== udev rule to /etc/udev/rules.d/70-mxmaster.rules"
sudo install -m 644 "$DIR/70-mxmaster.rules" /etc/udev/rules.d/70-mxmaster.rules
sudo modprobe uinput
sudo udevadm control --reload-rules
sudo udevadm trigger --subsystem-match=hidraw --subsystem-match=misc --action=change
sudo udevadm settle

echo "== systemd user service"
run_user() { if [ "$(id -u)" = 0 ]; then sudo -u "$U" XDG_RUNTIME_DIR=/run/user/$(id -u "$U") "$@"; else "$@"; fi; }
UH=$(getent passwd "$U" | cut -d: -f6)
run_user mkdir -p "$UH/.config/systemd/user"
run_user ln -sf "$DIR/mxmaster.service" "$UH/.config/systemd/user/mxmaster.service"
run_user systemctl --user daemon-reload
echo "== GNOME extension for the action ring"
run_user mkdir -p "$UH/.local/share/gnome-shell/extensions" "$UH/.local/bin"
run_user ln -sfn "$DIR/gnome-extension" "$UH/.local/share/gnome-shell/extensions/mxctl-ring@mxmaster.local"
run_user ln -sf "$DIR/mxctl" "$UH/.local/bin/mxctl"
run_user ln -sf "$DIR/mxctl-editor" "$UH/.local/bin/mxctl-editor"
echo "== app menu entry for the ring editor"
run_user mkdir -p "$UH/.local/share/applications"
run_user sh -c "sed 's|@DIR@|$DIR|' '$DIR/mxctl-editor.desktop.in' > '$UH/.local/share/applications/mxctl-editor.desktop'"
echo "   (after the first install, log out and back in once, then:"
echo "    gnome-extensions enable mxctl-ring@mxmaster.local)"
echo "done. Test:      mxctl info"
echo "ring editor:     mxctl edit   (or \"MX Master Ring\" in the app menu)"
echo "enable service:  systemctl --user enable --now mxmaster"

// mxctl-ring: display for the action ring of mxctl.
// The daemon sends JSON lines via $XDG_RUNTIME_DIR/mxctl-ring.sock:
//   {"cmd":"show","items":[{"label","icon"}…],"selected":n,"look":{…},"x":…,"y":…}
//   {"cmd":"select","index":n}  {"cmd":"move","x":…,"y":…}  {"cmd":"hide","activated":n}
// This file is only the host (socket + reloading). Drawing happens in ring.js, which is reloaded
// automatically on every change – no need to log out for that.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Mtk from 'gi://Mtk';
import Graphene from 'gi://Graphene';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class MxRingExtension extends Extension {
    enable() {
        this._conns = new Set();
        this._ring = null;
        this._View = null;
        this._viewStamp = null;
        this._cancellable = new Gio.Cancellable();
        this._path = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'mxctl-ring.sock']);
        this._unlinkSocket();
        this._service = new Gio.SocketService();
        this._service.add_address(Gio.UnixSocketAddress.new(this._path),
            Gio.SocketType.STREAM, Gio.SocketProtocol.DEFAULT, null);
        this._incomingId = this._service.connect('incoming', (_svc, conn) => {
            this._serve(conn);
            return true;
        });
        this._service.start();
    }

    disable() {
        this._cancellable.cancel();
        this._service.disconnect(this._incomingId);
        this._service.stop();
        this._service.close();
        for (const c of this._conns) {
            try { c.close(null); } catch {}
        }
        this._conns.clear();
        this._unlinkSocket();
        this._ring?.destroy();
        this._ring = null;
        this._View = null;
        this._service = null;
        this._conns = null;
        this._cancellable = null;
    }

    _unlinkSocket() {
        try { Gio.File.new_for_path(this._path).delete(null); } catch {}
    }

    // load ring.js if new or changed; on errors keep the last working version
    _view() {
        const file = Gio.File.new_for_path(GLib.build_filenamev([this.path, 'ring.js']));
        try {
            const info = file.query_info('time::modified,time::modified-usec,standard::size',
                Gio.FileQueryInfoFlags.NONE, null);
            const stamp = `${info.get_attribute_uint64('time::modified')}.` +
                `${info.get_attribute_uint32('time::modified-usec')}/${info.get_size()}`;
            if (stamp !== this._viewStamp || !this._View) {
                const [, bytes] = file.load_contents(null);
                const src = new TextDecoder().decode(bytes);
                // eslint-disable-next-line no-new-func
                this._View = new Function('lib', src)({GLib, St, Clutter, Mtk, Graphene, Main});
                this._viewStamp = stamp;
                console.log('mxctl-ring: ring.js loaded');
            }
        } catch (e) {
            console.error(`mxctl-ring: ring.js broken – ${e}`);
        }
        return this._View;
    }

    _serve(conn) {
        this._conns.add(conn);
        const input = new Gio.DataInputStream({base_stream: conn.get_input_stream()});
        const cancellable = this._cancellable;
        const next = () => {
            input.read_line_async(GLib.PRIORITY_DEFAULT, cancellable, (stream, res) => {
                let line = null;
                try {
                    [line] = stream.read_line_finish_utf8(res);
                } catch {
                    line = null;
                }
                if (!this._conns)       // extension disabled in the meantime
                    return;
                if (line === null) {    // daemon gone
                    this._conns.delete(conn);
                    try { conn.close(null); } catch {}
                    this._ring?.hide(-1);
                    this._ring = null;
                    return;
                }
                try {
                    this._handle(JSON.parse(line));
                } catch (e) {
                    console.error(`mxctl-ring: ${e}`);
                }
                next();
            });
        };
        next();
    }

    _handle(msg) {
        if (msg.cmd === 'show') {
            this._ring?.destroy();
            this._ring = null;
            const View = this._view();
            if (View)
                this._ring = new View(msg.items ?? [], msg.selected ?? -1, msg.look ?? {}, msg.x ?? 0, msg.y ?? 0);
        } else if (msg.cmd === 'select') {
            this._ring?.select(msg.index ?? -1);
        } else if (msg.cmd === 'move') {
            this._ring?.move(msg.x ?? 0, msg.y ?? 0);
        } else if (msg.cmd === 'hide') {
            this._ring?.hide(msg.activated ?? -1);
            this._ring = null;
        }
    }
}

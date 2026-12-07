// Draws the action ring. Loaded by extension.js via `new Function('lib', source)` and reloaded
// automatically whenever this file changes – edits here do NOT require logging out.
// Return value: the RingView class.
const {GLib, St, Clutter, Mtk, Graphene, Main} = lib;

const PAD = 14;

class RingView {
    constructor(items, selected, look, vx, vy) {
        const num = (v, d, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
        const L = this.L = {
            radius: num(look.radius, 135, 40, 600),
            item: num(look.item, 56, 20, 200),
            tilt: num(look.tilt, 18, -60, 60),
            persp: num(look.perspective, 900, 200, 10000),
            width: num(look.width, 3, 1, 20),
            dead: num(look.dead, 1 / 3, 0, 1),
            color: /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]+|rgba?\([0-9., ]+\))$/.test(look.color ?? '') ? look.color : '#ff3b30',
        };
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const px = this.px = v => Math.round(v * scale);
        const size = this.size = 2 * L.radius + L.item + 2 * PAD;   // logical px
        const c = this.c = size / 2;
        this.items = items;
        this.selected = -1;
        this.destroyed = false;

        // outer: position + fade in/out; inner (plate): 3D tilt via a custom matrix
        const actor = this.actor = new St.Widget({reactive: false, opacity: 0, width: px(size), height: px(size)});
        const plate = this.plate = new St.Widget({width: px(size), height: px(size)});
        actor.add_child(plate);

        plate.add_child(new St.Widget({
            style_class: 'mxring-disc', width: px(size), height: px(size),
            style: `border-radius: ${size / 2}px;`,
        }));
        const dz = this.dz = L.dead * L.radius;
        if (dz > 4) {
            plate.add_child(new St.Widget({
                style_class: 'mxring-deadzone', width: px(2 * dz), height: px(2 * dz),
                x: px(c - dz), y: px(c - dz), style: `border-radius: ${dz}px;`,
            }));
        }

        // polygon through the item centers (a triangle for 3 items)
        if (items.length >= 3) {
            const poly = new St.DrawingArea({width: px(size), height: px(size)});
            poly.connect('repaint', area => {
                const cr = area.get_context();
                items.forEach((_it, i) => {
                    const a = (2 * Math.PI * i) / items.length;
                    const x = px(c + L.radius * Math.sin(a)), y = px(c - L.radius * Math.cos(a));
                    if (i === 0)
                        cr.moveTo(x, y);
                    else
                        cr.lineTo(x, y);
                });
                cr.closePath();
                cr.setSourceRGBA(1, 1, 1, 0.06);
                cr.fillPreserve();
                cr.setSourceRGBA(1, 1, 1, 0.35);
                cr.setLineWidth(px(2));
                cr.setLineJoin(1);   // ROUND
                cr.stroke();
                cr.$dispose();
            });
            plate.add_child(poly);
        }

        this.bubbles = items.map((it, i) => {
            const a = (2 * Math.PI * i) / items.length;
            const cx = c + L.radius * Math.sin(a), cy = c - L.radius * Math.cos(a);
            const child = it.icon
                ? new St.Icon({icon_name: it.icon, icon_size: Math.round(L.item * 0.42),
                    x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER})
                : new St.Label({text: (it.label ?? '').slice(0, 8), style_class: 'mxring-item-text',
                    x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
            const b = new St.Bin({
                style_class: 'mxring-item', child,
                width: px(L.item), height: px(L.item), style: `border-radius: ${L.item / 2}px;`,
                x: px(cx - L.item / 2), y: px(cy - L.item / 2),
            });
            b.set_pivot_point(0.5, 0.5);
            plate.add_child(b);
            return b;
        });

        // red direction line (rotates around its left end = ring center) + dots at origin and tip
        this.line = new St.Widget({
            height: px(L.width), x: px(c), y: px(c - L.width / 2), width: 0, visible: false,
            style: `background-color: ${L.color}; border-radius: ${L.width / 2}px; box-shadow: 0 0 6px ${L.color};`,
        });
        this.line.set_pivot_point(0, 0.5);
        const TIP = this.TIP = L.width * 3.2;
        this.tip = new St.Widget({
            width: px(TIP), height: px(TIP), visible: false,
            style: `background-color: ${L.color}; border-radius: ${TIP / 2}px; box-shadow: 0 0 10px ${L.color};`,
        });
        const origin = new St.Widget({
            width: px(TIP * 0.8), height: px(TIP * 0.8), x: px(c - TIP * 0.4), y: px(c - TIP * 0.4),
            style: `background-color: ${L.color}; border-radius: ${TIP * 0.4}px;`,
        });
        plate.add_child(this.line);
        plate.add_child(origin);
        plate.add_child(this.tip);

        const cw = Math.max(80, 2 * L.radius - L.item - 24), ch = 30;
        this.label = new St.Label({style_class: 'mxring-center', text: '',
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this.center = new St.Bin({child: this.label, width: px(cw), height: px(ch),
            x: px(c - cw / 2), y: px(c + dz + 6), visible: false});
        plate.add_child(this.center);

        // at the pointer, but fully on the monitor
        const [mx, my] = global.get_pointer();
        const rect = new Mtk.Rectangle({x: mx, y: my, width: 1, height: 1});
        const mon = Main.layoutManager.monitors[global.display.get_monitor_index_for_rect(rect)] ??
            Main.layoutManager.primaryMonitor;
        const w = px(size);
        const x = Math.min(Math.max(mx - w / 2, mon.x), mon.x + mon.width - w);
        const y = Math.min(Math.max(my - w / 2, mon.y), mon.y + mon.height - w);

        Main.layoutManager.uiGroup.add_child(actor);
        Main.layoutManager.uiGroup.set_child_above_sibling(actor, null);
        actor.set_position(Math.round(x), Math.round(y));
        actor.set_pivot_point(0.5, 0.5);
        actor.set_scale(0.85, 0.85);
        actor.ease({opacity: 255, scale_x: 1, scale_y: 1, duration: 120,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD});

        // tilt: current value glides smoothly to the target
        this.tiltNow = [0, 0];
        this.tiltTarget = [0, 0];
        this.tiltTimer = 0;
        this.move(vx, vy);
        this.select(selected);
    }

    select(index) {
        if (this.destroyed || index === this.selected)
            return;
        if (this.selected >= 0) {
            const old = this.bubbles[this.selected];
            old.remove_style_class_name('selected');
            old.ease({scale_x: 1, scale_y: 1, duration: 90, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
        this.selected = index;
        if (index >= 0 && index < this.bubbles.length) {
            const b = this.bubbles[index];
            b.add_style_class_name('selected');
            b.ease({scale_x: 1.15, scale_y: 1.15, duration: 90, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            this.label.text = this.items[index].label ?? '';
        } else {
            this.label.text = '';
        }
        this.center.visible = this.label.text !== '';
    }

    move(x, y) {
        if (this.destroyed)
            return;
        const {L, px, c} = this;
        let mag = Math.hypot(x, y);
        if (mag > 1) {
            x /= mag;
            y /= mag;
            mag = 1;
        }
        const len = mag * L.radius;
        const show = len > 2;
        this.line.visible = this.tip.visible = show;
        if (show) {
            this.line.width = px(len);
            this.line.rotation_angle_z = (Math.atan2(y, x) * 180) / Math.PI;
            this.tip.set_position(px(c + x * L.radius - this.TIP / 2), px(c + y * L.radius - this.TIP / 2));
        }
        this.tiltTarget = [x, y];
        if (!this.tiltTimer) {
            this.tiltTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => this._tiltStep());
        }
    }

    _tiltStep() {
        if (this.destroyed) {
            this.tiltTimer = 0;
            return GLib.SOURCE_REMOVE;
        }
        const [tx, ty] = this.tiltTarget;
        let [nx, ny] = this.tiltNow;
        nx += (tx - nx) * 0.35;
        ny += (ty - ny) * 0.35;
        const done = Math.abs(tx - nx) < 0.002 && Math.abs(ty - ny) < 0.002;
        this.tiltNow = done ? [tx, ty] : [nx, ny];
        this._applyTilt();
        if (done) {
            this.tiltTimer = 0;
            return GLib.SOURCE_REMOVE;
        }
        return GLib.SOURCE_CONTINUE;
    }

    // Perspective around the RING CENTER instead of the screen center:
    // move to center → rotate → own perspective (w = 1 - z/d) while flattening (z = 0)
    // → move back. Since z is 0 afterwards, GNOME's global stage perspective distorts nothing.
    _applyTilt() {
        const {L, px} = this;
        const [x, y] = this.tiltNow;
        const c = px(this.size) / 2;
        const d = px(L.persp);
        const tr = (dx, dy) => new Graphene.Matrix().init_translate(new Graphene.Point3D().init(dx, dy, 0));
        let m = tr(-c, -c);
        m = m.multiply(new Graphene.Matrix().init_rotate(-y * L.tilt, Graphene.vec3_x_axis()));
        m = m.multiply(new Graphene.Matrix().init_rotate(x * L.tilt, Graphene.vec3_y_axis()));
        m = m.multiply(new Graphene.Matrix().init_from_float([
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 0, -1 / d,
            0, 0, 0, 1,
        ]));
        m = m.multiply(tr(c, c));
        this.plate.set_transform(m);
    }

    hide(activated) {
        if (this.destroyed)
            return;
        if (activated >= 0 && activated < this.bubbles.length) {
            this.bubbles[activated].ease({scale_x: 1.35, scale_y: 1.35, duration: 110,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
        this.actor.ease({opacity: 0, scale_x: 1.04, scale_y: 1.04, duration: 160,
            delay: activated >= 0 ? 60 : 0, mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: () => this.destroy()});
    }

    destroy() {
        if (this.destroyed)
            return;
        this.destroyed = true;
        if (this.tiltTimer) {
            GLib.source_remove(this.tiltTimer);
            this.tiltTimer = 0;
        }
        this.actor.remove_all_transitions();
        this.actor.destroy();
    }
}

return RingView;

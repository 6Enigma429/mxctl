// Draws the action ring. Loaded by extension.js via `new Function('lib', source)` and reloaded
// automatically whenever this file changes – edits here do NOT require logging out.
// Return value: the RingView class.
//
// items: [{label, icon, angle} | {empty: true, angle}]  – angle in degrees, 0 = top, clockwise
// look:  see RingConfig.look in mxctl (all values optional); with several pages also
//        page, pages, page_name and switch (+1/-1 = page change in that direction, 0 = opening)
const {GLib, St, Clutter, Mtk, Graphene, Main} = lib;

const PAD = 16;
const CSS_COLOR = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]+|rgba?\([0-9., ]+\))$/;

// CSS color → [r, g, b, a] in 0..1 for cairo
function toRgba(css, fallback) {
    let m = /^rgba?\(([^)]+)\)$/.exec(css ?? '');
    if (m) {
        const p = m[1].split(',').map(Number);
        if (p.length >= 3 && p.every(Number.isFinite))
            return [p[0] / 255, p[1] / 255, p[2] / 255, p.length > 3 ? p[3] : 1];
    }
    m = /^#([0-9a-fA-F]{6})$/.exec(css ?? '');
    if (m) {
        const v = parseInt(m[1], 16);
        return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, 1];
    }
    return fallback;
}

class RingView {
    constructor(items, selected, look, vx, vy) {
        const num = (v, d, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
        const col = (v, d) => (typeof v === 'string' && CSS_COLOR.test(v) ? v : d);
        const pick = (v, list) => (list.includes(v) ? v : list[0]);
        const item = num(look.item, 56, 16, 200);
        const L = this.L = {
            radius: num(look.radius, 135, 40, 600),
            item,
            icon: num(look.icon, Math.round(item * 0.42), 8, 160),
            shape: pick(look.shape, ['circle', 'rounded', 'square']),
            selScale: num(look.sel_scale, 1.15, 1, 2),
            opacity: num(look.opacity, 1, 0.05, 1),
            tilt: num(look.tilt, 18, -60, 60),
            persp: num(look.perspective, 900, 200, 10000),
            width: num(look.width, 3, 0.5, 20),
            dead: num(look.dead, 1 / 3, 0, 1),
            color: col(look.color, '#ff3b30'),
            disc: look.disc === null ? null : col(look.disc, 'rgba(24, 24, 28, 0.55)'),
            itemBg: col(look.item_bg, 'rgba(52, 52, 58, 0.95)'),
            iconColor: col(look.icon_color, '#f2f2f2'),
            selBg: look.sel_bg && look.sel_bg !== 'accent' ? col(look.sel_bg, null) : null,
            selIcon: col(look.sel_icon, '#ffffff'),
            link: pick(look.link, ['polygon', 'all', 'circle', 'none']),
            linkRgba: toRgba(look.link_color, [1, 1, 1, 0.35]),
            fillRgba: toRgba(look.fill_color, [1, 1, 1, 0.06]),
            linkWidth: num(look.link_width, 2, 0.5, 20),
            closed: look.closed !== false,
            labels: pick(look.labels, ['center', 'below', 'none']),
            labelSize: num(look.label_size, 10.5, 6, 30),
            empty: look.empty !== false,
            deadMark: look.deadzone !== false,
            dzStyle: pick(look.dz_style, ['dashed', 'dotted', 'solid']),
            dzLine: toRgba(look.dz_line, [1, 1, 1, 0.2]),
            dzFill: toRgba(look.dz_fill, [1, 1, 1, 0.03]),
            dzWidth: num(look.dz_width, 1, 0.5, 10),
            pages: Math.round(num(look.pages, 1, 1, 9)),
            page: Math.round(num(look.page, 0, 0, 8)),
            pageName: typeof look.page_name === 'string' ? look.page_name : '',
            switch: Math.sign(num(look.switch, 0, -1, 1)),
        };
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const px = this.px = v => Math.round(v * scale);
        const below = L.labels === 'below' ? L.labelSize * 2.4 + 6 : 0;
        const size = this.size = 2 * L.radius + L.item * L.selScale + 2 * PAD + 2 * below;   // logical px
        const c = this.c = size / 2;
        this.items = items;
        this.selected = -2;     // forces the first select() below to set up the center label
        this.destroyed = false;

        const ang = items.map((it, i) => ((Number.isFinite(it.angle) ? it.angle : (360 * i) / items.length) * Math.PI) / 180);
        const pos = this.pos = ang.map(a => [c + L.radius * Math.sin(a), c - L.radius * Math.cos(a)]);

        // outer: position + fade in/out; inner (plate): 3D tilt via a custom matrix
        const actor = this.actor = new St.Widget({reactive: false, opacity: 0, width: px(size), height: px(size)});
        const plate = this.plate = new St.Widget({width: px(size), height: px(size)});
        actor.add_child(plate);

        if (L.disc) {
            const d = 2 * L.radius + L.item + 2 * PAD;
            plate.add_child(new St.Widget({
                style_class: 'mxring-disc', width: px(d), height: px(d), x: px(c - d / 2), y: px(c - d / 2),
                style: `border-radius: ${d / 2}px; background-color: ${L.disc};`,
            }));
        }
        const dz = this.dz = L.dead * L.radius;
        // center marker = neutral zone (releasing inside cancels)
        if (L.deadMark && dz > 2) {
            const m = new St.DrawingArea({width: px(2 * dz + 2 * L.dzWidth + 4), height: px(2 * dz + 2 * L.dzWidth + 4),
                x: px(c - dz - L.dzWidth - 2), y: px(c - dz - L.dzWidth - 2)});
            m.connect('repaint', a => {
                const cr = a.get_context();
                const [w] = a.get_surface_size();
                cr.arc(w / 2, w / 2, px(dz), 0, 2 * Math.PI);
                cr.setSourceRGBA(...L.dzFill);
                cr.fillPreserve();
                const lw = px(L.dzWidth);
                if (L.dzStyle === 'dashed')
                    cr.setDash([lw * 4, lw * 4], 0);
                else if (L.dzStyle === 'dotted')
                    cr.setDash([0.01, lw * 3], 0);
                cr.setLineCap(1);   // ROUND, makes the dots round
                cr.setSourceRGBA(...L.dzLine);
                cr.setLineWidth(lw);
                cr.stroke();
                cr.$dispose();
            });
            plate.add_child(m);
        }

        // connection: neighbors (polygon), every point to every other (all), circle line
        const shown = items.map((it, i) => i).filter(i => !items[i].empty || L.empty);
        if (L.link !== 'none' && shown.length >= 2) {
            const area = new St.DrawingArea({width: px(size), height: px(size)});
            area.connect('repaint', a => {
                const cr = a.get_context();
                const P = i => [px(pos[i][0]), px(pos[i][1])];
                if (L.link === 'polygon' || L.link === 'all') {
                    shown.forEach((i, k) => (k ? cr.lineTo(...P(i)) : cr.moveTo(...P(i))));
                    if (L.closed && shown.length >= 3) {
                        cr.closePath();
                        cr.setSourceRGBA(...L.fillRgba);
                        cr.fillPreserve();
                    }
                    if (L.link === 'all') {
                        for (let a = 0; a < shown.length; a++) {
                            for (let b = a + 2; b < shown.length; b++) {
                                cr.moveTo(...P(shown[a]));
                                cr.lineTo(...P(shown[b]));
                            }
                        }
                    }
                } else if (L.closed) {
                    cr.arc(px(c), px(c), px(L.radius), 0, 2 * Math.PI);
                } else {
                    // arc from the first to the last position, clockwise
                    let a0 = ang[shown[0]], acc = a0;
                    for (let k = 1; k < shown.length; k++)
                        acc += (((ang[shown[k]] - ang[shown[k - 1]]) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
                    cr.arc(px(c), px(c), px(L.radius), a0 - Math.PI / 2, acc - Math.PI / 2);
                }
                cr.setSourceRGBA(...L.linkRgba);
                cr.setLineWidth(px(L.linkWidth));
                cr.setLineJoin(1);   // ROUND
                cr.setLineCap(1);    // ROUND
                cr.stroke();
                cr.$dispose();
            });
            plate.add_child(area);
        }

        const rad = {circle: L.item / 2, rounded: L.item * 0.28, square: L.item * 0.1}[L.shape];
        this.normalStyle = `border-radius: ${rad}px; background-color: ${L.itemBg}; color: ${L.iconColor};`;
        this.selStyle = `border-radius: ${rad}px;` + (L.selBg ? ` background-color: ${L.selBg}; color: ${L.selIcon};` : '');
        this.labelStyle = `font-size: ${L.labelSize}pt;`;

        this.bubbles = items.map((it, i) => {
            const [cx, cy] = pos[i];
            if (it.empty) {
                if (L.empty) {
                    const e = Math.max(8, L.item * 0.3);
                    plate.add_child(new St.Widget({
                        width: px(e), height: px(e), x: px(cx - e / 2), y: px(cy - e / 2),
                        style: `border-radius: ${L.shape === 'circle' ? e / 2 : e * 0.25}px; ` +
                            'border: 1px dashed rgba(255, 255, 255, 0.35); background-color: rgba(255, 255, 255, 0.05);',
                    }));
                }
                return null;
            }
            const child = it.icon
                ? new St.Icon({icon_name: it.icon, icon_size: Math.round(L.icon),
                    x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER})
                : new St.Label({text: (it.label ?? '').slice(0, 8), style_class: 'mxring-item-text',
                    x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
            const b = new St.Bin({
                style_class: 'mxring-item', child, style: this.normalStyle,
                width: px(L.item), height: px(L.item), x: px(cx - L.item / 2), y: px(cy - L.item / 2),
            });
            b.set_pivot_point(0.5, 0.5);
            plate.add_child(b);
            return b;
        });

        // labels under each item
        this.itemLabels = items.map((it, i) => {
            if (L.labels !== 'below' || it.empty || !it.label)
                return null;
            const lw = Math.max(L.item * 2.2, 110), lh = L.labelSize * 2.4;
            const [cx, cy] = pos[i];
            const lbl = new St.Label({text: it.label, style_class: 'mxring-center', style: this.labelStyle,
                x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, opacity: 200});
            const bin = new St.Bin({child: lbl, width: px(lw), height: px(lh),
                x: px(cx - lw / 2), y: px(cy + (L.item * L.selScale) / 2 + 2)});
            plate.add_child(bin);
            return lbl;
        });

        // direction line (rotates around its left end = ring center) + dots at origin and tip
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

        // page indicator: one dot per page, above the center
        if (L.pages > 1) {
            const D = 7, G = 7, w = L.pages * D + (L.pages - 1) * G;
            const [r, g, b] = L.linkRgba;
            const rgb = `${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}`;
            const row = new St.BoxLayout({x: px(c - w / 2), y: px(c - dz - 10 - D), style: `spacing: ${px(G)}px;`});
            for (let k = 0; k < L.pages; k++) {
                row.add_child(new St.Widget({width: px(D), height: px(D), style: `border-radius: ${D / 2}px; ` +
                    `background-color: rgba(${rgb}, ${k === L.page ? 0.95 : 0.3});`}));
            }
            plate.add_child(row);
        }

        const cw = Math.max(80, 2 * L.radius - L.item - 24), ch = L.labelSize * 2.9;
        this.label = new St.Label({style_class: 'mxring-center', text: '', style: this.labelStyle,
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
        if (L.switch) {
            // page change: the new page slides in from the scroll direction, the ring stays in place
            actor.opacity = Math.round(110 * L.opacity);
            actor.translation_y = px(L.switch * 18);
            actor.ease({opacity: Math.round(255 * L.opacity), translation_y: 0, duration: 140,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        } else {
            actor.set_scale(0.85, 0.85);
            actor.ease({opacity: Math.round(255 * L.opacity), scale_x: 1, scale_y: 1, duration: 120,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }

        // tilt: current value glides smoothly to the target (a page change keeps the current tilt)
        this.tiltNow = L.switch ? [vx, vy] : [0, 0];
        this.tiltTarget = [0, 0];
        this.tiltTimer = 0;
        this.move(vx, vy);
        this.select(selected);
    }

    select(index) {
        if (this.destroyed)
            return;
        if (!(index >= 0 && index < this.bubbles.length && this.bubbles[index]))
            index = -1;
        if (index === this.selected)
            return;
        const ease = {duration: 90, mode: Clutter.AnimationMode.EASE_OUT_QUAD};
        if (this.selected >= 0) {
            const old = this.bubbles[this.selected];
            old.remove_style_class_name('selected');
            old.style = this.normalStyle;
            old.ease({scale_x: 1, scale_y: 1, ...ease});
            const ol = this.itemLabels[this.selected];
            if (ol) {
                ol.opacity = 200;
                ol.style = this.labelStyle;
            }
        }
        this.selected = index;
        let text = '';
        if (index >= 0) {
            const b = this.bubbles[index];
            b.add_style_class_name('selected');
            b.style = this.selStyle;
            b.ease({scale_x: this.L.selScale, scale_y: this.L.selScale, ...ease});
            const nl = this.itemLabels[index];
            if (nl) {
                nl.opacity = 255;
                nl.style = `${this.labelStyle} font-weight: bold;`;
            }
            text = this.items[index].label ?? '';
        }
        this.label.text = this.L.labels === 'center' ? text : '';
        if (index < 0 && this.L.pages > 1)
            this.label.text = this.L.pageName;     // nothing selected: show which page this is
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
        if (!this.tiltTimer)
            this.tiltTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => this._tiltStep());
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
        if (activated >= 0 && activated < this.bubbles.length && this.bubbles[activated]) {
            this.bubbles[activated].ease({scale_x: this.L.selScale * 1.17, scale_y: this.L.selScale * 1.17,
                duration: 110, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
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

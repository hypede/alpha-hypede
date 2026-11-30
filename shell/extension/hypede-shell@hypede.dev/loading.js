// Фигуры-индикатор там, где что-то загружается.
//
// Рабочий стол: пока GNOME Shell стартует, экран закрыт тёмной подложкой
// в цвет заставки Plymouth с фигурами в центре; на startup-complete она
// тает — загрузка от заставки до рабочего стола выглядит одним целым.
//
// Программы: Shell.AppSystem сообщает, что программа в состоянии STARTING.
// Если окно не появилось за LAUNCH_DELAY, по центру экрана встаёт значок
// программы на перетекающей фигуре и исчезает, как только программа
// запустилась (или GNOME перестал её ждать). Быстрые запуски заставку не
// видят вовсе. Всё на сигналах, без опроса.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {explicitLite} from './battery.js';
import {ShapeLoader} from './shapes.js';

const LAUNCH_DELAY = 350;
const FADE = 250;

export class LoadingIndicators {
    constructor(settings) {
        this._settings = settings;
        this._starting = new Set();
        this._delayId = 0;
        this._splash = null;

        if (Main.layoutManager._startingUp)
            this._showStartup();

        Shell.AppSystem.get_default().connectObject('app-state-changed', (_sys, app) => this._onState(app), this);
    }

    // Лёгкий режим или выключенные анимации — фигура стоит.
    _still() {
        return explicitLite(this._settings) || !St.Settings.get().enable_animations;
    }

    _showStartup() {
        this._startup = new St.Widget({style_class: 'hypede-startup', layout_manager: new Clutter.BinLayout()});
        this._startup.add_constraint(new Clutter.BindConstraint({source: global.stage, coordinate: Clutter.BindCoordinate.ALL}));
        this._startup.add_child(new ShapeLoader({
            size: 72, palette: 'dark', still: this._still(),
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
        }));
        Main.uiGroup.add_child(this._startup);
        Main.layoutManager.connectObject('startup-complete', () => {
            this._startup?.ease({
                opacity: 0, duration: 400, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => this._dropStartup(),
            });
        }, this);
    }

    _dropStartup() {
        this._startup?.destroy();
        this._startup = null;
    }

    _onState(app) {
        if (app.state === Shell.AppState.STARTING) {
            this._starting.add(app);
            if (!this._delayId && !this._splash) {
                this._delayId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, LAUNCH_DELAY, () => {
                    this._delayId = 0;
                    const last = [...this._starting].pop();
                    if (last)
                        this._showSplash(last);
                    return GLib.SOURCE_REMOVE;
                });
            }
            return;
        }
        this._starting.delete(app);
        if (this._starting.size === 0)
            this._hideSplash();
    }

    _showSplash(app) {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor || Main.sessionMode.isLocked)
            return;
        const size = 128;
        const dark = St.Settings.get().color_scheme === St.SystemColorScheme.PREFER_DARK;
        this._splash = new St.Widget({
            style_class: 'hypede-launch-splash',
            layout_manager: new Clutter.BinLayout(),
            opacity: 0, scale_x: 0.8, scale_y: 0.8,
        });
        this._splash.set_pivot_point(0.5, 0.5);
        this._splash.add_child(new ShapeLoader({size, palette: dark ? 'dark' : 'light', still: this._still()}));
        this._splash.add_child(new St.Icon({
            gicon: app.get_icon(), icon_size: 56,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
        }));
        Main.uiGroup.add_child(this._splash);
        this._splash.set_position(monitor.x + (monitor.width - size) / 2, monitor.y + (monitor.height - size) / 2);
        this._splash.ease({opacity: 255, scale_x: 1, scale_y: 1, duration: FADE, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    _hideSplash() {
        if (this._delayId)
            GLib.source_remove(this._delayId);
        this._delayId = 0;
        const splash = this._splash;
        this._splash = null;
        splash?.ease({
            opacity: 0, scale_x: 1.1, scale_y: 1.1, duration: FADE, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => splash.destroy(),
        });
    }

    destroy() {
        Shell.AppSystem.get_default().disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        this._starting.clear();
        this._hideSplash();
        this._dropStartup();
    }
}

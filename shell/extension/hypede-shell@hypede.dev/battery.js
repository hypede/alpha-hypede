// Лёгкий режим на батарее, как «Экономия заряда» в Chrome OS.
//
// Пока ноутбук работает от батареи (или включён профиль «Энергосбережение»),
// оболочка ведёт себя как в лёгком режиме: без размытия, «жидкого стекла»,
// живых обоев, снега и тяжёлых анимаций окон. Подключили зарядку — всё
// возвращается. Сам ключ lite-mode не меняется: модули оболочки спрашивают
// его у общего объекта настроек, и этот объект отвечает «включён», пока
// действует экономия, и сообщает им об изменении обычным сигналом.
//
// dev.hypede.shell battery-lite: battery — от батареи или в энергосбережении,
// saver — только в энергосбережении, never — никогда.

import Gio from 'gi://Gio';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {showOsd} from './util.js';

const UPOWER = ['org.freedesktop.UPower', '/org/freedesktop/UPower', 'org.freedesktop.UPower'];
// power-profiles-daemon: новое имя и прежнее (его до сих пор отдают все версии).
const PROFILES = [
    ['org.freedesktop.UPower.PowerProfiles', '/org/freedesktop/UPower/PowerProfiles', 'org.freedesktop.UPower.PowerProfiles'],
    ['net.hadess.PowerProfiles', '/net/hadess/PowerProfiles', 'net.hadess.PowerProfiles'],
];

export class BatterySaver {
    constructor(settings) {
        this._settings = settings;
        this._onBattery = false;
        this._saver = false;
        this._active = false;
        this._ready = false;
        this._proxies = [];

        // Ответ на «включён ли лёгкий режим» — с учётом батареи.
        const real = Gio.Settings.prototype.get_boolean;
        settings.get_boolean = key => key === 'lite-mode'
            ? real.call(settings, key) || this._active
            : real.call(settings, key);
        this._restore = () => delete settings.get_boolean;

        settings.connectObject('changed::battery-lite', () => this._sync(), this);
        this._watch(UPOWER, proxy => {
            this._onBattery = proxy.get_cached_property('OnBattery')?.unpack() ?? false;
        });
        this._watchProfiles(0);
        this._sync();
        this._ready = true;
    }

    get active() {
        return this._active;
    }

    _watch([name, path, iface], read, onFail = null) {
        Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null,
            name, path, iface, null, (_o, res) => {
                let proxy;
                try {
                    proxy = Gio.DBusProxy.new_for_bus_finish(res);
                } catch {
                    onFail?.();
                    return;
                }
                if (this._destroyed)
                    return;
                if (!proxy.g_name_owner && onFail) {
                    onFail();
                    return;
                }
                this._proxies.push(proxy);
                const update = () => {
                    read(proxy);
                    this._sync();
                };
                proxy.connectObject('g-properties-changed', update, 'notify::g-name-owner', update, this);
                update();
            });
    }

    _watchProfiles(index) {
        if (index >= PROFILES.length)
            return;
        this._watch(PROFILES[index], proxy => {
            this._saver = proxy.get_cached_property('ActiveProfile')?.unpack() === 'power-saver';
        }, () => this._watchProfiles(index + 1));
    }

    _sync() {
        const mode = this._settings.get_string('battery-lite');
        const active = (mode === 'battery' && (this._onBattery || this._saver)) ||
            (mode === 'saver' && this._saver);
        if (active === this._active)
            return;
        const before = this._settings.get_boolean('lite-mode');
        this._active = active;
        if (this._settings.get_boolean('lite-mode') === before)
            return;
        this._settings.emit('changed::lite-mode', 'lite-mode');
        // При входе в сеанс молчим: сообщаем только о переключении.
        if (this._ready) {
            showOsd(Gio.ThemedIcon.new(active ? 'battery-level-50-symbolic' : 'battery-full-charging-symbolic'),
                active ? _('Saving battery: effects are off') : _('Effects are back on'));
        }
    }

    destroy() {
        this._destroyed = true;
        for (const proxy of this._proxies)
            proxy.disconnectObject(this);
        this._proxies = [];
        this._settings.disconnectObject(this);
        const wasActive = this._active;
        this._active = false;
        this._restore();
        if (wasActive && !this._settings.get_boolean('lite-mode'))
            this._settings.emit('changed::lite-mode', 'lite-mode');
    }
}


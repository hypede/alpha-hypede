// Время работы от батареи в нижнем ряду быстрых настроек, как в Chrome OS:
// «85 % · 4:10 осталось» или «85 % · 1:05 до полной зарядки».
//
// Кнопка заряда — родная GNOME (powerToggle в SystemItem). После её
// _sync() к подписи добавляется время из того же прокси UPower
// (TimeToEmpty / TimeToFull, в секундах). Обновляется по сигналам UPower.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

// UPower.DeviceState
const CHARGING = 1;
const DISCHARGING = 2;

function clock(seconds) {
    const minutes = Math.round(seconds / 60);
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

export class BatteryTime {
    constructor() {
        // Индикаторы быстрых настроек GNOME добавляет асинхронно: кнопки
        // может ещё не быть — тогда ждём появления индикаторов.
        const quickSettings = Main.panel.statusArea.quickSettings;
        if (!this._patch())
            quickSettings?._indicators?.connectObject('child-added', () => this._patch(), this);
    }

    _patch() {
        const quickSettings = Main.panel.statusArea.quickSettings;
        const toggle = quickSettings?._system?._systemItem?.powerToggle;
        if (this._toggle || !toggle?._sync)
            return !!this._toggle;
        quickSettings._indicators?.disconnectObject(this);
        this._toggle = toggle;
        const original = toggle._sync;
        toggle._sync = function () {
            original.call(this);
            const proxy = this._proxy;
            if (!this.visible || !proxy)
                return;
            const percent = this.title;
            if (proxy.State === DISCHARGING && proxy.TimeToEmpty > 0)
                this.title = _('%s · %s left').format(percent, clock(proxy.TimeToEmpty));
            else if (proxy.State === CHARGING && proxy.TimeToFull > 0)
                this.title = _('%s · %s until full').format(percent, clock(proxy.TimeToFull));
        };
        toggle._sync();
        return true;
    }

    destroy() {
        Main.panel.statusArea.quickSettings?._indicators?.disconnectObject(this);
        if (!this._toggle)
            return;
        delete this._toggle._sync;
        this._toggle._sync();
        this._toggle = null;
    }
}

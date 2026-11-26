// События календаря в меню даты — по желанию.
//
// Ради них GNOME Shell запускает сервер календаря, а тот — Evolution Data
// Server (реестр источников, календарь, адресная книга): три процесса,
// которые без подключённых онлайн-аккаунтов только занимают память. В режиме
// сеанса HypeDE события выключены (showCalendarEvents в modes/hypede.json),
// и эти службы не запускаются. Ключ calendar-events включает их обратно.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class CalendarEvents {
    constructor(settings) {
        this._settings = settings;
        settings.connectObject('changed::calendar-events', () => this._sync(), this);
        // После снятия блокировки режим сеанса перечитывается — включаем снова.
        Main.sessionMode.connectObject('updated', () => this._sync(), this);
        this._sync();
    }

    _sync() {
        const on = this._settings.get_boolean('calendar-events') && !Main.sessionMode.isLocked;
        const dateMenu = Main.panel.statusArea.dateMenu;
        if (!dateMenu || Main.sessionMode.showCalendarEvents === on)
            return;
        Main.sessionMode.showCalendarEvents = on;
        dateMenu._sessionUpdated();
    }

    destroy() {
        this._settings.disconnectObject(this);
        Main.sessionMode.disconnectObject(this);
    }
}

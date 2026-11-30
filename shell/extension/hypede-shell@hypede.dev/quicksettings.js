// Быстрые настройки в духе Chrome OS 15x (Material 3): плитки в две
// колонки, включённая залита акцентом, толстые ползунки. Родные плитки
// GNOME устроены так же, поэтому стили меняет класс hypede-m3 (см. stylesheet), а порядок — _arrange(): как в ChromeOS, сверху
// плитки, под ними ползунки, внизу ряд «питание … заряд, настройки»
// (ash/system/unified/quick_settings_view.cc, quick_settings_footer.cc).
// Кнопки снимка экрана и блокировки из ряда убраны: снимок — в плитках
// GNOME 49 и по Print, «Заблокировать» — в меню питания.

import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {QuickToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

export class ChromeQuickSettings {
    constructor(settings) {
        this._settings = settings;
        this._apply();
    }

    _apply() {
        this._menu = Main.panel.statusArea.quickSettings?.menu;
        if (!this._menu?._grid)
            return;
        this._menu.box.add_style_class_name('hypede-m3');
        this._arrange();
    }

    // Порядок как в ChromeOS. Родной порядок запоминаем, чтобы вернуть.
    _arrange() {
        const grid = this._menu._grid;
        this._tilesGrid = grid;
        // ChromeOS: плитки, ползунки, фоновые приложения, ряд внизу. Родной
        // порядок GNOME — ряд, ползунки, плитки, фоновые приложения.
        const sort = chrome => {
            const overlay = grid.layout_manager._overlay;
            const kids = [...grid];
            const is = (c, name) => c.has_style_class_name?.(name);
            const sliders = kids.filter(c => is(c, 'quick-slider'));
            const background = kids.filter(c => is(c, 'background-apps-quick-toggle'));
            const system = kids.filter(c => is(c, 'quick-settings-system-item'));
            const special = new Set([...sliders, ...background, ...system, overlay]);
            const tiles = kids.filter(c => !special.has(c));
            const order = chrome
                ? [...tiles, ...sliders, ...background, ...system, overlay]
                : [...system, ...sliders, ...tiles, overlay, ...background];
            for (const child of order.filter(Boolean))
                grid.set_child_above_sibling(child, null);
        };
        const reorder = () => sort(true);
        this._restoreOrder = () => sort(false);
        const footer = () => {
            const item = [...grid].find(c => c.has_style_class_name?.('quick-settings-system-item'));
            if (item && !this._footer)
                this._arrangeFooter(item);
        };
        // Плитка «Снимок экрана» вместо кнопки в нижнем ряду, как в ChromeOS.
        this._capture = new QuickToggle({title: _('Screen capture'), iconName: 'screenshot-recorded-symbolic', toggleMode: false});
        this._capture.connect('clicked', () => {
            Main.panel.closeQuickSettings();
            Main.screenshotUI?.open();
        });
        this._menu.addItem(this._capture);
        reorder();
        footer();
        // GNOME добавляет системный ряд и часть плиток асинхронно, плитки
        // других программ — позже: расставляем их по мере появления.
        grid.connectObject('child-added', () => {
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                if (this._tilesGrid === grid) {
                    reorder();
                    footer();
                }
                return GLib.SOURCE_REMOVE;
            });
        }, this);
    }

    // Ряд внизу: слева меню питания, справа заряд и шестерёнка.
    _arrangeFooter(item) {
        const row = item.child;
        const kids = [...row];
        const by = name => kids.find(c => c.constructor.name === name);
        const shutdown = by('ShutdownItem'), screenshot = by('ScreenshotItem'), lock = by('LockItem');
        if (!shutdown)
            return;
        this._footer = {row, order: kids, hidden: [screenshot, lock].filter(Boolean)};
        // Питание — слева, растягивающийся промежуток, затем заряд и настройки.
        // Промежутков два; растягивается последний (у первого GNOME прячет его вместе с зарядом).
        const spacer = kids.filter(c => c.x_expand && c.constructor.name === 'Clutter_Actor').at(-1);
        const rest = kids.filter(c => c !== shutdown && c !== spacer);
        for (const child of [shutdown, spacer, ...rest].filter(Boolean))
            row.set_child_above_sibling(child, null);
        for (const button of this._footer.hidden) {
            button._hypedeWasVisible = button.visible;
            button.hide();
            button.connectObject('notify::visible', () => {
                if (button.visible)
                    button.hide();
            }, this);
        }
        // «Заблокировать» — в меню питания, как в ChromeOS.
        if (lock && shutdown.menu?.addAction) {
            this._lockAction = shutdown.menu.addAction(_('Lock'), () => {
                Main.panel.closeQuickSettings();
                Main.screenShield?.lock(true);
            });
            shutdown.menu.moveMenuItem?.(this._lockAction, 0);
        }
    }

    _unarrange() {
        if (!this._tilesGrid)
            return;
        const grid = this._tilesGrid;
        this._tilesGrid = null;
        grid.disconnectObject(this);
        this._capture?.destroy();
        this._capture = null;
        this._restoreOrder();
        this._restoreOrder = null;
        if (this._footer) {
            const {row, order, hidden} = this._footer;
            for (const button of hidden) {
                button.disconnectObject(this);
                button.visible = button._hypedeWasVisible ?? true;
            }
            for (const child of order) {
                if (child.get_parent() === row)
                    row.set_child_above_sibling(child, null);
            }
            this._footer = null;
        }
        this._lockAction?.destroy();
        this._lockAction = null;
    }

    destroy() {
        this._menu?.box.remove_style_class_name('hypede-m3');
        this._unarrange();
    }
}

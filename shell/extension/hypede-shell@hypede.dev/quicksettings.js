// Быстрые настройки в духе Chrome OS.
//
// quick-settings-style = tiles (по умолчанию) — как в Chrome OS 15x
// (Material 3): плитки в две колонки, включённая залита акцентом, толстые
// ползунки. Родные плитки GNOME устроены так же, поэтому стили меняет класс
// hypede-m3 (см. stylesheet), а порядок — _arrange(): как в ChromeOS, сверху
// плитки, под ними ползунки, внизу ряд «питание … заряд, настройки»
// (ash/system/unified/quick_settings_view.cc, quick_settings_footer.cc).
// Кнопки снимка экрана и блокировки из ряда убраны: снимок — в плитках
// GNOME 49 и по Print, «Заблокировать» — в меню питания.
//
// quick-settings-style = round — как в Chrome OS 2022 года: круглые кнопки
// со значком и подписью под ними, по три в ряд. Здесь
// перестраиваются родные переключатели GNOME (сеть, Bluetooth, ночной
// режим…), поэтому всё, что они умеют, и переключатели сторонних
// приложений продолжают работать. Ползунки и верхний ряд кнопок занимают
// всю ширину, как и раньше.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {QuickToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

const COLUMNS = 3;

export class ChromeQuickSettings {
    constructor(settings) {
        this._settings = settings;
        settings.connectObject('changed::quick-settings-style', () => {
            this._revert();
            this._apply();
        }, this);
        this._apply();
    }

    _apply() {
        this._menu = Main.panel.statusArea.quickSettings?.menu;
        if (!this._menu?._grid)
            return;
        if (this._settings.get_string('quick-settings-style') === 'tiles') {
            this._menu.box.add_style_class_name('hypede-m3');
            this._arrange();
            return;
        }
        this._grid = this._menu._grid;
        this._layout = this._grid.layout_manager;
        this._oldColumns = this._layout.nColumns;
        this._changed = new Map();

        this._menu.box.add_style_class_name('hypede-chrome');
        this._layout.nColumns = COLUMNS;
        for (const child of this._grid)
            this._adapt(child);
        // Ширину нового элемента GNOME задаёт сразу после добавления.
        this._grid.connectObject('child-added', (_grid, child) => {
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                if (this._grid && child.get_parent() === this._grid)
                    this._adapt(child);
                return GLib.SOURCE_REMOVE;
            });
        }, this);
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

    _adapt(child) {
        if (this._changed.has(child) || child === this._layout._overlay)
            return;
        const record = {};
        // Всё, что занимало всю ширину, занимает её и в трёх колонках.
        const meta = this._layout.get_child_meta(this._grid, child);
        if (meta && meta.columnSpan >= this._oldColumns) {
            record.span = meta.columnSpan;
            meta.columnSpan = COLUMNS;
        }
        if (child._box && child._title !== undefined)
            this._makeTile(child, child, record);
        else if (child._box && child._menuButton)
            this._makeMenuTile(child, record);
        this._changed.set(child, record);
        child.connectObject('destroy', () => this._changed.delete(child), this);
    }

    // Переключатель: значок в круге, подпись под ним.
    _makeTile(tile, toggle, record) {
        tile.add_style_class_name('hypede-tile');
        const box = toggle._box;
        box.orientation = Clutter.Orientation.VERTICAL;
        box.x_align = Clutter.ActorAlign.CENTER;
        toggle._icon.x_align = Clutter.ActorAlign.CENTER;
        const titleBox = toggle._title.get_parent();
        titleBox.x_align = Clutter.ActorAlign.CENTER;
        for (const label of [toggle._title, toggle._subtitle]) {
            label.x_align = Clutter.ActorAlign.CENTER;
            label.clutter_text.line_alignment = 1; // PANGO_ALIGN_CENTER
        }
        record.tile = {tile, toggle};
    }

    // Переключатель с меню: круг включает и выключает, стрелка у подписи
    // открывает подробное меню (список сетей, устройств…).
    _makeMenuTile(tile, record) {
        const contents = tile._box.get_first_child();
        if (!contents?._title)
            return;
        this._makeTile(tile, contents, record);
        const button = tile._menuButton;
        const separator = button.get_previous_sibling();
        const titleBox = contents._title.get_parent();
        const row = new St.BoxLayout({
            style_class: 'hypede-tile-title-row',
            x_align: Clutter.ActorAlign.CENTER,
        });
        titleBox.remove_child(contents._title);
        row.add_child(contents._title);
        tile._box.remove_child(button);
        row.add_child(button);
        titleBox.insert_child_at_index(row, 0);
        button.add_style_class_name('hypede-tile-menu-button');
        button.y_expand = false;
        button.y_align = Clutter.ActorAlign.CENTER;
        const icon = button.get_child();
        record.menu = {tile, contents, button, separator, row, titleBox, iconName: icon.icon_name};
        icon.icon_name = 'pan-down-symbolic';
        separator.hide();
    }

    destroy() {
        this._settings.disconnectObject(this);
        this._revert();
    }

    _revert() {
        this._menu?.box.remove_style_class_name('hypede-m3');
        this._unarrange();
        if (!this._grid)
            return;
        this._grid.disconnectObject(this);
        const grid = this._grid;
        this._grid = null;
        for (const [child, record] of this._changed) {
            child.disconnectObject(this);
            if (record.span !== undefined) {
                const meta = this._layout.get_child_meta(grid, child);
                if (meta)
                    meta.columnSpan = record.span;
            }
            if (record.menu) {
                const {tile, contents, button, separator, row, titleBox, iconName} = record.menu;
                row.remove_child(contents._title);
                row.remove_child(button);
                titleBox.insert_child_at_index(contents._title, 0);
                row.destroy();
                tile._box.add_child(button);
                button.remove_style_class_name('hypede-tile-menu-button');
                button.y_expand = true;
                button.y_align = Clutter.ActorAlign.FILL;
                button.get_child().icon_name = iconName;
                separator.visible = button.visible;
            }
            if (record.tile) {
                const {tile, toggle} = record.tile;
                tile.remove_style_class_name('hypede-tile');
                toggle._box.orientation = Clutter.Orientation.HORIZONTAL;
                toggle._box.x_align = Clutter.ActorAlign.FILL;
                toggle._icon.x_align = Clutter.ActorAlign.FILL;
                toggle._title.get_parent().x_align = Clutter.ActorAlign.START;
                for (const label of [toggle._title, toggle._subtitle]) {
                    label.x_align = Clutter.ActorAlign.START;
                    label.clutter_text.line_alignment = 0;
                }
            }
        }
        this._changed.clear();
        this._layout.nColumns = this._oldColumns;
        this._menu.box.remove_style_class_name('hypede-chrome');
    }
}

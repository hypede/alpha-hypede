// Расширения GNOME в сеансе HypeDE.
//
// HypeDE сам собирает облик оболочки, и сторонние расширения, включённые
// для обычного GNOME, здесь только мешали бы: двигали бы панель, меняли бы
// стили, ломали бы полку. Поэтому в сеансе HypeDE оболочка включает только
// свои компоненты — а в «Настройках» это можно разрешить
// (dev.hypede.session allow-gnome-extensions).
//
// Заодно компоненты HypeDE остаются включёнными на экране блокировки: у
// режима блокировки собственный (пустой) список расширений.
//
// И ещё: копия расширения в домашней папке заслоняет встроенную с тем же
// uuid. Если там лежит, например, DynamicLinux с GitHub, написанный для
// старых GNOME, на новом GNOME он не загружается — и острова нет совсем.
// Такую копию HypeDE заменяет встроенной.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import {ExtensionState, ExtensionType} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

export class ExtensionGuard {
    constructor(uuid, sessionSettings) {
        this._uuid = uuid;
        this._settings = sessionSettings;
        this._injections = new InjectionManager();
        const manager = Main.extensionManager;
        this._manager = manager;
        // Расширения из режима hypede запоминаются сразу: у режима
        // блокировки свой, пустой список, а на экране блокировки они
        // должны остаться (если поддерживают его).
        this._modeExtensions = [...manager._getModeExtensions()];

        const guard = this;
        this._injections.overrideMethod(manager, '_getEnabledExtensions',
            original => function (...args) {
                const enabled = original.apply(this, args);
                const allowed = enabled.filter(uuid => guard._isAllowed(uuid));
                return [...new Set([guard._uuid, ...guard._modeExtensions, ...allowed])];
            });
        this._injections.overrideMethod(manager, '_callExtensionEnable',
            original => function (uuid, ...args) {
                if (!guard._isAllowed(uuid))
                    return Promise.resolve();
                return original.call(this, uuid, ...args);
            });

        this._settings.connectObject('changed::allow-gnome-extensions',
            () => this._sync(), this);
        this._sync();

        this._replaced = new Set();
        manager.connectObject('extension-state-changed', (_m, extension) => this._checkCopy(extension), this);
        for (const uuid of this._modeExtensions)
            this._checkCopy(manager.lookup(uuid));
    }

    // Своя копия компонента HypeDE в домашней папке не работает или
    // написана не для этой версии GNOME (в сеансе HypeDE проверка версий
    // выключена, см. 90_hypede.gschema.override) — загрузить встроенную из
    // системного каталога.
    _checkCopy(extension) {
        if (!extension || extension.type !== ExtensionType.PER_USER || extension.uuid === this._uuid ||
            !this._modeExtensions.includes(extension.uuid) || this._replaced.has(extension.uuid))
            return;
        const [major] = Config.PACKAGE_VERSION.split('.');
        const supported = (extension.metadata['shell-version'] ?? []).some(v => v.split('.')[0] === major);
        const broken = extension.state === ExtensionState.OUT_OF_DATE || extension.state === ExtensionState.ERROR;
        if (supported && !broken)
            return;
        const dir = GLib.get_system_data_dirs()
            .map(base => Gio.File.new_for_path(GLib.build_filenamev([base, 'gnome-shell', 'extensions', extension.uuid])))
            .find(d => d.get_child('metadata.json').query_exists(null));
        if (!dir)
            return;
        this._replaced.add(extension.uuid);
        console.log(`HypeDE: ${extension.path} does not work here, using ${dir.get_path()}`);
        this._replace(extension, dir).catch(e => logError(e, `HypeDE: ${extension.uuid}`));
    }

    async _replace(extension, dir) {
        const manager = this._manager;
        await manager.unloadExtension(extension);
        // GNOME не даёт загрузить «другую версию» расширения, которое уже
        // было импортировано, — но встроенная копия лежит по другому пути.
        manager._unloadedExtensions?.delete(extension.uuid);
        const bundled = manager.createExtensionObject(extension.uuid, dir, ExtensionType.SYSTEM);
        await manager.loadExtension(bundled);
    }

    get _allowOthers() {
        return this._settings.get_boolean('allow-gnome-extensions');
    }

    _isAllowed(uuid) {
        return this._allowOthers || uuid === this._uuid ||
            this._modeExtensions.includes(uuid) ||
            this._manager._getModeExtensions().includes(uuid);
    }

    // Выключить то, что уже успело включиться, или включить разрешённое.
    _sync() {
        this._manager._onEnabledExtensionsChanged().catch(logError);
    }

    destroy() {
        this._manager.disconnectObject(this);
        this._settings.disconnectObject(this);
        this._injections.clear();
    }
}

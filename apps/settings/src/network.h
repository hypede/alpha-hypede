// Сеть через NetworkManager (D-Bus): все адаптеры Wi‑Fi и Ethernet по
// отдельности, сети каждого адаптера Wi‑Fi, сохранённые сети и VPN.
// VPN добавляется из файла (WireGuard .conf, OpenVPN .ovpn, Cisco .pcf и
// другие, для которых есть плагин NetworkManager) или вставкой настроек
// WireGuard — через «nmcli connection import».
// Пароль для новой защищённой сети передаётся сразу; если его нет (или он
// неверный), NetworkManager спросит его через агент GNOME Shell.

#pragma once

#include <QHash>
#include <QObject>
#include <QQmlEngine>
#include <QTimer>
#include <QVariantList>
#include <QVariantMap>

#include <functional>
#include <memory>

class QTemporaryDir;

class Network : public QObject
{
    Q_OBJECT
    QML_ELEMENT
    QML_SINGLETON

    Q_PROPERTY(bool available READ available NOTIFY changed)
    Q_PROPERTY(bool wifiEnabled READ wifiEnabled WRITE setWifiEnabled NOTIFY changed)
    Q_PROPERTY(bool wifiHardwareEnabled READ wifiHardwareEnabled NOTIFY changed)
    // [{path, kind: "wifi"|"ethernet", interface, name, state, connected,
    //   connecting, connection, address, autoconnect, available}]
    Q_PROPERTY(QVariantList devices READ devices NOTIFY changed)
    // [{path, uuid, name, type, kind, server, active, activating, autoconnect}]
    // — VPN и WireGuard. kind — «WireGuard», «OpenVPN», «Cisco (vpnc)»…
    Q_PROPERTY(QVariantList vpns READ vpns NOTIFY changed)
    // Идёт импорт VPN.
    Q_PROPERTY(bool importing READ importing NOTIFY changed)

public:
    static Network *create(QQmlEngine *, QJSEngine *);

    bool available() const { return m_available; }
    bool wifiEnabled() const { return m_wifiEnabled; }
    bool wifiHardwareEnabled() const { return m_wifiHardware; }
    void setWifiEnabled(bool enabled);
    QVariantList devices() const { return m_devices; }
    QVariantList vpns() const { return m_vpns; }
    bool importing() const { return m_importing; }

    // Сети, которые видит адаптер: [{ssid, strength, secure, enterprise,
    // known, active, frequency}], сначала подключённая, потом по силе сигнала.
    Q_INVOKABLE QVariantList networks(const QString &device) const;
    Q_INVOKABLE void scan(const QString &device);
    // Подключиться: к сохранённой сети — с её настройками, к новой — с
    // паролем password (пустой у открытых сетей). hidden — скрытая сеть,
    // которой нет в списке.
    Q_INVOKABLE void connectTo(const QString &device, const QString &ssid, const QString &password,
                               bool hidden = false);
    Q_INVOKABLE void disconnectDevice(const QString &device);
    // Адаптер включён: сам подключается к знакомым сетям. Выключенный
    // отключается и ждёт, пока его включат.
    Q_INVOKABLE void setDeviceEnabled(const QString &device, bool enabled);
    // Ethernet: подключить заново (после «Отключить»).
    Q_INVOKABLE void activateDevice(const QString &device);
    Q_INVOKABLE void forget(const QString &ssid);
    Q_INVOKABLE void setVpnActive(const QString &connection, bool active);
    // Добавить VPN из файла настроек (адрес file:// или путь).
    Q_INVOKABLE void importVpn(const QString &file);
    // Добавить WireGuard по тексту настроек ([Interface] … [Peer] …).
    Q_INVOKABLE void addWireGuard(const QString &name, const QString &config);
    Q_INVOKABLE void removeVpn(const QString &connection);
    // Подключать VPN само: WireGuard — как обычное подключение, остальные —
    // вместе с каждой сохранённой сетью Wi‑Fi и Ethernet (secondaries).
    Q_INVOKABLE void setVpnAutoconnect(const QString &connection, bool enabled);

Q_SIGNALS:
    void changed();
    void failed(const QString &message);
    void vpnAdded(const QString &name);

private Q_SLOTS:
    void scheduleRefresh();
    void connectionsChanged();
    void refresh();

private:
    explicit Network(QObject *parent = nullptr);

    struct AccessPoint {
        QString path;
        QByteArray ssid;
        int strength = 0;
        uint frequency = 0;
        bool secure = false;
        bool enterprise = false;
    };
    struct Device {
        QString path, interface, product, vendor, driver;
        QString kind;
        uint state = 0;
        bool autoconnect = true;
        QString activeConnection;
        QString activeAccessPoint;
        QString ip4Config;
        QStringList accessPoints;
    };
    struct Saved {
        QString path, id, type, uuid;
        QByteArray ssid;
        QString vpnService; // org.freedesktop.NetworkManager.openvpn …
        QString server;
        bool autoconnect = true;
        QStringList secondaries;
    };

    void readConnections();
    bool call(const QString &path, const QString &interface, const QString &method, const QVariantList &args,
              QVariantList *out = nullptr);
    QString savedFor(const QByteArray &ssid) const;
    QString deviceName(const Device &device) const;
    void importFile(const QString &path, const QString &name, const QStringList &types,
                    std::shared_ptr<QTemporaryDir> keep = {});
    void changeSecondaries(QStringList primaries, const QString &op, const QString &vpn,
                           const std::function<void()> &done);
    void nmcli(const QStringList &args, const std::function<void(bool, const QString &)> &done);

    bool m_available = false;
    bool m_wifiEnabled = false;
    bool m_wifiHardware = true;
    QTimer m_timer;
    QHash<QString, Device> m_rawDevices;
    QHash<QString, AccessPoint> m_aps;
    QHash<QString, QVariantMap> m_active; // путь активного подключения → свойства
    QHash<QString, QStringList> m_ip4;     // путь Ip4Config → адреса
    QList<Saved> m_saved;
    QVariantList m_devices;
    QVariantList m_vpns;
    bool m_importing = false;
};

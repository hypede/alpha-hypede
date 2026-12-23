// Запуск «Настроек»: приложение Qt, единственный экземпляр, окно

#pragma once

#include "mainwindow.h"

#include <QObject>

// Приёмник вызова «открой такую-то страницу» от второго экземпляра
class Activator : public QObject
{
    Q_OBJECT
    Q_CLASSINFO("D-Bus Interface", "dev.hypede.Settings")

public:
    explicit Activator(MainWindow *window)
        : m_window(window)
    {
    }

public Q_SLOTS:
    Q_SCRIPTABLE void Activate(const QString &page, const QString &kcm)
    {
        m_window->activatePage(page, kcm);
    }

    Q_SCRIPTABLE void Search(const QString &text)
    {
        m_window->activateSearch(text);
    }

private:
    MainWindow *m_window;
};

extern "C" int hypede_settings_main(int argc, char **argv);

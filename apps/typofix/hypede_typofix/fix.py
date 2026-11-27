"""Исправление опечаток в командах терминала.

Оболочка вызывает этот помощник, когда команда не найдена (fish —
fish_command_not_found, bash — command_not_found_handle):

    hypede-did-you-mean КОМАНДА [АРГУМЕНТЫ…]

Если среди установленных команд есть похожая («tastgrtch» → «fastfetch»),
помощник спрашивает, запустить ли её, и печатает в stdout исправленную
строку — оболочка её выполняет. Если такой программы нет, но она известна
(htop, btop, neovim…), предлагает поставить её через pacman. Код выхода 0 —
выполнить напечатанное, иначе ничего не делать.

Как вести себя, задаёт ключ terminal-typo-fix в «Настройках»: ask —
спросить (по умолчанию), auto — сразу исправить, off — выключено.
"""

from __future__ import annotations

import gettext
import os
import shlex
import sys

_ = gettext.gettext

# Частые команды: при равной похожести побеждает та, что выше в списке.
POPULAR = [
    "ls", "cd", "cat", "cp", "mv", "rm", "mkdir", "grep", "find", "sudo", "pacman", "git", "nano",
    "fastfetch", "htop", "btop", "ping", "ip", "df", "du", "free", "top", "man", "less", "tail", "head",
    "chmod", "chown", "tar", "unzip", "curl", "wget", "python", "python3", "pip", "flatpak", "systemctl",
    "journalctl", "ssh", "vim", "nvim", "code", "make", "clear", "echo", "touch", "which", "whoami",
    "uname", "history", "kill", "pkill", "ps", "lsblk", "mount", "umount", "exit", "tree", "yay",
]

# Команда → пакет Arch для тех, что часто ищут, но которых может не быть.
PACKAGES = {
    "fastfetch": "fastfetch", "neofetch": "fastfetch", "htop": "htop", "btop": "btop", "git": "git",
    "vim": "vim", "nvim": "neovim", "micro": "micro", "tldr": "tealdeer", "curl": "curl", "wget": "wget",
    "ffmpeg": "ffmpeg", "yt-dlp": "yt-dlp", "pip": "python-pip", "node": "nodejs", "npm": "npm",
    "docker": "docker", "gcc": "gcc", "make": "make", "cmake": "cmake", "tree": "tree", "unzip": "unzip",
    "zip": "zip", "7z": "7zip", "rsync": "rsync", "mpv": "mpv", "vlc": "vlc", "gimp": "gimp",
    "inkscape": "inkscape", "obs": "obs-studio", "cowsay": "cowsay", "sl": "sl", "cmatrix": "cmatrix",
    "lolcat": "lolcat", "figlet": "figlet", "ncdu": "ncdu", "bat": "bat", "eza": "eza", "fzf": "fzf",
    "ripgrep": "ripgrep", "rg": "ripgrep", "fd": "fd", "jq": "jq", "ranger": "ranger", "tmux": "tmux",
    "zsh": "zsh", "fish": "fish", "nmap": "nmap", "iperf3": "iperf3", "speedtest-cli": "speedtest-cli",
}


def distance(a: str, b: str) -> int:
    """Расстояние Дамерау — Левенштейна (с перестановкой соседних букв)."""
    prev2: list[int] = []
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                cur[j] = min(cur[j], prev2[j - 2] + 1)
        prev2, prev = prev, cur
    return prev[len(b)]


def limit(word: str) -> int:
    """Сколько ошибок прощаем: в коротком слове одну, в длинном — до трёх."""
    n = len(word)
    return 1 if n <= 4 else 2 if n <= 7 else 3


def suggest(word: str, commands) -> str | None:
    """Самая похожая команда или None."""
    if len(word) < 2:
        return None
    best = None
    best_key = None
    top = limit(word)
    rank = {c: i for i, c in enumerate(POPULAR)}
    for cand in commands:
        if cand == word or abs(len(cand) - len(word)) > top:
            continue
        d = distance(word, cand)
        if d > top:
            continue
        key = (d, rank.get(cand, len(POPULAR)), cand[0] != word[0], len(cand), cand)
        if best_key is None or key < best_key:
            best, best_key = cand, key
    return best


def path_commands() -> set[str]:
    found = set()
    for directory in os.environ.get("PATH", "/usr/bin").split(os.pathsep):
        try:
            with os.scandir(directory) as entries:
                for entry in entries:
                    if not entry.name.startswith(".") and os.access(entry.path, os.X_OK):
                        found.add(entry.name)
        except OSError:
            continue
    return found


def mode() -> str:
    """ask, auto или off — из «Настроек» HypeDE; без них — ask."""
    os.environ.setdefault("DCONF_PROFILE", "hypede")
    try:
        import gi
        gi.require_version("Gio", "2.0")
        from gi.repository import Gio
        source = Gio.SettingsSchemaSource.get_default()
        schema = source.lookup("dev.hypede.shell", True) if source else None
        if schema and schema.has_key("terminal-typo-fix"):
            return Gio.Settings.new("dev.hypede.shell").get_string("terminal-typo-fix")
    except (ImportError, ValueError):
        pass
    return "ask"


def ask(question: str, default_yes: bool) -> bool:
    # Вопрос — прямо в терминал: stdout оболочка забирает себе.
    # (Режим «r+» для /dev/tty не годится: файл нельзя перематывать.)
    try:
        with open("/dev/tty", "w", encoding="utf-8") as out, open("/dev/tty", encoding="utf-8") as inp:
            out.write(question)
            out.flush()
            reply = inp.readline().strip().lower()
    except OSError:
        return False
    if not reply:
        return default_yes
    return reply[0] in ("y", "д", "j", "o", "s")


def not_found(word: str) -> int:
    print(_("%s: command not found") % word, file=sys.stderr)
    return 127


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if not argv:
        return 127
    localedir = os.environ.get("HYPEDE_LOCALEDIR", "/usr/share/locale")
    gettext.bindtextdomain("hypede", localedir)
    gettext.textdomain("hypede")
    word, args = argv[0], argv[1:]
    how = mode()
    if how == "off" or "/" in word:
        return not_found(word)

    commands = path_commands()
    # Настоящая программа, которую просто не поставили (btop), — не опечатка.
    fixed = None if word in PACKAGES else suggest(word, commands)
    if fixed:
        line = shlex.join([fixed, *args])
        if how == "auto":
            print(_("“%s” is not a command; running “%s”.") % (word, fixed), file=sys.stderr)
        elif not ask(_("“%s” is not a command. Did you mean “%s”? [Enter — run, n — no] ") % (word, fixed), True):
            return 127
        print(line)
        return 0

    # Нет такой программы: может, её просто не поставили?
    known = word if word in PACKAGES else suggest(word, PACKAGES.keys())
    if known and known not in commands:
        package = PACKAGES[known]
        install = shlex.join(["sudo", "pacman", "-S", "--needed", package])
        if ask(_("“%s” isn't installed. Install it now (%s)? [y/N] ") % (known, install), False):
            print(install)
            return 0
        return 127
    return not_found(word)


if __name__ == "__main__":
    sys.exit(main())

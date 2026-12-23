#!/usr/bin/env bash
# Switch HypeDE to a released version: the newest alpha, beta or release, or any
# older one from the archive (archive.hypede.xyz).
#   curl -fsSL https://raw.githubusercontent.com/hypede/alpha-hypede/main/update.sh | bash
#   update.sh [--alpha | --beta | --release | --version 1.0.0 | --list] [--hold | --unhold] [--yes]
set -euo pipefail

REPO=${HYPEDE_RELEASES_REPO:-hypede/alpha-hypede}
INDEX=${HYPEDE_ARCHIVE_INDEX:-https://archive.hypede.xyz/releases.json}
CONF=/etc/pacman.conf
ARCH=$(uname -m)
# With "curl | bash" stdin is the script, so questions go to the terminal.
TTY=/dev/tty; { : </dev/tty; } 2>/dev/null || TTY=/dev/null

say() { printf '\033[1;35m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }
ask() { local answer; read -r -p "$1 " answer <"$TTY"; printf '%s' "$answer"; }

command -v pacman >/dev/null || die "pacman not found: HypeDE needs Arch Linux, CachyOS or Arch Linux ARM."
command -v python3 >/dev/null || die "python3 not found."
[ "$(id -u)" -eq 0 ] && SUDO=() || SUDO=(sudo)

# Versions, newest first: channel|version|title|date|package URL|SHA256SUMS URL.
releases() {
    { curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=100" 2>/dev/null ||
      curl -fsSL "$INDEX" || die "cannot reach GitHub or $INDEX."; } | python3 -c '
import json, re, sys
arch = sys.argv[1]
rows = []
for r in json.load(sys.stdin):
    m = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta))?", r.get("tag_name", ""))
    if not m or r.get("draft"):
        continue
    assets = {a["name"]: a["browser_download_url"] for a in r.get("assets", [])}
    pkg = next((u for n, u in assets.items() if n.startswith("hypede-git-") and f"-{arch}.pkg.tar." in n), "")
    channel, version = m.group(4) or "release", ".".join(m.groups()[:3])
    title = {"alpha": f"HypeDE_{version}ALPHA", "beta": f"HypeDE {version} Beta"}.get(channel, f"HypeDE {version} Release")
    rows.append((tuple(map(int, m.groups()[:3])), channel != "release", channel, version, title,
                 (r.get("published_at") or "")[:10], pkg, assets.get("SHA256SUMS", "")))
for row in sorted(rows, key=lambda r: (r[0], not r[1]), reverse=True):
    print("|".join(row[2:]))
' "$ARCH"
}

# hold: pacman -Syu leaves the chosen version alone (IgnorePkg = hypede-git).
hold() {
    if [ "$1" = on ]; then
        grep -q '^IgnorePkg.*\bhypede-git\b' "$CONF" ||
            "${SUDO[@]}" sed -i '/^\[options\]/a IgnorePkg = hypede-git' "$CONF"
        say "pacman -Syu keeps this version. Undo: update.sh --unhold"
    else
        "${SUDO[@]}" sed -i '/^IgnorePkg = hypede-git$/d' "$CONF"
        say "pacman -Syu updates HypeDE from the [hypede] repository again."
    fi
}

install() {
    local channel version title date pkg sums
    IFS='|' read -r channel version title date pkg sums <<<"$1"
    [ -n "$pkg" ] || die "$title has no package for $ARCH."
    [ -n "$sums" ] || die "$title has no checksums, nothing installed."
    dir=$(mktemp -d)
    trap 'rm -rf "$dir"' EXIT
    say "Downloading $title ($date)."
    curl -fL --progress-bar -o "$dir/${pkg##*/}" "$pkg"
    curl -fsSL -o "$dir/SHA256SUMS" "$sums"
    (cd "$dir" && sha256sum --check --ignore-missing --quiet SHA256SUMS) || die "checksum mismatch, nothing installed."
    "${SUDO[@]}" pacman -U "${YES[@]}" "$dir/${pkg##*/}" <"$TTY"
    say "Done: $title. Log out and back in to use it."
}

pick() {
    local i=1 line
    for line in "$@"; do
        IFS='|' read -r _ _ title date _ <<<"$line"
        printf '  %2d) %-26s %s\n' "$i" "$title" "$date" >/dev/tty
        i=$((i + 1))
    done
    i=$(ask "Choose [1-$#, Enter to cancel]:")
    [[ "$i" =~ ^[0-9]+$ ]] && [ "$i" -ge 1 ] && [ "$i" -le $# ] || exit 0
    printf '%s' "${!i}"
}

MODE="" VERSION="" HOLD="" YES=()
while [ $# -gt 0 ]; do
    case $1 in
        --alpha|--beta|--release) MODE=${1#--} ;;
        --version) VERSION=${2:-}; MODE=version; shift ;;
        --list) MODE=list ;;
        --hold) HOLD=on ;;
        --unhold) HOLD=off ;;
        --yes) YES=(--noconfirm) ;;
        -h|--help) sed -n '2,5p' "$0"; exit 0 ;;
        *) die "unknown option $1 (see --help)" ;;
    esac
    shift
done
[ -n "$HOLD" ] && [ -z "$MODE" ] && { hold "$HOLD"; exit 0; }

mapfile -t ALL < <(releases)
[ ${#ALL[@]} -gt 0 ] || die "no released versions found in $REPO."
latest() { printf '%s\n' "${ALL[@]}" | awk -F'|' -v c="$1" '$1 == c { print; exit }'; }

case $MODE in
    list) printf '%s\n' "${ALL[@]}" | awk -F'|' '{ printf "%-26s %s\n", $3, $4 }'; exit 0 ;;
    alpha|beta|release) CHOSEN=$(latest "$MODE"); [ -n "$CHOSEN" ] || die "there is no $MODE version yet." ;;
    version) CHOSEN=$(printf '%s\n' "${ALL[@]}" | awk -F'|' -v v="$VERSION" '$2 == v || $3 == v { print; exit }')
             [ -n "$CHOSEN" ] || die "no version $VERSION. See: update.sh --list" ;;
    *)
        say "Installed: $(pacman -Q hypede-git 2>/dev/null || echo 'HypeDE is not installed')"
        CHOICES=()
        for c in alpha beta release; do line=$(latest $c); [ -n "$line" ] && CHOICES+=("$line"); done
        CHOICES+=('archive||Archive|every release, beta and alpha')
        CHOSEN=$(pick "${CHOICES[@]}")
        [ "${CHOSEN%%|*}" = archive ] && CHOSEN=$(pick "${ALL[@]}")
        [ -z "$HOLD" ] && grep -qs '^\[hypede\]' "$CONF" &&
            [[ $(ask "Keep this version when you run pacman -Syu? [y/N]") == [yYдД]* ]] && HOLD=on
        ;;
esac

install "$CHOSEN"
[ -n "$HOLD" ] && hold "$HOLD"
exit 0

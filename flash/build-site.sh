#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Assemble the Pages site into $1 (default _site): the device search page, the
# browser flasher, and for
# every full-flash image found in the latest GitHub release (the `*-ota.bin`
# app-only files are for in-place updates and are skipped), a copy of the image
# plus an ESP Web Tools manifest. Images are copied rather than linked because
# GitHub release downloads send no CORS headers, so a page cannot fetch them
# from another origin. Needs `gh` with a token (GH_TOKEN) that can read the
# public zhac-project repos.
set -euo pipefail
OUT=${1:-_site}
ORG=${ZHAC_ORG:-zhac-project}
HERE=$(cd "$(dirname "$0")" && pwd)

rm -rf "$OUT"
mkdir -p "$OUT/flash/firmware" "$OUT/flash/vendor"
cp "$HERE/vendor/qrcode.js" "$OUT/flash/vendor/"
cp "$HERE/index.html" "$HERE/zhac-flash.js" "$HERE/zhac-handoff.js" \
   "$HERE/../images/s31-board.webp" "$HERE/../images/guition-p4-board.webp" "$HERE/../images/p4-nano-board.webp" \
   "$OUT/flash/"
# esptool-js, pinned: the browser flasher imports it from next door, so the
# page depends on nothing at unpkg at run time. A failed download fails the build.
ESPTOOL_JS_VERSION=0.7.0
curl -fsSL "https://unpkg.com/esptool-js@${ESPTOOL_JS_VERSION}/bundle.js" -o "$OUT/flash/esptool-js.bundle.js"
grep -q "ESPLoader" "$OUT/flash/esptool-js.bundle.js" || { echo "esptool-js bundle looks wrong" >&2; exit 1; }
touch "$OUT/.nojekyll"

# Landing pages (site/index.html and its Ukrainian translation site/uk/index.html).
# The device numbers come from the generated devices.json at build time, so the
# pages never state a stale count. The Ukrainian page says "over N" (понад N):
# rounded down, so the noun after the number never changes form, and the
# thousands grouped with a no-break space, not a comma (a decimal point there).
mkdir -p "$OUT/assets"
cp "$HERE/../site/assets/"*.webp "$HERE/../images/s31-board.webp" "$HERE/../images/p4-nano-board.webp" "$HERE/../images/guition-p4-board.webp" "$OUT/assets/"
# At the root: browsers ask for /favicon.ico on pages without an icon link (flash/, devices/).
cp "$HERE/../site/favicon.svg" "$HERE/../site/favicon.ico" "$OUT/"
read -r MODELS BRANDS MODELS_UK BRANDS_UK < <(python3 -c '
import json, sys
d = json.load(open(sys.argv[1]))["devices"]
n, b = len(d), len({x["vendor"].casefold() for x in d if x["vendor"]})   # as supported-devices/README.md counts manufacturers
uk = lambda v, step: f"{(v - 1) // step * step:,}".replace(",", " ")
print(f"{n:,}", b, uk(n, 100), uk(b, 10))' "$HERE/../supported-devices/devices.json")
sed -e "s/{{MODELS}}/$MODELS/g" -e "s/{{BRANDS}}/$BRANDS/g" "$HERE/../site/index.html" > "$OUT/index.html"
mkdir -p "$OUT/uk"
sed -e "s/{{MODELS}}/$MODELS_UK/g" -e "s/{{BRANDS}}/$BRANDS_UK/g" "$HERE/../site/uk/index.html" > "$OUT/uk/index.html"
if grep -q '{{' "$OUT/index.html" "$OUT/uk/index.html"; then echo "landing page has an unfilled {{placeholder}}" >&2; exit 1; fi

# Device search page (supported-devices/index.html over the generated devices.json).
mkdir -p "$OUT/devices"
cp "$HERE/../supported-devices/index.html" "$HERE/../supported-devices/devices.json" "$OUT/devices/"

# A build spec is <file-or-prefix>[:<minRevision>:<maxRevision>]. The range
# (IDF's REV_MIN_FULL / REV_MAX_FULL, v3.1 = 301) is for chips whose silicon
# families cannot run each other's images, the ESP32-P4: the flasher picks the
# build whose range holds the connected chip's revision. A spec the release
# lacks is left out (older releases have no v3.x files); none at all skips the
# manifest.
NL=$'\n'
build_entry() {   # <chip> <spec> <parts-json>
    local min max
    IFS=: read -r _ min max _ <<<"$2"
    if [ -n "$min" ]; then
        printf '    { "chipFamily": "%s", "minRevision": %s, "maxRevision": %s, "parts": [%s] }' "$1" "$min" "$max" "$3"
    else
        printf '    { "chipFamily": "%s", "parts": [%s] }' "$1" "$3"
    fi
}
write_manifest() {   # <manifest> <name> <tag> <improv-wait-s> <entries>
    cat > "$OUT/flash/$1" <<JSON
{
  "name": "$2",
  "version": "$3",
  "new_install_prompt_erase": true,
  "new_install_improv_wait_time": $4,
  "builds": [
$5
  ]
}
JSON
}

# publish <repo> <chipFamily> <manifest> <name> <improv-wait-s> <glob-spec>...
# One merged image per build, written at offset 0.
# improv-wait-s: how long the installer waits for Improv Wi-Fi after flashing;
# 0 for images that do not speak it, so the dialog does not stall.
publish() {
    local repo=$1 chip=$2 manifest=$3 name=$4 improv=$5 tag dir spec glob file entries=""
    shift 5
    if ! tag=$(gh release view --repo "$ORG/$repo" --json tagName -q .tagName 2>/dev/null); then
        echo "skip $manifest: $repo has no release"; return 0
    fi
    dir="$OUT/flash/firmware/$repo"
    mkdir -p "$dir"
    for spec in "$@"; do
        glob=${spec%%:*}
        if ! gh release download "$tag" --repo "$ORG/$repo" --pattern "$glob" --dir "$dir" --clobber 2>/dev/null; then
            echo "     $manifest: $repo $tag has no $glob"; continue
        fi
        file=$(cd "$dir" && ls $glob | head -1)
        entries+="${entries:+,$NL}$(build_entry "$chip" "$spec" " { \"path\": \"firmware/$repo/$file\", \"offset\": 0 } ")"
    done
    [ -n "$entries" ] || { echo "skip $manifest: $repo $tag has none of $*"; return 0; }
    write_manifest "$manifest" "$name" "$tag" "$improv" "$entries"
    echo "ok   $manifest -> $repo $tag"
}

# publish_parts <repo> <chipFamily> <manifest> <name> <prefix-spec>...
# Parts, not the merged image: the merged file pads the gap between partition
# table and otadata with 0xFF, and that gap is NVS (devices, rules, password,
# settings) -- writing it at 0x0 wiped everything. Four regions, nothing else.
# A spec with a fourth field, <prefix>:<min>:<max>:<app-prefix>, writes
# <app-prefix>-<tag>-app.bin in place of the hub app: a one-off tool built for the
# hub's own partition table, started by the hub's own bootloader.
publish_parts() {
    local repo=$1 chip=$2 manifest=$3 name=$4 tag dir spec prefix app f ok entries=""
    shift 4
    if ! tag=$(gh release view --repo "$ORG/$repo" --json tagName -q .tagName 2>/dev/null); then
        echo "skip $manifest: $repo has no release"; return 0
    fi
    dir="$OUT/flash/firmware/$repo"
    mkdir -p "$dir"
    for spec in "$@"; do
        IFS=: read -r prefix _ _ app <<<"$spec"; ok=1
        if [ -n "$app" ]; then app="$app-$tag-app.bin"; else app="$prefix-$tag-ota.bin"; fi
        for f in "$prefix-$tag"-{bootloader,partition-table,otadata}.bin "$app"; do
            if ! gh release download "$tag" --repo "$ORG/$repo" --pattern "$f" --dir "$dir" --clobber 2>/dev/null; then
                echo "     $manifest: $repo $tag has no $f"; ok=0; break
            fi
        done
        [ "$ok" = 1 ] || continue
        entries+="${entries:+,$NL}$(build_entry "$chip" "$spec" "
        { \"path\": \"firmware/$repo/${prefix}-${tag}-bootloader.bin\",      \"offset\": 8192 },
        { \"path\": \"firmware/$repo/${prefix}-${tag}-partition-table.bin\", \"offset\": 49152 },
        { \"path\": \"firmware/$repo/${prefix}-${tag}-otadata.bin\",         \"offset\": 118784 },
        { \"path\": \"firmware/$repo/$app\", \"offset\": 131072 } ")"
    done
    [ -n "$entries" ] || { echo "skip $manifest: $repo $tag has none of $*"; return 0; }
    write_manifest "$manifest" "$name" "$tag" 0 "$entries"
    echo "ok   $manifest -> $repo $tag (4 parts per build)"
}

# Wall panels: the boards of the newest HomeTiles release, cut into parts by panel-parts.py.
# Without a release (or while that repo is private) the page has no panel section.
publish_panels() {
    local repo=HomeTiles tag tmp
    if ! tag=$(gh release view --repo "$ORG/$repo" --json tagName -q .tagName 2>/dev/null); then
        echo "skip panels.json: $repo has no release"; return 0
    fi
    tmp=$(mktemp -d)
    gh api -H "Accept: application/vnd.github.raw" "repos/$ORG/$repo/contents/tools/device-profiles.json?ref=$tag" > "$tmp/device-profiles.json"
    gh release download "$tag" --repo "$ORG/$repo" --pattern "*_factory.bin" --dir "$tmp"
    python3 "$HERE/panel-parts.py" "$tmp/device-profiles.json" "$tag" "$tmp" "$OUT/flash"
    rm -rf "$tmp"
}

publish_parts zhac-wired-core ESP32-S31 manifest-wired-s31.json "ZHAC hub (ESP32-S31 Function-CoreBoard)" zhac-wired-s31
publish_parts zhac-wired-core ESP32-P4  manifest-wired-p4.json  "ZHAC wired (ESP32-P4)" \
    zhac-wired-p4-rev1x:0:199 zhac-wired-p4-rev3x:301:399
# One-time C6 radio installer (no JP1 wiring): OTA-writes ot_rcp onto the module's C6
# over the SDIO pins it shares with the P4. It takes the hub's place in the first app
# slot until step 2 puts the hub back; a hub that runs already keeps its devices and
# settings (it was the merged image at 0, which wiped them).
publish_parts zhac-wired-core ESP32-P4 manifest-rcp-installer-p4.json "ZHAC Zigbee radio installer (ESP32-P4, one-time)" \
    zhac-wired-p4-rev1x:0:199:zhac-c6-rcp-installer-p4-rev1x zhac-wired-p4-rev3x:301:399:zhac-c6-rcp-installer-p4-rev3x
publish zhac-wired-core ESP32-C6 manifest-rcp-c6.json "ZHAC Zigbee radio (ESP32-C6 ot_rcp)" 0 "zhac-rcp-c6-*[0-9].bin"
publish_panels

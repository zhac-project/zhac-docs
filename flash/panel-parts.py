#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Cut the factory images of a HomeTiles release into the parts the browser flasher writes.

  panel-parts.py <device-profiles.json> <tag> <image-dir> <out-dir>

A factory image is as large as the panel's flash (16 or 32 MB, mostly empty) and runs over its
settings. The parts leave the settings (NVS) alone, and the file system, which holds the icons and
later the tiles, is marked eraseOnly: the flasher writes it only together with a full erase.
Out: panel/<key>-*.bin, manifest-panel-<key>.json per board and panels.json, the list of boards.
A profile without an image in <image-dir> is left out; a wrong image stops the build.
"""
import json
import pathlib
import re
import struct
import sys

TABLE = 0x8000
BLANK = b"\xff"


def partitions(image):
    found = {}
    for at in range(TABLE, TABLE + 0xC00, 32):
        if image[at:at + 2] != b"\xaa\x50":
            break
        _, _, offset, size = struct.unpack("<BBII", image[at + 2:at + 12])
        found[image[at + 12:at + 28].rstrip(b"\0").decode()] = (offset, size)
    return found


def cut(key, chip, image):
    """[(name, offset, bytes, erase_only)]"""
    def need(ok, what):
        if not ok:
            sys.exit(f"{key}: {what}")

    table = partitions(image)
    need({"nvs", "otadata", "app0", "spiffs"} <= table.keys(), "no HomeTiles partition table at 0x8000")
    boot = 0 if chip == "ESP32-S3" else 0x2000  # P4 and S31
    nvs, nvs_size = table["nvs"]
    need(image[boot] == 0xE9 and not image[:boot].strip(BLANK), f"no {chip} boot loader at {boot:#x}")
    need(image[table["app0"][0]] == 0xE9, "no firmware in app0")
    need(not image[nvs:nvs + nvs_size].strip(BLANK), "the image holds settings (NVS)")

    def used(offset, size):  # without the empty rest, in whole flash sectors
        length = len(image[offset:offset + size].rstrip(BLANK))
        return image[offset:offset + min(size, (length + 0xFFF) & ~0xFFF)]

    parts = [("boot", boot, used(boot, nvs - boot), False), ("otadata", table["otadata"][0], used(*table["otadata"]), False),
             ("app", table["app0"][0], used(*table["app0"]), False), ("files", table["spiffs"][0], used(*table["spiffs"]), True)]
    return [p for p in parts if p[2]]


def main(profiles, tag, images, out):
    out = pathlib.Path(out)
    (out / "panel").mkdir(exist_ok=True)
    boards = {}
    for p in json.loads(pathlib.Path(profiles).read_text())["profiles"]:
        file = pathlib.Path(images) / f"hometiles_{tag}_{p['key']}_factory.bin"
        if not p["publish"] or not file.exists():
            continue
        build = {"chipFamily": p["chipFamily"]}
        if p["chipFamily"] == "ESP32-P4":  # silicon families that cannot run each other's images
            build |= {"minRevision": p["minimumRevision"], "maxRevision": p["maximumRevision"]}
        build["parts"] = []
        for name, offset, data, erase_only in cut(p["key"], p["chipFamily"], file.read_bytes()):
            path = f"panel/{p['key']}-{tag}-{name}.bin"
            (out / path).write_bytes(data)
            build["parts"].append({"path": path, "offset": offset} | ({"eraseOnly": True} if erase_only else {}))
        # "Board (ESP32-P4 before v3.0)" and "Board (ESP32-P4 v3.1 or newer, …)" are one board:
        # the flasher reads the chip's revision and takes the build that fits.
        # The page shows a build's status beside it, so "experimental" goes too.
        name = re.sub(r" \(ESP32-P4 [^)]*\)$| \(experimental\)$|, experimental(?=\)$)", "", p["installer"]["label"])
        boards.setdefault(name, []).append((p, build))

    panels = []
    for name, builds in boards.items():
        first = builds[0][0]
        known = [p["installer"]["status"] == "supported" for p, _ in builds]
        check = first["installer"]["hardwareCheck"]
        if len(builds) > 1:
            check = re.sub(r" (?:and|with) (?:an |the |esptool chip-id reports (?:an )?)ESP32-P4 revision.*$", ".", check)
            check = check.replace(" with an ESP32-P4 below revision v3.0 and ", " with ")
        manifest = f"manifest-panel-{first['key']}.json"
        (out / manifest).write_text(json.dumps({"name": f"HomeTiles ({name})", "version": tag, "new_install_prompt_erase": True,
                                                "builds": [b for _, b in builds]}, indent=2) + "\n")
        panels.append({"name": name, "check": check, "confirmed": "yes" if all(known) else "part" if any(known) else "no",
                       "manifest": manifest})
    (out / "panels.json").write_text(json.dumps({"version": tag, "panels": panels}, indent=2) + "\n")
    print(f"ok   panels.json -> HomeTiles {tag} ({len(panels)} boards)")


main(*sys.argv[1:])

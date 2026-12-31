// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
const TABLE = [['nvs', 1, 2, 0x9000, 0x5000], ['otadata', 1, 0, 0xe000, 0x2000], ['app0', 0, 0x10, 0x10000, 0x40000],
  ['app1', 0, 0x11, 0x50000, 0x40000], ['spiffs', 1, 0x82, 0x90000, 0x10000]];

// A small image with the panels' real layout: boot loader, partition table, otadata, app, icon file system.
export function factory(chip, { icons = true, nvs = false } = {}) {
  const b = Buffer.alloc(0xa0000, 0xff);
  b.fill(1, chip === 'ESP32-P4' ? 0x2000 : 0, 0x7000);
  b[chip === 'ESP32-P4' ? 0x2000 : 0] = 0xe9;
  TABLE.forEach(([name, type, sub, offset, size], i) => {
    const e = b.subarray(0x8000 + i * 32);
    e.writeUInt16LE(0x50aa, 0); e[2] = type; e[3] = sub; e.writeUInt32LE(offset, 4); e.writeUInt32LE(size, 8);
    e.fill(0, 12, 32); e.write(name, 12);
  });
  b.fill(2, 0xe000, 0xe020);
  b.fill(3, 0x10000, 0x12345); b[0x10000] = 0xe9;
  if (icons) b.fill(4, 0x90000, 0x91001);
  if (nvs) b[0x9000] = 5;
  return b;
}

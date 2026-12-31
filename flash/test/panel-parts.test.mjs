// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// How panel-parts.py cuts a HomeTiles factory image into the parts the flasher writes.
// Run: node --test flash/test/panel-parts.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { factory } from './panel-image.mjs';

const TAG = 'v1.2.3';
const SCRIPT = fileURLToPath(new URL('../panel-parts.py', import.meta.url));
const profile = (key, chip, label, check, status = 'supported', range = [0, 65535]) => ({ key, chipFamily: chip, publish: true,
  minimumRevision: range[0], maximumRevision: range[1], installer: { label, status, hardwareCheck: check } });
const PROFILES = [
  profile('eight', 'ESP32-P4', 'Eight inch (ESP32-P4 before v3.0)', 'The device is the 8-inch model with an ESP32-P4 revision before v3.0.', 'supported', [1, 199]),
  profile('eight_rev3', 'ESP32-P4', 'Eight inch (ESP32-P4 v3.1 or newer, experimental)', 'The device is the 8-inch model and esptool chip-id reports ESP32-P4 revision v3.1 or newer.', 'validation-pending', [301, 399]),
  profile('four', 'ESP32-S3', 'Four inch', 'The exact model is FOUR (ESP32-S3).'),
  profile('five', 'ESP32-S3', 'Five inch', 'The rear label says FIVE.', 'validation-pending'),
  { ...profile('absent', 'ESP32-S3', 'Not in this release', 'x') },
  { key: 'layout_test', chipFamily: 'ESP32-P4', publish: false, minimumRevision: 1, maximumRevision: 199 },
];
function run(images) {
  const dir = mkdtempSync(join(tmpdir(), 'zhac-panels-'));
  test.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'profiles.json'), JSON.stringify({ schemaVersion: 1, profiles: PROFILES }));
  for (const [key, image] of Object.entries(images)) writeFileSync(join(dir, `hometiles_${TAG}_${key}_factory.bin`), image);
  const r = spawnSync('python3', [SCRIPT, join(dir, 'profiles.json'), TAG, dir, dir], { encoding: 'utf8' });
  const json = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  return { dir, r, json };
}

test('each board gets one entry, both chip families of a board share it, and what is not in the release is left out', () => {
  const { json, r } = run({ eight: factory('ESP32-P4'), eight_rev3: factory('ESP32-P4'), four: factory('ESP32-S3'), five: factory('ESP32-S3') });
  assert.equal(r.status, 0, r.stderr);
  const { version, panels } = json('panels.json');
  assert.equal(version, TAG);
  assert.deepEqual(panels, [
    { name: 'Eight inch', check: 'The device is the 8-inch model.', confirmed: 'part', manifest: 'manifest-panel-eight.json' },
    { name: 'Four inch', check: 'The exact model is FOUR (ESP32-S3).', confirmed: 'yes', manifest: 'manifest-panel-four.json' },
    { name: 'Five inch', check: 'The rear label says FIVE.', confirmed: 'no', manifest: 'manifest-panel-five.json' },
  ]);
  const m = json('manifest-panel-eight.json');
  assert.deepEqual([m.name, m.version], ['HomeTiles (Eight inch)', TAG]);
  assert.deepEqual(m.builds.map((b) => [b.chipFamily, b.minRevision, b.maxRevision]), [['ESP32-P4', 1, 199], ['ESP32-P4', 301, 399]]);
  assert.deepEqual(json('manifest-panel-four.json').builds.map((b) => [b.chipFamily, b.minRevision]), [['ESP32-S3', undefined]]);
});

test('the parts are the image without its settings, and the icon file system goes in only with a full erase', () => {
  for (const [key, chip, boot] of [['eight', 'ESP32-P4', 0x2000], ['four', 'ESP32-S3', 0]]) {
    const image = factory(chip);
    const { dir, json } = run({ [key]: image });
    const { parts } = json(`manifest-panel-${key}.json`).builds[0];
    assert.deepEqual(parts.map((p) => [p.offset, !!p.eraseOnly]), [[boot, false], [0xe000, false], [0x10000, false], [0x90000, true]]);
    const back = Buffer.alloc(image.length, 0xff);
    for (const p of parts) readFileSync(join(dir, p.path)).copy(back, p.offset);
    assert.ok(back.equals(image), 'the parts put together are the factory image');
    for (const p of parts) {
      const end = p.offset + readFileSync(join(dir, p.path)).length;
      assert.ok(end <= 0x9000 || p.offset >= 0xe000, 'nothing touches the settings (NVS)');
    }
  }
});

test('an image without icons has no icon part', () => {
  const { json } = run({ four: factory('ESP32-S3', { icons: false }) });
  assert.deepEqual(json('manifest-panel-four.json').builds[0].parts.map((p) => p.offset), [0, 0xe000, 0x10000]);
});

test('an image that is not what it should be stops the build', () => {
  const noApp = factory('ESP32-S3'); noApp[0x10000] = 0;
  const noTable = factory('ESP32-S3'); noTable.fill(0xff, 0x8000, 0x9000);
  for (const [why, image] of [['settings in the image', factory('ESP32-S3', { nvs: true })], ['no app', noApp], ['no table', noTable],
    ['boot loader of the other chip', factory('ESP32-P4')]]) {
    const { r, dir } = run({ four: image });
    assert.notEqual(r.status, 0, why);
    assert.match(r.stderr, /four/, why);
    assert.ok(!existsSync(join(dir, 'panels.json')), why);
  }
});

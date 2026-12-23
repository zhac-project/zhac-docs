// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What build-site.sh tells the flasher to write, checked against a pretend release (fake gh and curl, no network).
// Run: node --test flash/test/build-site.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TAG = 'v2026010101';
const PARTS = ['bootloader', 'partition-table', 'otadata', 'ota'];
const ASSETS = [
  ...['s31', 'p4-rev1x', 'p4-rev3x'].flatMap((b) => ['', ...PARTS.map((p) => `-${p}`)].map((p) => `zhac-wired-${b}-${TAG}${p}.bin`)),
  ...['rev1x', 'rev3x'].flatMap((r) => ['', '-app'].map((p) => `zhac-c6-rcp-installer-p4-${r}-${TAG}${p}.bin`)),
  `zhac-rcp-c6-${TAG}.bin`,
];

const dir = mkdtempSync(join(tmpdir(), 'zhac-site-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
mkdirSync(join(dir, 'bin'));
writeFileSync(join(dir, 'bin', 'gh'), `#!/usr/bin/env bash
[ "$2" = view ] && { echo ${TAG}; exit 0; }
while [ $# -gt 0 ]; do case "$1" in --pattern) p=$2;; --dir) d=$2;; esac; shift; done
hit=1; for a in ${ASSETS.join(' ')}; do [[ $a == $p ]] && { echo x > "$d/$a"; hit=0; }; done; exit $hit
`, { mode: 0o755 });
writeFileSync(join(dir, 'bin', 'curl'), '#!/usr/bin/env bash\nwhile [ $# -gt 0 ]; do [ "$1" = -o ] && echo ESPLoader > "$2"; shift; done\n', { mode: 0o755 });
execFileSync('bash', [fileURLToPath(new URL('../build-site.sh', import.meta.url)), join(dir, 'site')],
  { env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` }, stdio: 'ignore' });
const flash = join(dir, 'site', 'flash');
const manifest = (name) => JSON.parse(readFileSync(join(flash, name), 'utf8'));

test('no install on a hub board writes a merged image: at offset 0 it runs over the settings (NVS)', () => {
  for (const name of ['manifest-wired-s31.json', 'manifest-wired-p4.json', 'manifest-rcp-installer-p4.json'])
    for (const b of manifest(name).builds)
      assert.deepEqual(b.parts.map((p) => p.offset), [0x2000, 0xC000, 0x1D000, 0x20000], name);
});

test('the radio installer goes in as the app, between the parts of the hub for the same silicon', () => {
  const { builds } = manifest('manifest-rcp-installer-p4.json');
  assert.deepEqual(builds.map((b) => [b.chipFamily, b.minRevision, b.maxRevision]), [['ESP32-P4', 0, 199], ['ESP32-P4', 301, 399]]);
  ['rev1x', 'rev3x'].forEach((r, i) => assert.deepEqual(builds[i].parts.map((p) => p.path.split('/').pop()), [
    ...PARTS.slice(0, 3).map((p) => `zhac-wired-p4-${r}-${TAG}-${p}.bin`), `zhac-c6-rcp-installer-p4-${r}-${TAG}-app.bin`]));
});

test('every file a manifest names is on the site', () => {
  for (const name of readdirSync(flash).filter((f) => f.startsWith('manifest-')))
    for (const p of manifest(name).builds.flatMap((b) => b.parts)) readFileSync(join(flash, p.path));
});

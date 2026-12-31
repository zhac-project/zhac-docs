// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What the install button writes with and without the erase box (pretend browser, chip and esptool-js).
// Run: node --test flash/test/erase-only.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'zhac-button-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
for (const f of ['zhac-flash.js', 'zhac-handoff.js']) copyFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), join(dir, f));
writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
writeFileSync(join(dir, 'esptool-js.bundle.js'), `export class Transport { async disconnect() {} }
export class ESPLoader { async main() { return 'ESP32-S3 (QFN56) (revision v0.2)'; } async writeFlash(o) { globalThis.written = o; } async hardReset() {} }`);

const element = () => ({ hidden: false, checked: false, textContent: '', addEventListener() {} });
globalThis.HTMLElement = class {
  attachShadow() { const seen = {}; this.shadowRoot = { querySelector: (s) => (seen[s] ??= element()) }; }
  getAttribute(name) { return { manifest: 'manifest-panel-four.json' }[name] ?? null; }
  hasAttribute() { return false; }
};
let Button;
globalThis.customElements = { define: (_, c) => { Button = c; } };
globalThis.document = { baseURI: 'https://example.org/flash/' };
Object.defineProperty(globalThis, 'navigator', { value: { serial: { requestPort: async () => ({}) } }, configurable: true });
const MANIFEST = { name: 'HomeTiles (Four inch)', version: 'v1.2.3', builds: [{ chipFamily: 'ESP32-S3', parts: [
  { path: 'boot.bin', offset: 0 }, { path: 'app.bin', offset: 0x10000 }, { path: 'files.bin', offset: 0xd10000, eraseOnly: true }] }] };
globalThis.fetch = async (url) => ({ ok: true, json: async () => MANIFEST, arrayBuffer: async () => new ArrayBuffer(String(url).length) });
await import(pathToFileURL(join(dir, 'zhac-flash.js')));

for (const [erase, offsets] of [[false, [0, 0x10000]], [true, [0, 0x10000, 0xd10000]]]) {
  test(`erase box ${erase ? 'ticked: everything' : 'unticked: the file system with the tiles is left alone'}`, async () => {
    const b = new Button();
    b.$('.erase').checked = erase;
    b.log = () => {};
    await b.run();
    assert.equal(globalThis.written.eraseAll, erase);
    assert.deepEqual(globalThis.written.fileArray.map((f) => f.address), offsets);
  });
}

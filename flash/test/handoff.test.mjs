// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Run: node --test flash/test/handoff.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { matchHubIp, makeIpScanner, readHubIp } from '../zhac-handoff.js';

const ETH = '\x1b[0;32mI (5123) esp_netif_handlers: eth ip: 192.168.1.131, mask: 255.255.255.0, gw: 192.168.1.1\x1b[0m\n';
const TOKEN = '*** ZHAC API auth ENABLED -- token (serial-only): 0123456789abcdef ***\n';

// A Web Serial port stand-in: a plain object over ReadableStreams of
// TextEncoder chunks. `streams` lists the streams `readable` hands out in turn:
// when one errors, `readable` moves on to the next, or to null when none is
// left (a lost device). Without `streams` the options describe a single stream.
function fakePort({ chunks = [], openThrows, signalsThrow, hang, errorAfter, streams } = {}) {
  const enc = new TextEncoder();
  const specs = streams ?? [{ chunks, hang, errorAfter }];
  let opened = false;
  let current = 0;
  let stream = null;
  const makeStream = (spec) => {
    let i = 0;
    return new ReadableStream({
      pull(c) {
        if (i < spec.chunks.length) return c.enqueue(enc.encode(spec.chunks[i++]));
        if (spec.errorAfter) { current++; stream = null; return c.error(new Error('serial error')); }
        if (!spec.hang) return c.close();
        return new Promise(() => {}); // never ends; only cancel() stops the read
      },
    });
  };
  const port = {
    openOpts: null, signals: [], closed: false,
    get readable() {
      if (!opened || current >= specs.length) return null;
      return (stream ??= makeStream(specs[current]));
    },
    async open(opts) {
      if (openThrows) throw new Error('no such port');
      port.openOpts = opts;
      opened = true;
    },
    async setSignals(s) {
      port.signals.push(s);
      if (signalsThrow) throw new Error('not supported');
    },
    async close() { port.closed = true; },
  };
  return port;
}

test('matchHubIp: ESP-IDF eth line with colour codes', () => {
  assert.equal(matchHubIp(ETH.trimEnd()), '192.168.1.131');
});

test('matchHubIp: sta line', () => {
  assert.equal(matchHubIp('I (9) esp_netif_handlers: sta ip: 10.0.0.7, mask: 255.0.0.0'), '10.0.0.7');
});

test('matchHubIp: rejects', () => {
  for (const line of [
    'gw: 192.168.1.1',
    'meth ip: 1.2.3.4,',
    'eth ip: 999.1.1.1,',
    'eth ip: 0.0.0.0,',
    TOKEN.trimEnd(),
  ]) assert.equal(matchHubIp(line), null, line);
});

test('scanner: IP split across chunks', () => {
  const s = makeIpScanner();
  assert.equal(s.feed('I (1) esp_netif_handlers: eth ip: 192.16'), null);
  assert.equal(s.feed('8.1.131, mask: 255.255.255.0\n'), '192.168.1.131');
});

test('scanner: long junk without newline is dropped', () => {
  const s = makeIpScanner();
  assert.equal(s.feed('x'.repeat(10000)), null);
  assert.equal(s.feed('\nI (2) esp_netif_handlers: eth ip: 192.168.1.5, mask: x\n'), '192.168.1.5');
});

test('readHubIp: finds the IP after the token line', async () => {
  const port = fakePort({ chunks: ['ets Jun  8 2016\r\nI (1) boot: x\n', TOKEN, ETH.slice(0, 40), ETH.slice(40)], hang: true });
  assert.equal(await readHubIp(port, { seconds: 5 }), '192.168.1.131');
  assert.deepEqual(port.openOpts, { baudRate: 115200 });
  assert.deepEqual(port.signals, [{ dataTerminalReady: false, requestToSend: true }, { requestToSend: false }]);
  assert.equal(port.closed, true);
});

test('readHubIp: setSignals errors are ignored', async () => {
  const port = fakePort({ chunks: [ETH], signalsThrow: true, hang: true });
  assert.equal(await readHubIp(port, { seconds: 5 }), '192.168.1.131');
});

test('readHubIp: times out', async () => {
  const port = fakePort({ chunks: ['I (1) boot: x\n'], hang: true });
  const t0 = Date.now();
  assert.equal(await readHubIp(port, { seconds: 0.2 }), null);
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(port.closed, true);
});

test('readHubIp: stream that ends returns null', async () => {
  const port = fakePort({ chunks: ['I (1) boot: x\n', TOKEN] });
  assert.equal(await readHubIp(port, { seconds: 5 }), null);
  assert.equal(port.closed, true);
});

test('readHubIp: read error returns null', async () => {
  // Fatal: after the error the port has no readable left (device lost).
  const port = fakePort({ chunks: ['I (1) boot: x\n'], errorAfter: true });
  assert.equal(await readHubIp(port, { seconds: 5 }), null);
  assert.equal(port.closed, true);
});

test('readHubIp: non-fatal read error, then the IP on a new stream', async () => {
  // The IP is split across the error, so this also needs the same scanner and decoder.
  const port = fakePort({ streams: [
    { chunks: ['I (1) boot: x\n', 'I (5) esp_netif_handlers: eth ip: 192.168.'], errorAfter: true },
    { chunks: ['1.131, mask: 255.255.255.0\n'], hang: true },
  ] });
  assert.equal(await readHubIp(port, { seconds: 5 }), '192.168.1.131');
  assert.equal(port.closed, true);
});

test('readHubIp: open failure returns null', async () => {
  assert.equal(await readHubIp(fakePort({ openThrows: true }), { seconds: 5 }), null);
});

test('readHubIp: abort signal returns null and closes', async () => {
  // 300 ms is past the 100 ms reset wait, so this aborts a read in progress.
  const port = fakePort({ hang: true });
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 300);
  const t0 = Date.now();
  assert.equal(await readHubIp(port, { seconds: 5, signal: ac.signal }), null);
  assert.ok(Date.now() - t0 < 2000, 'the abort, not the 5 s timer, ended the read');
  assert.equal(port.closed, true);
});

test('readHubIp: already-aborted signal returns null and closes', async () => {
  const port = fakePort({ hang: true });
  const t0 = Date.now();
  assert.equal(await readHubIp(port, { seconds: 5, signal: AbortSignal.abort() }), null);
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(port.closed, true);
});

// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// After a hub install, read the board's serial console just long enough to
// learn the hub's IP address ("eth ip: ..." / "sta ip: ..." from esp_netif).
//
// Privacy: the hub also prints its API token on serial. Only the IP is ever
// extracted. No other console text is returned, shown, logged or stored, and
// nothing longer than the current line (capped at maxLine) is kept.

const ETH_IP = /\beth ip: (\d{1,3}(?:\.\d{1,3}){3})\b/;
const STA_IP = /\bsta ip: (\d{1,3}(?:\.\d{1,3}){3})\b/;

export function matchHubIp(line) {
  const m = ETH_IP.exec(line) || STA_IP.exec(line);
  if (!m) return null;
  const octets = m[1].split('.').map(Number);
  if (octets.some((o) => o > 255) || octets.every((o) => o === 0)) return null;
  return m[1];
}

// Feeds on arbitrary chunks, keeps only the current partial line, and returns
// the first hub IP found. A line longer than maxLine is dropped up to its \n.
export function makeIpScanner(maxLine = 512) {
  let line = '';
  let skipping = false;
  return {
    feed(text) {
      const parts = text.split('\n');
      for (let i = 0; i < parts.length; i++) {
        if (i > 0) { // a newline ended the line collected so far
          const ip = skipping ? null : matchHubIp(line);
          line = '';
          skipping = false;
          if (ip) return ip;
        }
        if (!skipping) {
          line += parts[i];
          if (line.length > maxLine) { line = ''; skipping = true; }
        }
      }
      return null;
    },
  };
}

// Opens `port`, resets the board into the app (esptool's hard reset) so the
// boot log starts from the top, and resolves with the hub IP, or null on
// timeout, abort, end of stream, read error or open failure. Never throws and
// always closes the port.
export async function readHubIp(port, { seconds, signal } = {}) {
  try {
    await port.open({ baudRate: 115200 });
  } catch {
    return null;
  }
  let reader;
  let timer;
  let stop;
  try {
    try {
      await port.setSignals({ dataTerminalReady: false, requestToSend: true });
      await new Promise((r) => setTimeout(r, 100));
      await port.setSignals({ requestToSend: false });
    } catch { /* no control lines (adapter or browser): read without a reset */ }
    reader = port.readable.getReader();
    stop = () => { reader.cancel().catch(() => {}); };
    timer = setTimeout(stop, seconds * 1000);
    if (signal) {
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop, { once: true });
    }
    const decoder = new TextDecoder();
    const scanner = makeIpScanner();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return null;
      const ip = scanner.feed(decoder.decode(value, { stream: true }));
      if (ip) return ip;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (signal && stop) signal.removeEventListener('abort', stop);
    if (reader) {
      try { await reader.cancel(); } catch { /* already ended or errored */ }
      try { reader.releaseLock(); } catch { /* nothing to release */ }
    }
    try { await port.close(); } catch { /* already gone */ }
  }
}

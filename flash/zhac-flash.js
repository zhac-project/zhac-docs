// SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// <zhac-install-button manifest="manifest-x.json"> — flash a ZHAC image from
// the browser over Web Serial, straight on esptool-js.
//
// Why not ESP Web Tools: its published bundle carries esptool-js 0.6, which
// does not know the ESP32-S31, and the S31 board is the one we point people
// at. esptool-js 0.7.0 has the S31 target. The manifest format is ESP Web
// Tools' (name, version, new_install_prompt_erase, builds[{chipFamily,
// parts[{path, offset}]}]), so switching back later costs nothing. One addition:
// a part with eraseOnly is written only when the whole flash is erased first
// (a wall panel's file system, which holds the user's tiles after the setup).
//
// Flow: click -> pick the serial port -> connect and detect the chip -> pick
// the build whose chipFamily matches -> download its parts -> (erase) ->
// write -> reset. Everything the user needs to know is rendered inline.

// The single-file bundle: a real ES module with pako/atob-lite inlined. The
// per-file lib/ build pulls atob-lite, which is CommonJS -- a browser throws on
// it and the whole graph, this element included, never defines.
// build-site.sh downloads the pinned bundle next to this file.
import { ESPLoader, Transport } from "./esptool-js.bundle.js";
// After a hub install: read the console just long enough to find the hub's IP.
import { readHubIp } from "./zhac-handoff.js";

// The running hand-off ({ abort, done }), shared by every button on the page:
// it holds the serial port, so the next install stops it first.
let current = null;

// The ESP32-P4 comes in silicon families that cannot run each other's images
// (v0.x-v1.x, v3.x), so its builds carry minRevision/maxRevision (IDF's
// REV_MIN_FULL/REV_MAX_FULL, v3.1 = 301). esptool-js names the chip
// "ESP32-P4 (revision v3.2)"; a build without a range fits any revision.
function chipRevision(chip) {
  const m = /\(revision v(\d+)\.(\d+)\)/.exec(chip);
  return m ? Number(m[1]) * 100 + Number(m[2]) : null;
}
function pickBuild(builds, chip) {
  const rev = chipRevision(chip);
  return builds.find((b) => chip.startsWith(b.chipFamily) &&
    (b.minRevision === undefined || (rev !== null && rev >= b.minRevision && rev <= b.maxRevision)));
}
const vrev = (n) => `v${Math.floor(n / 100)}.${n % 100}`;
const buildLabel = (b) => b.minRevision === undefined ? b.chipFamily
  : `${b.chipFamily} silicon ${vrev(b.minRevision)}–${vrev(b.maxRevision)}`;

const STYLE = `
  :host { display:block; margin:12px 0; }
  button { font:inherit; font-weight:600; padding:10px 18px; border-radius:8px; border:0;
           background:var(--accent, #1f6fd1); color:#fff; cursor:pointer; }
  button[disabled] { opacity:.55; cursor:default; }
  label { display:block; margin:8px 0 0; font-size:.95em; }
  [hidden] { display:none !important; }
  progress { width:100%; height:10px; margin:10px 0 4px; }
  .status { font-size:.95em; margin:6px 0 0; }
  .err { color:#b42318; }
  .ok { color:#0f7b3e; }
  .log { font:12px/1.4 ui-monospace, monospace; background:rgba(127,127,127,.12);
         border-radius:6px; padding:8px; max-height:140px; overflow:auto; white-space:pre-wrap; margin-top:8px; }
  .handoff { margin-top:14px; }
  .handoff p { margin:8px 0 0; }
  .open { display:inline-block; font-size:1.15em; font-weight:600; padding:12px 24px; border-radius:8px;
          background:var(--accent, #1f6fd1); color:#fff; text-decoration:none; }
  .ip a { color:var(--accent, #1f6fd1); }
  .qr { margin:12px 0 0; }
  .qr svg { display:block; width:192px; height:192px; border-radius:6px; }
  .qr figcaption { font-size:.9em; margin-top:6px; }
`;

class ZhacInstallButton extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `<style>${STYLE}</style>
      <button part="button">Install</button>
      <label><input type="checkbox" class="erase"> Erase the whole flash first (first install, or to start over; keeps nothing)</label>
      <progress max="100" value="0" hidden></progress>
      <p class="status"></p>
      <div class="handoff" hidden>
        <a class="open" href="http://zhac.local" target="_blank" rel="noopener">Open your hub</a>
        <p>Set its password within 10 minutes of power-on.</p>
        <p class="finding" hidden></p>
        <p class="ip" hidden>Or open <a target="_blank" rel="noopener"></a></p>
        <figure class="qr" hidden><span class="code"></span><figcaption>Scan with your phone (same home network)</figcaption></figure>
        <p class="timeout" hidden>The hub did not report an address. Check that the Ethernet cable is plugged in, then open http://zhac.local, or find the hub in your router's device list.</p>
      </div>
      <pre class="log" hidden></pre>`;
    this.$ = (s) => this.shadowRoot.querySelector(s);
  }

  connectedCallback() {
    const btn = this.$("button");
    btn.textContent = this.getAttribute("label") || "Install";
    this.$("label").hidden = this.hasAttribute("no-erase");   // a hidden box stays unticked
    if (!("serial" in navigator)) {
      btn.disabled = true;
      this.say("Your browser has no Web Serial. Use Chrome or Edge on a desktop (not iOS).", "err");
      return;
    }
    btn.addEventListener("click", () => this.run());
  }

  say(text, cls = "") { const s = this.$(".status"); s.textContent = text; s.className = "status " + cls; }
  log(line) { const l = this.$(".log"); l.hidden = false; l.textContent += line + "\n"; l.scrollTop = l.scrollHeight; }

  // state: "finding" (seconds), "found" (ip) or "timeout". The zhac.local button
  // shows in every state. ip only ever comes from readHubIp, which returns an
  // address and nothing else from the console.
  showHandoff({ state, ip, seconds }) {
    this.$(".handoff").hidden = false;
    this.$(".finding").hidden = state !== "finding";
    this.$(".ip").hidden = this.$(".qr").hidden = state !== "found";
    this.$(".timeout").hidden = state !== "timeout";
    if (state === "finding") this.$(".finding").textContent = `Finding your hub… (up to ${seconds} s)`;
    if (state !== "found") return;
    const a = this.$(".ip a");
    a.textContent = `http://${ip}`;
    a.href = `http://${ip}`;
    // No encoder loaded: the link alone is enough.
    if (!globalThis.qrcode) { this.$(".qr").hidden = true; return; }
    const qr = globalThis.qrcode(0, "M");
    qr.addData(`http://${ip}`);
    qr.make();
    // margin is in pixels, not modules: 16 = the 4-module quiet zone a scanner needs at cellSize 4.
    this.$(".qr .code").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
  }

  // Never rejects: run() awaits it, and so does the next install's run().
  handoff(port, seconds) {
    const abort = new AbortController();
    const me = { abort, done: null };
    me.done = (async () => {
      this.showHandoff({ state: "finding", seconds });
      const ip = await readHubIp(port, { seconds, signal: abort.signal });
      if (abort.signal.aborted) this.$(".handoff").hidden = true; // another install took over
      else this.showHandoff(ip ? { state: "found", ip } : { state: "timeout" });
    })().catch(() => {}).finally(() => { if (current === me) current = null; });
    current = me;
    return me.done;
  }

  async run() {
    const btn = this.$("button"), bar = this.$("progress");
    btn.disabled = true; bar.hidden = true; bar.value = 0; this.$(".log").textContent = "";
    this.$(".handoff").hidden = true;
    if (current) { current.abort.abort(); await current.done; }
    let transport = null, port = null, ok = false;
    try {
      // The attribute is relative to the page; part paths are relative to the
      // manifest. Resolve both against absolute URLs (a bare "x.json" is not a
      // valid base for new URL(), which is how the first live run died).
      const manifestUrl = new URL(this.getAttribute("manifest"), document.baseURI);
      const manifest = await (await fetch(manifestUrl, { cache: "no-store" })).json();
      if (manifest.new_install_prompt_erase === false) this.$("label").hidden = true;

      this.say("Choose the board's serial port…");
      port = await navigator.serial.requestPort();
      transport = new Transport(port, false);
      // ponytail: 115200 throughout. A faster rate makes esptool-js reopen the port, and a CH343
      // (the P4-NANO's USB-UART) resets the board on reopen; the write then fails. Costs ~2 min.
      const loader = new ESPLoader({
        transport, baudrate: 115200, romBaudrate: 115200,
        terminal: { clean: () => {}, writeLine: (t) => this.log(t), write: (t) => this.log(t) },
      });

      this.say("Connecting… (if nothing happens, hold BOOT, tap RESET, release BOOT, then retry)");
      const chip = await loader.main();
      this.log(`chip: ${chip}`);
      const build = pickBuild(manifest.builds, chip);
      if (!build) throw new Error(`This image is for ${manifest.builds.map(buildLabel).join(" / ")}, but the connected chip is ${chip}.`);

      const eraseAll = this.$(".erase").checked;
      this.say(`Downloading ${manifest.name} ${manifest.version}…`);
      const fileArray = [];
      for (const part of build.parts.filter((p) => eraseAll || !p.eraseOnly)) {
        const r = await fetch(new URL(part.path, manifestUrl), { cache: "no-store" });
        if (!r.ok) throw new Error(`Could not download ${part.path} (${r.status}).`);
        fileArray.push({ data: new Uint8Array(await r.arrayBuffer()), address: part.offset });
      }

      bar.hidden = false;
      this.say(eraseAll ? "Erasing, then writing…" : "Writing…");
      await loader.writeFlash({
        fileArray, flashSize: "keep", flashMode: "keep", flashFreq: "keep",
        eraseAll, compress: true,
        reportProgress: (i, written, total) => { bar.value = Math.round((written / total) * 100); },
      });
      bar.value = 100;
      ok = true;
      try { await loader.hardReset(); } catch (_) { /* some bridges cannot pulse reset: press RESET */ }
      this.say(`Done: ${manifest.name} ${manifest.version} is on the board. It is rebooting now.`, "ok");
    } catch (e) {
      this.log(String(e && e.stack ? e.stack : e));
      this.say((e && e.message) || String(e), "err");
    } finally {
      try { if (transport) await transport.disconnect(); } catch (_) {}
      if (ok && this.hasAttribute("handoff")) await this.handoff(port, Number(this.getAttribute("handoff")));
      btn.disabled = false;
    }
  }
}

customElements.define("zhac-install-button", ZhacInstallButton);

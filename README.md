# ZHAC — Zigbee Home Automation Controller

ZHAC is an open, self-hosted **Zigbee hub on one ESP32 board**. It pairs your Zigbee
devices, runs your rules and Lua scripts on the hub itself and serves its own web UI over
Ethernet; Home Assistant (MQTT), Telegram and ZHAC Cloud are optional extras. The firmware
is [zhac-wired-core](https://github.com/zhac-project/zhac-wired-core), and it runs on either
kind of board:

- an **ESP32-P4 with an ESP32-C6** as the Zigbee radio: the recommended **Waveshare
  ESP32-P4-NANO** ([below](#the-recommended-hub-waveshare-esp32-p4-nano);
  [AliExpress](https://www.aliexpress.com/item/1005009295677168.html)), or the bigger
  **Guition JC-ESP32P4-M3-DEV** with the same wiring
  ([AliExpress](https://www.aliexpress.com/item/1005013278013002.html));
- the **Espressif ESP32-S31 Function-CoreBoard**: Ethernet and the Zigbee radio on one chip
  ([AliExpress](https://www.aliexpress.com/item/1005013174212520.html)).

This repo (**zhac-docs**) is the entry point for the whole project: first steps, the API and
reference docs, the browser flasher and zhac.org. It is also where
[bug reports, device requests and board reports](https://github.com/zhac-project/zhac-docs/issues/new/choose)
and [Discussions](https://github.com/zhac-project/zhac-docs/discussions) live. Per-module
notes live in each module's own repo.

> **Org:** https://github.com/zhac-project

**Just want to run it?** Follow [your first 20 minutes](FIRST_20_MINUTES.md), or go straight to the
[browser flasher](https://zhac.org/flash/) — Chrome or Edge, a USB cable, no toolchain.
Questions first? Read the [questions and answers](FAQ.md).

<p align="center">
  <img src="site/assets/hub-devices.webp" width="820"
       alt="The Devices page of the hub's own web UI: a list of paired Zigbee devices with manufacturer, model, link quality and last-seen time">
</p>

## Why ZHAC

- **One board is the whole hub.** A board for about $25, USB-C power and an Ethernet cable. No
  Raspberry Pi, no Docker, no SD card, no operating system to keep patched.
- **Running in about ten minutes.** Flash it from the browser, with nothing to install and no
  configuration files to write. The web UI is part of the firmware.
- **It keeps working when everything else is down.** Devices, rules, timers and scripts run on
  the hub itself, so the lights still switch without the internet and without a server. There
  is no account to create.
- **More than 5,400 device definitions from over 450 manufacturers**, ported from zigbee2mqtt's
  converter library. [Look up your exact model](https://zhac.org/devices/) before you buy.
- **Automations at every level.** [Rules](RULES_DSL.md) from ready recipes,
  [device timers](TIMERS.md) that need no rule at all, and [Lua scripts](LUA_API.md) written in
  the browser when a rule is not enough.
- **More than a coordinator.** A [built-in alarm](ALARM.md) for intrusion, water, fire and gas,
  a live map of the Zigbee mesh, Telegram messages through your own bot,
  [sounds](SOUND.md) through a speaker connected to the board, and the
  [board's own pins](GPIO.md) for relays, buttons and LED strips.
- **Works with Home Assistant, and without it.** [MQTT discovery](HOME_ASSISTANT.md) adds your
  devices to Home Assistant with the right controls and units; the hub's own rules keep running
  while Home Assistant restarts. The [REST](REST_API.md), [WebSocket](WS_API.md) and
  [MQTT](MQTT_API.md) APIs are documented.
- **Safe to update, and backed up.** New firmware goes to a spare slot, and an update that does
  not come up healthy rolls back by itself. A full backup holds the whole hub, the Zigbee
  network included, in one password-encrypted file.
- **Open source.** The firmware and the web UI are AGPL-3.0-or-later, the device library is
  Apache-2.0. Read the code, change it, build it yourself.

What it cannot do yet, and what has run on real hardware, is in the firmware's README:
[limits](https://github.com/zhac-project/zhac-wired-core#limits-honestly) and
[status](https://github.com/zhac-project/zhac-wired-core#status--2026-12-06).

## Tried it? Tell us

The project is young, and every report changes what gets fixed next.

- **It worked, or it did not:** a [board report](https://github.com/zhac-project/zhac-docs/issues/new?template=board-report.yml)
  with your board and how far you got.
- **A device is missing or misbehaves:** a [device request](https://github.com/zhac-project/zhac-docs/issues/new?template=device-request.yml)
  with the model ID and manufacturer name its page shows.
- **Something broke:** a [bug report](https://github.com/zhac-project/zhac-docs/issues/new?template=bug.yml).
- **A question or an idea:** [Discussions](https://github.com/zhac-project/zhac-docs/discussions),
  or the [Telegram group](https://t.me/zhac_project).

## The recommended hub: Waveshare ESP32-P4-NANO

<p align="center">
  <img src="images/p4-nano-board.webp" width="320"
       alt="Waveshare ESP32-P4-NANO: small black board with an Ethernet jack, a USB-A port, a USB-C port and pin headers on two edges">
</p>

A small board for about $16–20 plus $4–5 shipping ([AliExpress](https://www.aliexpress.com/item/1005009295677168.html)),
nothing to solder or wire: an ESP32-P4 runs the hub, the ESP32-C6 next to it is the Zigbee
radio, and Ethernet and USB-C are on the board. The maintainer's own hub has run on a board of
this kind since October 2026, so new releases are tested on it first. It runs
[zhac-wired-core](https://github.com/zhac-project/zhac-wired-core) and talks to your network
over Ethernet only.

1. Plug in Ethernet, connect the board's USB-C port to a computer and open the
   [browser flasher](https://zhac.org/flash/#wired). On a fresh board press **1. Install the
   Zigbee radio** (about a minute, only once), then **2. Install the hub** (about four minutes).
2. Open <http://zhac.local>, or the link the flasher shows. The first visit asks you to set a
   password.
3. Later updates come from the web UI (the **OTA** page) or the
   [zhac-wired-core releases](https://github.com/zhac-project/zhac-wired-core/releases).

No status LED is wired by default: the web UI shows the join window and each device that joins.
The Guition JC-ESP32P4-M3-DEV takes the same steps; the ESP32-S31 Function-CoreBoard needs one
install only ([flasher](https://zhac.org/flash/#s31)).

---

## Architecture

One ESP32 runs the whole hub: the Zigbee stack (Espressif's esp-zigbee-lib), the device
library ([embedded-zhc](https://github.com/zhac-project/embedded-zhc)), rules and Lua, the
REST / WebSocket / MQTT gateway and the web UI ([www-spa](https://github.com/zhac-project/www-spa)).

- **Zigbee radio:** the S31's own 802.15.4 radio; on the P4 board, the ESP32-C6 next to it,
  running Espressif's `ot_rcp` over UART.
- **Network:** Ethernet. Wi-Fi through an extra ESP32-C5 (ESP-Hosted over SPI) is in testing.
- **Clients:** the hub's web page, Home Assistant over MQTT, Telegram, and the optional ZHAC Cloud.

ZHAC started as a two-chip design: an ESP32-P4 and an ESP32-S3 joined by [HAP](HAP_PROTOCOL.md)
over SPI, with a CC2652P as the radio. It never shipped, and its repos are archived (below).

---

## Repositories

| Repo | Role | Toolchain |
|------|------|-----------|
| [zhac-wired-core](https://github.com/zhac-project/zhac-wired-core) | The hub firmware: ESP32-S31, or ESP32-P4 with an ESP32-C6 radio | ESP-IDF v6.0 (P4) / v6.1 (S31) |
| [zhac-components](https://github.com/zhac-project/zhac-components) | Shared ESP-IDF components: device store and shadow, rules, Lua engine, MQTT, WebSocket server, cloud link | ESP-IDF |
| [embedded-zhc](https://github.com/zhac-project/embedded-zhc) | Host-testable C++20 device library | CMake (host) + ESP-IDF |
| [www-spa](https://github.com/zhac-project/www-spa) | Preact + Vite web UI, packed into the firmware | Node, Vite |
| **zhac-docs** | This repo — docs, browser flasher, zhac.org, issues and Discussions | — |

**Archived** (read-only since November 2026, kept for their history):
[zhac-platform](https://github.com/zhac-project/zhac-platform) (meta-repo of the two-chip build),
[zhac-main-core](https://github.com/zhac-project/zhac-main-core) (its ESP32-P4 firmware),
[zhac-net-core](https://github.com/zhac-project/zhac-net-core) (its ESP32-S3 firmware) and
[zhac-mono-core](https://github.com/zhac-project/zhac-mono-core) (single-chip ESP32-S3,
experimental). Their shared components (`ws_server`, `remote_client`, `lua_engine`,
`lua_cjson`) moved to zhac-components with their history.

Clone over HTTPS (no SSH key needed) or SSH (`git@github.com:zhac-project/<repo>.git`).

---

## Build from source

Most people never need to: the [browser flasher](https://zhac.org/flash/) installs a release.
To build one yourself, put `zhac-components`, `embedded-zhc` and `www-spa` next to
`zhac-wired-core` and follow
[zhac-wired-core › Build from source](https://github.com/zhac-project/zhac-wired-core#build-from-source)
(ESP-IDF v6.0 for the P4, v6.1 for the S31, Node to build the web UI).

---

## Documentation

| Document | What |
|----------|------|
| [FIRST_20_MINUTES.md](FIRST_20_MINUTES.md) | From a bare board to a paired sensor and a first rule — start here |
| [FAQ.md](FAQ.md) | Questions and answers before you buy a board: what you need, Home Assistant, zigbee2mqtt, Wi-Fi, updates, backups |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | Cannot find the hub, pairing, radio, clock, lost password, updates, what each backup contains |
| [FEATURES.md](FEATURES.md) | Feature overview |
| [REST_API.md](REST_API.md) · [WS_API.md](WS_API.md) · [openapi.yaml](openapi.yaml) | HTTP REST + WebSocket (`/ws`) APIs |
| [MQTT_API.md](MQTT_API.md) | MQTT topics: device state, `…/set` commands, availability, rules/Lua messages — with examples |
| [HOME_ASSISTANT.md](HOME_ASSISTANT.md) | Home Assistant via MQTT discovery — setup, entities, topics |
| [RULES_DSL.md](RULES_DSL.md) | Automation rule DSL (`ON … DO … ENDON`) |
| [LUA_API.md](LUA_API.md) | Lua scripting API |
| [AUTOMATION_EXAMPLES.md](AUTOMATION_EXAMPLES.md) | Automation cookbook — worked rule + Lua examples, beginner → advanced |
| [ALARM.md](ALARM.md) | Safety: the hub's built-in alarm profiles for intrusion, water, fire and gas — how it works, sensors, outputs, keypads, notifications |
| [LIGHTS.md](LIGHTS.md) | Lights: `transition` (fades, per command and per device), on / off with a fade, brightness / colour move and step keys, `color_temp_startup` |
| [TIMERS.md](TIMERS.md) | Timers: the hub's `on_for`, `on_in` and `off_in` keys (on for a while, on in X minutes, off in Y minutes) from the device page, rules, Lua, MQTT or Home Assistant; what cancels a timer, resends, restarts |
| [HOME_MODES.md](HOME_MODES.md) | Home modes: `home`, `away`, `night` and your own values that rules and scripts read and set |
| [GPIO.md](GPIO.md) | The board's own pins (Hub I/O): relays, LEDs, buttons, voltages, WS2812 strips |
| [SOUND.md](SOUND.md) | The hub's speaker: generated sounds from rules, Lua and the hub page, volume and mute, the Hub Sound siren output |
| [HUBS.md](HUBS.md) | Neighbour hubs: events between several hubs in one network, without a server; the group code, rules, what happens when one does not answer |
| [PANELS.md](PANELS.md) | HomeTiles wall panels connected straight to the hub: setting one up, what it shows, what its token allows |
| [HAP_PROTOCOL.md](HAP_PROTOCOL.md) | P4 ↔ S3 SPI binary protocol of the archived two-chip build — framing, message catalog, reliability |
| [ZNP_API_CONTRACT.md](ZNP_API_CONTRACT.md) | P4 ↔ CC2652 ZNP/MT contract of the archived two-chip build |
| [supported-devices/](supported-devices/README.md) · [search](https://zhac.org/devices/) | Supported devices by brand, and a search page |
| [VENDOR_PORTING_STATUS.md](VENDOR_PORTING_STATUS.md) | Porting status against zigbee2mqtt, for contributors |
| [SECURITY.md](SECURITY.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [CLA.md](CLA.md) | Security policy, contributing, CLA |

---

## Contributing

Anyone is welcome to open a PR.

1. Read [CLA.md](CLA.md) — signing is one-time across the whole ZHAC project.
2. Make your edit. Markdown preferred; prose over diagrams where a sentence suffices.
3. If you add links between documents, check that each one opens.
4. Open a PR against `master`.

## License

AGPL-3.0-or-later for the documentation prose + diagrams (see [LICENSE](LICENSE)). Code
snippets are licensed under the same terms as the code they illustrate (Apache-2.0 for
`embedded-zhc` examples, AGPL-3.0-or-later for firmware examples). Sub-repos carry their
own licenses.

## Versioning

Releases are tagged `vYYYYMMDDVV` (date + 2-digit revision). zhac-wired-core's
`release-manifest.json` pins the commit of each sibling repo a release is built from. Doc
tags may lag firmware tags — no strict coupling.

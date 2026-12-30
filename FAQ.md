<!--
SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Questions and answers

Short answers to what people ask before they buy a board. Set-up steps are in
[your first 20 minutes](FIRST_20_MINUTES.md); when something goes wrong, see
[troubleshooting](TROUBLESHOOTING.md).

## What is it?

**What is ZHAC?** A Zigbee hub that runs entirely on one ESP32 board. The Zigbee coordinator,
the device library, your rules and scripts and the web page all run on the board. There is
nothing to install on a computer, a Raspberry Pi or a server.

**Who is it for?** People who want their Zigbee devices and automations to keep working on
their own: no server to maintain, no internet needed, no account. It suits a first Zigbee
network, a flat or a house where nobody wants to look after a home server, and a tinkerer who
wants the Zigbee part of a larger set-up on its own small box.

**What does it not do?** Anything that does not speak Zigbee: cameras, robot vacuums, inverters,
Wi-Fi gadgets. ZHAC covers the Zigbee part of a home, such as leak and gas sensors, plugs, relays
and lights, and the automations between them. If you want everything in one place, let ZHAC hand
its devices to that place over MQTT, to Home Assistant for example. It is not a certified alarm
either. When a leak sensor gets wet it can close a valve, and it sends the command again if the
valve does not confirm. Where a missed alarm can hurt people or property, keep detectors and a
valve that work on their own ([ALARM.md](ALARM.md)).

**How is it different from SLZB-OS?** SLZB-OS is the firmware of SMLIGHT's network adapters. Its
main job is to be the radio for zigbee2mqtt or ZHA. It also has a Zigbee hub of its own, which
[SMLIGHT's manual](https://smlight.tech/support/manuals/books/slzb-os/page/zigbee-hub-overview)
marks as beta (read in December 2026; we have not tried one). ZHAC is only a hub: rules, Lua
scripts, timers and an alarm for intrusion, water, fire and gas run on the board, and the code is
open.

- Take an SLZB adapter if you already run Home Assistant with zigbee2mqtt or ZHA, or want a
  finished device in a case, Wi-Fi, PoE or Thread.
- Take ZHAC if the hub should do everything itself, on a board you flash yourself.

**Is it finished?** No. It is young, one person maintains it, and you will meet rough edges.
What it cannot do is listed under
[limits](https://github.com/zhac-project/zhac-wired-core#limits-honestly), and what has run on
real hardware under [status](https://github.com/zhac-project/zhac-wired-core#status--2026-12-06).

**What does it cost?** The board, about $25. The firmware, the web UI and the device library
are open source and free.

## Hardware

**What do I need to buy?** One board, a USB-C cable that carries data, and an Ethernet cable to
your router. The hub is powered through USB-C. There is no case and no PoE.

- **Waveshare ESP32-P4-NANO** (recommended): an ESP32-P4 runs the hub and the ESP32-C6 next to
  it is the Zigbee radio. About $16–20 plus $4–5 shipping ([AliExpress](https://www.aliexpress.com/item/1005009295677168.html)).
- **Guition JC-ESP32P4-M3-DEV**: a bigger board with the same chips and wiring. About $25
  delivered ([AliExpress](https://www.aliexpress.com/item/1005013278013002.html)).
- **Espressif ESP32-S31 Function-CoreBoard**: Ethernet and the Zigbee radio on one chip. About
  $19 plus shipping ([AliExpress](https://www.aliexpress.com/item/1005013174212520.html)).

The links are stores the maintainer knows sell the board; any other seller of the same board
works too.

**Which board should I take?** The Waveshare ESP32-P4-NANO. All three run the same firmware with
nearly the same features, but the maintainer's own hub has run on a P4-NANO-style board every
day since October 2026, so new releases are tested on that kind first. The Guition gets the
same images. The S31 is simpler: one chip, one flashing step, a status LED. It was the
maintainer's hub until October 2026 and its releases have been built, but not re-run on
hardware, since then.

**Does it work over Wi-Fi?** No, Ethernet only. Wi-Fi through an extra ESP32-C5 board is in
testing and is off by default.

**Do I need a Zigbee USB stick?** No. The radio is on the board.

**Can I try it without a board?** Yes. The web UI has a demo hub with sample devices, rules and
scripts that runs on a computer with Node.js:

```bash
git clone https://github.com/zhac-project/www-spa.git
cd www-spa
npm ci
npm run demo         # terminal 1: a fake hub on localhost:8080
npm run dev          # terminal 2: the web UI on localhost:5173
```

## Devices

**Is my device supported?** Search [zhac.org/devices](https://zhac.org/devices/) by brand, model
or the IDs the device reports. The library holds more than 5,400 device definitions from over
450 manufacturers.

**It is in the list. Will it work?** Most likely, but a definition is not the same as a device
tested on real hardware. The definitions are ported from zigbee2mqtt's converter library by a
generator, and only some have been tried on the maintainer's own devices. If yours misbehaves,
[report it](https://github.com/zhac-project/zhac-docs/issues/new?template=device-request.yml)
with the model ID and manufacturer name its page shows.

**It is not in the list.** A device that uses the standard Zigbee clusters for on/off, dimming,
colour, battery, temperature, humidity, pressure or illuminance usually works anyway. Door,
motion and leak sensors need a definition:
[request the device](https://github.com/zhac-project/zhac-docs/issues/new?template=device-request.yml).

**How many devices can one hub hold?** The maintainer's own network has more than 20. Larger
networks have not been tested yet; if you run one, please tell us how it goes.

**Does it support Matter, Thread or Bluetooth devices?** No. Zigbee only.

## Home Assistant and zigbee2mqtt

**Do I need Home Assistant?** No. Pairing, control, rules, timers, the alarm and scripts all
work from the hub's own page.

**Does it work with Home Assistant?** Yes, through MQTT discovery: your devices appear in Home
Assistant with their controls and units, with no custom integration and no YAML. You need an
MQTT broker, such as the Mosquitto add-on. Home Assistant keeps doing dashboards and
automations, ZHAC keeps the Zigbee network, and its own rules keep working while Home Assistant
is down. See [HOME_ASSISTANT.md](HOME_ASSISTANT.md).

**Can I use it together with zigbee2mqtt or ZHA?** Side by side, yes: ZHAC makes its own Zigbee
network next to the one you have. A device belongs to one network at a time, so a device you
pair to ZHAC leaves the network it was on. Start with a few spare devices, not the whole house.

**Can I move my zigbee2mqtt or ZHA network to ZHAC?** There is an import, but it has
not been tried on real hardware yet. The card **Move a network to this hub** in the hub's settings
reads the files of the old install and takes over its network, so the devices should come back
without pairing; a battery device may need a button press. Before you start:

- Switch the old coordinator off. Two on one network break it.
- The hub forgets the Zigbee devices it had, so take a full backup first.
- Groups and bindings do not come over, and a network whose key was ever changed is refused.

**How is ZHAC related to zigbee2mqtt?** The device definitions are ported from its converter
library, zigbee-herdsman-converters (MIT, by Koen Kanters and contributors). The rest is ZHAC's
own code. ZHAC is not affiliated with zigbee2mqtt.

## Everyday use

**Does it work without the internet?** Yes. Devices, rules, timers, the alarm and scripts run
on the hub. The internet is needed only for what lives there: downloading an update, sending a
Telegram message, and network time. Without network time the hub takes the clock from your
browser when you open its page.

**How do I write automations?** Three ways, from simple to powerful: a
[device timer](TIMERS.md) ("on for 30 minutes") with no rule at all, a [rule](RULES_DSL.md)
made from a recipe in the web UI, and a [Lua script](LUA_API.md) with an editor in the browser.
The [cookbook](AUTOMATION_EXAMPLES.md) has worked examples.

**Can it tell me when something happens?** Yes. A script or the alarm can send a Telegram
message through a bot you create yourself, and the alarm can sound a siren or the hub's own
speaker. See [ALARM.md](ALARM.md) and [SOUND.md](SOUND.md).

**Can I reach the hub from outside my home?** The hub's page is plain HTTP for your own
network. Do not open it to the internet. Use your own VPN to reach it from outside.

**Is there a sign-in?** Yes, and it is on by default. The first visit sets the admin password;
that is possible only in the first ten minutes after power-on, so nobody else on the network
can claim the hub later. See [SECURITY.md](SECURITY.md) for the limits.

## Updates and backups

**How do updates work?** The hub's **OTA** page lists the releases and installs the one you
pick over the network. The new firmware goes to a spare slot and is on trial: the hub keeps it
only after its storage, web server and radio have stayed healthy for five minutes. If they do
not, it goes back to the previous version by itself. Devices, rules and settings stay. The
browser flasher always works as a second way.

**Are the updates signed?** No. The hub downloads over HTTPS with the certificate checked, and
each release lists checksums, but images are not signed. Install only from the OTA page's list
or the project's own releases page.

**What if I flash the board again?** With **Erase the whole flash first** unticked in the
browser flasher, devices, rules and settings stay. That is also how a hub installed before
December 2026 gets the larger firmware slots, once, when an update asks for it
([details](TROUBLESHOOTING.md#the-flash-layout)).

**Is there a backup?** Two kinds, under Settings → Backup. The **full backup** is the whole
hub in one password-encrypted file: the Zigbee network with its keys, devices, rules, scripts,
settings and sign-in. The plain backup holds names, rules, scripts and collections. Details
are in [troubleshooting](TROUBLESHOOTING.md#backups).

## The project

**Is it really open source?** Yes. The firmware and the web UI are AGPL-3.0-or-later and the
device library is Apache-2.0, in public repositories at
[github.com/zhac-project](https://github.com/zhac-project). You can read the code, change it
and build your own firmware.

**Who builds it, and how?** One maintainer, who decides what goes in and uses an AI coding
assistant (Claude) to help write the code and the docs; those commits name it as co-author.
CI builds every firmware change for both chips and runs the device library's tests, and new
features run on the maintainer's own hub at home before a release. What has run on real
hardware, and what has not yet, is in the
[status table](https://github.com/zhac-project/zhac-wired-core#status--2026-12-06).

**How can I help?** Try it and tell us how it went: a
[board report](https://github.com/zhac-project/zhac-docs/issues/new?template=board-report.yml),
a [device request](https://github.com/zhac-project/zhac-docs/issues/new?template=device-request.yml)
or a [bug report](https://github.com/zhac-project/zhac-docs/issues/new?template=bug.yml).
Questions and ideas go to [Discussions](https://github.com/zhac-project/zhac-docs/discussions)
or the [Telegram group](https://t.me/zhac_project). Code is welcome too: see
[CONTRIBUTING.md](CONTRIBUTING.md).

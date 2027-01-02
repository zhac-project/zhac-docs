# Changelog

All notable changes to **zhac-docs** are documented in this file.

## [Unreleased]

### Added
- **Flasher: wall panels.** Choose the model of your panel and install HomeTiles over USB; an update keeps its tiles and
  settings. The section appears once there is a HomeTiles release. Not tried on a panel yet.
- **`PANELS.md`: HomeTiles wall panels connected straight to the hub.** Setting one up, what it shows, what its token allows.
  `REST_API.md` and `openapi.yaml` have `/api/panels`; `SECURITY.md` the new port.
- **Conditions and a hold time in rules**: RULES_DSL (`IF`, `FOR`, their errors, `waiting` and `if_false` in the rule status).
- **`HOME_MODES.md`: home modes** such as `home`, `away`, `night`: setting them up, using them in rules and scripts. REST_API and
  openapi have `/api/modes`.
- **AUTOMATION_EXAMPLES: rules for other services over HTTP**: ntfy, Discord, Slack, WLED, Tasmota.
- **WS_API: the last 24 hours of a device's numbers** (`device.history`; `device_history` in the status).
- **MQTT_API, AUTOMATION_EXAMPLES: where the device page has ready lines** for a rule, a script and MQTT.
- **REST_API, openapi, TROUBLESHOOTING: a fixed address of the hub** (`/api/net/address`).
- **HTTP requests**: RULES_DSL (`http.get`, `http.post`), LUA_API (`zhac.http_get`, `zhac.http_post`), REST_API, WS_API and openapi
  (`http_allow`).
- **Rules at sunrise and sunset**: RULES_DSL (`Time#Sunrise`, `Time#Sunset`, minutes before or after), LUA_API (`zhac.sun()`),
  REST_API and openapi (`location`, `sunrise`, `sunset`).
- **WS_API, REST_API: how loud the Zigbee channels are** (`zigbee.channel_scan`; `zigbee_noise` in the status).
- **WS_API, REST_API: a new Zigbee network key or another channel without pairing the devices again**
  (`zigbee.settings.set`, the status fields `zigbee_channel`, `zigbee_change`, `zigbee_key_old`, `token_old`).
- **`HUBS.md`: events between hubs in one network.** Setting up a group, the rules on both sides, what happens when a hub does
  not answer, and what the group code allows. `RULES_DSL.md` has the action `hub.event` and the triggers `Event#<hub>/<event>` and
  `Event#*/<event>`; `REST_API.md` and `openapi.yaml` have `/api/hubs`; `SECURITY.md` the new open route.
- **GPIO: what an `adc` pin costs on an ESP32-P4 chip before v3** (the ADC is its source of random numbers).
- **FAQ: "What does it not do?" and "How is it different from SLZB-OS?"**
- **TROUBLESHOOTING: the flash layout** (7 MB firmware slots since 2026-12), the "does not fit this hub's
  6.00 MB firmware slot" update message and its one-time reinstall from the browser flasher, and old full
  backups restoring without their Lua scripts. FAQ points to it.

### Fixed
- **HUBS, REST_API, openapi: a neighbour hub on another port than 80.**
- **RULES_DSL: what `Mqtt#` takes**: a topic and nothing else; how to act on one message only; the new answer to a comparison there.
  Two examples had a topic outside the root, which never reaches the hub.
- **MQTT_API, RULES_DSL: the topic of a rule's `publish` takes 31 characters**, not 63, and a leading `/` leaves the root topic
  out. The event name of the `event` action takes 31 as well.
- **Supported devices: "Reports as" no longer names one manufacturer code for a device that works with any** (168 rows;
  Nous A1Z, for example, listed only `_TZ3000_okaz9tjs`).
- **FAQ: a zigbee2mqtt or ZHA network can be imported.** The page still said there was no import.
- **Flasher: "Install the Zigbee radio" no longer wipes a hub that is already set up.** On the ESP32-P4 boards that button
  wrote one image over the whole start of the flash, the area with the paired devices, rules, password and settings
  included. It now writes only the firmware regions, as the hub's own button does, and no longer offers to erase the flash.
  The page says to finish with step 2, which puts the hub back.

### Changed
- **LUA_API: a script may run 50 ms between two `zhac.sleep` calls.** The page said there was no limit.
- **RULES_DSL: schedules in the night the clocks change** run twice or not at all between 02:00 and 04:00.
- **MQTT_API: the hub publishes `offline` itself** before MQTT is switched off or the broker or root topic changes.
- **REST_API: a full backup goes onto a new board through the hub's page**, not over USB: lamps and plugs ignore a hub whose
  storage was written over USB.
- **REST_API, openapi.yaml: the device options `debounce_ms` and `throttle_ms`.**
- **AUTOMATION_EXAMPLES: the thermostat schedule example** uses the per-day strings; the Moes BHT-002 keeps its week in one object.
- **RULES_DSL, AUTOMATION_EXAMPLES: rules the hub refuses** instead of saving something that never runs: one rule per
  entry, what a schedule may hold (Sunday is 0), timers 1 to 8 in milliseconds, no name or value left out. A rule timer is lost at a restart, `off_in`
  is not.
- **ALARM: a silent sensor is named when the alarm is armed**, also after a restart, and a removed one no longer blocks arming.
- **WS_API: `device.bind`** has only the hub as target; commands no hub has are gone from the command lists.
- **REST_API, FEATURES, LUA_API: `GET /metrics`** (Prometheus text): what it shows, and that Metrics must be on in
  Settings → Misc. The device page has no Bind tab.
- **HAP_PROTOCOL** links to the last version that has the code, which is gone from zhac-components.
- **WS_API: `device.renamed` and `attr.removed` in the event catalogue**, and `device.added` carries the whole
  `device.list` row. **REST_API: a rule the hub could not write to its flash** is an error now, with the reason.
- **ALARM, TIMERS: what they are not** (review 2026-12-16): the alarm is a home-automation alarm, not a certified
  or life-safety one (keep standalone detectors; outputs are sent once, unconfirmed, for now); hub timers need the
  hub, so a load that must never stay on also wants the device's own countdown.
- **LUA_API: `os.clock()` and `zhac.millis()`** — `os.clock()` is seconds since boot on both boards (a 32-bit
  float, coarser with uptime); `zhac.millis()` turns negative after ~24.9 days, its deltas stay right: the interval
  clock. (It said "rolls over at ~49 days".)
- **REST_API: `start_failure`** in status (rules, alarm or device timers that did not start; a firmware on trial
  with it is undone).
- **REST_API: full restore** — `scripts` of another size is left out, not refused, and the reply says
  `"scripts_skipped": true`.
- **REST_API: writing a full backup over USB** takes the target hub's partition table
  (`zhac_backup.py decrypt FILE DIR --table table.bin`): copies of the tool from before 2026-12-16 printed fixed
  offsets that put the scripts into the second firmware slot of a hub with 7 MB slots.
- **Supported devices regenerated** from embedded-zhc v2026121101 (SONOFF + MiBoxer parity): 5,451 definitions
  (was 5,448) from 458 manufacturers, 9,061 brand and model names (was 9,036) across 591 brands (was 590).
- **Supported devices regenerated** after the Tuya parity and settings-access rounds, and every model is now listed once: definitions
  that share a model name are merged (their IDs and manufacturer names together), so the brand pages no longer
  repeat a model. 4,971 definitions from 489 manufacturers, 5,975 brand and model names across 619 brands.
- **Supported devices regenerated** from embedded-zhc of 2026-12-26: 4,875 definitions from 489 manufacturers, 5,881 brand
  and model names across 619 brands. Gone are 71 ids no real device reports (61 made-up Tuya names, ten Aqara ids); many
  Moes models now carry their real name, and Aqara sensors list temperature, humidity, pressure and contact.
- **Supported devices regenerated** from embedded-zhc of 2027-01-01 (Zigbee2MQTT 2.15.0): 4,976 definitions from 497
  manufacturers, 6,005 brand and model names across 629 brands. The new ones are in firmware built after v2026123101.
  475 more models have a description. README and FAQ say "about 5,000"; the 5,400 there counted a model more than once.
- **Supported devices regenerated** from embedded-zhc of 2027-01-02: 4,975 definitions from 497 manufacturers, 6,003 brand
  and model names across 629 brands. No device id is gone. About 150 models show other field names, as Zigbee2MQTT does (the
  embedded-zhc changelog lists them), and three Xiaomi models have their right name (ZNQBKG26LM, ZNQBKG31LM, WS-K08E).
- **LUA_API: the script editor** is a plain field with highlighting, line numbers and the hub's syntax check;
  no completions. The scripts partition moved (704 KB at 0xF50000) and old scripts are copied over once.

Docs for the Zigbee2MQTT parity release.

### Summary

- The REST, WebSocket, MQTT and Lua docs describe one set message of several keys (`values`, Zigbee2MQTT's
  device topic `<root>/devices/<IEEE>/set`, `zhac.set_attr(ieee, {…})`) and settings the hub sends in the
  background (REST `202` `"queued"`, WebSocket `"queued"`, Lua `"queued"`, `503` when four already wait).
- Light colour and white values (`rgb(255,180,0)`, `#FFB400`, `2700K`, `warm`) in rules, Lua and MQTT.
- The supported-devices list is regenerated: 5,448 definitions from 458 manufacturers.
- The Waveshare ESP32-P4-NANO is the recommended board; a FAQ, "Why ZHAC", where to buy each board.
- The flasher links to the new hub and shows a QR code of its address.

### Added
- **Several keys in one message, and settings the hub sends in the background.** `REST_API.md`
  (`POST /api/device/attr/set`): `values: {key: value, …}` of up to 16 keys, object and array values, text up
  to 1,023 bytes, the on / off values every switch key takes (`true` / `false`, `1` / `0`, `"1"` / `"0"`,
  `1.0` / `0.0`), `202 {"ok":true,"status":"queued"}` for a Shelly Gen4 setting, `503` when the hub had no
  memory or four such settings already wait, `409` when it has no room to keep a value. `WS_API.md`
  (`device.attr.set`): `values` and the `{"status":"queued"}` answer. `MQTT_API.md`: Zigbee2MQTT's device
  topic `<root>/devices/<IEEE>/set` with a JSON object (`transition` in it) or a plain word (`ON`, `TOGGLE`, …).
  `LUA_API.md` §5.4: `zhac.set_attr(ieee, {key = value, …})`, and `"queued"` as a return value.
- **Readable colour and white values for lights.** `color` takes `rgb(255,180,0)` or `#FFB400`, and `color_temp` takes mireds, Kelvin (`2700K`) or `coolest` / `cool` / `neutral` / `warm` / `warmest`, in rules, Lua and MQTT. `RULES_DSL.md` gets a "Light colour and white" section (the forms, what is refused, `%value%` not allowed inside `rgb( … )`, colour and white as separate modes where the last command wins) and an evening rule (`zigbee.set strip color_temp warm`); `LUA_API.md` (`zhac.set_attr`) and `MQTT_API.md` (`…/set`) get examples.
- **The recommended board is now the Waveshare ESP32-P4-NANO, and where to buy each board.** AliExpress links for the P4-NANO, the Guition JC-ESP32P4-M3-DEV and the ESP32-S31 Function-CoreBoard in `README.md`, `FAQ.md`, `FIRST_20_MINUTES.md`, the flasher and both zhac.org pages, with December 2026 prices. The P4-NANO comes first everywhere: `README.md`'s "The recommended hub" section is about it (was the S31), zhac.org has three board cards with the "Recommended" badge on the P4-NANO and a "Buy" button next to "Flash this board", the hero shows the P4-NANO, and the flasher lists the ESP32-P4 + C6 card first. A photo of the Guition (`images/guition-p4-board.webp`) replaces the Waveshare ESP32-P4-Module-DEV-KIT photo, which zhac.org showed under the Guition's name. `FAQ.md`: "Who builds it, and how?" says how the AI coding assistant is used and how changes are checked.
- **`FAQ.md`: questions and answers before you buy a board.** What ZHAC is and who it is for, what to buy, which board, Wi-Fi, trying the web UI without a board (`npm run demo` in www-spa), device support, Home Assistant, zigbee2mqtt and ZHA, offline use, updates, backups, and how the project is built. Linked from `README.md` and from the footer of zhac.org in both languages.
- **`README.md`: "Why ZHAC" and "Tried it? Tell us".** The project's advantages in nine lines with links to the guides, a screenshot of the hub's Devices page, and the four ways to report back (board report, device request, bug report, Discussions or Telegram).
- **Flasher: after a hub install, a link to the hub and a QR code of its address.** `flash/` (S31 and P4 "Install the hub" only; the radio installer and the C6 button get none): when the write is done the page shows **Open your hub** (`http://zhac.local`) with the 10-minute password reminder, then reads the board's console for up to 90 s (S31) or 150 s (P4) and shows a second link and a QR code once the hub reports its address (`eth ip:` / `sta ip:`). If it does not, the page says to check the Ethernet cable and to open `http://zhac.local` or find the hub in the router's device list. The read looks only for that address line: nothing else from the console is shown, logged, stored or sent, and the hub's API token, which it prints on the console, is never kept. A second Install press on any card stops the read and frees the serial port. The QR encoder is `qrcode-generator` 2.0.4 (MIT), vendored in `flash/vendor/` and loaded from the site, with `LICENSES/MIT.txt` and a line in `NOTICE`. The S31 card asks for the Ethernet cable before Install; `FIRST_20_MINUTES.md` step 2 of "First boot" describes the new flow.
- **Timers across the docs and zhac.org.**
  - zhac.org, in English and in Ukrainian: a "Timers without a rule" feature card linking to `TIMERS.md`, a Timers line in the "Make it do something" step, and Timers among the footer's guides.
  - `AUTOMATION_EXAMPLES.md`: the bathroom fan runs on the fan's own `off_in` timer, which survives a restart. Switching the light back on cancels the stop with `off_in 0` first, because an On alone does not cancel a waiting Off. A new example is a button that runs the radiator fan for 30 minutes (`on_for 30`).
  - `FIRST_20_MINUTES.md`: Timers under "Where next".
  - `TROUBLESHOOTING.md`: a Timers section covering a missing Timers tab, "Timer running" without a time, a late timer after a restart, and a device that did not switch off.
  - `FEATURES.md`: device timers in "At a glance", and WC14 is tested on the P4 hub.

### Changed
- **Supported devices regenerated from the current embedded-zhc** (`supported-devices/`, from
  v2026061801-503-g38ddd5de): 5,448 definitions (was 5,226) from 458 manufacturers (was 436), 9,036 brand and
  model names (was 8,544) across 590 brands (was 559). Devices Zigbee2MQTT knows that ZHAC did not are listed,
  ids moved to the definition Zigbee2MQTT uses appear there, and the device keys follow Zigbee2MQTT's names.
  `README.md`, `FAQ.md` and `FEATURES.md` carry the new counts.
- **`MQTT_API.md`: the radiator-valve example writes `occupied_heating_setpoint`**, the key Zigbee2MQTT and
  most valves use now (was `current_heating_setpoint`).
- **`LUA_API.md` §5.4: `zhac.set_attr` returns `false` and the reason.** A refused write returns two values, `false` and why (`device not found`, `no zhc converter`, `radio refused`, `text value too long (max 1023 bytes)`), and the example logs it; a string of 1,024 bytes or more is refused; settings the hub keeps without a radio frame (as Zigbee2MQTT does) return `true` and change the state like a report.
- **Rule limits: a `zigbee.set` value is up to 95 characters (was 19), an attribute key up to 47.** `RULES_DSL.md` (the `zigbee.set` section and the Constraints table, which said 27) and `ALARM.md` (the siren value `police_panic,high,1,60` now fits) carry the new numbers.
- **Stale status lines refreshed (2026-12-06).**
  - `HOME_ASSISTANT.md`: the status says discovery runs against the maintainer's own Home Assistant (checked 2026-12-01); the note about the dropped two-chip build is gone.
  - `TROUBLESHOOTING.md`: "Backups" covers the full backup (the whole hub, the Zigbee network included, same hub or a replacement) next to the plain one, with the web UI's own restore messages; the lost-password note no longer names the dropped builds.
  - `FEATURES.md`: updated date; S21 (flasher, esptool-js), WC2, WC4, WC10, WC12 (Safety profiles) and WC13 (hub sounds) say what ran on hardware and when; the RainMaker option of the dropped two-chip build is gone.
  - `MQTT_API.md`, `RULES_DSL.md`: no mention of the dropped builds.
  - `README.md`, `CONTRIBUTING.md`: updates are on the hub's OTA page (was "Settings → Update"); the link-check step named an `npm run lint` this repository does not have; pull requests go to `master`; the web UI's demo hub has twelve devices, not six.
  - zhac.org, in English and in Ukrainian, and the flasher page: a hub install takes about four minutes (was "about two", from before the flasher went back to 115200 baud), and the closing line says "a few minutes"; the flasher names the OTA page.
  - The bug report form's example step says "+ Add a device".

### Fixed
- **zhac.org counted 457 brands where the supported-devices list says 436 manufacturers.** `flash/build-site.sh` counted every spelling of a vendor name ("SONOFF" and "Sonoff" as two); it now counts them as the list does.
- **Flasher: hub installs no longer fail on Linux with a CH343 USB-serial chip** (the ESP32-P4-NANO's USB-UART port). The page switched to 921600 baud by reopening the serial port; the CH343 reset the board on reopen, and the write then stopped with "Serial data stream stopped". The flasher now stays at 115200 baud, so a hub install takes about four minutes instead of two.

## [v2026120401] - 2026-12-04

Everything up to and including v2026120401. This list was not split per release before, so it also
holds earlier releases since the last version heading below.

### Security

- **The cloud link's three levels and the alarm switch** (review 2026-11-26 HL-02, HL-03): `WS_API.md` gets "Cloud control level" (a table of what the cloud can do at `view`, `devices` and `full`, the defaults, how a save is applied), "The alarm switch" (off on every hub; off, the cloud may arm while no other profile is armed but not disarm or change the alarm, and a cloud rule save, `rule.run` or enabling `rule.enable` that writes to it is refused; what the switch does not cover; the alert goes to the cloud's `alert` event, Telegram and the hub log, not `alerts.get`, also for such a rule save, run or enabling, and names a well-formed account id) and "Refusals" (`level_view`, `level_devices`, `alarm_off`, `too_large`, and the three that exist, with what the cloud and the apps say); the 8,192-byte cloud frame is dropped whole, with a warning in the hub log and no answer; the connect message carries neither setting (`status.get` and `hub.caps` do); a level refusal comes before `scripts_off`, `script.added`, `script.updated` and `script.error` go at `full` only, Log to cloud sends at every level, and a lowering whose save fails comes back after a restart. `remote_level` and `remote_alarm` join `REST_API.md` and `openapi.yaml`; `ALARM.md` says who may disarm; `SECURITY.md` describes the link's limits.

### Added

- **`TIMERS.md`: device timers.** The hub keeps three timers on every Zigbee device that is not battery-powered (a device with an unknown power source counts as mains) and has a plain on / off `state`: a plug, relay, switch or light, a relay that switches a fan, not a fan controller's `fan_state`, per channel on a multi-channel switch, Tuya ones included: `on_for` (on now, off after N minutes), `on_in` and `off_in`, whole minutes 1 to 1440, `0` cancels, with `on_at` and `off_at` to read (ISO-8601 UTC, `unknown` until the hub has the time, `""` or missing when idle); the hub implements the keys, not the device. The page covers the Timer card, how the timers combine (the off must come after the on: `Turn-off time is before turn-on time`; 32 timers: `Too many timers`), what cancels a running off and what does not (a switch-off by hand or through ZHAC does; repeated off reports, the first 10 seconds after the hub's own On and group commands do not), the resends (up to 3, after 15 s, 60 s and 5 min, until the device reports the state; a manual off after the 10 seconds ends the resends of an On, so the hub never forces a device back on), the table for a restart or update, which devices (Hub I/O outputs not yet) and the limits. `WS_API.md` (`device.get` `timers`, the `device.attr.set` note), `REST_API.md` (`400` and `409`), `MQTT_API.md`, `RULES_DSL.md`, `LUA_API.md` and `HOME_ASSISTANT.md` (the *On for*, *On in* and *Off in* numbers and the *On at* and *Off at* timestamps) say the hub implements the keys; `openapi.yaml` gets the timer note and the `409` on `/api/device/attr/set`; `FEATURES.md` row WC14; `README.md` lists the page.
- **`LIGHTS.md`: fades, move and step keys, `color_temp_startup`.** `transition` (seconds, 0 to 6553.4, one decimal) per command and as a per-device option, and what it does to `state`, `brightness`, `color_temp` and colour; on / off with a fade (Off remembers the brightness, the next On comes back to it; Toggle goes by the state the hub holds); the move and step keys for brightness, colour temperature, hue and saturation; `color_temp_startup` with its words (`warmest`, `warm` 454, `neutral` 370, `cool` 250, `coolest`, `previous`) and its clamping. Limits: one remembered brightness per device, so a light whose definition has an endpoint map keeps plain on / off for `state`; rules, Lua, MQTT and Home Assistant take no `transition` and use the device's option; a group command with a fade goes to the members one by one. `WS_API.md` (`device.attr.set`, `device.get`, `device.options.set`, `group.cmd`), `REST_API.md` and `openapi.yaml` (`/api/device/attr/set`, `/api/device/options/set`, `/api/group/cmd`) get `transition`; `README.md`, `RULES_DSL.md`, `MQTT_API.md` and `HOME_ASSISTANT.md` link the page.
- **zhac.org in Ukrainian**, at `zhac.org/uk/` (`site/uk/index.html`): the whole landing page, with a language link in the navigation of both pages and `hreflang` links between them. The Ukrainian page is set in Inter, as Plus Jakarta Sans has no Cyrillic, and gives the device and brand counts rounded down, as "over N" (понад N), so the noun after the number keeps one form. The flasher, the device search and the guides stay in English. `flash/build-site.sh` fills both pages.
- **zhac.org: "Yes, the code is open"**, in place of "Open source, local first": the five public repositories (`zhac-wired-core`, `www-spa`, `embedded-zhc`, `zhac-components`, `zhac-docs`) in plain words, each with its license and a link, then "Local first" and the one closed part, the optional ZHAC Cloud. The nav, the hero (a "see the code" chip and a "See the source code" button), the Open source card and the footer link to it; the "GitHub" links that opened this repo are now "Source code". The Open source card no longer calls the device library AGPL-3.0 (`embedded-zhc` is Apache-2.0). The project's Telegram channel, `t.me/zhac_project`, is in the footer and under the closing call to action.

- **`ALARM.md` is Safety: alarm profiles** for intrusion, water, fire and gas: the Alarm device with one attribute per profile, how it works (every profile, the six steps of each change), profiles and classes, states, arming, disarming and silencing with who can do what, what sets it off (also water leak, smoke, gas and CO sensors), outputs (a switch set to a value and left so, one device in several profiles), keypads, notifications, rules and Lua on a profile's attribute and on `Event#alarm_<state>_<id>`, arming from outside, updating from v2026112401 and going back, limits. `WS_API.md` names the section Safety and has `alarm.get`, `alarm.arm {id}`, `alarm.disarm {id?}`, `alarm.silence`, `alarm.config.set`, the `alarm.changed` push and the profile config; the hub's own socket takes frames up to 32 KB (the cloud relay keeps 8 KB). `FEATURES.md` (WC12) and `README.md` name Safety. The zhac.org card and footer keep their wording until the release that carries Safety. From the final review of the firmware: `alarm.config.set` needs `profiles` as a list (the v2026112401 form is converted only from the hub's stored record); only a missing `id` names no profile, and `null`, `""` or a non-text `id` is "no such profile"; `alarm.get` answers `oom` rather than part of the config; melody and volume are up to 23 bytes of UTF-8 (not "characters"); a config edited on v2026112401 during a fall back is carried while the Safety page has not saved yet, and a mode armed there comes back by id, else by keypad button (a renamed profile keeps it); at the boot stop after a restart during an alarm, outputs left so get their value again. `SECURITY.md` gives the WebSocket frame cap as 32 KB (32,768 bytes).
- **`ALARM.md`: security mode**, the hub's built-in alarm panel (stage 1): states, what sets it off, sirens, keypads, notifications, rules and Lua that react to it, who can disarm, limits. `WS_API.md` gets the `alarm.*` commands and the `alarm.changed` push, `RULES_DSL.md` the text values of `zigbee.set` (`effect blink`, a siren's `warning burglar,high,1,180`, `alarm_state armed_away`), `FEATURES.md` row WC12. Covers `Event#alarm_arm_failed` (an arm refused for open doors or windows, not from the hub page), the siren check on save, notifications held back while the network is down, the rule value length limit, and `on` / `off` / `true` / `false` as 1 / 0 in `zigbee.set`.
- **`ALARM.md` explains how security mode works**: what goes in, the state machine, the clock, what each change does and in which order, a restart, and where it lives in the firmware. `README.md` now lists `ALARM.md` and `GPIO.md`, and `FEATURES.md` marks WC12 as run on hardware.
- **zhac.org: a security mode card** among the features ("An alarm panel built in", linking `ALARM.md`) and a "Security mode" link under Docs in the footer.
- **`SOUND.md`: hub sounds and strip rule verbs.** The hub's speaker: the boards and their pins (the P4-NANO kit's 8 Ω, 2 W speaker and the S31's 4 Ω, 3 W header), the volume (0–100, never above 70, default 40), mute against the urgent sounds (`alarm`, `siren`, `fire`, `co`), the 16 generated sounds, ready exit and entry beep rules for a Safety profile, the Hub Sound device that sounds a profile's alarm and the `warning` values it takes, and what a board without the codec does ("No speaker found"). `RULES_DSL.md` has `sound.play`, `sound.stop`, `strip.set` and `strip.off`; `LUA_API.md` §5.22–5.27 `zhac.sound_play`, `sound_tone`, `sound_melody`, `sound_stop`, `sound_volume` and `sound_playing`; `REST_API.md` and `openapi.yaml` `/api/sound`; `ALARM.md` the Hub Sound output; `GPIO.md` the strip verbs and no GPIO53 in the P4 pin lists (it is the amplifier pin now: a hub with a user pin there drops that row at boot and Settings › I/O no longer lists it, so add the pin again on another GPIO). `FEATURES.md` row WC13, `README.md` lists `SOUND.md`.

### Changed

- **Supported devices regenerated** (`supported-devices/`, from embedded-zhc v2026061801-208-g0abd2be): 5,226 device definitions from 436 manufacturers, 8,544 brand and model names across 559 brands (was 4,989, 400, 8,319 and 512, from 2026-09-18). A definition that lists only exact modelID + manufacturerName pairs is now listed (125 of them, such as the DOMRAEM DOM-Z-105P lights, which show all six models, and many Candeo, Heiman, Adurosmart, Müller Licht and Shelly lights and sensors): each brand page shows `model from manufacturer` per pair, and `devices.json` gets a `fingerprints` field that the device search at `supported-devices/index.html` shows and searches. The Tuya TS0219 entry is gone, Tongou is now Chayo, and 65 definitions, mostly Tuya and Moes, were merged into others or moved by the parity rounds since September, and the eight stand-alone soil sensor definitions (such as `TS0601__TZE200_myd45weu`) joined `TS0601_soil`, which now lists all nine manufacturers.
- **Offline after an hour (mains) or 48 hours (battery)** (firmware rule, owner 2026-11-27): `MQTT_API.md`, `HOME_ASSISTANT.md`, `RULES_DSL.md`, `WS_API.md` and `FEATURES.md` (Z15, R7a) say a mains device is offline once it has sent nothing for an hour with its availability ping unanswered, and a battery device once it has sent nothing for 48 hours (was 30 seconds after an unanswered ping, and 25 hours in Home Assistant). Only routers not on battery and devices on single-phase mains are pinged; a command nothing reached counts as an unanswered ping, not as offline at once; `Offline#<device>` fires for battery devices too.
- **`CONTRIBUTING.md`: a device definition can be changed directly** (owner 2026-11-27): definitions are ordinary C++, a pull request may change one under `generated/` too, and the maintainer moves it to a hand-kept file so the next import from z2m keeps the change (was: add a hand-written definition and repoint `registry.cpp`).
- **One Pages workflow** (`.github/workflows/`): `flasher.yml` is gone, and `pages.yml` builds and deploys the site on a push, by hand (Actions › pages › Run workflow) and every six hours. The two built the same site with `flash/build-site.sh` and cancelled each other on every push; `flasher.yml` deployed in the job that uploaded, so it failed whenever GitHub listed the new artifact late ("No artifacts named github-pages", and a re-run then found two). On 2026-11-27 it took the push deploy of the Ukrainian page with it.
- **`LICENSE` is the plain AGPL-3.0 text**, so GitHub shows the license. The notes on code snippets and the contribution terms moved to `NOTICE`. `site/index.html` carries an SPDX header.
- **IEEE addresses blurred** in the zhac.org pairing screenshot (`site/assets/pairing.webp`) and in the device list of `FIRST_20_MINUTES.md` (`images/first-20/03-devices.png`). They were the demo hub's made-up addresses.
- **Hub sounds, more fixes from the review**: pitches run from 100 to 7900 Hz (`SOUND.md`, `LUA_API.md` §5.22–5.24), as 8000 Hz was silent. A Lua volume, pitch or length that is not a whole number is a bad value, answered with `nil, err`. A speaker that answers but does not start refuses plays and rule saves with `speaker off: <why>` (`SOUND.md`, `RULES_DSL.md`, `REST_API.md`, `openapi.yaml`).
- **Small fixes from the hub-sounds review**: `WS_API.md` names Alarm and Hub Sound next to Hub I/O as the hub's own devices (`local: true`, and they refuse the Zigbee-only commands, with the error text). `SOUND.md` says what the Hub Sound device does when the codec answers but does not start, and how Home Assistant shows it (a switch: on is a one-second siren, off stops it). `RULES_DSL.md` links `zhac.ws_write` to its own section, and `openapi.yaml` quotes a `/api/scripts/{name}` 400 description that its comma split into a stray key.
- **`ALARM.md` and `WS_API.md` follow the Safety fixes**: three more reserved profile ids (`pin_code`, `action_code`, `color_hex`); a sensor error names the row as sent, and a 49th sensor and a sensor listed twice have their own messages; a keypad panic during an arm delay still runs the hazard check when it ends in `armed`; after a restart during an alarm the hub switches off the outputs of the config in force at the restart, at once on any disarm, and again after a second restart in that minute (record `bt`), but never sends a switch the opposite of the value the config in force then leaves it at; a save writes the states with the config; kept outputs follow the config the alarm went off under; the rule and device names the Safety page builds (the hub's rules skip removed devices when they look a name up), and the names of template copies.
- **`SECURITY.md` describes the hub firmware, zhac-wired-core**: the threat model (the P4 ↔ C6 radio UART instead of the two-chip SPI bus), sign-in (lockout, the cross-site check, the WebSocket sign-in deadline), the attack surface (the web UI packed in the firmware, the cloud link), the hardening settings, and OTA: `https://` only, this firmware's own images, no older release unless asked, the trial with rollback, and no signature check. The S3 / P4 OTA routes and `/metrics` are gone.
- **`FEATURES.md` §5 describes the hub's REST and WebSocket APIs**: §5a HAP is marked archived; §5b lists the routes the firmware has (sign-in lockout and the cross-site check instead of rate limits and CORS, `device.get`, `ota.update`); §5c no longer names the dual-chip builds; L19 points at the Bind tab and `POST /api/group/cmd`; S20 Improv is not on the hub.
- **The flasher no longer calls the Waveshare ESP32-P4-NANO untested** (`flash/index.html`): the maintainers' hub has run on one since 2026-10-13. The Module-DEV-KIT stays untested.
- **The API references describe the hub firmware, zhac-wired-core** (`REST_API.md`, `WS_API.md`,
  `LUA_API.md`, `openapi.yaml` 0.4.0): they described the archived S3 net core. Each route,
  WebSocket command and push event is now one the firmware has: the 19 documented routes it never
  had are gone, the 31 it had undocumented are in, and every implementation pointer names a file
  in zhac-wired-core or zhac-components. `HAP_PROTOCOL.md` and `ZNP_API_CONTRACT.md` are marked
  archived; `RULES_DSL.md`'s link to the Lua triggers works again.
- **`FIRST_20_MINUTES.md` follows today's flasher, for both boards**: the ESP32-S31 path next to the P4 + C6 one; on the P4, the one-time radio installer replaces the USB-serial wiring (by wire stays as the flasher's Advanced section), and the flasher picks the silicon family, so the manual revision check and the "v3.x will not boot" step are gone (v3.0 stays unsupported). The status note says what runs on hardware; Backups names the full backup.
- **Issues and Discussions move here from zhac-platform** (archived): `.github/ISSUE_TEMPLATE/` (bug, device request, board report; the dual-chip and single-chip choices dropped, the label commands now name this repo). Every "report a bug", "request a device" and Discussions link — zhac.org, the flasher, supported devices, `FIRST_20_MINUTES.md`, `TROUBLESHOOTING.md`, `HOME_ASSISTANT.md` — points here. Before the forms work: enable Discussions on this repo and create the labels (commands in `config.yml`).
- **The browser flasher no longer offers the dual-chip images** (`flash/index.html`, `flash/build-site.sh`): that build never shipped and is archived; its releases stay on GitHub.
- **README describes the one-board hub** (zhac-wired-core on the ESP32-S31 or the Guition P4 + C6): new architecture and repository sections, the archived repos listed as such, and the dual-chip wiring and build guide replaced by a pointer to zhac-wired-core's build guide. `FEATURES.md` lists the dual-chip and single-chip builds as archived; `CONTRIBUTING.md` and `SECURITY.md` point at the live repos.

### Added

- **Zigbee device firmware update** (`REST_API.md`, `openapi.yaml`, `FEATURES.md` WC11): `POST /api/device/ota`, `GET /api/device/ota` and `POST /api/device/ota/cancel` on the wired builds: the file check, one update at a time, no older versions, the states and reason codes, and that the hub now answers devices' OTA queries ("no image" while none is loaded).
- **Full backup and restore** (`REST_API.md`, `openapi.yaml`, `FEATURES.md` WC10): `POST /api/backup/full` and `POST /api/backup/restore` on the wired builds, the file's encryption, the restore's checks and error codes, and `tools/zhac_backup.py` for a computer or a USB restore.
- **Hub GPIO control** (`RULES_DSL.md`, `LUA_API.md`): the rule actions `gpio.set`, `gpio.toggle` and `pwm.set` (with an inputs-as-trigger example), and the Lua functions `zhac.gpio_write`, `zhac.gpio_toggle`, `zhac.gpio_read`, `zhac.pwm_write`, `zhac.adc_read` and `zhac.ws_write`. Only pins configured in Settings › I/O can be used.
- **`GPIO.md`**: configuring hub pins, the pins each board offers, the Hub I/O device, and wiring notes (3.3 V logic, current, relays, buttons, ADC range, WS2812 power and data level).

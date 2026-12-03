<!--
SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Home Assistant

ZHAC shows up in Home Assistant through MQTT discovery: turn it on, and every paired device
appears with its sensors, switches and controls, grouped under one device per Zigbee device.
No custom integration, no YAML. Home Assistant keeps doing automations and dashboards; ZHAC
keeps the Zigbee network, and its own rules keep working if Home Assistant is down.

> **Status.** Built and unit-tested; not yet run against a live Home Assistant by the
> maintainers. Reports welcome — [open an issue](https://github.com/zhac-project/zhac-docs/issues/new?template=bug.yml).

## Set it up (5 minutes)

1. In Home Assistant, install an MQTT broker (the Mosquitto add-on is the usual choice) and
   the **MQTT** integration. Discovery is on by default there.
2. In ZHAC, open **Settings → MQTT**:
   - **Broker URL**: `mqtt://user:password@homeassistant.local:1883` (your broker's address
     and the user you created for ZHAC),
   - **Root topic**: `zhac` unless you run several hubs on one broker — then give each its own,
   - press **Save**, then turn on **Enable MQTT client**,
   - turn on **Home Assistant discovery**.
3. Within a few seconds Home Assistant lists a **ZHAC hub** device and one device per paired
   Zigbee device, under *Settings → Devices & services → MQTT*.

New devices appear when they finish pairing. Renaming a device in ZHAC renames it in Home
Assistant. Removing it in ZHAC removes it there. Turning discovery off removes them all.

## What each device becomes

| ZHAC exposes | Home Assistant entity |
|---|---|
| `local_temperature` + a writable heating setpoint (+ `system_mode`, `preset`, `running_state`, `fan_mode`) | one **climate** entity, named after the device: target and current temperature, the modes Home Assistant knows (`off`, `heat`, `auto`, `cool`, `dry`, `fan_only`), presets, heating/idle action, fan speed |
| writable `state` + `brightness` (+ `color_temp`, `color_x`/`color_y`, `hue`/`saturation`) | one **light**, named after the device, with colour temperature, XY and hue/saturation colour where the bulb has them; it fades by the device's `transition` option ([LIGHTS.md](LIGHTS.md)) |
| writable `position` and/or a `state` spoken in `OPEN` / `CLOSE` / `STOP` (+ `tilt`) | one **cover** |
| writable `lock_state` on/off, or `LOCK`/`UNLOCK` commands on `state` with a worded `lock_state` | one **lock** |
| `fan_state`, or a `fan_mode` list with `off` (+ the other speeds as presets) | one **fan** |
| writable `state` | a **switch**, named after the device |
| other writable on/off values (`child_lock`, …) | **switch** |
| read-only on/off values | **binary sensor** — `contact` is a door, `occupancy`, `water_leak`, `smoke`, `tamper`, `battery_low`, … get their device class |
| writable numbers (calibration, …) | **number**, with the device's range and step |
| read-only numbers | **sensor**, with unit, device class and state class where Home Assistant knows them (temperature, humidity, power, energy, battery, …) |
| writable choices (`power_outage_memory`, …) | **select** |
| `action` (button and remote presses) | **event** — fires on every press, even two of the same in a row — and a **device trigger** per press ("single", "double", …), so an automation can pick the press from the device's trigger list |
| other read-only choices and text | **sensor** |
| a device with a plain on / off `state` that is not battery-powered (each channel of a multi-channel switch; not a `fan_state`) | the hub's timers ([TIMERS.md](TIMERS.md)): three **number** entities, *On for*, *On in* and *Off in* (the keys `on_for`, `on_in`, `off_in`; minutes, 0–1440; `0` cancels; they only send, the hub does not publish them back), and two **sensor** entities with the *timestamp* device class, *On at* and *Off at* (`on_at`, `off_at`; empty while no timer waits). A channel adds its label (*Off in l2*) |

Values marked *diagnostic* or *config* in the device definition land in those entity
categories. Write-only commands (such as `identify`) are not exposed, apart from the timer numbers above; they stay on the
device's **Commands** tab in the ZHAC web UI.

## Topics

With the default root `zhac` and prefix `homeassistant`:

| Topic | Direction | Content |
|---|---|---|
| `homeassistant/<component>/zhac_<ieee>_<key>/config` | ZHAC → HA | discovery config, retained |
| `homeassistant/device_automation/zhac_<ieee>/action_<value>/config` | ZHAC → HA | a button press as a device trigger, retained |
| `zhac/devices/<IEEE>/<key>` | ZHAC → HA | the value, retained (not `action` and not a keypad's `action_code`, which go out once per press) — `1`/`0` for on/off, numbers as numbers, text as text |
| `zhac/devices/<IEEE>/<key>/set` | HA → ZHAC | a new value, same format (taken with discovery off too) |
| `zhac/devices/<IEEE>/color_xy`, `…/color_hs` | both | colour pairs, `x,y` (CIE 1931) and `h,s` (0–360, 0–100), as Home Assistant's light sends and expects them |
| `zhac/availability` | ZHAC → HA | `online`, or `offline` when the hub drops off the broker |
| `zhac/devices/<IEEE>/availability` | ZHAC → HA | every device: battery devices `offline` after 48 hours without a report, mains devices after an hour without one, once they leave the hub's availability ping unanswered; `online` on the next report |
| `zhac/devices/<IEEE>/state` | ZHAC → any | the device's full state as one JSON object (`{"ieee","attrs":{…}}`) after each report, whether or not discovery is on; not retained while discovery is on (for a switch it is also the `state` value's topic) |

`<ieee>` is the 16-digit address in lower case, `<IEEE>` in upper case. Anything can use the
per-attribute topics — Node-RED, scripts — not only Home Assistant.

## Limits

- **Unavailable devices.** Battery devices turn unavailable after 48 hours of silence (a
  dead battery, a sensor out of range); the clock restarts when the hub reboots. Mains devices
  only report on change, so silence proves nothing: the hub pings one it has not heard from
  for `ZHAC_PING_S` seconds (10 minutes by default) and marks it unavailable once it has been
  silent for an hour with its ping unanswered, until it is heard again. With the ping off
  (`ZHAC_PING_S` = 0) mains devices never turn unavailable on their own.
- **A handful of Tuya devices** get their entities from the datapoint map at runtime (their
  zigbee2mqtt entry has no flat exposes). Types and options are exact; whether a value is a
  sensor or a control is guessed from its name. Please report an odd one with the model id.
- **A thermostat's odd modes** (`emergency_heating`, `sleep`, …) are not Home Assistant hvac
  modes and are left out of the climate entity.
- **Choices on the dual-chip build** need both chips on a release that has this feature: the
  P4 now receives the option name (`sval`) instead of a number; battery availability there
  needs a P4 that reports the power source in `device.get`.

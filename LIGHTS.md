<!--
SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Lights

What a light takes beyond on / off, brightness and colour: fades (`transition`), the move and step
keys, and the colour temperature a light starts with after a power cut. Every key is written like
any other value: `device.attr.set` ([WS_API.md](WS_API.md#devices)), `POST /api/device/attr/set`
([REST_API.md](REST_API.md)), a rule's `zigbee.set` ([RULES_DSL.md](RULES_DSL.md)), Lua's
`zhac.set_attr`, or an MQTT `…/set` topic ([MQTT_API.md](MQTT_API.md)).

A light takes a key only if its definition lists it, as in zigbee2mqtt. A key it lacks is refused
(`no zhc converter`). The [supported devices](supported-devices/README.md) list shows what each
light exposes; the move and step keys are commands without a value of their own, so they are not
on the States tab. The DOMRAEM DOM-Z-105P lights have them; other lights get them as their
definitions are updated.

## Transition

`transition` is how long a light takes to reach the new value: **seconds, 0 to 6553.4**, one
decimal (`2.5` is two and a half seconds). It applies to `state`, `brightness`, `color_temp`
and colour (`color_x` / `color_y`, `hue`, `saturation`). A light that takes its commands in a
manufacturer's own format (some Tuya lights) ignores it.

There are two ways to give it:

- **Per command**: `transition` next to the value, in `device.attr.set`, `POST /api/device/attr/set`
  and `group.cmd` / `POST /api/group/cmd`.

  ```json
  { "ieee": "0x00158D0001020304", "key": "brightness", "value": 200, "transition": 2.5 }
  ```
- **Per device**: the **Transition (s)** field on the device's Options tab (shown for lights with
  brightness; empty = none), or `device.options.set {ieee, transition}` /
  `POST /api/device/options/set`. It applies to every command that names no `transition`, and
  survives a restart.

A `transition` in the command wins over the device's option; with neither, the light changes at
once. Rules, Lua, MQTT `…/set` and Home Assistant cannot name a `transition`: they use the
device's option. A number out of range, or one that is not a number, is refused and nothing is
sent. A group command with a `transition`, or with a member whose option is set, goes to the
members one by one rather than as one groupcast.

## On / off with a fade

A light that takes brightness through the standard level control fades on and off too:

- **Off with a `transition`**: the light fades to nothing and the hub remembers the brightness
  it had.
- **On with a `transition`, or the next On after such an Off**: the light fades up to that
  brightness. With nothing remembered it uses the brightness the hub last saw, else full
  brightness. An On after a faded Off needs no `transition` of its own; it comes back at the
  remembered brightness, in the time it gives (none = at once).
- **Toggle** works out On or Off from the state the hub holds. If it does not know, it is a
  plain toggle.
- A plain Off of a light that is on, and any `brightness` write above 0, make the hub forget the
  remembered brightness.

Limits:

- The hub remembers **one brightness per device**. A light whose definition has an endpoint map
  (one def, several channels) keeps plain on / off for `state`: there is no fade on those, though
  `transition` still applies to its brightness and colour.
- The memory is the hub's, in RAM. A hub restart forgets it, and the next On is then a plain On;
  a light that was faded off may come on at its lowest level, so send a `brightness` after it.

## Move and step keys

Values are whole numbers: a decimal is rounded to the nearest (`49.6` is 50), and a number sent
as text (`"50"`) is refused. A move runs until it is stopped or the light reaches its limit. The
sign is the direction: positive = up, negative = down. A step is one jump; its time is the
command's `transition`.

| Key | Value | Effect |
|---|---|---|
| `brightness_move` | -255 to 255, or `stop` | moves the brightness at that many levels per second; `0` and `stop` stop it |
| `brightness_move_onoff` | as above | the same, and the light switches on when moved up from off and off when it reaches the lowest level |
| `brightness_step` | -255 to 255 | changes the brightness by that many levels; `0` changes nothing and reads the level back |
| `brightness_step_onoff` | as above | the same, with on / off at the ends |
| `color_temp_move`, `colortemp_move` | a rate in mireds per second (±65535), or `stop`, `release`, `up`, `down` | a number moves at that rate between 0 and 600 mireds (up = a higher mired value, so warmer); `0`, `stop` and `release` stop it; `up` and `down` move at 55 mireds per second between 153 and 370 |
| `color_temp_step` | ±65535 mireds | changes the colour temperature by that many mireds, between 0 and 600 |
| `hue_move`, `saturation_move` | -255 to 255, or `stop` | moves the hue or saturation at that rate; `0` and `stop` stop it |
| `hue_step`, `saturation_step` | -255 to 255 | changes the hue or saturation by that much; a `transition` over 25.5 s is cut to 25.5 s |

After a stop, a colour temperature, hue or saturation step, or a `brightness_step` of 0, the hub
reads the light's brightness or colour back, so the States tab catches up. A `brightness_step`
other than 0 is not read back: the hub works out the new brightness (and, for
`brightness_step_onoff`, on / off) from the one it holds, and the light's next report corrects it.

```
ON dimmer#action="hold"    DO zigbee.set lamp brightness_move 40 ENDON
ON dimmer#action="release" DO zigbee.set lamp brightness_move stop ENDON
```

## Colour temperature at power-on (`color_temp_startup`)

The colour temperature a light shows when it gets power back. It is a number in mireds, or one of:

| Word | Mireds |
|---|---|
| `warmest` | the light's highest (warmest) value |
| `warm` | 454 |
| `neutral` | 370 |
| `cool` | 250 |
| `coolest` | the light's lowest (coolest) value |
| `previous` | the colour temperature the light had when it lost power (65535) |

A number or word is cut to the light's colour temperature range (the range of its `color_temp`
value; 150 to 500 when the definition gives none); `previous` is not. The States tab shows the value
as you typed it, a word or a number, until the light reports its own: a `100` sent to a light
whose lowest value is 158 reads 100 there while the light holds 158, and `warm` reads `warm`
while it holds 454.

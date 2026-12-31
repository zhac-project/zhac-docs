<!--
SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Home modes

A mode is something the whole home is set to and that no sensor reports: whether somebody is home, whether guests are here, how
warm it should be. Rules and scripts read it and change it, and the hub keeps it over a restart.

## Set up

Open **Settings › Home modes** on the hub page and press **Add mode**. Each row is one mode, 16 at most:

| Type | What you give | Its value |
|---|---|---|
| choice | 2 to 12 words, such as `home, away, night` | one of them |
| on/off | nothing more | on or off |
| number | the lowest and the highest value | a whole number in between |

Names are a small letter, then up to 22 of `a-z 0-9 _`; choices are one word of up to 23 characters, a letter first. A few names
are refused because they mean something else on a device (`action`, `scene`, `on_for` and the like).

A new mode starts with its first choice, off, or its lowest number. When you change the list later, a mode keeps its value as
long as the new setup allows it.

With the first mode a device named **Home** appears among your devices; it goes when you remove the last one. Its page has a
control for each mode. You may rename it; your rules and scripts must then use the new name.

## In rules

```
ON hall_button#action="double" DO zigbee.set Home mode away ENDON
ON Home#mode="away" DO zigbee.set living_light state 0 ENDON
ON hall_motion#occupancy=1 IF Home#mode="night" DO zigbee.set hall_light brightness 20 ENDON
ON guest_button#action="single" DO zigbee.toggle Home guests ENDON
```

Text values stand in double quotes in a trigger and in a condition, and without them in `zigbee.set`. The conditions after `IF`
are described in [RULES_DSL.md](RULES_DSL.md#hold-time-and-conditions).

Setting a mode to the value it already has does nothing: no rule fires. Rules that set each other's modes in a circle are cut
off after a few rounds, and the log names the rule.

## In scripts

```lua
local HOME = "0x025A4841434D4400"          -- the Home device, the same on every hub

zhac.on_attr_change(HOME, "mode", function(_, _, mode)
    if mode == "away" then zhac.publish("home/alert", "nobody home") end
end)

if zhac.get_attr(HOME, "guests") then zhac.set_attr(HOME, "mode", "home") end
```

## Elsewhere

The Home device is published over MQTT and to Home Assistant as every other device is, with a list, a switch or a number for
each mode, and can be set from there. The setup itself is `GET` and `PUT /api/modes`: see
[REST_API.md](REST_API.md#home-modes).

The hub writes a changed choice or on/off to its flash at once, so a power cut does not bring the old one back. A number, which
may follow a sensor, is written with the states of the other devices: after a power cut it can be up to half an hour old.

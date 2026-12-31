# MQTT API

ZHAC can connect to an MQTT broker you run (Mosquitto, EMQX, the Home Assistant add-on, …). Both
boards (ESP32-S31 and ESP32-P4) use the same topics.

What goes over MQTT:

- **Device state out**: every value a device reports.
- **Device commands in**: set any writable value.
- **Availability**: whether the hub, and each battery device, is reachable.
- **Your own messages** from rules and Lua scripts, in and out.

For Home Assistant, turn on discovery and follow [HOME_ASSISTANT.md](HOME_ASSISTANT.md) instead: HA
creates the entities by itself from the topics below.

---

## Setup

Web UI → **Settings → MQTT**:

| Setting | Meaning | Default |
|---|---|---|
| Broker URL | `mqtt://host:1883`, or `mqtt://user:password@host:1883` | — |
| Root topic | Prefix of every ZHAC topic, written `<root>` below | `zhac` |
| Client ID | MQTT client id | `zhac-` + last 4 hex digits of the MAC |
| Enable MQTT client | Connects when on | off |
| Home Assistant discovery | Publishes discovery configs and accepts `…/set` commands (see below) | off |

The hub shows whether it is connected on **Settings → MQTT** and in `GET /api/status`
(`mqtt_connected`; with sign-in on, send the API token as `X-Api-Key`).

Device addresses in topics are the IEEE address as **16 upper-case hex digits without `0x`**, e.g.
`70B3D52B600316B5`. The device page shows it, and its States tab has the ready topics of each value to copy.

---

## Topics at a glance

| Topic | Direction | Retained | When |
|---|---|---|---|
| `<root>/availability` | hub → broker | yes | always: `online` on connect, `offline` as the last will and before the hub leaves the broker |
| `<root>/devices/<IEEE>/state` | hub → broker | with discovery off | always: the device's full state, once per report |
| `<root>/devices/<IEEE>/<key>` | hub → broker | yes (except `action`) | discovery on |
| `<root>/devices/<IEEE>/availability` | hub → broker | yes | discovery on |
| `<root>/devices/<IEEE>/<key>/set` | broker → hub | — | always |
| `homeassistant/<component>/zhac_<ieee>_<key>/config` | hub → broker | yes | discovery on |
| `homeassistant/device_automation/zhac_<ieee>/action_<value>/config` | hub → broker | yes | discovery on, buttons |
| anything else under `<root>/…` | broker → hub | — | always: goes to rules and Lua |

---

## Hub availability

`<root>/availability` is `online` while the hub is connected. The broker publishes `offline` (the
hub's last will) when the connection drops without a clean goodbye. The hub publishes `offline` itself
before MQTT is switched off and before the broker address or the root topic changes.

```sh
mosquitto_sub -h broker.local -t 'zhac/availability' -v
# zhac/availability online
```

## Device state

### `<root>/devices/<IEEE>/state` — always on

The device's full state as one JSON message after each report, with or without Home Assistant
discovery, the way zigbee2mqtt publishes it:

```json
{"ieee":"0x70B3D52B600316B5","attrs":{"state":1,"power":12.5,"energy":3.27}}
```

Watch everything:

```sh
mosquitto_sub -h broker.local -t 'zhac/devices/+/state' -v
# zhac/devices/A4C138D750FECC83/state {"ieee":"0xA4C138D750FECC83","attrs":{"temperature":21.4,"humidity":57.2,"battery":90}}
# zhac/devices/70B3D52B600316B5/state {"ieee":"0x70B3D52B600316B5","attrs":{"state":1,"power":12.5,"energy":3.27}}
```

Values are JSON: numbers (`21.4`), booleans, or strings (`"high"`). A device that reports three
values at once sends one message with all its values. With discovery **off** the message is
**retained**, so a new subscriber gets every device's last known state at once; with discovery on
it is not (see the note below) and the per-key topics hold the last values instead. A removed
device's retained state is cleared.

The hub publishes at QoS 0. A state that could not go out (the broker away, the hub's queue full)
is sent again later, and after every reconnect to the broker the hub sends every device's state
once, two at a time with the next reports or pings, so the broker catches up with what changed
while it was away. Not on the first connect after the hub starts: the broker then holds what the
hub sent before, which can be newer than the values the hub had saved. A device the hub holds no
values for is never published over the broker's state.

Button presses (`action`) and codes typed on a keypad (`action_code`) are momentary: each goes out
at once in a message of its own, with the state and never retained; the retained state never
carries them.

### `<root>/devices/<IEEE>/<key>` — with discovery on

One topic per value, **retained**, with the bare value as payload:

```sh
mosquitto_sub -h broker.local -t 'zhac/devices/70B3D52B600316B5/#' -v
# zhac/devices/70B3D52B600316B5/state 1
# zhac/devices/70B3D52B600316B5/power 12.5
```

- On/off values are published as `1` / `0`, numbers as written, text without quotes.
- Button presses (`action`, e.g. `single`, `1_double`) are **not** retained, so a new subscriber does
  not replay an old press.
- Nor is a code typed on an alarm keypad (`action_code`): it is published once with its press, and
  the hub never logs or stores it. Older firmware did retain it; the hub clears that topic.

Careful: with discovery on, `<root>/devices/<IEEE>/state` can mean two things. It is the JSON
message above, and it is also the per-key topic of a value that happens to be called `state`
(switches, plugs, lights). Tell them apart by the payload: JSON object versus bare value. That is
also why the JSON is not retained with discovery on: it would replace the bare value Home
Assistant reads after a restart.

### `<root>/devices/<IEEE>/availability` — with discovery on

`online` or `offline`, retained, for every device:

- **battery devices**, which report on their own schedule: `offline` after 48 hours without a message;
- **mains devices** (routers and devices on single-phase mains, zigbee2mqtt's "active" devices):
  `offline` after an hour without a message, once they leave the hub's availability ping unanswered.
  The hub pings such a device after `ZHAC_PING_S` seconds without a message from it (10 minutes by
  default, like zigbee2mqtt's availability), then less and less often while it stays silent; it is
  offline until its next message. A command the device did not take is checked at once: the hub
  looks its address up again and resends the command once (to its new address when it moved; not a
  Toggle or a step, which may have run with only its acknowledgements lost, and not a command a newer
  one has replaced); when nobody answers the lookup, that counts as an unanswered ping.

Home Assistant shows a device unavailable when this topic or the hub's own says `offline`. The hub
page shows an Offline badge, and a rule can act on it: `ON Offline#<device> DO … ENDON`.

---

## Controlling devices

With **Home Assistant discovery on**, publish the new value to:

```
<root>/devices/<IEEE>/<key>/set
```

The payload is the bare value — not JSON:

| You want | Payload |
|---|---|
| on / off | `1` / `0`, or `true` / `false`, or `ON` / `OFF` for keys that take words |
| a number | `21.5` (`21.0` is sent as `21`) |
| a choice | the option text, e.g. `high`, `3` |
| a light's colour | `rgb(255,180,0)` or `#FFB400`; write the `#`, because digits only (`800000`) are read as a number and refused |
| a light's white | mireds (`370`), Kelvin (`2700K`) or `coolest`, `cool`, `neutral`, `warm`, `warmest` (lower case) |

Examples:

```sh
# Switch a plug off
mosquitto_pub -h broker.local -t 'zhac/devices/70B3D52B600316B5/state/set' -m '0'

# Radiator valve setpoint
mosquitto_pub -h broker.local -t 'zhac/devices/EC1BBDFFFE2DAD79/occupied_heating_setpoint/set' -m '21.5'

# Alarm volume
mosquitto_pub -h broker.local -t 'zhac/devices/842E14FFFEDB8619/volume/set' -m 'high'

# A light: amber, then warm white
mosquitto_pub -h broker.local -t 'zhac/devices/<IEEE>/color/set' -m 'rgb(255,180,0)'
mosquitto_pub -h broker.local -t 'zhac/devices/<IEEE>/color_temp/set' -m 'warm'
```

The forms of `color` and `color_temp`, and what is refused, are in
[RULES_DSL.md](RULES_DSL.md#light-colour-and-white).

Rules for the topic: 16 hex digits (either case) for the address; the key only lower-case letters,
digits and `_`, and it must be a writable value of that device (the device page lists them, with
their allowed values), or a timer key (below). The hub publishes the new value on the state topics once the device confirms
it. Battery devices (valves, remotes) take it on their next wake-up; the hub holds the command until
then. A light fades by the device's `transition` option; a `<key>/set` cannot name one
([LIGHTS.md](LIGHTS.md)), the device topic below can.

**Several keys in one message (Zigbee2MQTT's device topic).** Publish a JSON object to

```
<root>/devices/<IEEE>/set
```

and its keys (up to 16) reach the device together, as Zigbee2MQTT sends them: `{"state": "ON",
"brightness": 200}` to a light is one frame. `transition` in the object is the fade for this message, in
seconds. A plain word (`ON`, `OFF`, `TOGGLE`, `OPEN`, `CLOSE`, `STOP`, `LOCK`, `UNLOCK`) instead of an object
is `{"state": word}`. A state `OFF` with a brightness only turns the light off.

```sh
mosquitto_pub -h broker.local -t 'zhac/devices/<IEEE>/set' -m '{"state":"ON","brightness":200,"transition":2}'
mosquitto_pub -h broker.local -t 'zhac/devices/<IEEE>/set' -m 'TOGGLE'
```

A setting the hub sends in the background (the Shelly Gen4 settings) counts as taken; its state topic
changes once the device confirms it.

They work with discovery off too. A rule or a Lua script (below) or the
[REST/WebSocket API](REST_API.md) (`device.attr.set`) can set values as well.

**Timers.** A device with a plain on / off `state` that is not battery-powered also takes the hub's timer keys `on_for`
(on now, off after N), `on_in` and `off_in`, payload the minutes (1–1440; `0` cancels). A
multi-channel switch adds `_<label>` (`off_in_l2`). The hub implements them, not the device, and
they are not among the device's writable values:

```sh
# Switch off in 30 minutes
mosquitto_pub -h broker.local -t 'zhac/devices/<IEEE>/off_in/set' -m '30'
```

The write keys are never published back. `on_at` and `off_at` (also suffixed) are, on
`<root>/devices/<IEEE>/<key>` with discovery on, and always in the `state` JSON: the time the waiting
timer fires, ISO-8601 UTC, `unknown` until the hub has the time, `""` when idle. A refused timer (the
off before the on, 32 timers in use) is only logged. See [TIMERS.md](TIMERS.md).

---

## Your own messages: rules and Lua

The hub subscribes to **`<root>/#` only**. Every message under the root that is not a `…/set`
command and not one of the hub's own topics (`devices/…`, `log/…`, `bridge/…`, `availability`) is
handed to rules (`Mqtt#` triggers) and to Lua (`zhac.on_mqtt`). Messages outside the root never reach the hub, so **put your topics under the root**:
with the default root, `zhac/home/alarm`, not `home/alarm`.

A trigger names the **full** topic, root included, and matches it exactly (no `+` / `#` wildcards).

### Rule: MQTT message → device

```
ON Mqtt#zhac/home/alarm DO zigbee.set siren state 1 ENDON
```

```sh
mosquitto_pub -h broker.local -t 'zhac/home/alarm' -m 'go'
```

`%value%` is the message payload:

```
ON Mqtt#zhac/cmd/lamp DO zigbee.set lamp state %value% ENDON
```

```sh
mosquitto_pub -h broker.local -t 'zhac/cmd/lamp' -m '1'
```

### Rule: device → MQTT message

```
ON front door#contact=0 DO publish zhac/alerts/door opened ENDON
```

Rules may publish to any topic. One without the root gets it in front (`alerts/door` goes out as
`zhac/alerts/door`); a leading `/` leaves the root out (`/alerts/door` goes out as `alerts/door`). The
topic is one word of up to 31 characters, the payload one word or a `%value%` expression. See
[RULES_DSL.md](RULES_DSL.md#publish-topic-payload).

### Lua

```lua
local LIVING_ROOM = "70B3D52B600316B5"   -- device IEEE, from the device page

-- Incoming: react to a command (full topic, matched exactly)
zhac.on_mqtt("zhac/cmd/scene", function(topic, payload)
    if payload == "movie" then
        zhac.set_attr(LIVING_ROOM, "brightness", 40)
    end
end)

-- Outgoing: republish a value, retained (nil = any device)
zhac.on_attr_change(nil, "occupancy", function(ieee, key, value)
    zhac.publish("zhac/occupancy/" .. ieee, tostring(value), 0, true)
end)
```

`zhac.on_mqtt(fn)` without a topic receives every message the hub gets.

`zhac.publish(topic, payload [, qos [, retain]])` — qos default 0, retain default false; does nothing
while the hub is not connected. More in [LUA_API.md](LUA_API.md).

### Limits for incoming messages

Rules see at most **63 characters of topic and 31 bytes of payload**; of a longer payload, its
first 27. Lua's `zhac.on_mqtt` gets the payload whole up to **1 KB** (the hub keeps the last 16 long
ones; a handler running that far behind gets the first 27 bytes). Keep rule commands short (`movie`,
`1`, `21.5`) and put structure in the topic.
`…/set` commands go to the device path and are not affected (text values up to 95 characters).

---

## Home Assistant discovery

With discovery on, the hub also publishes a retained config for every value of every device on
`homeassistant/<component>/zhac_<ieee>_<key>/config` (prefix configurable), plus one for the hub's
own connection sensor, and a device trigger per button press
(`homeassistant/device_automation/zhac_<ieee>/action_<value>/config`). Removing a device clears its
configs. Entity types, names and limitations:
[HOME_ASSISTANT.md](HOME_ASSISTANT.md).

---

## Quick test

```sh
# 1. See everything the hub sends
mosquitto_sub -h broker.local -t 'zhac/#' -v

# 2. Switch something (discovery on) — IEEE and key from the device page
mosquitto_pub -h broker.local -t 'zhac/devices/<IEEE>/state/set' -m '1'
```

If nothing arrives: **Settings → MQTT** shows the connection, `GET /api/status` has
`mqtt_connected` (with sign-in on, send the API token), and the broker log shows the client id
(`zhac-xxxx`).

<!--
SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Timers

Switch a plug, relay or light on for a while, start it later, or stop it later, without writing a
rule. The hub keeps the timer, so it keeps running if you close the web page, and it survives a
restart of the hub.

There are three timers, in whole minutes (1 to 1440, which is 24 hours):

| Timer | What it does |
|---|---|
| **On for** | Turns the device on now and off again after that many minutes. |
| **Turn on in** | Turns the device on after that many minutes. |
| **Turn off in** | Turns the device off after that many minutes. |

Use one alone, or **Turn on in** together with **Turn off in** (a start and a stop). The minutes
count from the moment you set the timer.

The hub implements these timers, not the device. They work on a device's on / off switch (a plug, a
relay, a wall switch, a light), whatever the device itself can or cannot do; nothing is stored on the
device.

So they need the hub: while it is off nothing is switched (an Off that came due meanwhile is sent when
it is back, see [After a restart or an update](#after-a-restart-or-an-update)), and a timer set in the
very second before a power cut can be lost. For a load that must never stay on (a heater, a pump), also
use the device's own countdown if it has one.

## The Timers tab

Open the device's page and its **Timers** tab, next to **States**. The tab shows only on devices that can have timers.

- **On for**: press **15**, **30** or **60**, or type a number of minutes and press **Set**.
- **Turn on in** and **Turn off in**: type the minutes and press **Set**.
- The line at the bottom says what is waiting, in your local time: "Turns off at 14:32 (in 24 min)",
  or "Turns on at 14:02 (in 12 min) · off at 14:32 (in 42 min)". "No timer running" when nothing is.
  "Timer running" means the hub does not know the time yet, so it cannot say when.
- **Cancel** stops the waiting timers. It does not change the device: if it is on, it stays on.

A switch with several channels (gangs) has one card per channel, named after it ("Timer · L1").
If the hub refuses a timer, the reason shows in a red pop-up message ("Timer: …").

## How the timers work together

- **On for** turns the device on at once and sets the off. It replaces a waiting "Turn on in", and
  setting it again starts the count again from the new number.
- **Turn on in** and **Turn off in** each keep one time per channel; setting one again replaces it.
- With both set, the off has to come after the on. If it would not, the hub refuses with
  "Turn-off time is before turn-on time" and keeps the timers you had.
- A **0** cancels: `on_for` 0 cancels both waiting timers, `on_in` 0 only the start, `off_in` 0
  only the stop. None of them switches the device.
- A fraction, a negative number, anything over 1440 or text that is not a number is refused.
- The hub holds up to 32 timers. One more is refused with "Too many timers".

## When a timer stops by itself

A timer that is turning something off should not outlive a person who already turned it off, and
a timer should never leave a device on by mistake. So the hub is careful about what cancels what.

**A running off is cancelled when the device is switched off by hand or from anywhere else:**

- the device reports it went from on to off (its own button, for example);
- or someone switches it off through ZHAC: the web page, an app, a rule, a script or MQTT. This
  works for a relay that never reports its state, too.

**These do not cancel it:**

- A device that was already off reports "off" again (many devices repeat their state). So a
  **Turn off in** on a device that is off just sends an Off at the end, which does nothing.
- An "off" report, or an Off sent through ZHAC, in the first 10 seconds after the hub turned the device
  on (a timer, or anyone's On through ZHAC). The report may be an old message sent before the On
  arrived, and the Off may reach the device before the On and be undone by it. So the timer stays on
  the card and sends its Off later, which does nothing if the device is already off.
- A group command. A group of two or more devices is one radio message that the hub does not
  route through the timers. A device that reports its state still cancels through its own report; one
  that does not keeps the timer, which later sends an Off that does nothing.
- A hand switch-off while a **Turn on in** is still waiting: the stop belongs to the coming run,
  so it stays.
- Someone turning the device on by hand before the start: the start stays, and the hub sends On again
  at the time, which changes nothing.

A device removed with "hard" (a full wipe) loses its timers. One that leaves the network, even to
rejoin at once, or a plain (soft) remove, loses only its waiting starts: its waiting Offs still go
out, so it is not left on.

## When the device does not answer

When a time comes, the hub sends the On or Off and then waits for the device to report the new
state. If it does not, the hub sends the same command again up to 3 times, after 15 seconds, 60
seconds and 5 minutes, then gives up with a warning in the hub's log. An On or Off sent twice is
harmless.

The resends stop early when:

- the device reports the state the hub asked for;
- someone else switches that channel on or off through ZHAC;
- for an On: the device reports "off" more than 10 seconds after the hub's On. The hub may insist
  on an Off, but it never fights a person to keep a device on. An "on" report does not end the
  resends of an Off, because a relay that missed the Off keeps reporting "on";
- the hub cannot find the device any more.

**Cancel** does not recall a command already sent; its resends run on until one of the above.

## After a restart or an update

The hub saves its timers in its flash and carries them on when it is back. It waits up to a minute
for the Zigbee network and up to about 2 minutes in all for the clock (network time), then settles
each timer:

| Where the timer stood | What the hub does |
|---|---|
| Off still ahead | Waits for it. |
| Off passed while the hub was away | Sends the Off at once. |
| Start passed, its off still ahead | Starts at once; the off keeps its time. |
| Start passed, no off or the off passed too | Drops the start. |
| Start still ahead | Waits for it. |
| The hub has no clock yet | Drops every start, sends every off at once. |

The rule behind it: a late Off is better than a device left on, and an unexpected late start is
worse than a missed one. A command that was being resent when the hub went down is sent again; a
stale On is dropped.

An "On for" is in the hub's flash before the device is switched on, so a restart right after it
still brings the Off. If the hub cannot save it, it switches nothing on and answers "the hub could
not save the timer: nothing sent, try again". A timer you set while the hub is still waiting after
a restart runs on time; only the saved timers wait for the clock.

## Which devices get timers

- Zigbee devices with a plain on / off switch (the `state` value) that are powered from the mains, and
  those whose power source is not known (the hub treats them as mains). Plugs, relays, in-wall
  switches and lights. A relay that switches a fan or a heater gets timers.
- Not a fan controller with its own fan on / off or speed (it shows up as a **fan** in Home Assistant,
  and its switch is not a plain `state`). On a fan with a light, the light gets timers; the fan part
  does not.
- A switch with several channels gets the timers per channel. Tuya multi-channel switches are
  included.
- Not battery devices: a sleeping device hears an Off only when it wakes, so a timer would be late.
- Not the hub's own outputs (Hub I/O, [GPIO.md](GPIO.md)) yet.
- The ZHAC Cloud apps have no timer controls yet.

The device page's **States** and **Commands** tabs do not list the timer keys; the **Timers** tab does.

## The keys

Every client uses the same keys, written like any device value. For a single-channel device:

| Key | Write / read | Value |
|---|---|---|
| `on_for` | write | minutes, 1 to 1440; `0` cancels both timers |
| `on_in` | write | minutes, 1 to 1440; `0` cancels the start |
| `off_in` | write | minutes, 1 to 1440; `0` cancels the stop |
| `on_at` | read | when the waiting start happens |
| `off_at` | read | when the waiting stop happens |

The write keys are never published back. `on_at` and `off_at` are times in ISO 8601, UTC:
`2026-12-03T14:32:00Z`. The hub publishes them when a timer is set, cancelled or fires (not every
minute), so a client works out the countdown. Before the hub knows the time they read `unknown`;
when nothing is waiting they are `""` or missing, and both mean idle.

**A multi-channel switch** adds the channel's label to each key: the channel is the device's
`state_<label>` value, and its timer keys are `on_for_<label>`, `on_in_<label>`, `off_in_<label>`,
`on_at_<label>` and `off_at_<label>`. Channel `state_l1` gets `on_for_l1`, `off_at_l1` and so on. The
WebSocket `device.get` lists the channels with timers in its `timers` field
([WS_API.md](WS_API.md#devices)). Keys are at most 27 characters long, so a channel whose label is
longer than 20 characters gets no timers.

## Examples

The device page: press **30** under **On for**.

A rule, on the device `fan`:

```
zigbee.set fan on_for 30
zigbee.set fan on_in 60
zigbee.set fan off_in 90
```

The first turns it on for 30 minutes. The other two, in one rule, start it in 60 minutes and stop it
in 90 ([RULES_DSL.md](RULES_DSL.md)).

A Lua script ([LUA_API.md](LUA_API.md)); it returns `false` if the hub refused the timer:

```lua
zhac.set_attr("<IEEE>", "off_in", 45)
```

MQTT, payload `30` for 30 minutes ([MQTT_API.md](MQTT_API.md)):

```sh
mosquitto_pub -h broker.local -t 'zhac/devices/<IEEE>/off_in/set' -m '30'
```

REST ([REST_API.md](REST_API.md#post-apideviceattrset)) and WebSocket (`device.attr.set`):

```json
{ "ieee": "<IEEE>", "key": "on_for", "value": 30 }
```

Home Assistant: the device gets the numbers "On for", "On in" and "Off in", and the timestamps
"On at" and "Off at" ([HOME_ASSISTANT.md](HOME_ASSISTANT.md)).

## Limits

- Whole minutes, 1 to 1440; no seconds, and no times of day. For "every evening at 19:00", use a
  rule.
- One start and one stop per channel, 32 timers in the hub.
- The hub checks the timers once a second.
- A refused timer (the order, a full table, a value out of range) changes nothing.

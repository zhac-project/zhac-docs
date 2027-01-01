# ZHAC Rules DSL Reference

The Rules DSL lets you define event-driven automations without writing a Lua script. Rules are stored on P4 and evaluated in real-time as device attributes change, cron timers fire, or custom events arrive. When declarative rules aren't enough, a rule can invoke a named Lua script via the `script.run` action — see `docs/LUA_API.md` for the scripting reference.

> **What changed for existing rules (2026-09).** A device-attribute rule now fires when the value
> **changes**, not on every report. `ON door#contact=1 DO …` runs when the door opens, and no
> longer again each time the sensor repeats "open" as a heartbeat (a Tuya contact sensor does so
> about every 4 hours, and used to switch a socket on by itself). A reboot, saving or editing a
> rule, or renaming a device no longer fires anything either. Buttons and other event-like
> attributes (`action`, `click`, `event`, `scene`) still fire on every press, and time, event,
> timer, MQTT and boot triggers work as before. Check the rules that relied on repeats:
>
> - A motion rule that restarts a timer (`ON sensor#occupancy=1 DO … ; timer 1 300000 ENDON`)
>   now starts it when motion **begins**: a sensor repeating `occupancy=1` while you stay in the
>   room no longer extends it. Switch the light off a few minutes after the motion **stops**
>   instead ([example](#motion-sensor--light-on-off-5-minutes-after-the-motion-stops); the
>   Rules page recipe builds it), or let the light follow the sensor:
>   `ON sensor#occupancy DO zigbee.set light state %value% ENDON`.
> - Motion sensors that never report "no motion" themselves (Aqara/Xiaomi PIRs, Tuya TS0202_1
>   and SM0202, Bitron, Konke, Hive, …: the ones zigbee2mqtt gives the `occupancy_timeout`
>   option) now get the hub's **no motion interval** by default: the hub reports
>   `occupancy=0` 90 s after the last motion (Aqara RTCGQ12LM, RTCGQ13LM, RTCGQ15LM: 62 s;
>   RTCGQ14LM: 32 s), as zigbee2mqtt does. Change it per device under Devices → the sensor →
>   Options → "No motion interval" (0 = never). Other sensors report "no motion" themselves.
> - A threshold rule such as `#temperature>2800 DO publish …` publishes once when the
>   temperature crosses 28.00, not with every report above it. Use a bare `#temperature`
>   trigger to act on every change of value.
> - `timer <n> 0` now **stops** timer n (it used to fire it at once), and runs of timer and
>   cron rules are logged at DEBUG.
> - A number with a decimal point in a trigger is now in **real units**: `#temperature>25.5`
>   is 25.5 °C. It used to be rounded to a whole number and compared with the stored ×100
>   value (26 against 2340 for 23.40 °C), so such a rule fired at once and never again.
>   Whole numbers keep their meaning (`#temperature>2500` is still 25.00 °C). See
>   [Device attribute change](#device-attribute-change).
>
> See [When device rules fire](#when-device-rules-fire) for the exact rules and
> [Rule status and "Run now"](#rule-status-and-run-now) for how to check what a rule did.

---

## Syntax

```
ON <trigger> [FOR <time>] [IF <condition> [AND|OR <condition> ...]] DO <action> [; <action> ...] ENDON
```

- What follows `ON` is the **trigger**: what starts the rule.
- `FOR` and `IF` may be left out; with both, `FOR` comes first. See [Hold time and conditions](#hold-time-and-conditions).
- Everything between `DO` and `ENDON` is one or more **actions**, separated by `;`.
- Maximum **4 actions** per rule.
- Whitespace around tokens is ignored.
- **One rule per entry.** A second `ON … ENDON`, a comment or any other text after `ENDON` is refused; a
  save used to take it and run only the first rule.

---

## Triggers

### Device attribute change

```
ON <device_ref>#<attr>[<op><value>] DO ... ENDON
```

Fires when a Zigbee device's attribute **changes** — see
[When device rules fire](#when-device-rules-fire). `device_ref` is either a friendly name or an IEEE address string (`0x001234567890ABCD`).

The value after the operator is a number (`=1`, `>25.5`) or, for text values such as a
button's `action` or a thermostat's `system_mode`, a string in **double quotes**
(`#action="single"`). An unquoted word is read as a number and the rule is rejected with
`invalid numeric literal '…': text goes in double quotes`.

A number's meaning depends on whether it has a decimal point:

- **With a decimal point, it is in real units.** `#temperature>25.5` is 25.5 °C,
  `#temperature<-3.5` is -3.5 °C and `#brightness>99.5` holds at brightness 100. Use this
  form. The hub keeps a decimal reading (temperature, humidity, power, …) as its value ×100
  and scales the number the same way before comparing, so only two decimal places count.
  The limit is ±21474836.47; a larger number is rejected with `decimal literal '…' out of
  range`.
- **Without a decimal point, it is the stored value as is.** For a whole-number attribute
  (`#brightness>200`, `#contact=1`) that is the reading itself. For a decimal reading, it is
  the value ×100: `#temperature>2500` means 25.00 °C, and `#temperature>25` means 0.25 °C.
  This older form works exactly as before, so existing rules need no change;
  `#temperature>25.0` and `#temperature>2500` are the same rule.

| Operator | Meaning |
|----------|---------|
| `=` | equal |
| `!=` | not equal |
| `<` | less than |
| `>` | greater than |
| `<=` | less than or equal |
| `>=` | greater than or equal |
| *(none)* | any value change |

```
ON kitchen switch#action="single" DO zigbee.set kitchen_light state 1 ENDON
ON 0x001234567890ABCD#temperature>25.5 DO publish home/alert hot ENDON
ON door sensor#contact DO event motion ENDON
```

#### When device rules fire

The hub remembers, per rule, the last value of the trigger attribute and whether the comparison
held for it. A report that changes nothing does not fire the rule.

| Trigger | Fires when |
|---------|------------|
| `#attr` with a comparison (`=`, `!=`, `>`, `<`, `>=`, `<=`) | the comparison goes from not holding to holding. It does not fire again while it keeps holding, and fires again after it stopped holding in between (`>2500`: 2400 no, 2600 **yes**, 2700 no, 2400 no, 2600 **yes**). |
| bare `#attr` (no comparison) | the value differs from the last one (`contact` 1 **yes**, 1 no, 0 **yes**, 0 no, 1 **yes**). `%value%` is the new value. |
| `#action`, `#click`, `#event`, `#scene`, with or without a comparison | **every** report that matches: these attributes are events (a button press, a cube shake), not state. `ON cube#action="shake"` fires on every shake. |
| bare `ON <device>` (wildcard, below) | every report of any attribute, as before. |

Where the memory comes from:

- **An attribute with no known value is "unknown"**: the first report that matches fires. This
  is the case for a new rule on a device that has never reported that attribute.
- **Boot.** The hub restores each device's last reported values when it starts (the values the
  web UI shows), and every rule starts from them. The first report after a reboot that repeats
  the stored value does not fire; a real change does.
- **Saving, editing, enabling, renaming.** Whenever rules are (re)loaded (a rule saved, edited or
  enabled again, or every rule after a device rename), each rule starts again from the device's
  current value. Saving a rule while the door is open does not fire it; neither does an unrelated
  edit or a rename. When the hub has no stored value for the attribute (a device with more than
  32 attributes), an edited or reloaded rule keeps what it already knew.
- The memory is RAM only: nothing is written to flash on a report.

#### Wildcard: any attribute on a device

Omit the `#<attr>` suffix entirely to match **every** attribute change on
that device. Intended for handing off routing to a script:

```
ON kitchen_motion DO script.run "kitchen_motion" ENDON
ON 0x001234567890ABCD DO script.run "router" ENDON
```

The Lua handler receives the full event context in its single table
argument (`ev.key`, `ev.value`, `ev.int_val`, `ev.cluster`, `ev.attr_id`,
`ev.ieee`, etc.) and can dispatch however it wants — see
[LUA_API.md](LUA_API.md#4-triggers) for the exact shape. The wildcard fires on
**every** report, repeats included: the script decides what counts as a change.

### System boot

```
ON System#Boot DO ... ENDON
```

Fires once when P4 starts up.

```
ON System#Boot DO zigbee.set all_lights state 0 ENDON
```

### Cron timer

```
ON Time#Cron=<expr> DO ... ENDON
```

`<expr>` is a cron expression: `sec min hour mday month wday` (five fields, without `sec`, run at second 0).

A field is a number, `*` (any), a range `1-5`, a step `*/10` or `8-18/2`, or a list of numbers and ranges
separated by commas. The weekday is 0-6 with **Sunday 0**, not 7. Names (`MON`, `@daily`) are not known. A save refuses a schedule the hub
cannot read.

```
ON Time#Cron=0 0 7 * * 1-5 DO zigbee.set bedroom_blinds position 100 ENDON
ON Time#Cron=0 30 22 * * * DO zigbee.set all_lights state 0 ENDON
```

Schedules are local time. In the night the clocks change, a rule in the hour that is skipped does not run and
one in the hour that comes twice runs twice: put what must run exactly once outside 02:00-04:00.

Schedules follow the hub's clock, and no ZHAC board has a battery-backed one: the hub sets it
from the internet (`pool.ntp.org`) after it gets an address. Until then, scheduled rules and
Lua cron handlers wait rather than fire at the wrong time, and the Rules page says so. A hub
with no internet access can be pointed at a time server on that network (Settings, Time), which
is the only way its clock returns after a power cut on its own; otherwise it takes the time
from the browser that opens its web UI, and needs that again after every power cut. All other
triggers work without the clock.

### Sunrise and sunset

```
ON Time#Sunrise[+<minutes>|-<minutes>] DO ... ENDON
ON Time#Sunset[+<minutes>|-<minutes>] DO ... ENDON
```

Fires once a day at that minute, or up to 720 minutes before (`-`) or after (`+`) it. `Time#Sunset - 30` with spaces is the same.

```
ON Time#Sunset DO zigbee.set porch_light state 1 ENDON
ON Time#Sunrise+15 DO zigbee.set porch_light state 0 ENDON
ON Time#Sunset-30 DO zigbee.set bedroom_blinds position 0 ENDON
```

The hub works the times out itself, without internet, from its clock and the location in **Settings › Time**. With no
location, or before the clock is set, these rules wait, and the Rules page says so about the location. The times are for a flat horizon
and good to about three minutes up to 60° north or south; nearer the poles the error grows. On days when the sun does not
rise or set, the rules do not run.

A hub that is off or restarting in that minute misses it, like a `Time#Cron` rule.

### Named event

```
ON Event#<name> DO ... ENDON
```

Reacts to an event fired by `zhac.event(name)` from a Lua script or another rule's `event` action.

```
ON Event#motion_detected DO zigbee.set hallway_light state 1 ENDON
```

An event from a neighbour hub has that hub's name in front: `ON Event#house_a/gate_open` fires on `gate_open` from the
hub `house_a`, and `ON Event#*/gate_open` on the same event from any neighbour hub. See
[`hub.event`](#hubevent-hub-event).

### Timer

```
ON Rules#Timer=<n> DO ... ENDON
```

Fires when timer `n` expires (set via the `timer` action). `n` is a timer index (1–8). A restart of the hub
loses a running timer: see [`timer`](#timer-index-ms).

```
ON Rules#Timer=1 DO zigbee.set hallway_light state 0 ENDON
```

### MQTT topic

```
ON Mqtt#<topic> DO ... ENDON
```

Fires when a message is received on the given MQTT topic. The topic is matched exactly, root
included, and the hub only receives topics under its root (`zhac/…` by default) — see
[MQTT_API.md](MQTT_API.md#your-own-messages-rules-and-lua).

```
ON Mqtt#zhac/home/alarm DO zigbee.set siren state 1 ENDON
```

The trigger takes the topic only: no comparison (`Mqtt#zhac/mode="away"` is refused), no `+` or `#`. The message is `%value%` in
the actions. To act on one message and not on another, compare it in a [script](LUA_API.md) (`zhac.on_mqtt`), or hand it to
a [home mode](HOME_MODES.md) and let a second rule ask for the value:

```
ON Mqtt#zhac/mode   DO zigbee.set Home mode %value%       ENDON
ON Home#mode="away" DO zigbee.set living_light state 0    ENDON
```

### Device offline

```
ON Offline#<device_ref> DO ... ENDON
```

Fires when a device goes offline: a mains device (a router, or one on single-phase mains) that has
sent nothing for an hour and leaves the hub's availability ping unanswered, or a battery device that
has sent nothing for 48 hours. The hub pings a device that keeps its receiver on after `ZHAC_PING_S`
seconds without a message from it (10 minutes by default, as zigbee2mqtt), then less and less often
while it stays silent; battery devices are not pinged. A command the device did not take, followed
by an address lookup nobody answered, counts as an unanswered ping. It fires once per silence, and
the device is offline until its next message. The clocks start again when the hub reboots; with
`ZHAC_PING_S` = 0 it never fires. `<device_ref>` is an IEEE address or a friendly name, as in a
device trigger; there is no `#<attr>`. `%value%` is empty.

```
ON Offline#kitchen_plug DO publish home/alert kitchen_plug_offline ENDON
```

---

## Hold time and conditions

The trigger says **when** the hub looks at a rule. `FOR` and `IF` say whether the rule then runs.

### `FOR <time>`: the trigger must hold that long

```
ON fridge_door#contact=0 FOR 2m DO sound.play chime ENDON
ON washer#power<5.0 FOR 5m DO publish home/washer done ENDON
```

The rule runs once the comparison has held for that time without a break. A value that changes back earlier stops the
count, and nothing runs. After the rule ran, the comparison must stop holding before it can run again.

- The time is a whole number with `s`, `m` or `h`, up to 24 hours: `30s`, `10m`, `2h`.
- `FOR` needs a device trigger with a comparison. It does not go with `action`, `click`, `event` and `scene`, which are
  moments, or with triggers that are no device value.
- `%value%` in the actions is the value at the moment the rule runs.
- The count is not kept over a restart. When the comparison holds at the start, the hub counts from zero, so a rule that ran
  before may run once more. The same goes for a new rule, one whose trigger or time was changed, and one switched off and on.
- While the count runs, the Rules page says so (`waiting`).

### `IF <condition>`: ask about something else

```
ON hall_motion#occupancy=1 IF Time#Sunset..Sunrise DO zigbee.set hall_light state 1 ENDON
ON front_door#contact=0 IF Home#mode="away" OR Home#mode="night" DO sound.play siren ENDON
ON Time#Cron=0 30 6 * * * IF Time#Days=1-5 AND workroom#temperature<19.0 DO zigbee.set heater state 1 ENDON
```

The conditions are read at the moment the rule would run (with `FOR`, at the end of the count). When they do not hold, the
rule does not run, and it does not run later either: a condition that becomes true starts nothing by itself.

| Condition | Holds |
|---|---|
| `<device>#<attribute><comparison>` | while the last value the hub knows compares so. Numbers and text are written as in a [trigger](#device-attribute-change): `=1`, `>25.5`, `="away"`. With no known value it does not hold, `!=` included. |
| `Time#22:00..06:00` | from the first time up to the second, over midnight here. The first minute belongs to it, the last does not. |
| `Time#Sunset..Sunrise`, `Time#Sunset-30..23:00` | the same with the sun; up to 720 minutes before or after it. Needs the location in **Settings › Time**. |
| `Time#Days=1-5` | on these weekdays, as in a schedule: `1-5`, `0,6`. Sunday is 0. |

- Up to 4 conditions, joined with all `AND` or with all `OR`. There are no parentheses: write two rules.
- Time conditions do not hold before the hub's clock is set, and sun conditions not without a location. On days when the sun
  does not rise, `Sunset..Sunrise` holds all day; when it does not set, `Sunrise..Sunset` does; no other sun range holds then.
- When a sun time makes the first end later than the second on that day, as `17:00..Sunset` in winter, the range is empty that
  day. A range crosses midnight when it does so with the sun at 6:00 and 18:00 and goes back by four hours or more:
  `Sunset..Sunrise`, `Sunset..13:00` and `22:00..Sunrise` do, `17:00..Sunset` and `Sunset..17:00` stay within the day.
- A device whose name holds ` IF `, or ` FOR ` before a number (`Lamp FOR 2`), must be written with its address in a trigger.
- **Run now** ignores `FOR` and `IF`.

The state of the whole home, such as `Home#mode`, comes from **Settings › Home modes**: see [HOME_MODES.md](HOME_MODES.md).

An older firmware does not know these words. After going back to one, rules with `FOR` or `IF` do not run there, rather than
running without their condition; they are still stored for the way forward.

---

## Actions

Multiple actions are separated by `;`. Maximum 4 per rule.

### `zigbee.set <device_ref> <key> <value>`

Set a device attribute by semantic key name.

- `device_ref`: friendly name or IEEE address string. **Single token, no quotes** — action
  arguments split on spaces and quotes are not stripped, so a name containing spaces cannot
  be used here; rename the device (e.g. `kitchen_light`) or use its IEEE address. (Trigger
  device names before `#` *may* contain spaces.)
- `key`: `state`, `brightness`, `color`, `color_temp`, `hue`, `saturation`, or any registered attribute name
  (up to 47 characters; a longer key is rejected at save time with "attr key too long"). A light
  fades by the device's `transition` option, which a rule cannot override; the move and step keys
  (`brightness_move`, …) are in [LIGHTS.md](LIGHTS.md). A device with a plain on / off `state` that is not battery-powered
  also takes the hub's timer keys `on_for`, `on_in` and `off_in` (minutes, `0` cancels; the hub
  implements them, not the device), see [TIMERS.md](TIMERS.md)
- `value`: integer literal, a decimal literal such as `21.5` (the device's converter scales
  it — a thermostat setpoint goes out as 2150, a Tuya datapoint with divisor 10 as 215; a
  converter that only takes integers refuses it and the log says "no tz converter"),
  `%value%` (the trigger value), or a `%value%` expression — see
  [Value substitution & expressions](#value-substitution--expressions). Note that
  `%value%` of a decimal attribute is the raw ×100 integer, so `zigbee.set valve
  current_heating_setpoint 21.5` is what you write by hand, not `2150`.
  Anything that is not a number goes out as **text**: an option of a choice setting
  (`effect blink`, `alarm_state armed_away`) or an IAS WD siren's `warning` as
  `mode[,level[,strobe[,duration]]]` (`burglar,high,1,180`; left-out fields default to
  emergency, medium, strobe on, 10 s; `stop` stops). Before 2026-11 such a word was sent as 0.
  `on` / `off` / `true` / `false`, in any case, are 1 / 0, as in cloud-made rules. A value is at
  most 95 characters (`police_panic,high,1,60` fits); a rule with a longer one is refused when it
  is saved. The colour and white values of a light (`rgb(255,180,0)`, `#FFB400`, `2700K`, `warm`)
  are described under [Light colour and white](#light-colour-and-white).

```
zigbee.set kitchen_light state 1
zigbee.set 0x001234567890ABCD brightness 128
zigbee.set radiator_valve current_heating_setpoint 21.5
zigbee.set led_strip effect blink
zigbee.set hall_siren warning burglar,high,1,180
zigbee.set Alarm alarm_state armed_away
zigbee.set fan on_for 30
zigbee.set fan on_in 60
zigbee.set fan off_in 90
zigbee.set led_strip color rgb(255,180,0)
zigbee.set led_strip color #FFB400
zigbee.set led_strip color_temp warm
zigbee.set led_strip color_temp 2700K
```

`on_for 30` switches `fan` on now and off after 30 minutes; `on_in 60` and `off_in 90`, in one rule,
start it in 60 minutes and stop it in 90. A timer the hub refuses (the off before the on, 32 timers
in use) is logged and changes nothing.

The hub's alarm panel is the device `Alarm`; [ALARM.md](ALARM.md#your-own-reactions) has
rules that react to it (`ON Alarm#alarm_state="triggered"`, `ON Event#alarm_triggered`,
`ON Event#alarm_arm_failed`) and arm it.

#### Light colour and white

`color` and `color_temp` take readable values, in a rule as well as in
[Lua](LUA_API.md#54-zhacset_attrieee_hex-key-value) and [MQTT](MQTT_API.md#controlling-devices):

| Key | Value | Meaning |
|-----|-------|---------|
| `color` | `rgb(255,180,0)` | Red, green and blue, whole numbers 0-255 each. `rgb` in any case; spaces after `(`, around the commas and before `)` are allowed in a rule (`rgb( 255 , 180 , 0 )`). |
| `color` | `#FFB400` | Six hex digits, either case. Always write the `#`: a value of only digits, such as `800000`, is read as a number and refused. |
| `color_temp` | `370` | Mireds, as before. |
| `color_temp` | `2700K` | Kelvin (`K` or `k`), converted to mireds. A ZHAC addition. |
| `color_temp` | `coolest`, `cool`, `neutral`, `warm`, `warmest` | zigbee2mqtt's presets, written in lower case with no spaces around: `cool` is 250 mireds, `neutral` 370, `warm` 454; `coolest` and `warmest` are the two ends of the light's own range (a light that does not declare a range refuses them). |

- A colour is converted like zigbee2mqtt does it (to CIE xy; a light that only takes hue and
  saturation gets those). The brightness is not changed. Black (`rgb(0,0,0)`) is refused: switch the
  light off with `state 0`.
- A white value is cut to the light's colour temperature range, as a number of mireds is: on a strip
  whose warmest white is 370 mireds, `warm` sends 370.
- A malformed value (`rgb(256,0,0)`, `rgb(1,2)`, `#FFB4`, `0K`, `warmish`) is refused and nothing is
  sent; it is never rounded or cut to something that looks right.
- `%value%` is not allowed inside `rgb( … )`: a rule that has it is refused when it is saved.
- Colour and white are separate modes on a light that has both (RGBCW): the last command wins.

An evening scene: at 20:00 the strip goes warm white at about 80 % (`brightness` is a level, 0-254).

```
ON Time#Cron=0 0 20 * * * DO zigbee.set strip color_temp warm ; zigbee.set strip brightness 204 ENDON
```

### `zigbee.toggle <device_ref> <key>`

Read the current shadow value for `key` on the named device and send the inverted binary value. Only meaningful for binary attributes (e.g. `state`, `on_off`): if the shadow value is `0` it sends `1`, and vice versa. If the attribute is absent from the shadow cache, or its value is not `0` or `1`, the action logs a warning and no-ops rather than guessing.

- `device_ref`: friendly name or IEEE address string — same rule as `zigbee.set`:
  single token, no quotes
- `key`: binary attribute name (e.g. `state`)

```
zigbee.toggle kitchen_light state
zigbee.toggle 0x001234567890ABCD on_off
```

```
ON kitchen switch#action="single" DO zigbee.toggle kitchen_light state ENDON
```

### `gpio.set <pin> <value>`, `gpio.toggle <pin>`, `pwm.set <pin> <duty>`

Drive a pin configured on the hub page (Settings › I/O). `pin` is the configured name or the GPIO number;
a pin that is not configured, or configured in another mode, is refused when the rule is saved.

- `gpio.set <pin> <value>`: `out` pins. `value` is `on|off|1|0|true|false|high|low`, or `%value%` / an expression (non-zero = on). `high`/`low` mean on/off; the pin's `invert` setting applies.
- `gpio.toggle <pin>`: flip an `out` pin.
- `pwm.set <pin> <duty>`: `pwm` pins. `duty` is 0-100 (decimal allowed) or `%value%` / an expression; clamped to 0-100.

```
gpio.set relay on
gpio.toggle relay
pwm.set fan 40
```

Inputs and ADC pins are triggers like any attribute of the Hub I/O device:

```
ON Hub I/O#button=1 DO gpio.toggle relay ENDON
```

### `strip.set <pin> <#RRGGBB> [<brightness>]`, `strip.off <pin>`

Light a WS281x strip configured as a `strip` pin (Settings › I/O, see [GPIO.md](GPIO.md)). `pin` is the
configured name or the GPIO number. A pin that is not configured, or is configured in another mode, is
refused when the rule is saved, and the answer names the strips there are.

- `strip.set <pin> <#RRGGBB> [<brightness>]`: fills the whole strip, every configured LED, with one colour.
  The colour is `#` and six hex digits, upper or lower case, written out: `%value%` and expressions are not
  accepted. `brightness` is 0-100 (default 100) and scales the colour.
- `strip.off <pin>`: turns every LED off.

```
strip.set hall #FF0000
strip.set hall #ff8800 40
strip.off hall
```

```
ON Event#alarm_triggered_away DO strip.set hall #FF0000 ENDON
ON Event#alarm_disarmed_away DO strip.off hall ENDON
```

A rule colours the whole strip only. For a colour per LED, use Lua's [`zhac.ws_write`](LUA_API.md#521-zhacws_writepin-colors--true--nil-err).

### `sound.play <name> [<volume>] [loop]`, `sound.stop [<name>]`

Play a generated sound on the hub's speaker, see [SOUND.md](SOUND.md) for the boards, the sounds and the
volume rules.

- `sound.play <name> [<volume>] [loop]`: `name` is one of the 16 built-in sounds (`beep`, `double_beep`,
  `triple_beep`, `chime`, `doorbell`, `westminster`, `notify`, `success`, `error`, `warning`, `armed`,
  `disarmed`, `alarm`, `siren`, `fire`, `co`). `volume` is a whole number 0-100, without it the hub's default
  volume; the hub never plays louder than 70. `loop` repeats the sound until a `sound.stop`, another sound or
  10 minutes; it comes last, and only `beep`, `double_beep`, `triple_beep`, `warning`, `alarm`, `siren`,
  `fire` and `co` can loop.
- `sound.stop [<name>]`: without a name stops whatever plays; with a name stops only if that sound is
  playing.

```
sound.play westminster
sound.play beep 60 loop
sound.stop beep
```

```
ON Mqtt#zhac/home/doorbell DO sound.play westminster ENDON
ON Event#alarm_pending_away DO sound.play beep 60 loop ENDON
ON Event#alarm_disarmed_away DO sound.stop beep ENDON
```

The hub refuses the rule when it is saved if:

- the sound does not exist (`unknown sound, use: beep,double_beep,…` with every name),
- `loop` is asked of a sound that cannot (`<name> cannot loop, loopable: …`),
- the volume is not 0-100 (`sound.play: volume must be 0-100`),
- the hub has no speaker (`no speaker on this hub`), or its speaker did not start (`speaker off: <why>`).

When the rule runs, a muted hub plays nothing and the rule is not in error. A normal sound asked while an
urgent one (`alarm`, `siren`, `fire`, `co`) plays is refused, and the rule's last skip reads
`action_error:sound.play`. [SOUND.md](SOUND.md#exit-and-entry-beeps-for-an-alarm-profile) has ready rules
for exit and entry beeps.

### `publish <topic> <payload>`

Publish to MQTT. `topic` and `payload` are space-delimited tokens (no spaces within each);
the payload may also be a `%value%` expression (spaces allowed inside the expression) — see
[Value substitution & expressions](#value-substitution--expressions).

```
publish home/status online
publish home/temp 22
publish home/temp/c %value%/100
```

The topic is under the hub's root topic: `publish home/status online` goes out as `zhac/home/status`. A leading `/` leaves the
root out: `publish /home/status online` goes out as `home/status`.

### `http.get <url>`, `http.post <url> [<body>]`

Send a request to a server, for example a device or a home server on your network.

```
ON Event#gate_open     DO http.get http://192.168.1.60/relay/0?turn=on ENDON
ON door#contact        DO http.post http://nas.lan:8080/hook {"door": "%value%"} ENDON
ON Mqtt#zhac/note      DO http.post https://example.com/log?from=hub %value% ENDON
```

- The host has to be on the list in **Settings › Misc** (`http_allow`, empty on a new hub); a rule with another host is not
  saved, and a rule whose host was taken off the list later fails when it runs.
- `url` is `http://` or `https://`, a name or an IPv4 address, at most 255 characters, no spaces and no `user:password@`. For
  https the hub checks the server's certificate against the public authorities.
- `body` is the rest of the action as it is written, spaces included, up to the next `;` or `ENDON`, so it can hold neither.
  It is sent as JSON when it starts with `{` or `[`, else as plain text.
- `%value%` in either is replaced by the trigger value: percent-encoded in the address, escaped for a string in a JSON body, as it
  is in other text. Expressions such as `%value%/100` are not worked out here.
- The rule does not wait for the answer and cannot use it; a script can, see `zhac.http_get` in
  [LUA_API.md](LUA_API.md#528-zhachttp_geturl--opts--status-body-err). The hub gives up after 10 seconds and does not try again. A request that found no
  server, or an answer of 400 or more, is a line in the log with the host only, never the address or the body.
- One request runs at a time and four more can wait; one more is dropped, and the rule's last skip reads `action_error:http.get`.
- A redirect of `http.get` is followed up to three times, only to hosts on the list and never from https to http. A `http.post` is not sent
  on.

### Value substitution & expressions

The `<value>` of `zigbee.set` and the `<payload>` of `publish` accept, besides a literal:

- **`%value%`** — the raw trigger value, passed through. For a `Mqtt#` trigger this is the
  message payload; for a device trigger it is the reported value as an integer.
- **An integer expression over `%value%`** — evaluated when the rule fires:

```
ON motion#occupancy   DO zigbee.set lamp state %value%               ENDON
ON door#contact       DO zigbee.set lamp state !%value%              ENDON
ON sensor#illuminance DO zigbee.set lamp brightness %value%/4        ENDON
ON sensor#lux         DO zigbee.set lamp brightness (%value%*10)/3+5 ENDON
ON room#temperature   DO publish home/temp/c %value%/100             ENDON
```

The first passes the value through, the second inverts it (open = 1 → off), the third and fourth scale it, the
last turns the ×100 value into whole degrees.

Expression rules:

- Operators `+ - * / %` (integer, C precedence), parentheses, unary `-` and `!`
  (`!` maps `0 → 1`, anything else `→ 0`). One variable: `%value%`. Spaces are allowed.
- All arithmetic is 32-bit integer; overflow clamps, division truncates. Float attributes
  (e.g. `temperature`) reach rules as the value ×100, so `%value%/100` yields whole units.
- Limits (rule is rejected on save if exceeded): expression ≤ 48 characters,
  ≤ 12 operations, parentheses ≤ 6 deep. Division by a literal `0` is rejected on save.
- If the divisor evaluates to `0` at fire time, or the trigger value is not numeric
  (a string attribute), the action is **skipped** with a warning — nothing is sent.
- Expressions are compiled once when the rule is saved; evaluation per fire is a few
  integer operations.

### `event <name>`

Fire a named event on the internal bus. Triggers rules with `ON Event#<name>`.

```
event lights_off
```

### `hub.event <hub> <event>`

Send an event to another ZHAC hub in the same network. There it fires `ON Event#<this hub>/<event>`. `<hub>` is a name from
**Settings › Neighbour hubs**, or `*` for every other hub of the group. How to set the hubs up, and what happens when one does
not answer: [HUBS.md](HUBS.md).

```
hub.event house_b gate_open
hub.event * fire
```

Both words are needed, and the hub must be in the list when the rule is saved. The action does not wait for the other hub: it
fails (`action_error:hub.event`) when the event could not be sent off at all, while an event that nobody confirmed within
10 seconds is a warning in the log. A rule started by a neighbour's event, directly or through `event`, cannot
send to `*`.

### `timer <index> <ms>`

Set a countdown timer. When it expires, fires `ON Rules#Timer=<index>`. Setting a timer that
is already counting starts it again with the new time. `<ms>` = `0` **stops** the timer
without firing it, as Tasmota's `RuleTimer<n> 0` does (stopping a timer that is not counting
does nothing). The eight timers (1–8) are shared by all rules. `<ms>` is digits only, up to 4294967295 (about
49 days).

**A restart of the hub (an update, a power cut) loses a running timer**, and what it was to switch off stays
on. To switch a device off later, use its `off_in` key instead ([TIMERS.md](TIMERS.md)): the hub keeps that
one in flash.

```
timer 1 30000
timer 1 0
```

The first fires `ON Rules#Timer=1` after 30 seconds; the second stops it.

### `log <message>`

Write a message to the serial log (ESP-IDF INFO level).

```
log rule triggered OK
```

### `script.run <name>`

Invoke a stored Lua script by filename (no extension). The script is loaded from SPIFFS at `/scripts/<name>.lua`, run on the Lua `TaskLua` coroutine scheduler, and receives a single event table with `{value, key, ieee, cluster, attr_id, val_type, int_val, str_val}` — for attribute triggers the backend fills every field from the ZCL event; for non-attribute triggers (`System#Boot`, `Event#…`, `Rules#Timer=…`, `Time#Cron=…`, `Offline#…`) most fields are empty. See `docs/LUA_API.md` §4 for the full event shape.

- `<name>`: alphanumeric + `_` + `-`, up to 24 characters. Must match an uploaded script (see `docs/LUA_API.md`).

```
ON motion sensor#occupancy=1 DO script.run motion_hallway ENDON
```

Fire-and-forget: the rule action returns as soon as the run request is queued on `TaskLua`. A dropped request (queue full) logs a warning but does not fail the rule. See `docs/LUA_API.md` for the `zhac.*` API available inside scripts.

---

## Rule status and "Run now"

The hub keeps, per rule, in RAM (reset on reboot):

- **Last ran**: when the rule last ran, as epoch seconds once the hub's clock is set, else as
  seconds since boot;
- **Runs**: how many times it ran since boot;
- **Last skip**: why it last did not run, or which action failed when it ran:
  `unchanged` (a report of its trigger changed nothing), `condition_false` (a report did not
  match the comparison), `waiting` (the time after `FOR` is running), `if_false` (the trigger fired and
  the `IF` part did not hold) or `action_error:<action>` (for example `action_error:zigbee.set`: the
  device was not found or the command was not sent; `action_error:publish`: MQTT is off or not
  connected). A clean run clears it.

The Rules page shows them next to each rule and refreshes them every 5 seconds while it is
open. Its **Run now** button runs a rule's actions at once, as if the trigger had fired: the
comparison, `FOR` and `IF` are not checked, a disabled rule runs too, and `%value%` is the trigger attribute's
current value (empty for a trigger that is not a device attribute). Run now counts as a run and
leaves the rule's memory alone, so the next real change still fires it.

Every run writes one line to the log, which the Logs page shows. Runs of `Rules#Timer=` and
`Time#Cron=` rules are logged at DEBUG, so a rule every few seconds does not bury the log;
every other run, and every Run now, at INFO. The status counts all of them.

```
I (…) simple_rules: rule 'door open' fired (tuya_contact#contact=1)
I (…) simple_rules: rule 'door open' run now (tuya_contact#contact=1)
D (…) simple_rules: rule 'printer' fired (Time#Cron)          (DEBUG: hidden by default)
```

For clients: the WebSocket commands are `rules.status` (reply data
`[{"id", "last_fired", "runs", "last_skip", "ago"}]`, `ago` = seconds since the last run, present
when `runs` > 0) and `rule.run` `{"id"}` — see [WS_API.md](WS_API.md#rules). They exist on the
wired (S31, P4 + C6) firmware; the rule objects from `rule.list`, `GET /api/rules` and the
`rule.*` pushes carry none of these fields.

---

## Complete Examples

### Leaving the home

```
ON hall_button#action="double" DO zigbee.set Home mode away ENDON
ON Home#mode="away" DO zigbee.set living_light state 0 ; zigbee.set tv_plug state 0 ENDON
ON hall_motion#occupancy=1 IF Home#mode="away" DO publish home/alert motion ENDON
ON front_door#contact=0 IF Home#mode="away" AND Time#07:00..22:00 DO zigbee.set Home mode home ENDON
```

Four rules, saved one by one. `Home` is the device from **Settings › Home modes** ([HOME_MODES.md](HOME_MODES.md)).

### Motion sensor → light on, off 5 minutes after the motion stops

```
ON motion sensor#occupancy=1 DO zigbee.set hallway_light state 1 ; zigbee.set hallway_light off_in 0 ENDON
ON motion sensor#occupancy=0 DO zigbee.set hallway_light off_in 5 ENDON
```

These are two rules, each saved as its own entry. Each takes one change of `occupancy`: motion starts → light
on, and a waiting switch-off is cancelled; motion stops → the hub switches the light off in 5 minutes. A
sensor that never reports "no motion" itself gets `occupancy=0` from the hub's no motion interval (see "What
changed" at the top). `off_in` survives a restart of the hub; it needs a mains-powered light with a plain
on / off `state` ([TIMERS.md](TIMERS.md)). The Rules page's "Light on with motion" recipe builds these two
rules.

For anything else than switching a device off, a rule timer does it: `timer 1 300000` in the second rule,
`timer 1 0` in the first, and a third rule `ON Rules#Timer=1 DO … ENDON`. A restart loses that one.

The same with the hub's **no motion since** (wired hub; set Devices → the sensor → Options →
"No motion since (s)" to 300 first):

```
ON motion sensor#occupancy=1 DO zigbee.set hallway_light state 1 ENDON
ON motion sensor#no_occupancy_since=300 DO zigbee.set hallway_light state 0 ENDON
```

Once the sensor has reported "no motion", the hub sets the sensor's `no_occupancy_since` to 300
when 300 s pass without motion, and back to 0 on the next motion (zigbee2mqtt's
`no_occupancy_since` option). No rule timer, and the value shows on the device page. Counting
starts at the sensor's "no motion", so with a sensor that holds motion for 30 s the light goes
off about 330 s after the last movement.

### Door contact → MQTT alert

```
ON front door#contact=0 DO publish home/door opened ; log door opened ENDON
```

### Night mode at 22:00

```
ON Time#Cron=0 0 22 * * * DO zigbee.set living_room state 0 ; zigbee.set bedroom brightness 30 ENDON
```

### Chained events

```
ON kitchen switch#action="double" DO event all_lights_off ENDON
ON Event#all_lights_off DO zigbee.set kitchen state 0 ; zigbee.set living_room state 0 ENDON
```

---

## Constraints

| Limit | Value |
|-------|-------|
| Actions per rule | 4 |
| Conditions per rule | 4 |
| Hold time (`FOR`) | 1 second to 24 hours |
| Trigger length, without `FOR` and `IF` | 127 characters |
| Device name length | 29 characters, the longest name a device can have |
| Attribute key length | 47 characters |
| Cron expression length | 63 characters |
| Event name length | 63 characters in a trigger, 31 in `event`, 47 in `hub.event` |
| Hub name length | 15 characters |
| MQTT topic length | 63 characters in a trigger, 31 in `publish` |
| Timer indices | 1–8 |
| Rule DSL source length | 499 bytes |

---

## Error Codes

A rule that cannot run is not saved; the page, `POST /api/rules` and `rule.check` answer with the reason. The
common ones:

| Error | Cause |
|-------|-------|
| `rule must start with ON`, `missing DO`, `missing ENDON` | The rule's frame is not complete |
| `one rule per entry: remove what follows ENDON` | A second rule, a comment or other text after `ENDON` |
| `Time#Sunrise, Time#Sunset: +minutes or -minutes may follow, up to 720` | Something else behind the word, or more than 720 minutes |
| `host '…' is not allowed: add it in Settings > Misc` | `http.get` or `http.post` to a host that is not on the list |
| `invalid numeric literal '…': text goes in double quotes` | `Home#mode=away` instead of `Home#mode="away"` |
| `FOR goes before IF`, `FOR takes a number with s, m or h, up to 24h: FOR 10m`, `FOR needs a comparison that can last, …` | See [`FOR`](#for-time-the-trigger-must-hold-that-long) |
| `IF: condition missing`, `IF takes up to 4 conditions`, `IF: join the conditions with all AND or all OR`, `IF takes …` | See [`IF`](#if-condition-ask-about-something-else) |
| `IF: '…' is a moment and no state to compare` | A condition on `action`, `click`, `event` or `scene`: the hub keeps no value of them |
| `Time#<from>..<to>: …`, `Time#Days= takes weekdays …` | A time or a weekday in a form the hub does not know |
| `Mqtt# takes one exact topic, no comparison, …` | `Mqtt#zhac/mode="away"`, or `+` or `#` in the topic. See [MQTT topic](#mqtt-topic) |
| `bad schedule: …` | `Time#Cron=` with a field out of range, a name, or the wrong number of fields. Sunday is 0 |
| `Rules#Timer: the timer must be 1-8`, `timer: the timer must be 1-8` | Another timer number |
| `timer: the time must be in milliseconds, digits only` | `timer 1 5m`, or no time |
| `unexpected '…': names and values here are one word, without spaces` | A word too many in an action, most often a device name with a space: rename the device or use its IEEE address. Or text behind a trigger's value (`>25 C`) |
| `Event#: name missing`, `Mqtt#: name missing`, `event: name missing`, `publish: topic missing`, `zigbee.set: value missing`, `hub.event: event missing after '…'` | A part of the trigger or action was left out |
| `hub.event: no neighbour hub named '…'`, `hub.event: this hub is in no group …`, `hub.event: '…' is this hub: use event <name>` | The hub is not in the list of **Settings › Neighbour hubs** |

A rule saved by an older version that would be refused now stays stored and listed as it was.

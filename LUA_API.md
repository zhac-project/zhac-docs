# ZHAC Lua Scripting API Reference

This document describes the Lua scripting runtime shipped with ZHAC
firmware. It supersedes the retired Berry API reference — the Berry
engine was removed on 2026-04-21 (see `CHANGELOG.md`) and Lua is now
the only scripting runtime.

Source of truth: every function and behaviour below is grounded in
`zhac-components/components/lua_engine/` (zhac-components) and the hub firmware's
handlers: `zhac-wired-core/main/api_scripts.cpp` for REST,
`zhac-wired-core/main/ws_bridge.cpp` for WebSocket. When a feature is
scoped but not wired, that's called out explicitly.

---

## Table of contents

1. [Overview](#1-overview)
2. [Lifecycle](#2-lifecycle)
3. [Execution model](#3-execution-model)
4. [Triggers](#4-triggers)
5. [`zhac.*` module reference](#5-zhac-module-reference)
6. [Sandbox](#6-sandbox)
7. [Storage and size limits](#7-storage-and-size-limits)
8. [REST endpoints](#8-rest-endpoints)
9. [WebUI](#9-webui)
10. [Examples](#10-examples)
11. [Troubleshooting](#11-troubleshooting)
12. [Limitations and deferred features](#12-limitations-and-deferred-features)

---

## 1. Overview

The Lua engine is a sandboxed scripting runtime that lets you attach
custom logic to Zigbee attribute changes, cron schedules, MQTT
messages, firmware boot, and rule-dispatched script calls. It runs on
the hub next to the rules engine and the device shadow, with a
one-way link into them via the `zhac.*` module.

**Version.** PUC-Lua 5.5 (vendored via the
`georgik/lua ^5.5.0~7` ESP-IDF managed component — see
`zhac-components/components/lua_engine/idf_component.yml`).

**Guarantees.**

- **Sandboxed stdlib.** `io.*` is fully nil'd, dangerous `os.*`
  entries removed, filesystem loaders (`dofile`, `loadfile`,
  `package.path/cpath/loadlib/searchpath`) disabled. Bytecode load is
  blocked — all `require`/`load` paths use `mode="t"` (text only).
  See §6. Implementation: `zhac-components/components/lua_engine/src/lua_sandbox.c`.
- **Cooperative scheduling.** All Lua execution runs on one FreeRTOS
  task (`TaskLua`, priority 4, a 32 KB stack). Scripts yield
  via `zhac.sleep(ms)`; no preemption. Implementation:
  `zhac-components/components/lua_engine/src/lua_scheduler.cpp`.
- **Hard memory budget.** Default 4 MB total Lua heap (tunable via
  `CONFIG_LUA_ENGINE_HEAP_KB`). Allocations above the cap fail — Lua
  raises `not enough memory` and unwinds safely. Small (<512 B)
  allocations try internal RAM first; larger go straight to PSRAM.
  See `zhac-components/components/lua_engine/src/lua_alloc.c`.
- **50 ms at a time.** A script that runs for 50 ms without a
  `zhac.sleep` is stopped with `lua_engine: resume exceeded 50000 us
  budget` — see §12.2.
- **Single master state.** One `lua_State*` (`g_L`) shared by the
  whole engine. Individual scripts run as coroutines off this state.
  No per-script VM isolation.
- **Text-only sources.** Scripts are stored as UTF-8 Lua source on
  SPIFFS and compiled on load. Bytecode caches are not used.

**Storage.** SPIFFS partition labelled `scripts`, mounted at
`/scripts`. Filenames are `<name>.lua`. Writes are atomic (`tmp`
file + rename). Mount is lazy and idempotent — the first call to any
`lua_script_cache_*` function mounts + format-on-empty. The partition is
704 KB at 0xF50000 since the 7 MB firmware slots (2026-12; 2 MB at 0xC20000
before): on the first boot after a hub moves to that layout the old scripts
are copied over (`lua_script_migrate.cpp`).
Implementation: `zhac-components/components/lua_engine/src/lua_script_cache.cpp`.

---

## 2. Lifecycle

A script's journey, from upload to execution:

```
Browser / curl
       │
       ▼  PUT or POST /api/scripts/<name>   (raw Lua text)
zhac-wired-core/main/api_scripts.cpp   (WebSocket script.write: ws_bridge.cpp)
       │  lua_script_cache_write(name, src)
       ▼
SPIFFS /scripts/<name>.lua   (atomic tmp+rename)
       │
       ▼  lua_engine_load_all() on boot, lua_engine_reload() on Apply
       │  luaL_loadbufferx(..., mode="t")
       ▼
Top-level coroutine runs; registers on_* handlers
```

### Naming and size rules

- **Filename pattern.** `[a-zA-Z0-9_-]{1,24}` — enforced by
  `name_ok` in `lua_script_cache.cpp`. The WebUI further
  restricts new-script creation to lowercase-leading
  `^[a-z][a-z0-9_-]{0,23}$`. Extensions are added internally; do
  not include `.lua` in the name.
- **Max source size.** 16 KB per file (`LUA_SCRIPT_SRC_MAX`). Writes
  that exceed this are rejected.
- **Soft max file count.** 16 distinct scripts
  (`LUA_SCRIPT_MAX` = 16). The cache's list APIs iterate at most this
  many entries. Beyond it, scripts still exist on disk but are not
  auto-loaded.

### Storage invariants

- **Atomic write.** `lua_script_cache_write` writes
  `/scripts/<name>.tmp`, then swaps it in for `/scripts/<name>.lua`,
  keeping the old file as `<name>.bak` until the swap is done. A save
  cut short by a power loss is sorted out at the next mount.
- **Lazy mount.** The first read / write / list call registers the
  SPIFFS VFS. Subsequent calls are no-ops.
- **Format on empty.** `format_if_mount_failed = true` in the VFS
  config — a freshly-wiped partition comes up formatted on first
  boot.

### Upload channels

- **REST.** `PUT /api/scripts/<name>` (or `POST`) with the raw Lua
  body. See §8.
- **WebSocket.** `script.write`; `script.part` for a source longer
  than one frame. See §8.
- **WebUI Scripts tab.** See §9.

### Delete

- **REST.** `DELETE /api/scripts/<name>`; `404` when there is no
  such script. WebSocket: `script.delete`.
- The source file is removed from SPIFFS. Any
  coroutine already running from that source continues to completion;
  registered `on_*` handlers referenced by registry refs survive
  until the master state is rebuilt (Apply on the Scripts page, or a
  restart).

### Rename

Not a first-class operation. Workflow: read the source, write it
under the new name, delete the old one. Callers may simply issue
`PUT /api/scripts/<new>` followed by `DELETE /api/scripts/<old>`,
then Apply (§8).

---

## 3. Execution model

### 3.1 Coroutines + resume queue

`TaskLua` is the one task that ever touches the master state. External
code (REST handlers, rule engine, event bridge) reaches the VM by
pushing a `LuaMsg` onto a FreeRTOS queue (`s_resume_q`). TaskLua
dequeues messages one at a time and dispatches them:

| `LuaMsg.kind` | Triggered by | Action |
|---------------|--------------|--------|
| `MSG_RESUME` | `esp_timer` firing after `zhac.sleep`, or `lua_scheduler_push_resume` | Resume the coroutine whose registry ref is carried in the message |
| `MSG_EVENT` | `lua_engine_event_bridge.cpp` subscribing to `EventBus` | Walk the `REG_ON_*` handler table for the event kind and spawn one coroutine per registered handler, passing unpacked payload fields |
| `MSG_RUN_NAMED` | `DO script.run "<name>"` rule action via `simple_rules_set_script_hook` → `lua_scheduler_push_run_named` | Read `/scripts/<name>.lua`, compile, spawn a coroutine, pass the full trigger-context table (`{value, key, ieee, cluster, attr_id, val_type, int_val, str_val}`) as the single call argument |

Queue depth defaults to 32 (`CONFIG_LUA_ENGINE_RESUME_QUEUE_DEPTH`).
A full queue drops messages silently and logs a warning from
`lua_engine_rules_hook` or the event bridge.

### 3.2 Sleeping (`zhac.sleep`)

`zhac.sleep(ms)` is the only cooperative yield point exposed to Lua.
It's implemented as:

1. Consume the caller thread (via `lua_pushthread`); fail if called
   from the main thread (not a coroutine).
2. Stash a `luaL_ref` to the current coroutine in the Lua registry.
3. Acquire a free slot from an `esp_timer` pool of size
   `CONFIG_LUA_ENGINE_TIMER_POOL` (default 16).
4. Start the one-shot timer for `ms` milliseconds.
5. `lua_yield` — TaskLua moves on to the next message.

When the timer fires (in `esp_timer` task context), its callback
pushes `MSG_RESUME` onto `s_resume_q` from ISR-safe code
(`xQueueSendFromISR`). TaskLua picks it up, resumes the coroutine,
and the call returns normally inside Lua.

**Pool saturation.** If all 16 slots are occupied when a script calls
`zhac.sleep`, the call raises `zhac.sleep: timer pool exhausted`.
Scripts that might race should handle this with `pcall`.

### 3.3 Error handling

A coroutine that raises an uncaught error is logged via `ESP_LOGE`
with the `lua_sched` tag and the error metric
(`METRIC_LUA_ERRORS_TOTAL`) is incremented. The coroutine is dropped —
there is **no** automatic retry, and **no** auto-disable of the
script that registered it. Other registered handlers for the same
event continue to fire as usual on the next event.

`print(...)` is redirected to `ESP_LOGI("lua", ...)` so `print("hi")`
in a script emits `I (...) lua: hi` on the serial console.

### 3.4 Observability

`GET /metrics` shows these as `zhac_lua_*`, while Metrics is on in
Settings → Misc.

| Metric | Kind | Meaning |
|--------|------|---------|
| `METRIC_LUA_HEAP_USED_BYTES` | Value | Current allocator-charged bytes |
| `METRIC_LUA_HEAP_PEAK_BYTES` | Value | All-time high watermark |
| `METRIC_LUA_COROUTINES_LIVE` | Value | Sampled on coroutine enter/exit |
| `METRIC_LUA_ERRORS_TOTAL` | Counter | Uncaught errors since boot |
| `METRIC_LUA_YIELDS_TOTAL` | Counter | `lua_yield` calls since boot |

Public C API mirrors the metrics:

```c
size_t   lua_engine_heap_used_bytes(void);
size_t   lua_engine_heap_peak_bytes(void);
uint16_t lua_engine_live_coroutines(void);
uint32_t lua_engine_error_count(void);
uint32_t lua_engine_yield_count(void);
```

See `zhac-components/components/lua_engine/include/lua_engine.h`.

---

## 4. Triggers

Four entry points invoke script code. All dispatch through TaskLua,
so handler bodies always run on the same thread — no external
synchronisation needed between handlers.

### 4.1 `DO script.run "<name>"` from a simple rule

A rule action dispatches a named Lua script. Grammar:

```
ON <trigger> DO script.run "<name>" ENDON
```

`<name>` must match a stored script (same pattern as §2 — 24-char
alphanumeric + `_` + `-`). The rule engine hands the script a **single
table argument** carrying the trigger context:

| Field       | Type    | Populated for                          | Notes |
|-------------|---------|----------------------------------------|-------|
| `value`     | string  | every trigger                           | stringified trigger value (what legacy scripts used to get as `...`) |
| `key`       | string  | `DEVICE_ATTR`                           | attr name (`"state"`, `"action"`, …); `""` for non-device triggers |
| `ieee`      | integer | `DEVICE_ATTR`                           | source device IEEE as u64; `0` otherwise |
| `cluster`   | integer | `DEVICE_ATTR`                           | ZCL cluster id; `0` otherwise |
| `attr_id`   | integer | `DEVICE_ATTR`                           | ZCL attribute id; `0` otherwise |
| `val_type`  | integer | `DEVICE_ATTR`                           | `ValType` enum — 0 bool / 1 int / 2 str |
| `int_val`   | integer | `DEVICE_ATTR` with numeric value        | raw int (unstringified) |
| `str_val`   | string  | `DEVICE_ATTR` with string value         | raw string; `""` otherwise |

Example — attr-specific trigger, value arrives as `ev.value`:

```lua
-- /scripts/notify.lua — invoked by `ON kitchen_motion#occupancy=1 DO script.run "notify" ENDON`
local ev = ...
zhac.log("I", "rule fired with value=" .. ev.value)
```

Example — **wildcard form** that routes every attribute of a device
into a single script:

```lua
-- /scripts/kitchen_motion.lua — invoked by `ON kitchen_motion DO script.run "kitchen_motion" ENDON`
local ev = ...
if ev.key == "occupancy" and ev.int_val == 1 then
    zhac.set_attr("0x00158DFFFE…", "state", true)
elseif ev.key == "illuminance" then
    zhac.log("I", string.format("lux=%d", ev.int_val))
end
```

The wildcard trigger is documented in `docs/RULES_DSL.md#wildcard-any-attribute-on-a-device`.

Registration: `ActionType::SCRIPT` (value 6) in
`zhac-components/components/simple_rules/include/simple_rules.h`, dispatched via
`simple_rules_set_script_hook(hook)`. The Lua engine wires the hook
at init in `lua_engine_rules_hook.cpp`.

**Semantics.** Fire-and-forget. The rule action returns as soon as
the `MSG_RUN_NAMED` message is queued. A full queue drops the request
and logs `script.run '<name>' dropped — scheduler queue full`.

See `docs/RULES_DSL.md` for the full DSL grammar.

### 4.2 `zhac.on_attr_change(ieee_hex, key, fn)`

Register `fn` for device attribute updates. `fn` is invoked by the
event bridge when a `ZclAttrEvent` carrying the matching `(ieee, key)`
lands on the EventBus.

**Signature.**

```lua
zhac.on_attr_change(ieee_hex, key, function(ieee, key, value)
    -- ...
end)
```

**Arguments.**

- `ieee_hex` — 16-character IEEE address (`"0x001234567890ABCD"` or
  `"001234567890ABCD"`, both accepted by `parse_ieee_hex`).
- `key` — semantic attribute key (e.g. `"state"`, `"occupancy"`,
  `"temperature"`). See the ZHC exposes for valid keys per device.
- `fn(ieee, key, value)` — value is `boolean`, `integer`, or
  `string` depending on the attribute's shadow `ValType`.

**Filters.** `ieee_hex` may be `nil` (any device); `key` may be `nil` or
`"*"` (any key). `zhac.on_attr_change(fn)`, with no filters, receives every
change — the handler then checks `ieee` / `key` itself. A handler whose
filter does not match is not started at all.

**Threading.** Runs on TaskLua. Long operations should `zhac.sleep`
to let other events interleave.

### 4.3 `zhac.on_cron(expr, fn)`

Register `fn` for cron-driven firings. The expression is a 6-field
cron spec (`sec min hour mday month wday`), same format as
`ON Time#Cron=<expr>` rule triggers.

**Signature.**

```lua
zhac.on_cron("0 0 22 * * *", function()
    zhac.log("I", "22:00 chime")
end)
```

**Dispatch.** TaskLua checks every registered expression once per
second against the hub's local clock and starts `fn` on a match. A
5-field expression (`min hour mday month wday`) fires at second 0. Nothing
fires until the clock is set (NTP or the web UI); a clock jump does not
replay the skipped seconds. What came due while other handlers were
busy still runs, once each, up to ten minutes late. An invalid expression is a Lua error when the
script registers it. `zhac.on_cron(fn)` without an expression is ignored
with a warning (older firmware accepted it and never called it).

### 4.4 `zhac.on_mqtt(topic, fn)`

Register `fn` for MQTT ingress on the given topic.

**Signature.**

```lua
zhac.on_mqtt("zhac/cmd/lights", function(topic, payload)
    if payload == "off" then
        zhac.set_attr("0x00158D0001020304", "state", false)
    end
end)
```

Dispatch: EventBus `MQTT_MSG` → event bridge → TaskLua. The topic is the
**full** topic and is matched exactly (no `+` / `#`). The hub only
receives topics under its root topic (`zhac/…` by default), so a
handler for a topic outside the root never fires, nor do the hub's own
messages (`devices/…`, `log/…`, `bridge/…`, `availability`). `zhac.on_mqtt(fn)`,
with no topic, receives every other message. Topic up to 63 characters,
payload up to 1 KB (a JSON body fits; longer ones are cut short) — see
[MQTT_API.md](MQTT_API.md).

### 4.5 `zhac.on_boot(fn)`

Register `fn` for a one-shot firing at firmware boot. Dispatched via
EventBus `CTRL_BOOT` while the hub starts.

**Signature.**

```lua
zhac.on_boot(function()
    zhac.log("I", "boot: Lua scripts up")
end)
```

### 4.6 `zhac.on_zcl_raw(fn)`

Register `fn` for every ZCL frame the ZHC library failed to decode
(no FZ converter matched). Dispatched via EventBus `ZCL_RAW` from
`zigbee_mgr::zcl_publish_raw_fallback`. Use this to inspect / log
unknown vendor traffic and route it to MQTT, Telegram, etc. with
arbitrary filter logic in Lua.

**Signature.** Handler receives a single table:

```lua
zhac.on_zcl_raw(function(ev)
    -- ev.ieee     "0xa4c138fffe010203"
    -- ev.nwk      uint16
    -- ev.ep       uint8
    -- ev.cluster  ZCL cluster id
    -- ev.command  ZCL command id (high bit 0x80 set when server→client)
    -- ev.len      raw payload length (0..40)
    -- ev.hex      raw ZCL bytes hex-encoded (max 80 chars)
    if ev.cluster == 0x0500 and ev.command == 0x00 then
        zhac.mqtt_publish("zhac/raw/ias/" .. ev.ieee, ev.hex)
    end
end)
```

**Volume warning.** Some devices spam unmatched frames every few
seconds (manuf-specific heartbeats, vendor diag). Filter aggressively
in Lua before forwarding — the scheduler queue drops on overflow.

### Registration flow

All five `on_*` functions share `register_handler` in
`zhac_lua_module.cpp`. They stash the callback in a per-kind Lua
registry table (`REG_ON_ATTR` / `REG_ON_CRON` / `REG_ON_MQTT` /
`REG_ON_BOOT` / `REG_ON_RAW`). On event, the scheduler looks up the
table, iterates its entries, and spawns one coroutine per registered
handler with the unpacked payload fields.

---

## 5. `zhac.*` module reference

Every function exported by `kZhacLib` in
`zhac-components/components/lua_engine/src/zhac_lua_module.cpp`. The module is
preloaded via `luaL_requiref(L, "zhac", luaopen_zhac, 1)` in the
sandbox init, so `zhac` is a live global **and** available via
`require "zhac"`. Use either style.

### 5.1 `zhac.log([level,] msg)`

Write to the ESP-IDF log.

- `level` — optional single-char string. `'E'`/`'W'`/`'D'` pick the
  corresponding ESP log level; anything else (and the no-level form)
  use `ESP_LOGI`.
- `msg` — string.

Log tag is `lua_script`. The one-arg form
(`zhac.log("hello")`) emits at INFO level.

**Returns.** nothing.

**Example.**

```lua
zhac.log("something happened")
zhac.log("W", "queue nearly full")
```

Source: `l_zhac_log` at `zhac_lua_module.cpp`.

### 5.2 `zhac.millis() → integer`

Monotonic milliseconds since boot, from `esp_timer_get_time() / 1000`,
as a 32-bit integer (the hub's Lua uses 32-bit numbers): it turns
negative after ~24.9 days of uptime and repeats every ~49.7 days. The
difference between two calls (`zhac.millis() - t0`) stays right across
that for any interval under ~24.8 days: measure intervals this way.

**Example.**

```lua
local t0 = zhac.millis()
zhac.sleep(500)
zhac.log("I", "elapsed: " .. (zhac.millis() - t0) .. " ms")
```

### 5.3 `zhac.sleep(ms)`

Yield the current coroutine for approximately `ms` milliseconds. See
§3.2 for the full implementation details.

**Arguments.** `ms` — non-negative integer.

**Failure modes.**

- Called outside a coroutine, or inside a callback of `string.gsub` or `table.sort`: raises
  `zhac.sleep must be called from a coroutine`.
- Negative delay: raises `zhac.sleep: negative delay`.
- Out of registry refs: raises `zhac.sleep: out of registry`.
- Timer pool exhausted: raises `zhac.sleep: timer pool exhausted`.
  This is the most common failure in practice — wrap in `pcall` if
  your script might race against others.

### 5.4 `zhac.set_attr(ieee_hex, key, value)`

Also `zhac.set_attr(ieee_hex, {key = value, ...})` for several keys in one message. Returns `true`,
`"queued"`, or `false` and the reason.

Write a value on a paired device. It takes the same path as the hub page, REST, WebSocket, MQTT and
rules: the device's converter turns the value into the frame Zigbee2MQTT would send.

**Arguments.**

- `ieee_hex` — device IEEE as `"0x001234567890ABCD"` or
  `"001234567890ABCD"`.
- `key` — semantic attribute key from the device's exposes (e.g.
  `"state"`, `"brightness"`, `"color_temp"`).
- `value` — `boolean`, `integer`, or `string`. Other types raise
  `zhac.set_attr: value must be bool/number/string`. A number with a fraction (`21.5`) is a
  decimal write: the device's converter scales it (a setpoint goes out as 2150, a Tuya datapoint
  with divisor 10 as 215); a converter that only takes integers returns `false`. A key the device
  shows as an on / off switch takes `true` / `false`, `1` / `0` and `"1"` / `"0"` alike.
- Instead of `key` and `value`, a table of up to 16 keys: one message, sent as Zigbee2MQTT sends it.
  `zhac.set_attr(LIGHT, {state = "ON", brightness = 200})` is one frame to a light, and a Hue
  gradient with its style goes together. A table that is empty, has more than 16 keys, a key that is
  not a string or a value that is not a boolean, number or string raises an error.

The hub's timer keys `on_for`, `on_in` and `off_in` (suffixed `_<label>` per channel of a
multi-channel switch) take minutes, 1–1440, `0` to cancel, on a device with a plain on / off `state` that is not
battery-powered: `zhac.set_attr("<IEEE>", "off_in", 30)`. The hub implements them, not the
device ([TIMERS.md](TIMERS.md)). A timer it refuses (a bad number, the off before the on, 32
timers in use) returns `false`.

A light's colour is a string and its white a number or a string: `"color"` takes `"rgb(255,180,0)"` (red, green, blue, 0-255
each; spaces inside the parentheses are fine) or `"#FFB400"`; `"color_temp"` takes mireds (a number,
as before), Kelvin as `"2700K"`, or one of `"coolest"`, `"cool"`, `"neutral"`, `"warm"`, `"warmest"` (lower case).
Write the `#`: a string of only digits (`"800000"`) is read as a number and refused. Black and a
malformed value return `false` and send nothing; a white value is cut to the light's range. Colour
and white are separate modes on a light that has both: the last command wins. The full list of
forms is in [RULES_DSL.md](RULES_DSL.md#light-colour-and-white).

A string of 1,024 bytes or more is refused (`text value too long (max 1023 bytes)`).

Some settings are kept by the hub and send nothing to the device, as Zigbee2MQTT does (for example a valve's
remote linkage switched on, or a gate controller's number of limit sensors). They return `true` and change
the device's state like a report: rules and scripts see the new value.

**Returns.** `true` if the write was done. The string `"queued"` (truthy, so `if zhac.set_attr(...)`
still holds) for a setting the hub sends in the background (today the Shelly Gen4 settings such as
`switch_type_sw1`): the device's value changes once the device confirms it, and a refusal or no answer
leaves it as it was (logged). Otherwise two values: `false` and the reason as a string, for example
`device not found` (the IEEE parses but isn't in the device pool), `no zhc converter` (the device's
definition does not take this key or this value), `radio refused`, `text value too long (max 1023
bytes)`, `the hub is out of memory` or `the hub is busy sending other device settings: try again in a
few seconds` (four background settings wait already; nothing was sent). With a table, the reason is the
first key that failed. A malformed IEEE returns `false` alone. Each failure is also logged
(`ESP_LOGW`).

**Example.**

```lua
local ok, why = zhac.set_attr("0x00158D0001020304", "state", true)
if not ok then zhac.log("W", "write failed: " .. tostring(why)) end
zhac.set_attr("0x025A484143414C00", "alarm_state", "armed_night")   -- the hub's alarm panel, see ALARM.md
zhac.set_attr("0x00158D0001020304", "color", "rgb(255,180,0)")       -- a light: amber
zhac.set_attr("0x00158D0001020304", "color_temp", "warm")            -- a light: warm white
zhac.set_attr("0x00158D0001020304", {state = "ON", brightness = 200}) -- one message, one frame
```

Source: `l_zhac_set_attr`.

### 5.5 `zhac.get_attr(ieee_hex, key) → int | string | bool | nil`

Read the last-known attribute value from the device shadow. Does not
issue a ZCL read — the shadow is populated by the incoming report
stream.

**Arguments.** Same `ieee_hex` + `key` as `set_attr`.

**Returns.** `integer` / `string` / `boolean` depending on the
shadow's `ValType` tag; `nil` if the device isn't in the pool, the
IEEE is malformed, or the attribute has never been reported.

**Example.**

```lua
local t = zhac.get_attr("0x00158D0001234567", "temperature")
if t and t > 2500 then
    zhac.publish("home/alert", "hot")
end
```

### 5.6 `zhac.publish(topic, payload [, qos [, retain]])`

Publish to the MQTT broker via `mqtt_gw_publish`. No-op if the
gateway isn't connected (no return value surfaces that state — use
`GET /api/status` with the API token, or the WebUI, to confirm MQTT).

**Arguments.**

- `topic` — string.
- `payload` — string.
- `qos` — optional integer, default `0`.
- `retain` — optional boolean, default `false`.

**Alias.** `zhac.mqtt_publish(...)` is the same function (see
`kZhacLib`).

### 5.7 `zhac.event(name)`

Publish a `RULE_EVENT` on the hub's internal EventBus. This fires every
simple rule with an `ON Event#<name>` trigger and every Lua handler
registered via `zhac.on_cron` (cron triggers use RULE_EVENT under the
hood — arbitrary `zhac.event` emissions don't reach `on_cron`
handlers unless the name matches a configured cron slot, which in
normal use it won't).

**Arguments.** `name` — string (maximum length truncated to the
`RuleEventPayload.name` field size; long names are clipped).

**Example.**

```lua
-- Fire a named event whenever a cube is rolled
zhac.on_attr_change("0x00158D0001111111", "action", function(_, _, v)
    if v == "rotate_right" then
        zhac.event("volume_up")
    end
end)
```

### 5.7a `zhac.sun() → table | nil`

Today's sunrise and sunset at the hub's location (**Settings › Time**), worked out on the hub.

**Returns** `nil` when no location is set or the clock is not set yet, otherwise a table:

| Field | Meaning |
|---|---|
| `up` | `true` while the sun is up |
| `sunrise`, `sunset` | Seconds since 1970, as `os.time()`; both absent on a day when the sun does not rise or set |

The times belong to the day whose noon is nearest, so in the night they change around midnight.

**Example.**

```lua
-- Motion turns the light on only while it is dark
zhac.on_attr_change("0x00158D0001111111", "occupancy", function(_, _, v)
    local sun = zhac.sun()
    if v and sun and not sun.up then
        zhac.set_attr("0x00158D0002222222", "state", true)
    end
end)
```

### 5.8 `zhac.on_attr_change(ieee_hex, key, fn)` — see §4.2

### 5.9 `zhac.on_cron(expr, fn)` — see §4.3

### 5.10 `zhac.on_mqtt(topic, fn)` — see §4.4

### 5.11 `zhac.on_boot(fn)` — see §4.5

### 5.12 Full `kZhacLib` list

The canonical export table (from `zhac_lua_module.cpp`):

```c
static const luaL_Reg kZhacLib[] = {
    {"log",              l_zhac_log},
    {"millis",           l_zhac_millis},
    {"sleep",            l_zhac_sleep},
    {"set_attr",         l_zhac_set_attr},
    {"get_attr",         l_zhac_get_attr},
    {"publish",          l_zhac_publish},
    {"mqtt_publish",     l_zhac_publish},
    {"event",            l_zhac_event},
    {"sun",              l_zhac_sun},
    {"http_get",         lua_zhac_http_get},
    {"http_post",        lua_zhac_http_post},
    {"on_attr_change",   l_zhac_on_attr_change},
    {"on_cron",          l_zhac_on_cron},
    {"on_mqtt",          l_zhac_on_mqtt},
    {"on_boot",          l_zhac_on_boot},
    {NULL, NULL},
};
```

Nothing else is exposed. Direct binding / unbinding, group
multicasts, raw ZCL writes, and KV storage are **not** available from
Lua today (§12).

> **Your own bot.** The hub posts to `api.telegram.org` itself with a bot you create with
> [@BotFather](https://t.me/BotFather): no cloud needed, only internet access. The cloud's Telegram
> bot is a separate thing. Messages go out one at a time from a queue of 4; the outcome (sent, or why
> Telegram refused) is in the hub log under `tg_gw`.

### 5.13 `zhac.telegram_settoken(token) → bool`

Save the bot token on the hub (NVS `zhac/tg_token`, kept across updates). Required before
`telegram_send` works. The token is `<bot id>:<secret>` as BotFather gives it, at most 80 characters;
anything else returns `false`. The token is never written to the log.

```lua
zhac.telegram_settoken("1234567890:AAH...")
```

Run it once from a throwaway script, then delete the script: a script's source is in the hub's
backups and, on a cloud-linked hub, readable from the cloud, so the token would travel with it.

### 5.14 `zhac.telegram_setchat(chat_id_str) → bool`

Save the default chat (NVS `zhac/tg_chat`). A numeric id as a string, so negative group ids
work (`"-1001234567890"`), or a public channel's `@username`. Returns `false` for anything else.
Optional: `telegram_send` also takes a chat per call.

```lua
zhac.telegram_setchat("1234567890")
zhac.telegram_setchat("-1001234567890")
```

The bot can write to you only after you have sent it a message (or added it to the group).

### 5.15 `zhac.telegram_send(text [, chat_id [, parse_mode]]) → bool`

Queue a Telegram message. Returns at once: `true` means queued, not delivered.

- `text`: string. Text longer than about 3 KB (after escaping) is cut on a character boundary.
- `chat_id`: optional, overrides the default chat.
- `parse_mode`: optional, exactly `"Markdown"`, `"MarkdownV2"` or `"HTML"`.

Returns `false` (and logs why) when no token is set, there is no chat, the chat or `parse_mode`
is not valid, or 4 messages are already waiting.

```lua
zhac.telegram_send("door opened")
zhac.telegram_send("temp=" .. zhac.get_attr("0x...", "temperature"))
zhac.telegram_send("*bold*", nil, "Markdown")
```

The `secure()` toggle from SLS does not exist: ZHAC always uses HTTPS.

### 5.16 `zhac.gpio_write(pin, v) → true | nil, err`

Set an `out` pin. `v` is `0`, `1`, `true` or `false` (logical; the pin's `invert` applies). `pin` is the
configured name or GPIO number. Only pins configured in Settings › I/O, in their configured mode, can be used.

```lua
zhac.gpio_write("relay", true)
```

### 5.17 `zhac.gpio_toggle(pin) → level | nil, err`

Flip an `out` pin; returns the new level (`0` or `1`).

```lua
zhac.gpio_toggle("relay")
```

### 5.18 `zhac.gpio_read(pin) → level | nil, err`

Read an `out` or `in` pin as `0` or `1` (logical; `invert` applies).

```lua
if zhac.gpio_read("button") == 1 then zhac.log("pressed") end
```

### 5.19 `zhac.pwm_write(pin, duty) → true | nil, err`

Set a `pwm` pin's duty, 0-100 percent (decimals allowed).

```lua
zhac.pwm_write("fan", 37.5)
```

### 5.20 `zhac.adc_read(pin) → value, raw | nil, err`

Read an `adc` pin now. `value` is millivolts where the target is calibrated (P4), otherwise the raw reading.

```lua
local mv, raw = zhac.adc_read("battery")
```

### 5.21 `zhac.ws_write(pin, colors) → true | nil, err`

Write a WS2812 strip (GRB order) on a `strip` pin. `colors` is a table of `0xRRGGBB` numbers; entries past the
configured `leds` count are ignored.

```lua
zhac.ws_write("strip", { 0xff0000, 0x00ff00, 0x0000ff })
```

### 5.22 `zhac.sound_play(name [, volume [, loop]]) → true | nil, err`

Play a built-in sound on the hub's speaker and return at once. `volume` is 0-100 (never above 70), `loop` repeats a sound that can loop.

- `name`: one of the 16 sounds in [SOUND.md](SOUND.md#built-in-sounds) (`beep`, `chime`, `doorbell`, `siren`, …).
- `volume`: an integer 0-100; `nil` is the hub's default volume (40 until changed). The hub never plays louder than 70.
  A value that is not a whole number (`40.5`, `"loud"`) is a bad value.
- `loop`: any true value. The sound repeats until `zhac.sound_stop`, another sound or 10 minutes. Only `beep`, `double_beep`,
  `triple_beep`, `warning`, `alarm`, `siren`, `fire` and `co` can loop.
- Returns `true` once the sound is queued, else `nil, err`: `unknown sound`, `this sound cannot loop`, `muted`,
  `an urgent sound is playing`, `bad value (volume 0-100, hz 100-7900, ms 1-10000, 1-32 notes)`, `no speaker on this hub`,
  or `speaker off: <why>` when the speaker is there but did not start ([SOUND.md](SOUND.md#no-speaker-found)).

One sound plays at a time and a new one replaces it, but a normal sound never replaces an urgent one (`alarm`, `siren`, `fire`,
`co`), and mute silences every sound except the urgent ones. See [SOUND.md](SOUND.md#mute-and-urgent-sounds).

```lua
zhac.sound_play("doorbell")
zhac.sound_play("beep", 60, true)          -- looping, volume 60
local ok, err = zhac.sound_play("siren")
if not ok then zhac.log("W", err) end
```

### 5.23 `zhac.sound_tone(hz, ms [, volume]) → true | nil, err`

Play one tone on the hub's speaker and return at once: `hz` is 100-7900, `ms` is 1-10000, `volume` is 0-100 (never above 70).

A tone is a normal sound: it does not loop, mute and an urgent sound refuse it, and it replaces any normal sound that plays. Returns
`true`, or `nil, err` with the texts of `zhac.sound_play`. All three are whole numbers: `440.5` is a bad value. At a sample rate of
16 kHz the highest pitches come out weak.

```lua
zhac.sound_tone(880, 300)
zhac.sound_tone(440, 1000, 30)
```

### 5.24 `zhac.sound_melody(notes [, volume]) → true | nil, err`

Play a melody of up to 32 notes on the hub's speaker and return at once. `notes` is a table of `{hz, ms}` pairs; `hz` 0 is a rest.

- Each note: `hz` is 0 (a rest) or 100-7900, `ms` is 1-10000. A list with no notes, more than 32, or a malformed entry returns
  `nil, "bad value (volume 0-100, hz 100-7900, ms 1-10000, 1-32 notes)"`.
- A melody is a normal sound, like a tone. The other errors are those of `zhac.sound_play`.

```lua
zhac.sound_melody({ {523, 150}, {659, 150}, {784, 300}, {0, 100}, {1047, 400} })
```

### 5.25 `zhac.sound_stop([name]) → true`

Stop the sound that plays on the hub's speaker. With a `name`, stop it only if that sound is playing.

Always returns `true`, also when nothing plays or there is no speaker. Without a name it stops anything, an urgent sound and the Hub Sound
device's siren included; with a name it leaves any other sound alone.

```lua
zhac.sound_stop()            -- whatever plays
zhac.sound_stop("beep")      -- only if the beep plays
```

### 5.26 `zhac.sound_volume([v]) → volume | nil, err`

Return the hub's default volume, 0-70. With `v` (an integer 0-100) set it first, held to 70, and keep it across restarts.

Only the default changes: a volume given to a play call still wins for that sound. A `v` that is not an integer 0-100 returns
`nil, "volume must be 0-100"` and changes nothing.

```lua
zhac.sound_volume(30)        --> 30
zhac.sound_volume(100)       --> 70, the loudest the hub plays
zhac.log("volume " .. zhac.sound_volume())   -- logs: volume 70
```

### 5.27 `zhac.sound_playing() → name | nil`

Return the name of the sound that plays now, or `nil`. A tone is `"tone"` and a melody `"melody"`.

```lua
if zhac.sound_playing() == "beep" then zhac.sound_stop("beep") end
```

### 5.28 `zhac.http_get(url [, opts]) → status, body, err`

Ask a web server and wait for the answer. The script pauses as in `zhac.sleep`; the others go on. Call it from a coroutine
(any handler is one), not from inside a callback of `string.gsub` or `table.sort`, nor from the top level of a script that
another one loads with `require`: Lua cannot wait there and the call raises an error.

The host has to be on the list in **Settings › Misc** (`http_allow`, empty on a new hub).

- `url`: `http://` or `https://`, a name or an IPv4 address, at most 255 characters, no spaces and no `user:password@`. Https
  servers need a certificate from a public authority.
- `opts.timeout_ms`: 1000 to 30000 for the whole request, 10000 when not given.
- `opts.headers`: a table `{Name = "value"}`, at most 8 headers and 1 KB. Not `Host`, `Content-Length`, `Transfer-Encoding` or
  `Connection`.

**Returns** the HTTP status (any: 404 is an answer too), the body as a string, and `nil`. A body over 8 KB is cut there and `err` is
`"truncated"`. Without an answer: `nil, nil, err`, where `err` says why (`"timeout"`, `"could not connect"`, `"connection lost"`,
`"host '…' is not allowed: …"`, `"busy: 4 requests are already waiting"`). Wrong argument types raise an error.

Redirects are followed up to three times, only to hosts on the list and never from https to http; `opts.headers` are not sent to another host
or port. One request runs at a time for all scripts and rules, and four more can wait. The log gets the host and the outcome, never the
address, the headers or a body.

```lua
-- Every 15 minutes: read a price and switch the boiler
local cjson = require "cjson"
zhac.on_cron("0 */15 * * * *", function()
    local status, body, err = zhac.http_get("http://192.168.1.60:8080/price", { timeout_ms = 5000 })
    if status ~= 200 then
        zhac.log("W", "price: " .. tostring(err or status))
        return
    end
    local ok, now = pcall(cjson.decode, body)
    if ok and now.price then zhac.set_attr("0x00158D0001111111", "state", now.price < 5) end
end)
```

### 5.29 `zhac.http_post(url, body [, opts]) → status, body, err`

The same with a body, a string of at most 4 KB. `Content-Type` is `application/json` when the body starts with `{` or `[`, else
`text/plain`, unless `opts.headers` has its own. A redirect is not followed: its status is the answer.

```lua
local status, _, err = zhac.http_post("http://192.168.1.60:8080/hook", cjson.encode({ door = "open" }),
                                      { headers = { Authorization = "Bearer ..." } })
```

A key in a script is in the hub's backups and, on a cloud-linked hub, readable from the cloud, like the rest of the script.

---

## 6. Sandbox

Applied once per master state by `lua_engine_sandbox_apply` in
`zhac-components/components/lua_engine/src/lua_sandbox.c`. Runs after
`luaL_openlibs` and before any user code.

### 6.1 Nil'd (fully removed)

- **`io`** — the entire table is set to `nil`. No file access of any
  kind.
- **Top-level loaders** — `dofile` and `loadfile` set to `nil`.

### 6.2 Redacted (module kept, entries removed)

- **`os.execute`** — no shell escapes.
- **`os.exit`** — scripts can't kill the VM.
- **`os.getenv`** — no environment leak.
- **`os.remove`**, **`os.rename`**, **`os.tmpname`** — no filesystem
  write.
- **`os.setlocale`** — locale not settable.
- **`package.loadlib`** — no dynamic library load.
- **`package.searchpath`**, **`package.cpath`**, **`package.path`** —
  filesystem loader state cleared.
- **`debug.debug/gethook/getinfo/getlocal/getregistry/getupvalue/getuservalue/sethook/setlocal/setmetatable/setupvalue/setuservalue/upvaluejoin/upvalueid`** —
  everything except `debug.traceback` (which is kept for error formatting).

### 6.3 Retained

The usual base library (`type`, `tostring`, `pairs`, `ipairs`,
`select`, `pcall`, `xpcall`, `error`, `assert`, `next`, `rawget`,
`rawset`, `setmetatable`, `getmetatable`, …), plus `table.*`,
`string.*`, `math.*`, `coroutine.*`. `os.time`, `os.clock`,
`os.date`, `os.difftime` stay. `debug.traceback` stays. `os.clock()`
is seconds since boot on the monotonic clock, the same on both boards
(it stood still on the P4 boards before 2026-12-16). It is a 32-bit
float, so its steps grow with uptime: about 8 ms after a day, 1/16 s
after a week, 1/4 s after a month. Time intervals with `zhac.millis()`.

### 6.4 Replaced

- **`print(...)`** — replaced with a handler that formats arguments
  the same way as stock Lua (tab-separated), then emits the result
  via `ESP_LOGI("lua", ...)`. See `sandboxed_print` in
  `lua_sandbox.c`.

### 6.5 `require`

`require` keeps working but only resolves two sources:

1. **Preloaded native modules.** `zhac` always.
   `cjson` / `lpeg` / `miniz` if their respective Kconfig flags are
   set and the matching `luaopen_*` symbol is linked in. See
   `lua_require.c`.
2. **SPIFFS script cache.** `require "motion"` reads
   `/scripts/motion.lua`, compiles in text-only mode, returns the
   module table.

No filesystem outside `/scripts`, no C-loader shared-object path, no
bytecode.

### 6.6 Why

The sandbox exists because scripts run in the same process as the
Zigbee stack, rule engine, web server and metrics engine.
A script that could shell out or mmap arbitrary files could brick the
device, and because scripts are editable over REST with a single
token, the attack surface extends wherever the token reaches. Keeping
the Lua stdlib's file and process escape hatches closed keeps the
blast radius bounded to "script uses its PSRAM budget then OOMs".

---

## 7. Storage and size limits

Implementation: `zhac-components/components/lua_engine/src/lua_script_cache.cpp`.

| Limit | Value | Source |
|-------|-------|--------|
| SPIFFS base path | `/scripts` | `BASE_PATH` |
| Partition label | `scripts` | `PARTITION_LABEL` |
| Max open files | 8 | `esp_vfs_spiffs_conf_t.max_files` |
| Max name length | 24 characters (excl. NUL) | `LUA_SCRIPT_NAME_MAX` |
| Name charset | `[a-zA-Z0-9_-]` | `name_ok` |
| Max source size per script | 16 KB | `LUA_SCRIPT_SRC_MAX` in `lua_engine_scripts.h` |
| Soft file count cap | 16 | `LUA_SCRIPT_MAX` |

Beyond the soft file cap, additional `.lua` files on the partition
survive but `lua_engine_load_all` won't spawn coroutines for them at
boot — the list API stops iterating after 16.

---

## 8. REST endpoints

The routes live in `zhac-wired-core/main/api_scripts.cpp`, the WebSocket
commands in `zhac-wired-core/main/ws_bridge.cpp`. Both need the API token
while sign-in is on. Status codes and reply shapes:
[REST_API.md](REST_API.md#scripts-lua) and [WS_API.md](WS_API.md#scripts).

| What | REST | WebSocket |
|------|------|-----------|
| List | `GET /api/scripts` → `[{"name","size"}]` | `script.list` |
| Read | `GET /api/scripts/<name>` → the source, `text/plain` | `script.read` |
| Save | `PUT /api/scripts/<name>` (or `POST`), body = the raw source, up to 16 KB | `script.write`; `script.part` for a source longer than one frame |
| Delete | `DELETE /api/scripts/<name>` | `script.delete` |
| Run now | `POST /api/scripts/<name>/run` | `script.run` |
| Check the syntax | `POST /api/scripts/<name>/check`, body = the source | `script.check` |
| Reload every script | — | `script.reload` (the Scripts page's Apply) |

Saving stores the file; it does not restart the script. **Apply** (or a
restart) brings up a fresh Lua state with every stored script, so the
handlers an old version registered are gone.

**Run now** queues a fresh run of the script on the Lua scheduler, with an
empty trigger context (`lua_engine_run_script`). It answers once the run is
queued; runtime errors go to the log (§3.3), not to the reply. While the hub
holds its scripts after two restarts in a row during their start, it refuses
(`scripts are held`).

---

## 9. WebUI

The Scripts tab lives at `#scripts` in the Preact SPA
(`www-spa/src/pages/Scripts.jsx`).

1. **List** — the page lists the scripts with `script.list` and renders
   a three-column table (name, size, actions).
2. **Create** — the **+ New Script** toolbar button opens a modal
   with a name input and the Lua editor. Name validation regex:
   `^[a-z][a-z0-9_-]{0,23}$`. **Save** sends the source over REST
   (`POST /api/scripts/<name>`): a long script does not fit one
   WebSocket frame.
3. **Edit** — **Edit** reads the source with `script.read`, fills the
   modal, and saves as above.
4. **Delete** — **Del** prompts then calls `script.delete`.
5. **Run** — **Run** calls `script.run`, fire-and-forget.
6. **Apply** — reloads every stored script (`script.reload`), no restart.

The editor (`www-spa/src/components/LuaEditor.jsx`) is a plain text field
with Lua highlighting and line numbers; the hub checks the syntax shortly
after you stop typing (`script.check`; REST `…/check` for a long source) and
the editor marks the line. Tab indents; Esc, then Tab, leaves the field.
There are no completions: the **Help** tab lists the `zhac.*` functions. Runtime errors
go to the hub's log; the Log page polls `logs.get` every 5 s to show them.

---

## 10. Examples

All four examples are paste-ready — save each as a script (it is
stored as `/scripts/<name>.lua`), then press Apply on the Scripts page.

### 10.1 Attr-change → MQTT publish

```lua
-- /scripts/motion_publish.lua
-- Republish hallway occupancy to MQTT when it changes.

local MOTION_IEEE = "0x00158D0001234567"

zhac.on_attr_change(MOTION_IEEE, "occupancy", function(ieee, key, val)
    zhac.publish("home/sensors/hallway", val and "1" or "0", 0, true)
    zhac.log("I", "hallway occupancy=" .. tostring(val))
end)
```

### 10.2 Cron → set_attr (morning wake-up)

```lua
-- /scripts/morning.lua
-- At 07:00 on weekdays, lift the blind and ramp brightness.

local BLIND  = "0x00158D0001AAAA01"
local LIGHT  = "0x00158D0001BBBB02"

zhac.on_cron("0 0 7 * * 1-5", function()
    zhac.log("I", "morning routine")
    zhac.set_attr(BLIND, "lift", 100)

    -- Ramp up over 10 seconds so the room isn't instantly blinding.
    for level = 10, 80, 10 do
        zhac.set_attr(LIGHT, "brightness", level)
        zhac.sleep(1500)
    end
    zhac.set_attr(LIGHT, "state", true)
end)
```

### 10.3 Rule-triggered fire-and-forget

```lua
-- /scripts/siren_pulse.lua
-- Invoked from a rule via:  DO script.run "siren_pulse"
-- The rule engine passes an event-context table as the single arg.

local SIREN = "0x00158D0001CCCC03"
local ev = ...   -- { value=..., key=..., ieee=..., ... } — see §4.1

zhac.log("I", "siren_pulse triggered key=" .. ev.key .. " value=" .. ev.value)

for i = 1, 3 do
    zhac.set_attr(SIREN, "state", true)
    zhac.sleep(500)
    zhac.set_attr(SIREN, "state", false)
    zhac.sleep(500)
end
```

Matching rule (in `docs/RULES_DSL.md` grammar):

```
ON front_door#contact=0 DO script.run "siren_pulse" ENDON
```

### 10.4 MQTT listener with state-tracking via local

```lua
-- /scripts/scene_remote.lua
-- Select a scene via MQTT messages to zhac/home/cmd/scene.
-- Values: "day", "night", "away".

local LIVING = "0x00158D0001DDDD04"
local BEDROOM = "0x00158D0001EEEE05"

local last_scene = "day"   -- in-memory; lost on reboot

zhac.on_mqtt("zhac/home/cmd/scene", function(topic, payload)
    if payload == last_scene then return end
    last_scene = payload

    if payload == "day" then
        zhac.set_attr(LIVING, "brightness", 200)
        zhac.set_attr(BEDROOM, "state", false)
    elseif payload == "night" then
        zhac.set_attr(LIVING, "brightness", 60)
        zhac.set_attr(BEDROOM, "state", true)
    elseif payload == "away" then
        zhac.set_attr(LIVING, "state", false)
        zhac.set_attr(BEDROOM, "state", false)
    else
        zhac.log("W", "unknown scene: " .. tostring(payload))
    end
end)
```

### 10.5 MQTT JSON command parser

Parse a structured command off an MQTT topic using the bundled
`cjson` module (enabled by default via `CONFIG_LUA_ENGINE_WITH_CJSON`).
The inbound payload is a JSON object `{"target":"...","brightness":N,
"transition":seconds}`; the script validates it and dispatches a
`set_attr` with a transition ramp.

```lua
-- /scripts/cmd_light.lua
-- Subscribes to: zhac/home/cmd/light
-- Payload:       {"target":"0x00158D...","brightness":120,"transition":3}

local cjson = require("cjson")

local function parse_cmd(payload)
    -- Decode can raise on bad JSON; pcall contains it.
    local ok, obj = pcall(cjson.decode, payload)
    if not ok then
        zhac.log("W", "cmd_light: bad JSON: " .. tostring(obj))
        return nil
    end
    if type(obj)            ~= "table"  then return nil end
    if type(obj.target)     ~= "string" then return nil end
    if type(obj.brightness) ~= "number" then return nil end
    return obj
end

zhac.on_mqtt("zhac/home/cmd/light", function(topic, payload)
    local cmd = parse_cmd(payload)
    if not cmd then return end

    -- Simple ramp: N samples over `transition` seconds, linear.
    local steps   = 10
    local step_ms = math.floor((cmd.transition or 0) * 1000 / steps)
    if step_ms <= 0 then
        zhac.set_attr(cmd.target, "brightness", cmd.brightness)
        return
    end

    local cur = zhac.get_attr(cmd.target, "brightness") or 0
    for i = 1, steps do
        local v = math.floor(cur + (cmd.brightness - cur) * i / steps)
        zhac.set_attr(cmd.target, "brightness", v)
        zhac.sleep(step_ms)
    end
end)
```

Notes:

- `pcall(cjson.decode, …)` is the defensive pattern. A malformed
  payload raises — without `pcall` the whole coroutine dies and no
  further messages on the topic are processed until script reload.
- `cjson.null` is the sentinel for JSON `null`. Test with
  `value == cjson.null`, not `value == nil`, when you need to
  distinguish "key missing" from "key present but null".
- Encode and decode nesting are capped at 16 levels, and a script cannot
  change that: `cjson.encode_max_depth`, `cjson.decode_max_depth` and
  `cjson.new` are removed. Deeper payloads raise `"found too many nested
  data structures"`, deeper tables `"Cannot serialise, excessive nesting"`.

### 10.6 Publish a JSON state snapshot on cron

Roll up a handful of attributes into one JSON object and publish it
every minute — convenient for dashboards that want a single topic
rather than N separate attr updates.

```lua
-- /scripts/snapshot.lua
local cjson = require("cjson")

local SENSORS = {
    { ieee = "0x00158D0001AAAA01", name = "kitchen" },
    { ieee = "0x00158D0001BBBB02", name = "bedroom" },
    { ieee = "0x00158D0001CCCC03", name = "hallway" },
}

zhac.on_cron("0 * * * * *", function()   -- every minute
    local snap = {
        ts       = os.time(),
        sensors  = {},
    }
    for _, s in ipairs(SENSORS) do
        snap.sensors[s.name] = {
            temperature = zhac.get_attr(s.ieee, "temperature"),
            humidity    = zhac.get_attr(s.ieee, "humidity"),
            battery     = zhac.get_attr(s.ieee, "battery"),
        }
    end
    zhac.publish("home/snapshot", cjson.encode(snap))
end)
```

Tips:

- `cjson.encode_sparse_array(true)` — if a sensor's value is missing,
  `get_attr` returns `nil`; Lua skips the key in the emitted JSON.
  Call `cjson.encode_sparse_array` once at startup if you want
  fixed-shape arrays with `cjson.null` gaps instead.
- Wrap `cjson.encode(snap)` in `pcall` if any value might be a
  non-JSON-safe type (function, userdata). The encoder raises on
  those; a malformed publish would be silently dropped.

### 10.7 Device-wildcard router (one script per device)

Use the wildcard DSL form (`ON <device> DO script.run "..."` with
no `#<attr>` suffix) to funnel every attribute change on a single
device into one Lua script. The event table handed to the script
carries `ev.key` / `ev.int_val` / `ev.str_val` / `ev.cluster` /
`ev.attr_id` / `ev.ieee`, so the handler can dispatch however it
wants — see [RULES_DSL.md](RULES_DSL.md#wildcard-any-attribute-on-a-device).

Matching rule:

```
ON kitchen_motion DO script.run "kitchen_motion" ENDON
```

Handler:

```lua
-- /scripts/kitchen_motion.lua
local ev = ...   -- { key=..., value=..., int_val=..., str_val=...,
                 --   ieee=..., cluster=..., attr_id=..., val_type=... }

local KITCHEN_LIGHT = "0x00158D0001DEAD01"

if ev.key == "occupancy" then
    -- Aqara returns 0/1 for boolean occupancy.
    if ev.int_val == 1 then
        zhac.set_attr(KITCHEN_LIGHT, "state", true)
    end

elseif ev.key == "illuminance" then
    -- Log lux readings so the dimming policy can be tuned later.
    zhac.log("I", string.format("kitchen lux=%d", ev.int_val))

elseif ev.key == "battery" and ev.int_val < 20 then
    zhac.publish("home/alert/battery",
                  string.format("kitchen motion low battery: %d%%", ev.int_val))

else
    -- Everything else: cheap visibility for unexpected attrs the
    -- device starts emitting after a firmware update.
    zhac.log("D", string.format("kitchen_motion: %s=%s (cluster=0x%04X attr=0x%04X)",
                                 ev.key, ev.value, ev.cluster, ev.attr_id))
end
```

This keeps the rule table tiny (one line per device) and moves the
branching into Lua where it's natural. Good fit when a device exposes
many attributes and you don't want to maintain five separate rules.

### 10.8 Round-trip JSON through cjson + MQTT (echo test)

Quick sanity check that the stack is wired end-to-end:

```lua
-- /scripts/echo.lua — DO script.run "echo" from any rule.
local cjson = require("cjson")

local payload = cjson.encode({
    msg = "hello from zhac",
    up  = zhac.millis(),
    ev  = (...) or {},   -- trigger context passed by simple_rules, if any
})
zhac.publish("home/echo", payload)
```

Subscribe `home/echo` with `mosquitto_sub -t home/echo` to watch it
fire on every trigger.

---

## 11. Troubleshooting

### Parse error on load

Symptom: boot log shows `compile 'motion': ...parse error near ...`.
The script isn't spawned. Cause: Lua syntax error in the source.

Fix: fix the syntax. The error message and line number come from
Lua's own parser. Save the fixed script and press Apply on the
Scripts page (or restart the hub).

### `zhac.sleep: timer pool exhausted`

Symptom: ERROR-level `lua_sched` log with that message, usually from
a busy-looping handler.

Cause: all 16 timer slots are in use. Multiple scripts are sleeping
concurrently and the pool hit its cap.

Mitigations:
- Reduce concurrent sleepers.
- Raise `CONFIG_LUA_ENGINE_TIMER_POOL` (bounded at 64 by the Kconfig
  range) via `menuconfig` + rebuild.
- Wrap calls in `pcall` to recover gracefully:

```lua
local ok, err = pcall(zhac.sleep, 500)
if not ok then
    zhac.log("W", "sleep saturated: " .. err)
    -- fallback: busy-wait is NOT advised; just skip this iteration
end
```

### Script runs but `zhac.set_attr` returns `false`

Symptom: handler fires, `ESP_LOGW` line like
`set_attr: device 0x... not in pool` or `set_attr: bad ieee '...'`.

Cause: the IEEE string doesn't parse, or the device has left the
network.

Fix: double-check the IEEE via `GET /api/devices`. Valid formats are
`"0x001234567890ABCD"` and `"001234567890ABCD"` — pasted with a
stray space or the wrong case, they silently hash-mismatch.

### SPIFFS full when writing a new script

Symptom: `PUT /api/scripts/<name>` answers `500 write failed` with
`lua_script: mount 'scripts' failed: ESP_ERR_INVALID_STATE` in the
log, or the write succeeds but the file is 0 bytes.

Cause: the `scripts` partition is full or its FS is corrupted.

Fix: delete unused scripts; if the partition is actually empty and
still rejecting writes, erase the SPIFFS partition via OTA-recovery
or `esptool` and let the lazy mounter reformat it.

### Script edit doesn't take effect

Symptom: you edited `/scripts/foo.lua` via REST, but `on_*` handlers
you registered in the old version still run.

Cause: `on_*` registrations persist in the Lua registry until the
master state is recreated. Editing a script doesn't kill handlers
the old version already installed.

Fix: press Apply on the Scripts page (`script.reload`, which calls
`lua_engine_reload`): a fresh Lua state with only the current sources,
no restart. A restart does the same.

### Deep nesting and recursion

Symptom: a script error `C stack overflow`, `pattern too complex`, or
one of cjson's nesting errors.

Cause: TaskLua's C stack is bounded, so Lua is too: at most 16 nested
levels of C calls and parser nesting (`pcall`, `string.gsub` callbacks,
metamethods, nested functions, tables and parentheses; `LUAI_MAXCCALLS`
in `zhac-components/components/lua_engine/lua_limits.cmake`), 16 levels of JSON, and
32 levels of pattern-matching recursion (`MAXCCALLS`): past that a
pattern fails with `pattern too complex`. In a pattern, each optional
item (`a?`) or repetition costs about one level and each quantified
capture such as `(%d+)` three, so about 10 such captures fit (an
ISO date and time, 6 captures, matches); plain characters cost nothing.
The 32 KB stack (`CONFIG_LUA_ENGINE_TASK_STACK_BYTES`) holds the
deepest of these, so a script that goes deeper gets a Lua error instead
of crashing the hub. Ordinary scripts need 5 to 10 nesting levels.

Fix: flatten the recursion (a loop, or more coroutines via
`zhac.on_*`), split long patterns, flatten the JSON. If the hub still
restarts while its scripts start, after two restarts in a row it holds
them (status `scripts_held`): fix or delete the script, then Apply.

---

## 12. Limitations and deferred features

None of the items below are currently wired. Call-site TODOs live in
the source or the plans directory — no code here invents a missing
surface.

### 12.1 Not exposed from Lua

- **ZDO bind / unbind.** `zhac_lua_module.cpp` exports no such
  function. Use the WebSocket `device.bind` command instead.
- **Group multicast.** No `zhac.group_*` functions. Use REST
  `POST /api/group/cmd` or script multiple per-device
  `zhac.set_attr` calls.
- **Raw ZCL write.** `zhac.set_attr_raw` is not exported. For
  unmapped attributes you need a device definition in `embedded-zhc`.
- **Persistent KV.** No `zhac.kv_*` module. Persist state via the
  device shadow on a real device, or wait for the KV store plan
  ([FEATURES.md](FEATURES.md), L20).
- **Raw frame capture (`ZCL_RAW`).** Not wired into `zhac.on_*`.
  Unhandled cluster frames still hit the EventBus but no Lua hook
  routes them in. Workaround: bridge to MQTT and subscribe from
  outside.
- **Alerts API.** The hub keeps no alert list. Send a Telegram
  message (`zhac.telegram_send`, §5.15) or an MQTT message
  (`zhac.publish`, §5.6) instead.

### 12.2 Run time and errors

- **50 ms between two `zhac.sleep` calls** (`zhac.http_get` and `zhac.http_post` count as one). All scripts share one task,
  so a handler (or the top level of a script) that runs longer is
  stopped with `lua_engine: resume exceeded 50000 us budget` in its last
  error. `pcall` cannot catch it, and what the handler had not done yet
  is not done. Split long work: `zhac.sleep(10)` inside the loop starts
  a new 50 ms. The time `zhac.set_attr` waits for the radio does not
  count, up to 30 s in all between two sleeps.
- **No error-rate auto-disable.** An infinitely-crashing handler
  keeps firing; only the error counter bumps.
- **No script-to-script calls.** Coroutines spawned from different
  registrations share the master state but there is no convention
  for calling one from another. `require "<other_name>"` works (via
  the SPIFFS loader) but evaluates the other script top-to-bottom
  into a module table each time — it's not a cheap operation.

### 12.3 Bundled and optional library modules

**Bundled (default on):**

- **`cjson`** (`CONFIG_LUA_ENGINE_WITH_CJSON`, default **y**). JSON
  encode/decode from openresty/lua-cjson 2.1.0.14, vendored under
  `zhac-components/components/lua_cjson/src/`. `require "cjson"` returns the module;
  `cjson.encode(tbl)` / `cjson.decode(str)` are the core entry points.
  Encode and decode nesting are capped at 16 at init, and the depth
  setters and `cjson.new` are removed, so neither a script nor a payload
  can overflow TaskLua's C stack. See
  [lua-cjson manual](https://github.com/openresty/lua-cjson) for the
  full API (`encode_sparse_array`, `null`, etc.; `encode_max_depth`,
  `decode_max_depth` and `new` are not available here).

**Off-by-default** — flip the Kconfig flag, drop the sources under
`components/<module>/`, rebuild:

- **`lpeg`** (`CONFIG_LUA_ENGINE_WITH_LPEG`). Pattern matching.
  Expects `luaopen_lpeg`.
- **`miniz`** (`CONFIG_LUA_ENGINE_WITH_MINIZ`). zlib
  compress/decompress. Expects `luaopen_miniz`.

---

## See also

- `docs/RULES_DSL.md` — rule engine grammar, including the
  `DO script.run "<name>"` action used to dispatch into Lua.
- `docs/REST_API.md` — REST surface for script CRUD.
- `docs/web/zhac_web_ui.md` — WebUI walkthrough.
- `docs/plans/2026-04-21-lua-engine-plan.md` — historical design
  brief; marked DONE.
- `zhac-components/components/lua_engine/README.md` — component-local notes and
  phase tracker.

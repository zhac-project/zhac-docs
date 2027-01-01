<!--
SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Neighbour hubs: events between hubs

Several ZHAC hubs in one local network, for example one in each building of a plot, can work together: a rule on one hub
sends an **event**, and a rule on another hub reacts to it. The hubs talk to each other directly. There is no broker, no
server and no internet in between.

Only events travel. Each hub keeps its own Zigbee network, devices, rules and web page, and a neighbour hub can neither see
nor switch its devices. What happens after an event is decided by the rules of the hub that gets it.

It needs a hub with API 1.4 or later (`api_version` in `GET /api/status`).

## Set up

1. **On the first hub** open **Settings › Neighbour hubs**, give the hub a short name (`house_a`) and press **Create a group**.
2. Press **Show the code** and copy the code. It looks like `zhac-group-` and 32 more characters.
3. **On every other hub** open the same card, give that hub a name of its own (`house_b`), press **Join a group** and paste the
   code.

After a few seconds each hub lists the others with their addresses and whether they answer. A group holds up to 16 hubs. A hub
is in one group at a time.

A name is 1 to 15 characters: `a-z`, `0-9`, `_` and `-`, a letter first. Two hubs of a group cannot have the same name.

**Hubs find each other through mDNS**, and are known by a number of their own, not by the address: a new address from the
router changes nothing. If your network does not pass mDNS on (separate VLANs, some Wi-Fi extenders), press **Add by address**
on one of the two hubs and type the address of the other. The hubs must be able to reach each other over IPv4, on the port of
their web page: 80 on a board. A hub whose page is on another port is added as `192.168.1.21:8080`; every hub of the
group that is to exchange events with it, in either direction, needs a firmware newer than v2026123101.

## Rules

On `house_a`, the hub that has the motion sensor:

```
ON yard_sensor#occupancy=1 DO hub.event house_b yard_motion ENDON
```

On `house_b`, the hub that has the lamp:

```
ON Event#house_a/yard_motion DO zigbee.set porch_light state 1 ENDON
```

| Written | Meaning |
|---------|---------|
| `hub.event house_b yard_motion` | send the event `yard_motion` to `house_b` only |
| `hub.event * fire` | send the event `fire` to every other hub of the group |
| `ON Event#house_a/yard_motion` | fires on `yard_motion` sent by `house_a` |
| `ON Event#*/fire` | fires on `fire` sent by any neighbour hub |
| `event yard_motion`, `ON Event#yard_motion` | an event of this hub only, as before |

- **Both words are always needed.** `hub.event yard_motion` without a hub is refused when you save the rule, and so is the name of a
  hub that is not in the list.
- `hub.event *` does not fire on the hub that sends it. To react there as well, add an action to the same rule:
  `DO hub.event * fire ; event fire`.
- A hub that joins the group later gets the `*` events at once. The rules need no change.
- An event name is one word of up to 47 characters. It carries no value: use two events (`gate_open`, `gate_closed`).
- **Events do not go round and round between hubs.** A rule that a neighbour's event started may send an event on to a named hub
  but not to `*`, and a chain of events ends after 8 steps. This covers events only. With a timer, a script or a device's state
  in between, a new chain begins: do not write rules that copy a lamp's state from each hub to the other.

An alarm that sounds in every building, with one rule on each hub to send and one to receive:

```
ON smoke_kitchen#smoke=1 DO hub.event * fire ; sound.play fire loop ENDON
ON Event#*/fire DO sound.play fire loop ENDON
```

This is a convenience, not a fire alarm system: keep standalone smoke detectors.

## When a hub does not answer

The receiving hub confirms every event. Without a confirmation the sender keeps trying for 10 seconds, then gives up and
writes a warning to its log (`event yard_motion did not reach house_b: no_answer`). **The event is not delivered later**: a light
that goes on an hour after the motion helps nobody. The card counts the events that did not reach each hub.

With `*` every hub is sent its own copy, so one that is switched off does not hold up the others.

An event that arrives fires once, also when it had to be sent again. The exception is a receiving hub that restarts in the
middle: it may then fire the event a second time.

A hub in safe mode (after several failed starts) neither sends nor takes events.

The rule's status on the Rules page shows `action_error:hub.event` when the event could not be sent at all, for example because
the named hub was removed from the list or renamed.

## Changing the group

- **Rename** changes this hub's name. The other hubs learn it by themselves, but their rules do not: change
  `hub.event <old name>` and `Event#<old name>/…` there. To swap the names of two hubs, give one of them a third name first.
- **✕** takes a hub off the list. It is meant for a hub that is gone. One that is still in the group comes back by itself: to
  take a working hub out, press **Leave the group** on that hub.
- **A replaced board** set up from new has a new number. Remove the old entry on each hub first if you want to give the new board
  the same name. A board restored from a full backup keeps its number and its place in the group.
- **Leave the group** makes this hub forget the code and its neighbours. Its rules stay, but `hub.event` in them stops working.

## Security

- The code is the group's key, 128 random bits. Every message is signed with it (HMAC-SHA-256), and a hub proves that it knows
  the key without sending it. A device without the key cannot send an event, a recorded message does not work a second
  time, and one that was held up for more than 20 seconds does not work at all.
- **The key only allows events.** It is no password to the hub: whoever has it can fire `Event#…` rules, but cannot read or
  switch devices, change rules or settings, or sign in.
- **What an event does is up to your rules.** Every hub of the group has the same key, so the hubs trust each other fully: any of
  them could send an event under the name of another. Think twice before an `Event#…` rule opens a lock or a gate.
- The events are signed, not encrypted: someone who listens in your network can read `yard_motion`.
- The hub's page is plain HTTP, so show and copy the code only inside your own network. While sign-in is off, anyone in the
  network can open the page and read the code.
- **If a hub is stolen**, the key is in its flash. Leave the group on every hub, create a new one and join it with the new code.

REST: [`/api/hubs`](REST_API.md#neighbour-hubs). Rules: [`hub.event`](RULES_DSL.md#hubevent-hub-event).

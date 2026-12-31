<!--
SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Wall panels on the hub

A HomeTiles wall panel (an ESP32 board with a touch screen) can connect straight to a ZHAC hub in the same network. It shows the
devices you choose for it and switches them. There is no broker, no server and no internet in between, and the panel's firmware
stays as it is.

It is off until you switch it on. Up to four panels, each with up to 64 devices. It needs a hub with API 1.4 or later
(`api_version` in `GET /api/status`) and a panel with a HomeTiles firmware that has the fields **Cloud URL** and **Panel token**.
The [browser flasher](https://zhac.org/flash/#panels) installs that firmware over USB: choose the exact model of your panel. The
original HomeTiles releases do not have these fields.

## Set up

1. **On the hub** open **Settings › Wall panels** and switch on **Let panels connect**. The hub needs no restart. The card shows
   the address for the panel, for example `ws://192.168.0.20:8090`.
2. Press **Add a panel**, give it a name, tick its devices and press **Save**. The card shows the panel's token. Leave it on the
   screen: it is shown only now.
3. **On the panel's own web page** open the connection settings, change the connection from MQTT to the other one, and enter the
   hub's address as **Cloud URL** and the token as **Panel token**. The panel's firmware calls the far end of this connection a
   cloud; here it is your hub.
4. After a few seconds the card says **connected**, and the panel's tile editor offers the devices.

A panel is connected to one place at a time: tiles that you made with another connection have to be bound to the hub's devices
once again.

Give the hub an address that does not change (**Settings › Ethernet**, or a reservation in the router): the panel looks for it at
the address you typed.

## What a panel shows

| Device | On the panel |
|--------|--------------|
| Lamp, plug, switch | on and off, brightness, colour, colour temperature; each channel of a multi-channel switch by itself |
| Thermostat | temperature, set point, mode, preset |
| Blind | open, close, stop, position |
| Sensor | its values and contacts, with a chart of the last 24 hours for numbers |
| Numbers and choices that can be set | an editable value, also those of the `Home` device ([HOME_MODES.md](HOME_MODES.md)) |
| Alarm | the state only |
| Lock | not shown as a lock; its other values, such as the battery, are |

Settings of a device (its **Options**, a child lock, the power-on behaviour) are left out, and so are values that hold a secret
such as a PIN code. If the devices you chose do not fit into the panel's list, the card says how many were left out.

Not there: weather, scenes, energy per week or month, and devices of another hub on the same panel. The charts come from the hub's
memory and begin anew after it restarts.

## Changing a panel

- **Edit** changes the name and the devices. The panel gets the new list at once.
- **New token** cuts the panel off until you enter the new token in it.
- **✕** removes the panel. It is cut off at once and its token stops working.
- **Let panels connect**, switched off, cuts off all of them and closes the port. The list of panels is kept.

## Security

- **Whoever stands in front of the panel can switch what you chose for it.** A panel asks for no password. It cannot open a lock
  or change the alarm.
- **A token belongs to one panel** and reaches only that panel's devices. It is no key to the hub: it does not open the hub's page,
  its settings or its API. The hub keeps only the token's hash, so it cannot show it again.
- The connection is not encrypted, as the hub's own page is not: someone who listens in your network can read the token and the
  values. Do not forward port 8090 to the internet.
- The list of panels is not part of a backup. On a new board add the panels again.

## When it does not work

| What you see | Why |
|--------------|-----|
| The panel says that the token was rejected or revoked | The token has a typing error, or the panel was removed or got a new token. Press **New token** and enter it again |
| The panel stays "Not connected" | The address is wrong or has changed, **Let panels connect** is off, or the panel is in another network that cannot reach the hub's port 8090 |
| A tile shows no value, or "unavailable" | The device is offline, has left the hub, or is no longer ticked for this panel |
| The card is missing | The hub's firmware is older than API 1.4 |

REST: [`/api/panels`](REST_API.md#wall-panels).

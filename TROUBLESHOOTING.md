<!--
SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Troubleshooting

One page for the things that go wrong on a hub in a home. Each entry says what you see, why,
and the one thing to do next. When a step says "Info" or "Log", that is a page in the hub's
web UI. If a fix here does not work, [open a bug](https://github.com/zhac-project/zhac-docs/issues/new?template=bug.yml)
and paste the relevant Log lines; the Log never contains your password or API token.

## I cannot find the hub

**`http://zhac.local` does not load.** Some Android phones and older Windows PCs do not resolve
`.local` names. Open your router's client list and look for a device called **zhac**; open
its address (for example `http://192.168.1.47`). Bookmark that address.

**Two hubs, or a hub that was replaced.** Every hub calls itself `zhac`, so with two on one
network the name may point at either. Use the address from the router's list, and give each
hub a different name under Settings → Network (hostname) so the router shows which is which.

**The hub has a fixed address, and the network changed** (a new router, another house). Plug the hub in and wait about six
minutes: when the gateway it knows does not answer, it asks the new router for an address. Look for it there as **zhac**, then set the
address anew under Settings → Ethernet. The same helps after a full backup was restored in another network: the backup holds the
fixed address too. A fixed address without a gateway has no such way back; there the hub can only be reached from its own network.

**The page loads but stays empty.** The browser reached the hub but the WebSocket did not
connect. Reload once. If it stays empty, another browser may be signed in with an old
password: sign out there, or open Settings → Auth on a browser that works and rotate the
token.

## Set-up and passwords

**"Set-up window closed."** A hub with no password only lets one be set in the first ten
minutes after power-on, so a hub nobody claimed cannot be taken by whoever finds it later.
Unplug the hub, wait a few seconds, plug it back in, wait half a minute, then reload and set
the password within ten minutes.

**"Storage error" or "The hub's sign-in storage is not readable."** The flash area that holds
devices, rules, names and passwords could not be used when the hub started. The hub does not
erase anything on its own and locks itself rather than opening up: on a Wi-Fi hub it comes up
as an access point. Connect USB, read the token it prints on the serial console at that boot,
sign in with *Use API token instead*, then use **Settings → Storage error → Erase storage and
restart**. That erase is the only way forward: pair the devices again afterwards and restore
your last backup for names, rules and scripts.

**I forgot the password.** On the login page enter a wrong password five times, until the
page says to wait a minute. Then connect a USB cable to the hub and open its serial console at
115200 baud (the browser flasher has a *Logs* button that does this), and power-cycle the hub:
the boot after a password lockout prints the hub's API token in full. On the login page choose
*Use API token instead*, paste it, then set a new password under Settings → Auth. Only someone
with physical access to the hub can do this. Other boots print only the token's last four
characters, so a boot log shared for support does not carry it.

**"Too many wrong passwords — wait a minute."** Five wrong passwords from one address lock that
address out for the rest of the minute; the lock is per device, so a phone and a laptop lock
separately. Twenty wrong passwords within a minute from any number of addresses lock the
password for everyone for that minute. A browser that is already signed in is not affected.

## Pairing devices

**"The Zigbee radio is not running."** Nothing can pair or report until it runs. Restart the
hub. If the message comes back, the radio has no firmware yet: on the ESP32-P4 board the
ESP32-C6 must be flashed once through its own header, see the wired hub's README, *Zigbee
radio*. Info shows the radio's last error; `radio_crashed` after a firmware update means the
radio image and the hub firmware do not match, so flash the radio image from the same release.

**Nothing appears after "Add a device".** Hold the device's reset button until its light
blinks fast; that clears the network it was on before (a device that thinks it is still paired
elsewhere never looks for a new hub). Bring it within a few metres of the hub for pairing; it
can go back afterwards. Then press *Retry*.

**It joined but stays at "reading what it is…".** Battery devices sleep between reports, so
the hub cannot ask them questions. Press the device's button once to wake it. If it stays
silent for a minute, move it closer and re-pair.

**"No definition for what it reports."** The device joined and works as a radio, but the hub
does not know how to read it. It stays paired and does nothing yet. Open a
[device request](https://github.com/zhac-project/zhac-docs/issues/new?template=device-request.yml)
with the two values the panel shows (model and manufacturer); a definition is usually a small
change.

**Values stop updating for one device.** Its "last seen" on the Devices page says when it last
spoke. A battery device that has been silent for hours is either out of range (the LQI column
was low) or out of battery. Mains devices that go silent after a router reboot usually come
back within a few minutes; if not, power-cycle the device.

## Time and schedules

**"The hub's clock is not set yet."** No ZHAC board has a battery-backed clock. After every
power cut the hub asks the router for a time server and, failing that, the internet; on a
network without internet access whose router serves no time, it cannot. Either name a time
server on your own network under Settings → Time (many routers serve one; enter the router's
address), or open the web UI: the browser hands over its clock.
Until the clock is set, "last seen" shows "—" and scheduled rules wait; everything else works.

**A scheduled rule fires at the wrong hour.** Set the time zone under Settings → System. The
clock itself is always UTC; rules use the zone.

## Timers

**A device has no Timers tab.** Timers are for mains devices with a plain on / off switch: plugs,
relays, in-wall switches and lights. Battery devices, a fan controller's own fan switch and the
hub's own outputs (Hub I/O) have none yet, and neither does a channel whose label is longer than
20 characters. [TIMERS.md](TIMERS.md#which-devices-get-timers) has the full list.

**The card shows "Timer running" without a time.** The hub's clock is not set yet (see above).
The timer still runs; the time appears once the clock is set.

**A timer fired late after a restart or an update.** The hub waits up to a minute for the
Zigbee network and up to about 2 minutes for the clock before it runs the timers it kept. An Off
that fell due while the hub was away goes out then. A missed start whose off is still ahead runs
late; one whose off has passed too is dropped, and so is every start when the hub has no clock
([the table](TIMERS.md#after-a-restart-or-an-update)).

**The device did not switch off.** The hub sends the Off and repeats it after 15 seconds, 1 minute
and 5 minutes until the device reports it. A device that stays out of reach for longer than that
stays on, and the hub's log has a warning. Check the device's link on the Map tab.

## Updates

**"The new firmware is on trial."** After an update the hub keeps the new firmware only once
its storage, web server and radio have stayed healthy for five minutes in a row. A restart or
power cut before then goes back to the previous version. Wait; do not start another update
meanwhile.

**"The image is …, not the zhac-wired-core firmware."** The file is not the hub's own
firmware, for example the one-time Zigbee radio installer, which goes on over USB with the
browser flasher. Use the hub firmware's `-ota.bin` for your board.

**"The image is an older release … than the one running."** A wired hub installs an older
release only when you ask for it: pick it in the version list, which asks first, or tick
*Allow an older version* under *Advanced*. Older firmware may lack fixes and may not read
everything the newer one saved; if devices are missing afterwards, update again.

A pre-release (`v…-rc1`) counts too: one older than what runs asks first, like an older release.

**"The update server redirected the download; the hub restarts."** The server answered the
hub's check and then sent the download elsewhere. The hub stops there: it takes nothing from the new
address, writes nothing, and restarts on its current firmware. Use the release's own `-ota.bin` link.

**"The download is not a firmware image, or it broke off."** Use the `-ota.bin` file, not the
full-flash `zhac-wired-<board>-<tag>.bin` image, which is for the browser flasher. If it was the
right file, the connection dropped at the start: start the update again.

**"The image (… MB) does not fit this hub's 6.00 MB firmware slot."** Hubs installed before
December 2026 have 6 MB firmware slots; newer firmware may need the 7 MB ones. Reinstall once
with the [browser flasher](https://zhac.org/flash/), **Erase the whole flash first** unticked:
the Zigbee network, devices, rules, settings and sign-in stay, and the hub copies your Lua
scripts to their new place on its first start. After that, network updates work again. See
[the flash layout](#the-flash-layout).

**"The last update was undone."** The new firmware never became healthy within ten minutes,
so the hub went back to the previous version by itself. The reason on the OTA page says which
check failed. *Zigbee radio not ready* after an update means the radio image needs updating
from the same release first. Try the update again once that is done; if it comes back, open a
bug with the reason.

**"Could not reach GitHub from this browser."** The OTA page lists versions by reading
GitHub from your browser. On a network without internet access it cannot, and the hub could not
download the file either. Download the `-ota.bin` from the releases page on another device,
host it on your own network, and use *Advanced: install from a URL*.

**Is the update genuine?** The hub fetches over HTTPS with the server's certificate checked, so
what arrives is what GitHub serves. `SHA256SUMS` in the release lets you check a hand-downloaded
file; `sources-<tag>.txt` names the commits it was built from. Images are not signed, so only
install from the OTA page's list or the project's own releases page: an image from elsewhere
runs with the hub's full access.

**The update failed while downloading.** Power loss or a dropped connection during the download
leaves the hub on the old firmware: the new one is written to a spare slot and only used once
complete. Just start the update again.

**The hub does not come back after an update.** Wait two full minutes: the hub reboots once
into the new firmware and, if that fails, once more into the old one. If it is still not
reachable, connect USB and check the serial console; the browser flasher can write a full
image, which keeps devices, rules and settings as long as you do not erase the flash.

## MQTT

**The broker over `mqtts://` does not connect.** The hub checks the broker's certificate against
the usual certificate authorities, its name against the address, and, once its clock is set, its
dates. A home broker with its own CA or a self-signed certificate passes none of the first two:
paste the SHA-256 fingerprint of its certificate into *Settings → MQTT* (the hub then trusts that
certificate only). `openssl x509 -noout -fingerprint -sha256 -in broker.crt` prints it. A pinned
certificate is trusted whatever its dates; any other expired certificate is refused once the hub
knows the time, or when it ended before the hub's firmware was built: renew it.

**"Unencrypted" under the broker address.** An `mqtt://` address with a user name sends it and the
password in clear, and whoever reads them can control your devices through the broker. Turn TLS on
in the broker and use `mqtts://`, with the fingerprint if the certificate is your own.

## Backups

Settings → Backup makes two kinds of backup. Save one after you finish setting up, and again
after big changes.

**The full backup** is the whole hub in one file: the Zigbee network with its keys, the
devices, rules, scripts, settings and sign-in. The hub encrypts it with a password you choose
(8 to 63 characters; the hub counts bytes, so fewer with non-Latin letters). The file holds the
network keys, so keep it and its password safe.

- **Same hub, fresh flash** (you erased it): set a password, then restore the full backup
  under Settings → Backup. The devices keep working without pairing again; the password and
  the API token come from the backup.
- **Replacement hub**: flash the new board, restore the full backup on it, and keep the old
  hub switched off for good: two hubs must never run the same network. A restore on the same
  hub has run on hardware; a restore onto a different board has not been confirmed on hardware
  yet, so please [report](https://github.com/zhac-project/zhac-docs/issues/new/choose) how it
  went.
- **"The backup comes from newer firmware: update this hub first."** Install that firmware
  version or a newer one, then restore.
- **"This hub's storage layout differs from the backup's."** A hub installed before 2026-10-25
  has a smaller Zigbee storage area. Its backup restores onto a newly flashed hub, but not the
  other way round.
- **"The hub is still checking its last firmware update: wait a few minutes."** A restore
  waits until the update's trial is over.
- **A full backup from before the 7 MB firmware slots** restores everything but the Lua
  scripts (their storage has another size now); the hub keeps the scripts it has.

**The plain backup** holds device names, rules, scripts, collections and their members. It does
not hold the Zigbee network (its keys and the devices' membership), the admin password or the
API token. After an erase or on a new board, pair every device again and then restore it:
names and rules attach by device address, so they come back as each device rejoins.

**Ordinary firmware update**: nothing to do; devices, rules, scripts and settings stay.

## The flash layout

Both boards have 16 MB of flash. Since December 2026:

| Part | Address | Size | Holds |
|---|---|---|---|
| nvs | 0xD000 | 64 KB | settings, sign-in |
| ota_0, ota_1 | 0x20000, 0x720000 | 7 MB each | the firmware and the web UI, two slots for safe updates |
| zb_storage | 0xE20000 | 128 KB | the Zigbee network and its keys |
| zhac_data | 0xE40000 | 1 MB | devices, their last values, rules |
| coredump | 0xF40000 | 64 KB | the last crash report |
| scripts | 0xF50000 | 704 KB | Lua scripts |

Hubs installed earlier have 6 MB firmware slots and the scripts at 0xC20000 (2 MB). The
browser flasher with **Erase the whole flash first** unticked writes only the boot loader,
this table and the firmware, so it moves a hub to the new layout and keeps everything else;
the scripts are copied over on the first start.

## Where the details are

- [FIRST_20_MINUTES.md](FIRST_20_MINUTES.md) — the set-up path this page assumes.
- [RULES_DSL.md](RULES_DSL.md) — every trigger and action a rule can use.
- [HOME_ASSISTANT.md](HOME_ASSISTANT.md) — MQTT discovery and its own troubleshooting.
- [REST_API.md](REST_API.md) — the status fields mentioned above (`clock_set`, `ota_state`,
  `ota_rollback_reason`, `auth_setup_secs_left`, `radio_error`).

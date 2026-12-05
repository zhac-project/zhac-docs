<!--
SPDX-FileCopyrightText: 2025-2026 Evgenij Cjura and project contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Vendored code

## `qrcode.js`

The flasher draws the QR code of the hub's address with this encoder, offline: the page loads
no script from a CDN.

- **Project:** [qrcode-generator](https://www.npmjs.com/package/qrcode-generator) by Kazuhiko Arase
  (<https://github.com/kazuhikoarase/qrcode-generator>)
- **Version:** 2.0.4
- **Licence:** MIT (`../../LICENSES/MIT.txt`)
- **Upstream file:** `dist/qrcode.js` from the npm package `qrcode-generator@2.0.4`
  (<https://www.npmjs.com/package/qrcode-generator/v/2.0.4>)
- **sha256 of the upstream file:** `79ec86f82856005b1c887905cfccfcfbec3821ca61c7fd5a952faa5f778f791c`

The vendored file is the upstream file with two lines prepended, and nothing else changed:

```
// SPDX-FileCopyrightText: Kazuhiko Arase
// SPDX-License-Identifier: MIT
```

To check it: `tail -n +3 qrcode.js | sha256sum` prints the sha256 above.

It is loaded as a classic script (`<script src="vendor/qrcode.js">`) and defines
`globalThis.qrcode`.

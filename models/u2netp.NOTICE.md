# u2netp.onnx (background remover)

Served at `/models/v1/u2netp/u2netp.onnx`, sha256 `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8`,
4,574,861 bytes (Sebin's upload, 2026-12-15).

- **Weights:** U-2-Net, the small u2netp model, by Xuebin Qin, Zichen Zhang, Chenyang Huang, Masood Dehghan,
  Osmar R. Zaiane and Martin Jagersand. Apache License 2.0.
  https://github.com/xuebinqin/U-2-Net at commit ac7e1c817ecab7c7dff5ce6b1abba61cd213ff29 (LICENSE read there).
  Full text: `licenses/third-party/u2net-ac7e1c8-LICENSE.txt`.
- **ONNX conversion:** rembg by Daniel Gatis, MIT License, Copyright (c) 2020 Daniel Gatis.
  https://github.com/danielgatis/rembg at commit 525eb5431c6a893f951e9b22c2642ca5dd579e47 (LICENSE.txt read there).
  Full text: `licenses/third-party/rembg-525eb54-LICENSE.txt`. No rembg code is used: Localkit's wrapper
  (`engines/bgmask/`) is its own.

Localkit does not change the file. Both notices are listed on the site's /licenses page.

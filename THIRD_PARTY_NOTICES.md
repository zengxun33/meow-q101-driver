# Third-Party Notices & Attributions

`meow-q101-driver` incorporates or interoperates with the following open-source projects and hardware protocols. We gratefully acknowledge their authors.

---

## 1. Liquid Glass WebGL2 Components (`assets/onemorethink-tabs-engine.js`)
- **Upstream**: [`bilalgursen/liquid-glass`](https://github.com/bilalgursen/liquid-glass) (`liquidglass.onemorethink.dev`)
- **License**: MIT License
- **Usage**: Bundled offline as `assets/onemorethink-tabs-engine.js` (TypeScript types stripped for zero-dependency offline single-file HTML execution) powering refractive `GlassTabs`, `GlassLayer` / `GlassButton`, `GlassToast`, and `RangeSlider` components.

```text
MIT License

Copyright (c) Bilal Gursen (liquidglass.onemorethink.dev)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
```

---

## 2. Lumen GlassLens WebGL2 Button (`<lumen-glass-lens>`)
- **Author**: Brooklyn Nicholson (Copyright © 2026)
- **License**: MIT License
- **Usage**: Embedded in `template.html` powering the refractive WebGL2 `START` button on the welcome splash screen.

---

## 3. LaserFlow WebGL2 Welcome Shader
- **Reference / Inspiration**: [ReactBits (`DavidHDev/react-bits`)](https://github.com/DavidHDev/react-bits) LaserFlow effect.
- **Usage**: Standalone vanilla WebGL2 shader adaptation embedded in `template.html` for the first-launch welcome overlay.

---

## 4. Side-LED HID Extension Protocol (`0xFE 0x53 0x4C`)
- **Upstream**: [`xiaoliu-heng/q101-mq80-battery-bar`](https://github.com/xiaoliu-heng/q101-mq80-battery-bar)
- **Usage**: This repository does **not** redistribute any proprietary vendor firmware or patched `.bin` binaries. The driver implements host-side HID packets compatible with the open `v3.1.0` Side-LED & battery telemetry protocol documented by `q101-mq80-battery-bar`. Users wishing to unlock independent 9-LED side-bar control and battery percentage telemetry should obtain firmware directly from the upstream release page after verifying hardware compatibility.

---

## 5. Trademarks & Unofficial Project Disclaimer
- **IQUNIX**, **MQ80**, **STARBUFF**, **Q101**, **VIA**, **QMK**, and **Windows** are trademarks or registered trademarks of their respective owners.
- `meow-q101-driver` (Meow Studio) is an independent, unofficial community open-source project and is not affiliated with, endorsed by, or supported by IQUNIX or STARBUFF.
- The Meow Studio cat icon/logo (`assets/meow_icon_white.png`, `assets/meow_logo_white.png`, `app/meow_desktop.ico`, `app/app.ico`) and the 5 bundled keyboard visual layers (`assets/01_barebone.jpg`–`assets/05_hero_splash_kb.png`) are included for use with this project under the repository's MIT License.

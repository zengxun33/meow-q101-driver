# AGENTS.md — AI Agent Deployment & Firmware Safety Protocol (`meow-q101-driver`)

This repository is designed so an AI coding agent (Antigravity, Claude Code, Cursor, Codex, etc.) can clone, build, verify, and help the user deploy **Meow Studio · Q101 Keyboard Driver** on Windows 10/11 safely.

Follow every rule below strictly.

---

## 1. Automated Local Deployment Procedure (Zero Hardware Risk)

When the user asks you to deploy this repository locally:

1. **Verify prerequisites (Windows 10/11 x64)**:
   - Check `node -v` (Node.js 18+ required). If missing, ask the user before installing.
   - Check `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` (built into Windows .NET Framework 4.x).
   - Check Chrome or Microsoft Edge is installed (used for `--app` window host).
2. **Clone & build from source**:
   ```powershell
   git clone https://github.com/zengxun33/meow-q101-driver.git
   Set-Location meow-q101-driver
   powershell -ExecutionPolicy Bypass -File .\build.ps1
   ```
   - `build.mjs` automatically embeds built-in 1:1 calibrated vector keyboard layers if custom studio photos (`assets/01_barebone.jpg`..`05_hero_splash_kb.png`) are not present.
   - Verify `STARBUFF_Q101_WebDriver.html` and `STARBUFF_Q101_Driver.exe` were built cleanly with 0 errors.
3. **Create a Desktop shortcut** (pointing to `STARBUFF_Q101_Driver.exe` with icon `app\meow_desktop.ico,0`).
4. **CRITICAL — NEVER launch `STARBUFF_Q101_Driver.exe` from a tool/sandbox shell**:
   - Many agent command runners execute inside a hidden Windows desktop (`WinSta0\exebox-...` or non-interactive session). Launching the tray EXE there holds the single-instance mutex and port `4179`, making the tray icon invisible on the user's real desktop!
   - Always keep running `STARBUFF_Q101_Driver.exe` processes at `0` after compiling, and instruct the user to **manually double-click the Desktop shortcut** on their own desktop.
   - **Avoid concurrent HID drivers**: Before the user launches `STARBUFF_Q101_Driver.exe`, remind them to **exit any other running MQ80 / Q101 HID software** (such as `Kryra.exe`, vendor tray utilities, or open WebHID VIA tabs) and disable their auto-start so they do not compete on the shared Raw HID (`FF60:61`) channel (no need to uninstall them). Keyboards already running MQ80 stock firmware or `v3.1.0` firmware work out-of-the-box with no reflashing needed.
5. **Post-launch read-only hardware check**:
   - After the user confirms they launched the shortcut, query `http://127.0.0.1:4179/api/hid/state` (read-only `GET`) to report:
     - `connected`, `connection` (`usb` / `rf` / `ble`), `viaVersion`, `sideSupported`, `sideVersion`, `batteryPercent`.
   - If `sideSupported === true`: everything (RGB lighting, VIA v11 key remap, independent 9-LED side bar, live battery, `R-Ctrl+R-Alt+B` 3s peek) is already active!
   - If `sideSupported === false`: explain clearly that **stock firmware already supports main RGB lighting, VIA key remapping, key tester, and IO shortcuts**, and **ask the user** if they want optional guidance to upgrade to `v3.1.0` firmware for independent side-LED & battery telemetry.

---

## 2. Firmware Upgrade Co-Pilot Rules (MANDATORY HUMAN CONFIRMATION)

> **HARD SAFETY RULE**:
> **NEVER** automatically flash firmware, **NEVER** invoke a flashing CLI unattended, and **NEVER** simulate clicks on the "Upgrade / Flash / Start" button of `Updater.exe`!
> The `v3.1.0` experimental firmware is a fixed-address binary patch targeting **only `MQ80-CS836B-V0109-20241220`**, and there is **no verified USB forced-rescue or automatic rollback** if a wrong hardware revision is flashed.

If the user explicitly asks for help upgrading to `v3.1.0`:

1. **Pre-flight checks (read-only, automated by Agent)**:
   - Confirm `sideSupported` is `false` (do NOT re-flash if `v3.1.0` is already active!).
   - Confirm keyboard is connected via **wired USB (`VID 0x320F / PID 0x5055`)**, NOT 2.4G wireless (`PID 0x5088`). If on 2.4G, STOP and ask the user to unplug the 2.4G dongle, plug in the USB cable, and switch the keyboard to USB mode (`Fn+5`).
   - Remind the user to back up any custom VIA keymaps/macros first (you may read Layer 0 via read-only VIA `0x12` and save a backup JSON locally).
2. **Download & cryptographic verification (automated by Agent)**:
   - Direct the user to (or download from) upstream [`xiaoliu-heng/q101-mq80-battery-bar` v3.1.0 Release](https://github.com/xiaoliu-heng/q101-mq80-battery-bar/releases) and the official IQUNIX MQ80 `Updater.exe` from IQUNIX support.
   - Verify the downloaded `.bin` file BEFORE handing off to the user:
     - Exact file size: **`129732` bytes**
     - Exact SHA-256: **`5757c625adf427a4932a9fb9e8e7be0e5a4a88311e4484278d771c5c1b29cf0a`**
     - Expected Telink CRC: **`F2979115`**
   - If the size or SHA-256 does NOT match, **STOP IMMEDIATELY** and warn the user.
3. **Mandatory Human Confirmation Gate (MUST STOP AND WAIT FOR USER)**:
   - Present a clear confirmation checklist to the user and require them to confirm and perform the flash themselves:
     1. Confirm physical keyboard is **IQUNIX MQ80 / STARBUFF Q101** compatible with **`MQ80-CS836B-V0109-20241220`** stock firmware.
     2. Confirm understanding that experimental firmware carries bricking risk with no verified forced USB rescue.
     3. Close `STARBUFF_Q101_Driver.exe` (via tray right-click → 彻底退出后台服务) so it does not compete for the HID device during flashing.
     4. Open official `Updater.exe` manually, select the verified `.bin`, verify target is keyboard `320F:5055` and CRC `F2979115`, and **personally click Start/Upgrade** while keeping USB power uninterrupted until completion.
4. **Post-flash verification (read-only, automated by Agent)**:
   - After the user finishes flashing, replugs/restarts the keyboard, and re-launches `STARBUFF_Q101_Driver.exe`, query `http://127.0.0.1:4179/api/hid/state` and confirm `sideSupported: true`, `sideVersion: "3.1.0"`, and valid `batteryPercent`.

---

## 3. Coding Constraints (If Developing / Modifying This Repo)
- `app/Program.cs`: strictly **C# 5 syntax** (compiled by `.NET Framework 4.x csc.exe` — no `?.`, `$""`, `out var`, `_ =`, or expression-bodied members).
- PowerShell scripts: Windows PowerShell 5.1 compatible (`;` + `$LASTEXITCODE`, no `&&` / `||`).
- Frontend: edit `template.html` only, rebuild with `node build.mjs`, keep `STARBUFF_Q101_WebDriver.html` 100% offline with zero external CDN dependencies.

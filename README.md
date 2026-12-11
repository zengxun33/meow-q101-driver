# Meow Studio · Q101 键盘桌面驱动 (`meow-q101-driver`)

面向 **STARBUFF Q101 / IQUNIX MQ80**（84 键紧凑 75% 机械键盘）的开源 Windows 桌面驱动与离线网页控制台。采用 **原生 Win32 C# 托盘守护进程 + 100% 单文件离线 Web 驱动** 双层架构，支持 **USB 有线与 2.4G 无线直连**、锁屏/休眠极速防掉线恢复、实机 VIA v11 改键与硬件宏，以及 `v3.1.0` 侧灯独立控制与实时电量遥测。

> **免责声明**：本项目为个人/社区开源项目，与 IQUNIX / STARBUFF 官方无隶属关系。所有商标与硬件名称均归其各自所有者所有。

---

## 核心特性

- **双层轻量架构，零外部依赖**
  - 原生 Win32 托盘守护进程（`STARBUFF_Q101_Driver.exe`，C# .NET 4.x，无需安装额外运行时，编译体积 ~95 KB）；
  - 100% 离线单文件 Web 控制台（`STARBUFF_Q101_WebDriver.html`，零 CDN/外链字体依赖，支持本地 `F5` 热更新与可选 SHA-256 云端热更新）。
- **Win11 原生暗色圆角托盘弹窗**
  - 悬停托盘图标极简显示连接方式与电量（如 `2.4G · 电量 58%`）；
  - 右键弹出自绘暗曜石风格悬浮菜单（Win11 DWM 原生圆角与投影、实时状态与电量胶囊、全矢量图标、就地切换开机自启开关、完整键盘导航）。
- **USB / 2.4G 常驻直连与五重唤醒恢复**
  - 关窗收起到托盘后 HID 永不断联；支持锁屏/解锁、休眠/唤醒、亮屏、USB 插拔、2.4G 按键唤醒极速自动续租侧灯。
- **全功能键盘控制**
  - **主键盘灯效**：完整支持 19 种官方 VIA 灯效 + 悬停跟随，调节即写入键盘 Flash 掉电保存；支持「整机显示 / 裸机透视 / 线条显示」三视图切换、视图自动记忆与整机组装动画。
  - **独立左侧 9 颗灯带**（需 `v3.1.0` 扩展固件）：支持 `键盘 / 同步 / 电量 / 常亮 / 呼吸 / 彩虹 / 关` 7 种模式；内置针对 MQ80 磨砂导光条校准的抗串光 + 伽马分段电量条，以及全局快捷键 **`右 Ctrl + 右 Alt + B`** 临时显示 3 秒精准电量条后自动恢复原灯效。
  - **实机 VIA v11 改键与硬件宏**：自动读取键盘当前 Layer 0 键位表，支持常用单键、多媒体、组合键、Q101 功能键与 16 组 512B 硬件宏直接写入键盘 Flash（掉电保存），支持单键与全部还原。
  - **按键测试 & IO 快捷键指南**：三层快捷键屏蔽测试台 + 离线拟真轴体音效合成，IO 快捷键悬停/点击在键盘上实时高亮联动。
- **全站统一离线 WebGL2 光学交互**
  - 内置离线 WebGL2 `GlassTabs`、`GlassButton`、`GlassToast`、`RangeSlider` 与纯黑点阵白雾背景，界面主色与键盘选色完全解耦。

---

## 方式一：复制链接让 AI Agent 一键帮你本地部署（推荐）

本仓库内置了完整的 [AGENTS.md](./AGENTS.md) 与 [AGENT_PROMPT.md](./AGENT_PROMPT.md)。你可以直接把本仓库链接和下面这段话发给你的 AI Agent（Antigravity / Claude Code / Cursor / Codex 等），让它自动从源码编译并在你本机完成部署：

```text
请帮我在本地 Windows 电脑上从源码部署这个开源键盘驱动项目：
https://github.com/zengxun33/meow-q101-driver
请严格按仓库里的 AGENTS.md 执行：检查环境、运行 powershell -ExecutionPolicy Bypass -File .\build.ps1 本地源码构建、创建桌面快捷方式（不要在命令行沙箱里直接启动 EXE，等我手动双击启动后再只读检测键盘状态）。若涉及固件升级，严禁自动刷机，必须先征得我明确确认并由我亲自操作官方刷机工具。
```

> 更多完整提示词（包含「固件检测与安全刷机副驾驶」提示词）见 [AGENT_PROMPT.md](./AGENT_PROMPT.md)。

---

## 方式二：手动从源码编译与运行

### 环境要求
- Windows 10 / 11 x64（系统自带 `.NET Framework 4.x csc.exe`）
- [Node.js 18+](https://nodejs.org/)
- Chrome 或 Microsoft Edge（用于独立 `--app` 窗口宿主）

### 一键构建
```powershell
git clone https://github.com/zengxun33/meow-q101-driver.git
cd meow-q101-driver
powershell -ExecutionPolicy Bypass -File .\build.ps1
```
构建完成后会在目录生成：
- `STARBUFF_Q101_WebDriver.html`（单文件离线前端）
- `STARBUFF_Q101_Driver.exe`（原生 Win32 托盘守护进程）

直接双击 **`STARBUFF_Q101_Driver.exe`** 即可启动！

> **关于打包发布**：运行 `.\build.ps1 -Package` 会在 `dist/` 目录自动产出便携版 ZIP 与 `SHA256SUMS.txt`。  
> **关于 Windows SmartScreen**：开源个人编译的未签名 `.exe` 首次运行可能触发系统提示，推荐直接如上通过源码本地编译，或核对 Release 页的 `SHA256SUMS.txt`。  
> **关于 MQ80 固件与多软件共存**：已刷入 MQ80 原厂或 `v3.1.0` 固件的键盘均可直接一键部署、无需重刷。若电脑上装有其他 MQ80/Q101 控制工具（如 `Kryra.exe`、官方常驻驱动或打开中的网页 VIA），**无需卸载**，只需在运行本驱动时**退出其他工具并关闭其开机自启**，避免共用 Raw HID（`FF60:61`）通道引发抢包或侧灯互相覆盖。

---

## 键盘实拍图层与自定义替换

本仓库已内置 5 张透视对齐的键盘实拍图层与 Meow Studio 猫咪 Logo，克隆构建即可直接获得 1:1 实拍光效体验：

- `assets/01_barebone.jpg`（`1376×768`，裸机无键帽轴体图）
- `assets/02_transparent_unlit.jpg`（`1376×768`，键帽熄灯基准图）
- `assets/03_ice_cyan_lit.jpg`（`1376×768`，冰青背光亮灯实拍图）
- `assets/04_wireframe_xray.jpg`（`1376×768`，线条透视图）
- `assets/05_hero_splash_kb.png`（`1080×388`，启动页透明背景抠图）

> 如果你希望替换为自己的键帽配色实拍图，只需保持相同尺寸与文件名覆盖后重新运行 `node build.mjs`；如需更小体积的纯矢量版，也可运行 `node build.mjs --vector-only`（仅约 `0.78 MB`）。

---

## 原厂固件 vs `v3.1.0` 侧灯扩展固件说明

| 功能模块 | 官方原厂固件 | 刷入 `v3.1.0` 实验固件后 |
| --- | :---: | :---: |
| 主键盘 19 种 VIA 灯效 + 掉电保存 | ✅ 支持 | ✅ 支持 |
| VIA v11 实机改键 & 16 组硬件宏 | ✅ 支持 | ✅ 支持 |
| 按键测试台 & IO 快捷键指南 | ✅ 支持 | ✅ 支持 |
| 电脑独立控制左侧 9 颗灯带 | ❌ 不支持 | ✅ 支持 |
| 实时电量百分比 & 三模遥测 | ❌ 不支持 | ✅ 支持 |
| `右Ctrl+右Alt+B` 3 秒侧灯精准电量速览 | ❌ 不支持 | ✅ 支持 |

> **安全警示**：本仓库**不内置刷机功能，也不分发任何官方闭源或第三方固件二进制文件**。如需解锁侧灯与电量，请自行前往上游开源项目 [`xiaoliu-heng/q101-mq80-battery-bar`](https://github.com/xiaoliu-heng/q101-mq80-battery-bar/releases) 仔细阅读适用型号（仅限 `MQ80-CS836B-V0109-20241220` 基线）与风险说明，使用官方 `Updater.exe` 在 **USB 有线直连模式（`320F:5055`）** 下手动刷入（或参考 [AGENT_PROMPT.md](./AGENT_PROMPT.md) 中的安全副驾驶流程）。刷机存在变砖风险且无已验证的 USB 强制救砖方法，请务必由本人核对校验值后自行操作。

---

## 云端自动热更新（已默认开启）

`update-config.json` 已默认配置为对接本仓库 GitHub Releases（`releases/latest/download/version.json`）并开启 `autoCheckOnStartup: true`：
- 守护进程启动后 3 秒及每 6 小时会在后台静默检测新版本；
- 检测到更高版本号时自动拉取新版 `STARBUFF_Q101_WebDriver.html` 并完成 SHA-256 校验、旧版备份与界面自动刷新，无需重装 EXE；
- 也可随时点击驱动左上角「更新」按钮或托盘右键「检查热更新」手动触发。

---

## 开源协议与致谢

- 本项目基于 [MIT License](./LICENSE) 开源。
- 第三方开源组件授权与协议致谢详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

---

## 用途与免责声明

本项目仅供**个人学习、研究和自用**，与 **IQUNIX、STARBUFF、Telink** 及任何第三方固件作者均无官方关联。本仓库仅提供开源控制软件，不分发任何厂商闭源或第三方固件；软件按现状提供，不承诺兼容性、稳定性、保修或可恢复性。如用户自行刷写外部第三方实验固件，可能导致设备失效、设置丢失，甚至无法通过 USB 恢复，相关风险由使用者自行承担。

请在使用前阅读[完整风险与免责声明](./DISCLAIMER.md)及[第三方说明](./THIRD_PARTY_NOTICES.md)。个人学习用途不改变第三方许可证或厂商权利。反馈问题时请提供键盘型号、连接方式、固件状态、驱动版本与复现步骤，避免上传个人信息或未脱敏日志。

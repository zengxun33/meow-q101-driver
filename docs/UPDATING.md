# Q101 桌面更新与发布

## 旧用户如何升级

| 用户当前使用的版本 | 首次升级 |
|---|---|
| v1.4.6 至 v1.4.8，默认更新配置 | 启动后约 3 秒及随后每 6 小时检查一次。收到新版界面后，刷新或重开窗口，点左上角「升级」，下载并运行一次 Meow-Q101-Upgrade.exe。 |
| v1.4.5 默认配置、关闭自动更新或自定义更新源 | 从[项目发布页](https://github.com/zengxun33/meow-q101-driver/releases/latest)下载升级助手或完整便携包。已配置更新源的旧版也可以手动检查更新。 |
| 独立 HTML | 在发布页下载新版 HTML 或便携包。单独运行网页不能替换电脑上的程序。 |
| 已支持桌面更新的新版 | 后台发现新版本时显示提示。打开「更新」，选择「更新并重启」，在 Windows 确认窗口中同意后执行。选择取消可以继续使用当前版本。 |

旧版的版本标签会随 HTML 更新。新页面会检查桌面程序实际支持的接口，即使旧版托盘显示已更新，也能找到首次升级入口。若新界面未显示，请按 F5 或重新打开驱动。旧程序没有接收 EXE 或退出自身的更新接口，首次升级需要用户运行一次助手并按提示退出旧托盘程序。

助手优先识别运行中的驱动，并显示目标目录。若已退出，请选择原目录中的 STARBUFF_Q101_Driver.exe。核对目录再继续。保留原来的启动路径、快捷方式、开机启动项、driver-state.json 和 update-config.json。v1.4.5 的默认更新配置会继续关闭后台检查，可以在升级后主动检查。需要恢复默认自动检查时，可使用便携包内的默认更新配置，注意保留自定义端口。

## 更新边界

- 桌面更新只替换 STARBUFF_Q101_Driver.exe、STARBUFF_Q101_WebDriver.html 和 version.json。升级助手内嵌配套文件及其 SHA-256。旧文件备份在原驱动目录的 Meow-backup 子目录。
- 首次手动下载时请对照同一发布页的 SHA256SUMS.txt。后续内置桌面更新只从项目固定的 GitHub Releases 地址获取对应标签的助手，并校验文件长度和 SHA-256。自定义 HTTPS 源只允许更新界面。来源信任依赖 GitHub 仓库与 HTTPS，当前未配置独立代码签名。
- 文件占用、权限不足或新程序启动后立即退出时，助手尝试恢复原文件。若启动超时且进程仍在运行，助手会保留备份并提示人工检查，避免覆盖正在运行的程序。若恢复不完整，先退出托盘程序，再从提示的备份目录恢复对应文件，或使用完整便携包。请勿覆盖个人配置。
- 若键盘升级工具还在运行，先让刷写彻底完成并关闭工具，再执行桌面更新。[键盘固件](FIRMWARE.md)由用户单独选择。驱动包不含固件和刷机工具。

## 维护者发布核对

1. 在干净的检出目录中确认 app/MainAudio.cs、app/UpdateCore.cs、app/Upgrade.cs 和 tests 目录都已纳入版本控制。不要提交个人配置、厂商二进制、备份和测试产物。
2. 确定正式版本，更新根目录 version.json 的 version、updatedAt 和 notes。正式版本使用三段数字，正式标签为 v 加同一版本号。测试版本不要推送正式标签。
3. 在 Windows 上运行以下命令。测试程序使用隔离目录，不运行托盘驱动、不访问键盘。

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1 -Package
powershell -ExecutionPolicy Bypass -File .\tests\updates.ps1
```

4. 可选的界面测试需要本地 playwright-core 和 Chrome，使用 node tests/updates.cjs。它会拦截网络、模拟不同版本的桌面接口，不连接真实 HID。正式发布前还需在测试机上完成一次真实的旧版迁移和后续升级，检查取消、重启、设置保留、快捷方式和旧固件兼容性。
5. 正式发布时核对 GitHub Actions 构建、测试及标签。发布页必须同时包含便携 ZIP、Meow-Q101-Upgrade.exe、STARBUFF_Q101_WebDriver.html、dist/version.json 和 SHA256SUMS.txt。上传的 version.json 应为 dist 内生成的版本，保留旧版使用的 version、htmlUrl、sha256 以及桌面版使用的 desktopVersion、upgradeUrl、upgradeSha256、upgradeSize 和 zipSha256。
6. 请勿在生成清单后单独改动 HTML、助手或 ZIP。发布后复核 latest 入口返回的清单、对应标签下的下载链接和校验值。若需撤回，保留原始备份并发布更高版本号的修复包，避免客户端自动降级。

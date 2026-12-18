## Meow Studio Q101 驱动 v1.5.1

新增键盘固件自动检测。点击左上角「更新」，在已有窗口右下角查看兼容性说明。检测到已知旧版本时显示「固件可选升级」。休眠、断开或版本未知时不会推荐刷写。

**本次只更新驱动。** [v0.4.4 实验固件](https://github.com/zengxun33/meow-q101-driver/releases/tag/firmware-v0.4.4)与[手动刷写教程](https://github.com/zengxun33/meow-q101-driver/blob/firmware-v0.4.4/firmware-patches/0.4.4/FLASH-v0.4.4.md)单独提供。驱动不会下载或刷写键盘固件。未刷机或无法确认硬件的 Q101 用户，请先阅读[兼容性说明](https://github.com/zengxun33/meow-q101-driver/blob/v1.5.1/docs/FIRMWARE.md)。

### 安装与升级

- **已有 v1.5.0 桌面程序**　点击「更新」→「更新并重启」，在 Windows 窗口中确认。可以继续保留当前固件。
- **已有 v1.4.6 至 v1.4.8**　默认配置下，收到新版界面后按 F5 或重开窗口，点击「升级」。下载并运行一次 `Meow-Q101-Upgrade.exe`，核对目录后按提示退出旧托盘程序。页面已更新、桌面程序仍旧时也需要这一步。
- **v1.4.5 或关闭自动检查**　手动下载升级助手或完整便携包。
- **首次使用**　下载 `meow-q101-driver-v1.5.1-win-x64.zip`，完整解压到可写目录后运行 `STARBUFF_Q101_Driver.exe`。新用户无需升级助手。
- **独立网页版**　下载 `STARBUFF_Q101_WebDriver.html`。音频灯效依赖 Windows 桌面程序。

更新保留个人设置和快捷方式。请对照同页 SHA256SUMS.txt 校验下载文件。[更新与恢复说明](https://github.com/zengxun33/meow-q101-driver/blob/v1.5.1/docs/UPDATING.md)

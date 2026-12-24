## Meow Studio Q101 驱动 v1.5.6

**新增「反向涟漪」**。主键区平时常亮，敲击后浅暗纹从按键向外散开，再柔和回亮。连打可以叠加，长按只触发一次。在「灯光 → 交互」选择，颜色、亮度和速度沿用现有控件。

**修复硬件宏保存与回放。** 新版写入后会读回核对宏和键位，避免占用其他层已绑定的插槽。旧版已设置但不能回放的宏，请先保留原内容，再用新版重新绑定。驱动升级不会自动改写已有键位。

### 只升级驱动

- 使用 v1.5.0 至 v1.5.5 的用户，在「更新」中点「更新并重启」，按提示确认。收到更新的时间取决于自动检查周期，也可以手动检查。
- 使用 v1.4.6 至 v1.4.8 的用户，默认设置下收到新版界面后按 F5 或重开窗口，点「升级」，按提示运行一次 [升级助手](https://github.com/zengxun33/meow-q101-driver/releases/download/v1.5.6/Meow-Q101-Upgrade.exe)。关闭自动检查或使用更早版本时也可下载完整包。
- 首次使用请下载 [Windows 便携包](https://github.com/zengxun33/meow-q101-driver/releases/download/v1.5.6/meow-q101-driver-v1.5.6-win-x64.zip)，完整解压至可写目录，运行 STARBUFF_Q101_Driver.exe。无需升级助手。

### 按需升级键盘固件

**只更新驱动不会刷写键盘。** 已有灯效可以继续使用。新版 Windows 驱动仅在键盘支持时显示「反向涟漪」。独立 HTML 和旧固件不显示此选项。

需要新灯效时，先备份键位、宏和灯光设置。拔下接收器，用 USB 数据线直连一把已确认兼容的键盘。打开「更新 → 固件可选升级」，匹配后自行选择「仅生成文件」或「生成并打开升级器」。已刷 v0.4.5 无需重刷。若保留 v0.4.4，当前设备 CRC 为 7A1501EB。

v0.4.5 仅针对 MQ80-CS836B-V0109-20241220 基线，实测限一把 Q101。待写入文件应为 131060 字节，CRC 7DED5BBA。请本人确认风险后再手动点 Start。未知批次、主控或固件来源请保留原状。刷写可能清空宏、丢失设置或使键盘无法启动，尚无已验证的 USB 强制恢复或自动回滚。

[固件 v0.4.5 与独立生成器](https://github.com/zengxun33/meow-q101-driver/releases/tag/firmware-v0.4.5) · [刷机指南](https://github.com/zengxun33/meow-q101-driver/blob/v1.5.6/docs/FLASH.md) · [检测范围](https://github.com/zengxun33/meow-q101-driver/blob/v1.5.6/docs/FIRMWARE.md) · [更新与恢复](https://github.com/zengxun33/meow-q101-driver/blob/v1.5.6/docs/UPDATING.md)

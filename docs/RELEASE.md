## Meow Studio Q101 桌面驱动 v1.5.7

**可以只更新驱动。** 本次更新支持识别和生成可选实验固件 v0.4.6。更新驱动不会自动刷写键盘或启动升级器。已有 v0.4.5 的用户可以继续使用反向涟漪。

**遇到异常发热，请停用键盘、停止充电并联系售后，不要尝试刷机排障。** 电量百分比不能用来判断电池是否安全。

### 如何更新

- v1.5.0 至 v1.5.6 用户打开「更新」，选择「更新并重启」并确认。自动检查按本机设置执行，想立即更新可以手动检查。
- v1.4.6 至 v1.4.8 用户收到新界面后按 F5 或重开窗口，点「升级」，运行一次[升级助手](https://github.com/zengxun33/meow-q101-driver/releases/download/v1.5.7/Meow-Q101-Upgrade.exe)。按提示退出旧托盘程序。
- 新用户下载 [Windows 完整便携包](https://github.com/zengxun33/meow-q101-driver/releases/download/v1.5.7/meow-q101-driver-v1.5.7-win-x64.zip)，解压到可写目录，运行 STARBUFF_Q101_Driver.exe。无需另装升级助手。

### 可选固件 v0.4.6

v0.4.6 减少主灯重复绘制，改善无线电量读数在短时波动后的恢复。电量修正最多 5 个百分点，接近低电量时收紧，原有 19% 关灯逻辑和侧灯功能保持不变。

仅收到一把 Q101 刷后正常的反馈，未独立确认刷后设备 CRC。尚无温升、放电电流和续航实测，无法保证解决掉电或发热问题。

仅限已确认兼容 MQ80-CS836B-V0109-20241220 的键盘。其他批次、原厂基线未知或供电异常时不要刷写。已匹配的有线键盘可在「更新 → 固件可选升级」中选择生成文件。先备份键位、宏和灯效，再由本人决定是否在升级器中点击 Start。刷写可能导致设置丢失或键盘无法启动，目前没有验证过的强制恢复或自动回滚。

待写入文件为 131060 字节，CRC 为 **671429C6**。设备已是该版本时无需重刷。

[可选固件和独立生成器](https://github.com/zengxun33/meow-q101-driver/releases/tag/firmware-v0.4.6) · [手动刷写教程](https://github.com/zengxun33/meow-q101-driver/blob/v1.5.7/docs/FLASH.md) · [兼容性](https://github.com/zengxun33/meow-q101-driver/blob/v1.5.7/docs/FIRMWARE.md) · [驱动更新与恢复](https://github.com/zengxun33/meow-q101-driver/blob/v1.5.7/docs/UPDATING.md)

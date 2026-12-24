## Meow Q101 主键灯效 v0.4.5 · 可选实验固件

**新增「反向涟漪」。** 平时整板常亮，按下时暗纹从键位向外扩散，再柔和回亮。支持连打、颜色、亮度和速度调节。保留单键涟漪、蛇形穿梭、音乐律动和音频频谱。保留原有侧灯控制与电量快捷键。Windows 驱动请从[驱动正式版](https://github.com/zengxun33/meow-q101-driver/releases/latest)下载。

推荐先安装 [Windows 驱动 v1.5.6](https://github.com/zengxun33/meow-q101-driver/releases/tag/v1.5.6)。只升级驱动不会刷写固件。需要新灯效的用户可经 USB 有线连接，在「更新 → 固件可选升级」中选择生成固件。刷写完成后，在「灯光 → 交互」选择「反向涟漪」。此灯效不写入永久设置，断电后可能需要重新选择。

**仅限已确认兼容 MQ80-CS836B-V0109-20241220 的键盘。** 实机验收限一把 Q101。未刷机且无法确认硬件、其他批次或 CS9041 请勿尝试。刷写可能清空宏、丢失设置或损坏设备，尚无已验证的强制恢复方法。

1. [先读刷机教程](https://github.com/zengxun33/meow-q101-driver/blob/firmware-v0.4.5/firmware-patches/0.4.5/FLASH-v0.4.5.md)，核对硬件、备份、恢复条件和风险。
2. 下载 [v0.4.5 离线生成器](https://github.com/zengxun33/meow-q101-driver/releases/download/firmware-v0.4.5/Meow-Q101-RGB-v0.4.5.html)，用 Chrome 或 Edge 打开。按提示选择[上游 v3.1.0 BIN](https://github.com/xiaoliu-heng/q101-mq80-battery-bar/releases/download/v3.1.0/MQ80-CS836B-V0109-20241220-BatteryBar-SideHID-v3.1.0-USB-RF-EXPERIMENTAL.bin)，在本地生成固件。无需先刷上游文件。
3. 使用官方升级器手动核验和刷写。只适用于 USB 有线键盘本体，禁止选择无线接收器。

本次在一把 Q101 上验证了 USB 和 2.4G 灯效、无线休眠唤醒、侧灯电量及临时双字符宏回放。不能保证已有宏在刷写后保留，请先备份。

生成的 v0.4.5 应为 **131060 字节**，CRC **7DED5BBA**。SHA-256 为 `112684ab16fedc49e39cf567006947248ad4c4daa160b0f9055a5d08c1058e73`。驱动显示的 3.1.105 为多版共用标识，以设备 CRC 为准。

此发布仅提供差分补丁、教程和校验清单，不含完整厂商镜像或刷写工具。仅更新驱动不会下载或刷写固件。旧版 v0.4.4 的设备读数为 7A1501EB，可保留使用。

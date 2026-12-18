## Meow Q101 主键灯效 v0.4.4 · 可选实验固件

适配音乐律动、独立音频频谱、逐排折返的蛇形穿梭及单色按键灯效。保留原有侧灯控制与电量快捷键。Windows 驱动请从[驱动正式版](https://github.com/zengxun33/meow-q101-driver/releases/latest)下载。

**仅限已确认兼容 MQ80-CS836B-V0109-20241220 的键盘。** 实机验收限一把 Q101。未刷机且无法确认硬件、其他批次或 CS9041 请勿尝试。刷写可能损坏设备，尚无已验证的强制恢复方法。

1. [先读刷机教程](https://github.com/zengxun33/meow-q101-driver/blob/firmware-v0.4.4/firmware-patches/0.4.4/FLASH-v0.4.4.md)，核对硬件、备份、恢复条件和风险。
2. 下载 [v0.4.4 离线生成器](https://github.com/zengxun33/meow-q101-driver/releases/download/firmware-v0.4.4/Meow-Q101-RGB-v0.4.4.html)，用 Chrome 或 Edge 打开。按提示选择[上游 v3.1.0 BIN](https://github.com/xiaoliu-heng/q101-mq80-battery-bar/releases/download/v3.1.0/MQ80-CS836B-V0109-20241220-BatteryBar-SideHID-v3.1.0-USB-RF-EXPERIMENTAL.bin)，在本地生成固件。无需先刷上游文件。
3. 使用官方升级器手动核验和刷写。只适用于 USB 有线键盘本体，禁止选择无线接收器。

生成的 v0.4.4 应为 **131060 字节**，CRC **7A1501EB**。SHA-256 为 `084ba157ca62008f8ca95dd54e42af3af11835f4215a7d4130fb402920572a78`。驱动显示的 3.1.105 为多版共用标识，以设备 CRC 为准。

此发布仅提供差分补丁、教程和校验清单，不含完整厂商镜像或刷写工具。驱动不会自动下载或刷写固件。

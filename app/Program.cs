using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace StarbuffQ101Driver
{
    /* =========================================================================
     * NATIVE WIN32 HID TRANSPORT (0x320F:0x5055 USB & 0x5088 2.4G, FF60:61 33B)
     * Runs permanently in the Windows tray daemon — NEVER disconnects when UI
     * window is closed/minimized, survives 2.4G RF wireless sleep, lock/unlock,
     * display wake, USB suspend, and auto-recovers side LED within ~0.2-1.2s!
     * ========================================================================= */
    internal static class Win32Hid
    {
        [StructLayout(LayoutKind.Sequential)]
        internal struct InterfaceData { public int Size; public Guid Guid; public int Flags; public IntPtr Reserved; }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Attributes { public int Size; public ushort Vendor, Product, Version; }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Caps
        {
            public ushort Usage, UsagePage, InputLength, OutputLength, FeatureLength;
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 17)] public ushort[] Reserved;
            public ushort LinkNodes, InputButtons, InputValues, InputIndices, OutputButtons, OutputValues, OutputIndices, FeatureButtons, FeatureValues, FeatureIndices;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Overlapped { public UIntPtr Internal, InternalHigh; public uint Offset, OffsetHigh; public IntPtr Event; }

        [DllImport("hid.dll")] internal static extern void HidD_GetHidGuid(out Guid guid);
        [DllImport("hid.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.U1)] internal static extern bool HidD_GetAttributes(SafeFileHandle h, ref Attributes attributes);
        [DllImport("hid.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.U1)] internal static extern bool HidD_GetPreparsedData(SafeFileHandle h, out IntPtr data);
        [DllImport("hid.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.U1)] internal static extern bool HidD_FreePreparsedData(IntPtr data);
        [DllImport("hid.dll")] internal static extern int HidP_GetCaps(IntPtr data, out Caps caps);
        [DllImport("hid.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.U1)] internal static extern bool HidD_SetNumInputBuffers(SafeFileHandle h, uint count);
        [DllImport("hid.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.U1)] internal static extern bool HidD_FlushQueue(SafeFileHandle h);
        [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern IntPtr SetupDiGetClassDevs(ref Guid guid, string enumerator, IntPtr parent, uint flags);
        [DllImport("setupapi.dll", SetLastError = true)] internal static extern bool SetupDiEnumDeviceInterfaces(IntPtr set, IntPtr info, ref Guid guid, uint index, ref InterfaceData data);
        [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "SetupDiGetDeviceInterfaceDetailW")] internal static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr set, ref InterfaceData data, IntPtr detail, uint size, out uint required, IntPtr info);
        [DllImport("setupapi.dll")] internal static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "CreateFileW")] internal static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security, uint creation, uint flags, IntPtr template);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern unsafe bool ReadFile(SafeFileHandle handle, byte* buffer, int length, out int transferred, Overlapped* overlapped);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern unsafe bool WriteFile(SafeFileHandle handle, byte* buffer, int length, out int transferred, Overlapped* overlapped);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern unsafe bool GetOverlappedResult(SafeFileHandle handle, Overlapped* overlapped, out int transferred, bool wait);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern unsafe bool CancelIoEx(SafeFileHandle handle, Overlapped* overlapped);

        internal static unsafe int Transfer(SafeFileHandle hidHandle, byte[] buffer, bool write, int timeoutMs)
        {
            if (hidHandle == null || hidHandle.IsInvalid || hidHandle.IsClosed) return -1;
            using (ManualResetEvent evt = new ManualResetEvent(false))
            {
                Win32Hid.Overlapped ov = new Win32Hid.Overlapped { Event = evt.SafeWaitHandle.DangerousGetHandle() };
                int n;
                fixed (byte* p = buffer)
                {
                    bool ok = write
                        ? Win32Hid.WriteFile(hidHandle, p, buffer.Length, out n, &ov)
                        : Win32Hid.ReadFile(hidHandle, p, buffer.Length, out n, &ov);
                    if (ok) return n;
                    int err = Marshal.GetLastWin32Error();
                    if (err != 997) return -1; // ERROR_IO_PENDING
                    if (!evt.WaitOne(timeoutMs))
                    {
                        Win32Hid.CancelIoEx(hidHandle, &ov);
                        int dummy;
                        Win32Hid.GetOverlappedResult(hidHandle, &ov, out dummy, true);
                        return 0; // timeout
                    }
                    if (!Win32Hid.GetOverlappedResult(hidHandle, &ov, out n, false)) return -1;
                    return n;
                }
            }
        }
    }

    internal sealed class SideBarConfig
    {
        public string Mode = "release"; // release | sync | battery | solid | breathe | rainbow | off
        public int ColorIdx = 0;
        public int R = 76, G = 230, B = 255;
        public int SyncR = 76, SyncG = 230, SyncB = 255;
        public int Brightness = 90;     // 0..100
        public int ViaSpeed = 2;        // 0..4
    }

    internal sealed partial class NativeHidDaemon : IDisposable
    {
        private readonly object ioLock = new object();
        private readonly object logLock = new object();
        private readonly string stateFilePath;
        private readonly string logFilePath;
        private readonly ManualResetEventSlim wakeSignal = new ManualResetEventSlim(false);

        private SafeFileHandle hidHandle;
        private string connectedPath;
        private ushort connectedPid;
        private ushort usbKeyboardRevision;
        private byte sideSeq = 0;
        private DateTime lastSideKeepalive = DateTime.MinValue;
        private DateTime lastTelemetryPoll = DateTime.MinValue;
        private DateTime lastUsbSwitchCheck = DateTime.MinValue;
        private DateTime lastReopenUtc = DateTime.MinValue;
        private DateTime fastRecoveryUntilUtc = DateTime.MinValue;
        private volatile bool pendingReopen = false;
        private int consecutiveTimeouts = 0;
        private bool everConfirmedSideSupported = false;
        private bool sideLeaseConfirmed = false;
        private int lastRenderedBatteryPercent = -1;
        private int lastRenderedBatteryBri = -1;
        private DateTime batteryPeekUntilUtc = DateTime.MinValue;
        private bool disposed = false;

        // Live hardware state read directly from Q101
        public volatile bool Connected = false;
        public volatile bool LinkAwake = false;
        public volatile int ViaVersion = 0;
        public volatile bool SideSupported = false;
        public string SideVersion = "";
        // Separate from the sticky side-light state. Only a fresh INFO may suggest an update.
        private int sideBuild = -1;
        public volatile bool SideNativeEffects = false;
        public volatile int BatteryPercent = -1;
        public string ConnectionMode = "usb"; // usb | rf | ble
        public volatile bool SideActive = false;

        // Cached VIA Channel 3 main backlight state
        public volatile int ViaEffect = -1;
        // Variant state is volatile and private to the current keyboard.
        private bool ripple045, rippleActive;
        public volatile int ViaBrightness = -1;
        public volatile int ViaSpeedVal = -1;
        public volatile int ViaHue = -1;
        public volatile int ViaSat = -1;

        public SideBarConfig SideCfg = new SideBarConfig();
        public Action OnStateChanged;

        public NativeHidDaemon(string baseDir)
        {
            stateFilePath = Path.Combine(baseDir, "driver-state.json");
            logFilePath = Path.Combine(baseDir, "app", "daemon.log");
            LoadPersistedSideConfig();
            Log("Daemon initialized (mode=" + SideCfg.Mode + ")");
        }

        public void Log(string msg)
        {
            try
            {
                lock (logLock)
                {
                    string dir = Path.GetDirectoryName(logFilePath);
                    if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                    if (File.Exists(logFilePath) && new FileInfo(logFilePath).Length > 49152)
                    {
                        string[] lines = File.ReadAllLines(logFilePath, Encoding.UTF8);
                        int skip = Math.Max(0, lines.Length - 120);
                        StringBuilder sb = new StringBuilder();
                        for (int i = skip; i < lines.Length; i++) sb.AppendLine(lines[i]);
                        File.WriteAllText(logFilePath, sb.ToString(), Encoding.UTF8);
                    }
                    File.AppendAllText(logFilePath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + msg + Environment.NewLine, Encoding.UTF8);
                }
            }
            catch { }
        }

        public void StartBackgroundLoop(CancellationToken token)
        {
            Task.Run(() => BackgroundLoop(token));
        }

        public bool NeedsWakeSync()
        {
            if (DateTime.UtcNow < batteryPeekUntilUtc) return false;
            if (SideCfg.Mode == "release") return !LinkAwake;
            if (!Connected || !LinkAwake || !sideLeaseConfirmed || !SideActive) return true;
            return (DateTime.UtcNow - lastSideKeepalive).TotalSeconds >= 22.0;
        }

        public void TriggerFastRecovery(string reason, bool forceReopenHandle, int durationSeconds = 40)
        {
            try
            {
                DateTime target = DateTime.UtcNow.AddSeconds(durationSeconds);
                if (target > fastRecoveryUntilUtc) fastRecoveryUntilUtc = target;
                sideLeaseConfirmed = false;
                if (forceReopenHandle || (reason!=null && reason.StartsWith("WM_DEVICECHANGE",StringComparison.Ordinal)))
                    firmwareSession = Guid.NewGuid().ToString("N");
                if (forceReopenHandle) pendingReopen = true;
                Log("TriggerFastRecovery: " + reason + " (forceReopen=" + forceReopenHandle + ", dur=" + durationSeconds + "s)");
                wakeSignal.Set();
            }
            catch { }
        }

        public void PushPreLockLease()
        {
            Task.Run(() =>
            {
                lock (ioLock)
                {
                    if (Connected && SideSupported && SideCfg.Mode != "release")
                    {
                        bool ok = ApplySideBarLocked();
                        Log("SessionLock pre-push PLAY -> ok=" + ok);
                    }
                }
            });
        }

        private void LoadPersistedSideConfig()
        {
            try
            {
                if (!File.Exists(stateFilePath)) return;
                string txt = File.ReadAllText(stateFilePath, Encoding.UTF8);
                Match m;
                m = Regex.Match(txt, "\"mode\"\\s*:\\s*\"([^\"]+)\""); if (m.Success) SideCfg.Mode = m.Groups[1].Value;
                m = Regex.Match(txt, "\"colorIdx\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.ColorIdx = int.Parse(m.Groups[1].Value);
                m = Regex.Match(txt, "\"r\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.R = int.Parse(m.Groups[1].Value);
                m = Regex.Match(txt, "\"g\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.G = int.Parse(m.Groups[1].Value);
                m = Regex.Match(txt, "\"b\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.B = int.Parse(m.Groups[1].Value);
                m = Regex.Match(txt, "\"syncR\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.SyncR = int.Parse(m.Groups[1].Value);
                m = Regex.Match(txt, "\"syncG\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.SyncG = int.Parse(m.Groups[1].Value);
                m = Regex.Match(txt, "\"syncB\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.SyncB = int.Parse(m.Groups[1].Value);
                m = Regex.Match(txt, "\"brightness\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.Brightness = int.Parse(m.Groups[1].Value);
                m = Regex.Match(txt, "\"viaSpeed\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.ViaSpeed = int.Parse(m.Groups[1].Value);
            }
            catch { }
        }

        public void SavePersistedSideConfig()
        {
            try
            {
                string json = string.Format(CultureInfo.InvariantCulture,
                    "{{\"mode\":\"{0}\",\"colorIdx\":{1},\"r\":{2},\"g\":{3},\"b\":{4},\"syncR\":{5},\"syncG\":{6},\"syncB\":{7},\"brightness\":{8},\"viaSpeed\":{9}}}",
                    SideCfg.Mode, SideCfg.ColorIdx, SideCfg.R, SideCfg.G, SideCfg.B,
                    SideCfg.SyncR, SideCfg.SyncG, SideCfg.SyncB, SideCfg.Brightness, SideCfg.ViaSpeed);
                File.WriteAllText(stateFilePath, json, Encoding.UTF8);
            }
            catch { }
        }

        private bool FindTargetDevice(out string path, out ushort pid, out ushort revision)
        {
            path = null;
            pid = 0;
            revision = 0;
            Guid guid;
            Win32Hid.HidD_GetHidGuid(out guid);
            IntPtr set = Win32Hid.SetupDiGetClassDevs(ref guid, null, IntPtr.Zero, 0x12);
            if (set == new IntPtr(-1)) return false;

            string usbPath = null;
            string rfPath = null;
            try
            {
                for (uint index = 0; ; index++)
                {
                    Win32Hid.InterfaceData iface = new Win32Hid.InterfaceData { Size = Marshal.SizeOf(typeof(Win32Hid.InterfaceData)) };
                    if (!Win32Hid.SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref guid, index, ref iface))
                    {
                        if (Marshal.GetLastWin32Error() == 259) break;
                        break;
                    }
                    uint needed;
                    Win32Hid.SetupDiGetDeviceInterfaceDetail(set, ref iface, IntPtr.Zero, 0, out needed, IntPtr.Zero);
                    if (needed == 0) continue;
                    IntPtr detail = Marshal.AllocHGlobal((int)needed);
                    try
                    {
                        Marshal.WriteInt32(detail, IntPtr.Size == 8 ? 8 : 6);
                        uint dummy;
                        if (!Win32Hid.SetupDiGetDeviceInterfaceDetail(set, ref iface, detail, needed, out dummy, IntPtr.Zero)) continue;
                        string devPath = Marshal.PtrToStringUni(new IntPtr(detail.ToInt64() + 4));
                        using (SafeFileHandle h = Win32Hid.CreateFile(devPath, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero))
                        {
                            if (h.IsInvalid) continue;
                            Win32Hid.Attributes attrs = new Win32Hid.Attributes { Size = Marshal.SizeOf(typeof(Win32Hid.Attributes)) };
                            if (!Win32Hid.HidD_GetAttributes(h, ref attrs)) continue;
                            if (attrs.Vendor != 0x320F || (attrs.Product != 0x5055 && attrs.Product != 0x5088)) continue;
                            IntPtr preparsed;
                            if (!Win32Hid.HidD_GetPreparsedData(h, out preparsed)) continue;
                            try
                            {
                                Win32Hid.Caps caps;
                                if (Win32Hid.HidP_GetCaps(preparsed, out caps) != 0x110000) continue;
                                if (caps.UsagePage != 0xFF60 || caps.Usage != 0x61) continue;
                                if (caps.InputLength != 33 || caps.OutputLength != 33) continue;
                                if (attrs.Product == 0x5055)
                                {
                                    usbPath = devPath;
                                    revision = attrs.Version;
                                }
                                else if (attrs.Product == 0x5088) rfPath = devPath;
                            }
                            finally { Win32Hid.HidD_FreePreparsedData(preparsed); }
                        }
                    }
                    finally { Marshal.FreeHGlobal(detail); }
                }
            }
            finally { Win32Hid.SetupDiDestroyDeviceInfoList(set); }

            if (usbPath != null) { path = usbPath; pid = 0x5055; return true; }
            if (rfPath != null) { path = rfPath; pid = 0x5088; return true; }
            return false;
        }

        private bool MatchesReply(byte[] req, byte[] rep)
        {
            if (rep == null || rep.Length != 32) return false;
            // Side-LED extension packet (MAGIC 0xFE 0x53 0x4C)
            if (req[0] == 0xFE && req[1] == 0x53 && req[2] == 0x4C)
            {
                if (rep[0] == 0xFE && rep[1] == 0x53 && rep[2] == 0x4C)
                {
                    // Strictly match command response flag + sequence byte so delayed 2.4G RF replies never desync!
                    return rep[3] == (req[3] | 0x08) && rep[4] == req[4];
                }
                // Stock firmware echoes command or returns 0xFF
                return rep[0] == 0xFF || rep[0] == 0xFE;
            }
            // VIA packet reply matches command byte (or 0xFF unhandled)
            return rep[0] == req[0] || rep[0] == 0xFF;
        }

        private byte[] ExchangeSingleLocked(byte[] req32, int timeoutMs)
        {
            if (hidHandle == null || hidHandle.IsInvalid || hidHandle.IsClosed) return null;

            // Flush any stale/late RF input reports before sending a new request!
            try { Win32Hid.HidD_FlushQueue(hidHandle); } catch { }

            byte[] outBuf = new byte[33];
            outBuf[0] = 0x00; // Unnumbered report ID 0
            Array.Copy(req32, 0, outBuf, 1, Math.Min(32, req32.Length));

            int sent = Win32Hid.Transfer(hidHandle, outBuf, true, 700);
            if (sent != 33)
            {
                CloseHandleLocked();
                return null;
            }

            Stopwatch sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                byte[] inBuf = new byte[33];
                int rem = Math.Max(30, timeoutMs - (int)sw.ElapsedMilliseconds);
                int got = Win32Hid.Transfer(hidHandle, inBuf, false, rem);
                if (got < 0)
                {
                    CloseHandleLocked();
                    return null;
                }
                if (got == 0) break; // timeout
                if (got == 33 && inBuf[0] == 0)
                {
                    byte[] rep = new byte[32];
                    Array.Copy(inBuf, 1, rep, 0, 32);
                    if (MatchesReply(req32, rep))
                    {
                        consecutiveTimeouts = 0;
                        LinkAwake = true;
                        return rep;
                    }
                }
            }
            return null;
        }

        private byte[] ExchangeLocked(byte[] req32, int timeoutMs = 450, int maxAttempts = 2)
        {
            bool isRf = (connectedPid == 0x5088);
            int effTimeout = isRf ? Math.Max(timeoutMs, 750) : Math.Max(timeoutMs, 400);
            int attempts = Math.Max(1, maxAttempts);

            for (int i = 0; i < attempts; i++)
            {
                if (hidHandle == null || hidHandle.IsInvalid || hidHandle.IsClosed) return null;
                byte[] rep = ExchangeSingleLocked(req32, effTimeout);
                if (rep != null) return rep;
                if (hidHandle == null || hidHandle.IsInvalid || hidHandle.IsClosed) return null;
                if (i + 1 < attempts) Thread.Sleep(isRf ? 70 : 30);
            }

            consecutiveTimeouts++;
            if (consecutiveTimeouts >= 2)
            {
                LinkAwake = false;
                sideBuild = -1;
            }
            return null;
        }

        private void CloseHandleLocked()
        {
            if (hidHandle != null)
            {
                try { hidHandle.Dispose(); } catch { }
                hidHandle = null;
            }
            ripple045 = rippleActive = false;
            ForgetMusicDevice();
            bool wasConnected = Connected;
            Connected = false;
            sideBuild = -1;
            LinkAwake = false;
            sideLeaseConfirmed = false;
            connectedPath = null;
            if (wasConnected)
            {
                Log("HID handle closed (Connected=false)");
                NotifyStateChanged();
            }
        }

        private void NotifyStateChanged()
        {
            if (OnStateChanged != null)
            {
                try { OnStateChanged(); } catch { }
            }
        }

        public bool EnsureConnectedAndSync(bool forceReapplySide = false, bool forceReopen = false)
        {
            lock (ioLock)
            {
                if (disposed || firmwarePaused) return false;
                if (forceReopen && hidHandle != null)
                {
                    Log("Force reopening HID handle...");
                    CloseHandleLocked();
                    lastReopenUtc = DateTime.UtcNow;
                }

                if (hidHandle != null && !hidHandle.IsInvalid && !hidHandle.IsClosed && Connected)
                {
                    if (forceReapplySide)
                    {
                        if (!SideSupported || ViaVersion == 0)
                        {
                            HandshakeDetailsLocked();
                        }
                        if (SideSupported && SideCfg.Mode != "release")
                        {
                            ApplySideBarLocked();
                        }
                    }
                    return true;
                }

                string path;
                ushort pid;
                ushort revision;
                if (!FindTargetDevice(out path, out pid, out revision))
                {
                    CloseHandleLocked();
                    return false;
                }

                // GENERIC_READ | GENERIC_WRITE (0xC0000000), FILE_SHARE_READ | FILE_SHARE_WRITE (3), OPEN_EXISTING (3), FILE_FLAG_OVERLAPPED (0x40000000)
                SafeFileHandle h = Win32Hid.CreateFile(path, 0xC0000000u, 3u, IntPtr.Zero, 3u, 0x40000000u, IntPtr.Zero);
                if (h.IsInvalid)
                {
                    h.Dispose();
                    return false;
                }
                Win32Hid.HidD_SetNumInputBuffers(h, 64);
                try { Win32Hid.HidD_FlushQueue(h); } catch { }
                hidHandle = h;
                connectedPath = path;
                firmwareSession = Guid.NewGuid().ToString("N");
                connectedPid = pid;
                usbKeyboardRevision = revision;
                ripple045 = rippleActive = false;
                ViaVersion = 0; // Never carry a previous device's VIA response across handles.
                ConnectionMode = (pid == 0x5088) ? "rf" : "usb";
                consecutiveTimeouts = 0;
                sideBuild = -1;
                Connected = true;

                Log("Opened HID device pid=0x" + pid.ToString("X4") + " (" + ConnectionMode + ")");

                HandshakeDetailsLocked();

                // Immediately re-apply saved Side-LED mode on connect / unlock / wake!
                if ((SideSupported || everConfirmedSideSupported) && SideCfg.Mode != "release")
                {
                    ApplySideBarLocked();
                }

                NotifyStateChanged();
                return true;
            }
        }

        private void HandshakeDetailsLocked()
        {
            // 1. Handshake VIA protocol version (0x01)
            byte[] vRep = ExchangeLocked(MakePkt(0x01), 650, 2);
            if (vRep != null && vRep[0] == 0x01)
            {
                ViaVersion = (vRep[1] << 8) | vRep[2];
                ReadViaBacklightLocked();
            }

            // 2. Probe v3.x Side-LED Extension (INFO)
            ProbeSideInfoLocked();
        }

        private byte[] MakePkt(params byte[] data)
        {
            byte[] p = new byte[32];
            Array.Copy(data, 0, p, 0, Math.Min(32, data.Length));
            return p;
        }

        private byte[] BuildSidePkt(byte cmd, byte[] payload = null)
        {
            sideSeq = (byte)((sideSeq + 1) & 0xFF);
            if (sideSeq == 0) sideSeq = 1;
            byte[] p = new byte[32];
            p[0] = 0xFE; p[1] = 0x53; p[2] = 0x4C;
            p[3] = (byte)((1 << 4) | (cmd & 0x0F));
            p[4] = sideSeq;
            if (payload != null)
            {
                Array.Copy(payload, 0, p, 5, Math.Min(27, payload.Length));
            }
            return p;
        }

        private bool ReadRippleModeLocked()
        {
            // 0.4.5 and 0.4.6 report exactly the same SideHID version. Never use that
            // version, or only VID/PID, as evidence of this main-light feature.
            byte[] r = ExchangeLocked(MakePkt(8, 3, 2), 450, 1);
            bool valid = r != null && r.Length == 32 && r[0] == 8 && r[1] == 3 && r[2] == 2 && r[3] <= 18;
            if (valid) ViaEffect = r[3];
            ripple045 = valid && ViaVersion == 11 && r[28] == 77 && r[29] == 73 &&
                r[30] == 5 && (r[31] == 0 || (r[31] == 1 && ViaEffect == 12));
            rippleActive = ripple045 && r[31] == 1;
            return ripple045;
        }

        private byte[] SelectRippleLocked(byte[] request)
        {
            // Keep the preflight, switch and confirmation on the same handle.
            if (!ripple045 || !LinkAwake || ViaVersion != 11 || !ReadRippleModeLocked()) return null;
            if (music != null) StopMusicLocked(false);
            byte[] mode = ExchangeLocked(MakePkt(7, 3, 2, 12), 650, 1);
            if (mode == null || mode.Length != 32 || mode[0] != 7 || mode[1] != 3 || mode[2] != 2 || mode[3] != 12)
            {
                ReadRippleModeLocked();
                return null;
            }
            byte[] ack = ExchangeLocked(MakePkt(7, 3, 4, request[3], request[4], 77, 73), 650, 1);
            if (!ReadRippleModeLocked() || !rippleActive || ack == null || ack.Length != 32 ||
                ack[0] != 7 || ack[1] != 3 || ack[2] != 4 || ack[3] != request[3] || ack[4] != request[4] ||
                ack[5] != 77 || ack[6] != 73 || ack[31] != 169) return null;
            ViaHue = request[3];
            ViaSat = request[4];
            return ack;
        }

        private void ReadViaBacklightLocked()
        {
            ReadRippleModeLocked();
            byte[] rBri = ExchangeLocked(MakePkt(0x08, 3, 1), 450, 1);
            if (rBri != null && rBri[0] == 0x08 && rBri[3] <= 9) ViaBrightness = rBri[3];
            byte[] rSpd = ExchangeLocked(MakePkt(0x08, 3, 3), 450, 1);
            if (rSpd != null && rSpd[0] == 0x08 && rSpd[3] <= 4) { ViaSpeedVal = rSpd[3]; SideCfg.ViaSpeed = rSpd[3]; }
            byte[] rCol = ExchangeLocked(MakePkt(0x08, 3, 4), 450, 1);
            if (rCol != null && rCol[0] == 0x08) { ViaHue = rCol[3]; ViaSat = rCol[4]; }
        }

        // Returns: 1 = Valid v3.x INFO received; 0 = RF/USB timeout (asleep — keep SideSupported sticky!); -1 = Confirmed unsupported stock firmware
        private int ProbeSideInfoLocked()
        {
            sideBuild = -1;
            firmwareStockReply = false;
            byte[] req = BuildSidePkt(0); // INFO
            byte[] rep = ExchangeLocked(req, 700, 2);
            if (rep == null)
            {
                // CRITICAL FIX for 2.4G: NEVER clear SideSupported on a timeout while keyboard is in RF sleep!
                SideActive = false;
                sideLeaseConfirmed = false;
                return 0;
            }
            if (rep.Length == 32 &&
                rep[0] == 0xFE && rep[1] == 0x53 && rep[2] == 0x4C &&
                rep[3] == (req[3] | 0x08) && rep[4] == req[4] && rep[5] == 0 &&
                rep[6] == 1 && rep[7] == 9 &&
                rep[17] == 0x51 && rep[18] == 0x31 && rep[19] == 0x30 && rep[20] == 0x31) // "Q101"
            {
                bool wasAwake = LinkAwake;
                SideSupported = true;
                everConfirmedSideSupported = true;
                LinkAwake = true;
                SideActive = (rep[8] & 1) != 0;
                BatteryPercent = rep[9];
                ConnectionMode = rep[10] == 0 ? "ble" : rep[10] == 1 ? "rf" : "usb";
                bool hasMeta = (rep[23] == 0x46 && rep[24] == 0x56 && rep[25] == 0x01);
                SideVersion = hasMeta ? (rep[26] + "." + rep[27] + "." + rep[28]) : "3.0-exp";
                sideBuild = hasMeta ? (rep[30] | (rep[31] << 8)) : -1;
                byte flags = hasMeta ? rep[29] : (byte)0;
                SideNativeEffects = hasMeta && ((flags & 16) != 0) && ((rep[22] & 16) != 0);

                // Set FRAME timeout to 10000ms
                ExchangeLocked(BuildSidePkt(4, new byte[] { 0x10, 0x27 }), 450, 1);

                // If VIA version hadn't been populated yet (e.g. 2.4G was sleeping on boot), hydrate it now!
                if (ViaVersion == 0)
                {
                    byte[] vRep = ExchangeLocked(MakePkt(0x01), 500, 1);
                    if (vRep != null && vRep[0] == 0x01)
                    {
                        ViaVersion = (vRep[1] << 8) | vRep[2];
                        ReadViaBacklightLocked();
                    }
                }

                lastTelemetryPoll = DateTime.UtcNow;
                if (!wasAwake) Log("2.4G/USB Link awake! conn=" + ConnectionMode + " bat=" + BatteryPercent + "% sideActive=" + SideActive);
                return 1;
            }

            // Only a negative or echoed INFO response, never a timeout or sticky state.
            firmwareStockReply = rep[0]==0xff || (rep[0]==0xfe && rep[1]==req[1] &&
                rep[2]==req[2] && rep[3]==req[3] && rep[4]==req[4]);
            if (!everConfirmedSideSupported)
            {
                SideSupported = false;
            }
            return -1;
        }

        private static void HsvToRgb(double hDeg, double s, double v, out byte r, out byte g, out byte b)
        {
            double h = ((hDeg % 360.0) + 360.0) % 360.0;
            double c = v * s;
            double x = c * (1.0 - Math.Abs(((h / 60.0) % 2.0) - 1.0));
            double m = v - c;
            double r1 = 0, g1 = 0, b1 = 0;
            if (h < 60) { r1 = c; g1 = x; }
            else if (h < 120) { r1 = x; g1 = c; }
            else if (h < 180) { g1 = c; b1 = x; }
            else if (h < 240) { g1 = x; b1 = c; }
            else if (h < 300) { r1 = x; b1 = c; }
            else { r1 = c; b1 = x; }
            r = (byte)Math.Round((r1 + m) * 255.0);
            g = (byte)Math.Round((g1 + m) * 255.0);
            b = (byte)Math.Round((b1 + m) * 255.0);
        }

        private bool IsSideAckOk(byte[] req, byte[] rep)
        {
            return rep != null && rep.Length >= 6 &&
                   rep[0] == 0xFE && rep[1] == 0x53 && rep[2] == 0x4C &&
                   rep[3] == (req[3] | 0x08) && rep[4] == req[4] && rep[5] == 0;
        }

        private bool SendPlayLocked(byte effCode, int briPct, byte r, byte g, byte b, int periodMs, int durationMs)
        {
            byte bri = (byte)Math.Max(0, Math.Min(100, briPct));
            ushort pMs = effCode == 1 ? (ushort)0 : (ushort)Math.Max(500, Math.Min(20000, periodMs));
            ushort dMs = (ushort)Math.Max(100, Math.Min(60000, durationMs));
            uint reqId = (uint)Environment.TickCount;
            if (reqId == 0) reqId = 1;
            byte[] payload = new byte[]
            {
                effCode, bri,
                effCode == 4 ? (byte)0 : r,
                effCode == 4 ? (byte)0 : g,
                effCode == 4 ? (byte)0 : b,
                (byte)(pMs & 0xFF), (byte)((pMs >> 8) & 0xFF),
                (byte)(dMs & 0xFF), (byte)((dMs >> 8) & 0xFF),
                (byte)(reqId & 0xFF), (byte)((reqId >> 8) & 0xFF), (byte)((reqId >> 16) & 0xFF), (byte)((reqId >> 24) & 0xFF)
            };
            byte[] req = BuildSidePkt(5, payload);
            byte[] rep = ExchangeLocked(req, 750, 2);
            if (IsSideAckOk(req, rep))
            {
                SideActive = true;
                sideLeaseConfirmed = true;
                LinkAwake = true;
                lastSideKeepalive = DateTime.UtcNow;
                return true;
            }
            SideActive = false;
            sideLeaseConfirmed = false;
            return false;
        }

        private bool SendBatteryFrameLocked(bool isPeek = false)
        {
            int pct = BatteryPercent >= 0 ? Math.Max(0, Math.Min(100, BatteryPercent)) : 100;
            int effBri = (isPeek && SideCfg.Brightness <= 0) ? 50 : SideCfg.Brightness;
            double briF = Math.Max(0.0, Math.Min(1.0, effBri / 100.0));
            // Calibrated low-bleed brightness curve: 100% -> 0.32x (vivid without light-pipe whiteout), 21% -> 0.107x
            double hwBri = briF <= 0.001 ? 0.0 : (0.05 + 0.27 * briF);
            // Compensate MQ80 frosted acrylic diffuser's ~0.65 LED upward light-pipe bleed (tapers to 0 at 100%)
            double u = pct / 100.0;
            double bleedComp = 0.65 * (1.0 - Math.Pow(u, 10.0));
            double exactLit = pct <= 0 ? 0.0 : Math.Max(0.35, u * 9.0 - bleedComp);
            int fullSegs = Math.Min(9, (int)Math.Floor(exactLit));
            double frac = exactLit - fullSegs;
            double partialPwm = Math.Pow(frac, 2.2);
            if (partialPwm < 0.06) partialPwm = 0.0;

            byte[] payload = new byte[27];
            for (int i = 0; i < 9; i++)
            {
                double level = 0.0;
                if (i < fullSegs) level = 1.0;
                else if (i == fullSegs && pct > 0) level = partialPwm;
                if (i == 0 && pct > 0 && level < 0.20) level = 0.20;
                if (level <= 0.0) continue;

                byte r, g, b;
                HsvToRgb((i / 8.0) * 138.0, 0.92, 1.0, out r, out g, out b);
                double sc = level * hwBri;
                payload[i * 3] = (byte)Math.Round(r * sc);
                payload[i * 3 + 1] = (byte)Math.Round(g * sc);
                payload[i * 3 + 2] = (byte)Math.Round(b * sc);
            }
            byte[] req = BuildSidePkt(1, payload);
            byte[] rep = ExchangeLocked(req, 700, 2);
            if (IsSideAckOk(req, rep))
            {
                if (rep.Length >= 10 && rep[9] <= 100) BatteryPercent = rep[9];
                lastRenderedBatteryPercent = pct;
                lastRenderedBatteryBri = effBri;
                SideActive = true;
                sideLeaseConfirmed = true;
                LinkAwake = true;
                lastSideKeepalive = DateTime.UtcNow;
                return true;
            }
            SideActive = false;
            sideLeaseConfirmed = false;
            return false;
        }

        public void TriggerBatteryPeek(int durationMs = 3000)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                lock (ioLock)
                {
                    try
                    {
                        if (!Connected) EnsureConnectedAndSync(false, false);
                        if (!Connected) return;
                        if (!SideSupported || BatteryPercent < 0 || (DateTime.UtcNow - lastTelemetryPoll).TotalSeconds >= 2.0)
                        {
                            ProbeSideInfoLocked();
                        }
                        if (!SideSupported && !everConfirmedSideSupported) return;

                        if (SideCfg.Mode == "battery")
                        {
                            SendBatteryFrameLocked(false);
                            NotifyStateChanged();
                            return;
                        }

                        batteryPeekUntilUtc = DateTime.UtcNow.AddMilliseconds(Math.Max(500, durationMs));
                        bool ok = SendBatteryFrameLocked(true);
                        Log("Battery peek (R-Ctrl+R-Alt+B): bat=" + BatteryPercent + "% ok=" + ok + " dur=" + durationMs + "ms (prev mode=" + SideCfg.Mode + ")");
                        NotifyStateChanged();
                        wakeSignal.Set();
                    }
                    catch { }
                }
            });
        }

        private bool ApplySideBarLocked()
        {
            if (!Connected) return false;
            if (!SideSupported && !everConfirmedSideSupported) return false;

            string mode = SideCfg.Mode;
            if (mode == "release")
            {
                byte[] req = BuildSidePkt(2); // RELEASE
                byte[] rep = ExchangeLocked(req, 550, 2);
                SideActive = false;
                sideLeaseConfirmed = IsSideAckOk(req, rep);
                return sideLeaseConfirmed;
            }
            if (mode == "battery")
            {
                return SendBatteryFrameLocked();
            }
            byte r = (byte)(mode == "sync" ? SideCfg.SyncR : SideCfg.R);
            byte g = (byte)(mode == "sync" ? SideCfg.SyncG : SideCfg.G);
            byte b = (byte)(mode == "sync" ? SideCfg.SyncB : SideCfg.B);
            int periodMs = Math.Max(800, 3200 - SideCfg.ViaSpeed * 500);

            if (SideNativeEffects)
            {
                if (mode == "off") return SendPlayLocked(1, 0, 0, 0, 0, 0, 60000);
                if (mode == "rainbow") return SendPlayLocked(4, SideCfg.Brightness, 0, 0, 0, (int)(periodMs * 1.4), 60000);
                if (mode == "breathe") return SendPlayLocked(3, SideCfg.Brightness, r, g, b, periodMs, 60000);
                return SendPlayLocked(1, SideCfg.Brightness, r, g, b, 0, 60000);
            }
            else
            {
                byte[] payload = new byte[27];
                double f = mode == "off" ? 0.0 : SideCfg.Brightness / 100.0;
                for (int i = 0; i < 9; i++)
                {
                    if (mode == "rainbow")
                    {
                        byte rr, gg, bb; HsvToRgb(i * 40.0, 0.85, 1.0, out rr, out gg, out bb);
                        payload[i * 3] = (byte)Math.Round(rr * f);
                        payload[i * 3 + 1] = (byte)Math.Round(gg * f);
                        payload[i * 3 + 2] = (byte)Math.Round(bb * f);
                    }
                    else
                    {
                        payload[i * 3] = (byte)Math.Round(r * f);
                        payload[i * 3 + 1] = (byte)Math.Round(g * f);
                        payload[i * 3 + 2] = (byte)Math.Round(b * f);
                    }
                }
                byte[] req = BuildSidePkt(1, payload);
                byte[] rep = ExchangeLocked(req, 700, 2);
                if (IsSideAckOk(req, rep))
                {
                    SideActive = true;
                    sideLeaseConfirmed = true;
                    LinkAwake = true;
                    lastSideKeepalive = DateTime.UtcNow;
                    return true;
                }
                SideActive = false;
                sideLeaseConfirmed = false;
                return false;
            }
        }

        public byte[] SendRawPacket(byte[] req32)
        {
            lock (ioLock)
            {
                if (!Connected)
                {
                    if (!EnsureConnectedAndSync(false, false)) return null;
                }
                if (req32[0] == 7 && req32[1] == 3 && req32[2] == 4 && req32[5] == 77 && req32[6] == 73)
                    return SelectRippleLocked(req32);
                if (req32[0] == 7 && req32[1] == 3 && req32[2] == 2 && req32[3] > 18) return null;
                if (req32[0] == 9 && req32[1] == 3 && rippleActive) return null;
                if (music != null && req32[0] == 7 && req32[1] == 3) StopMusicLocked(false);
                byte[] rep = ExchangeLocked(req32, 650, 2);
                // Keep cached VIA Channel 3 mirror up to date when UI modifies lighting!
                if (req32[0] == 0x07 && req32[1] == 3)
                {
                    if (req32[2] == 1) ViaBrightness = req32[3];
                    else if (req32[2] == 2 && rep != null) { ViaEffect = req32[3]; rippleActive = false; }
                    else if (req32[2] == 3) { ViaSpeedVal = req32[3]; SideCfg.ViaSpeed = req32[3]; }
                    else if (req32[2] == 4) { ViaHue = req32[3]; ViaSat = req32[4]; }
                }
                return rep;
            }
        }

        public void UpdateSideConfig(string jsonBody)
        {
            lock (ioLock)
            {
                Match m;
                m = Regex.Match(jsonBody, "\"mode\"\\s*:\\s*\"([^\"]+)\""); if (m.Success) SideCfg.Mode = m.Groups[1].Value;
                m = Regex.Match(jsonBody, "\"colorIdx\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.ColorIdx = int.Parse(m.Groups[1].Value);
                m = Regex.Match(jsonBody, "\"r\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.R = int.Parse(m.Groups[1].Value);
                m = Regex.Match(jsonBody, "\"g\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.G = int.Parse(m.Groups[1].Value);
                m = Regex.Match(jsonBody, "\"b\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.B = int.Parse(m.Groups[1].Value);
                m = Regex.Match(jsonBody, "\"syncR\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.SyncR = int.Parse(m.Groups[1].Value);
                m = Regex.Match(jsonBody, "\"syncG\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.SyncG = int.Parse(m.Groups[1].Value);
                m = Regex.Match(jsonBody, "\"syncB\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.SyncB = int.Parse(m.Groups[1].Value);
                m = Regex.Match(jsonBody, "\"brightness\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.Brightness = int.Parse(m.Groups[1].Value);
                m = Regex.Match(jsonBody, "\"viaSpeed\"\\s*:\\s*(\\d+)"); if (m.Success) SideCfg.ViaSpeed = int.Parse(m.Groups[1].Value);

                batteryPeekUntilUtc = DateTime.MinValue;
                SavePersistedSideConfig();
                if (!Connected) EnsureConnectedAndSync(false, false);
                if (Connected)
                {
                    if (!SideSupported || (SideCfg.Mode == "battery" && (BatteryPercent < 0 || (DateTime.UtcNow - lastTelemetryPoll).TotalSeconds >= 3.0)))
                    {
                        ProbeSideInfoLocked();
                    }
                    if (SideSupported || everConfirmedSideSupported)
                    {
                        bool ok = ApplySideBarLocked();
                        if (!ok && SideCfg.Mode != "release")
                        {
                            TriggerFastRecovery("UserSideCfgPending", false, 20);
                        }
                    }
                }
                NotifyStateChanged();
            }
        }

        public void RefreshNow()
        {
            lock (ioLock)
            {
                if (!Connected) { EnsureConnectedAndSync(true, false); return; }
                int probe = ProbeSideInfoLocked();
                if (probe == 0)
                {
                    // Timed out on manual refresh — reopen handle cleanly and try once more!
                    EnsureConnectedAndSync(true, true);
                    return;
                }
                if (ViaVersion == 0)
                {
                    byte[] vRep = ExchangeLocked(MakePkt(0x01), 600, 1);
                    if (vRep != null && vRep[0] == 0x01) ViaVersion = (vRep[1] << 8) | vRep[2];
                }
                ReadViaBacklightLocked();
                if ((SideSupported || everConfirmedSideSupported) && SideCfg.Mode != "release")
                {
                    ApplySideBarLocked();
                }
                NotifyStateChanged();
            }
        }

        public string GetStateJson()
        {
            lock (ioLock)
            {
                return string.Format(CultureInfo.InvariantCulture,
                    "{{\"nativeDaemon\":true,\"mainAudio\":true,\"ripple045\":{25},\"audioSettings\":{21},\"sideBuild\":{22},\"usbKeyboardId\":\"{23}\",\"firmwareSession\":\"{24}\",\"connected\":{0},\"linkAwake\":{1},\"sideLeaseConfirmed\":{2},\"viaVersion\":{3},\"sideSupported\":{4},\"sideVersion\":\"{5}\"," +
                    "\"sideNativeEffects\":{6},\"batteryPercent\":{7},\"connection\":\"{8}\",\"sideActive\":{9}," +
                    "\"viaEffect\":{10},\"viaBrightness\":{11},\"viaSpeed\":{12},\"viaHue\":{13},\"viaSat\":{14}," +
                    "\"sideCfg\":{{\"mode\":\"{15}\",\"colorIdx\":{16},\"r\":{17},\"g\":{18},\"b\":{19},\"brightness\":{20}}}}}",
                    Connected ? "true" : "false", LinkAwake ? "true" : "false", sideLeaseConfirmed ? "true" : "false",
                    ViaVersion, SideSupported ? "true" : "false", SideVersion ?? "",
                    SideNativeEffects ? "true" : "false", BatteryPercent, ConnectionMode ?? "usb", SideActive ? "true" : "false",
                    rippleActive && ViaEffect == 12 ? 21 : ViaEffect, ViaBrightness, ViaSpeedVal, ViaHue, ViaSat,
                    SideCfg.Mode, SideCfg.ColorIdx, SideCfg.R, SideCfg.G, SideCfg.B, SideCfg.Brightness, MusicState(),
                    Connected && LinkAwake && SideSupported ? sideBuild : -1,
                    // This is the matched USB keyboard descriptor, never the receiver, path or serial.
                    Connected && connectedPid == 0x5055
                        ? "VID_320F&PID_5055&REV_" + usbKeyboardRevision.ToString("X4", CultureInfo.InvariantCulture)
                        : "", ActiveFirmwareSession(), Connected && ripple045 ? "true" : "false");
            }
        }

        private void CheckTransportSwitchOrZombieLocked(DateTime now)
        {
            // Periodically check if USB cable was plugged in while on 2.4G, or if zombie handle needs healing
            bool checkSwitch = (connectedPid == 0x5088 && (now - lastUsbSwitchCheck).TotalSeconds >= 8.0);
            bool zombieCheck = (consecutiveTimeouts >= 3);
            if (!checkSwitch && !zombieCheck) return;

            lastUsbSwitchCheck = now;
            string curPath;
            ushort curPid;
            ushort curRevision;
            if (!FindTargetDevice(out curPath, out curPid, out curRevision))
            {
                Log("HID device removed from system");
                CloseHandleLocked();
                return;
            }

            if (curPid != connectedPid || curRevision != usbKeyboardRevision || !string.Equals(curPath, connectedPath, StringComparison.OrdinalIgnoreCase))
            {
                Log("Detected transport switch 0x" + connectedPid.ToString("X4") + " -> 0x" + curPid.ToString("X4"));
                CloseHandleLocked();
                EnsureConnectedAndSync(true, false);
                return;
            }

            // Same dongle/path, but 6+ consecutive timeouts (e.g. after USB Selective Suspend) -> reopen handle at most once every 15s
            if (consecutiveTimeouts >= 6 && (now - lastReopenUtc).TotalSeconds >= 15.0)
            {
                Log("Consecutive timeouts (" + consecutiveTimeouts + ") -> healing HID handle via reopen");
                lastReopenUtc = now;
                EnsureConnectedAndSync(true, true);
            }
        }

        private void BackgroundLoop(CancellationToken token)
        {
            while (!token.IsCancellationRequested && !disposed)
            {
                int sleepMs = 1500;
                try
                {
                    DateTime now = DateTime.UtcNow;
                    bool inFastRecovery = now < fastRecoveryUntilUtc;

                    if (pendingReopen)
                    {
                        pendingReopen = false;
                        EnsureConnectedAndSync(true, true);
                    }
                    else if (!Connected)
                    {
                        EnsureConnectedAndSync(true, false);
                    }
                    else
                    {
                        lock (ioLock)
                        {
                            bool prevAwake = LinkAwake;
                            bool prevActive = SideActive;
                            bool wantsSideControl = (SideCfg.Mode != "release");
                            bool canControlSide = (SideSupported || everConfirmedSideSupported);
                            bool holdingPeek = false;

                            if (batteryPeekUntilUtc != DateTime.MinValue)
                            {
                                if (now < batteryPeekUntilUtc)
                                {
                                    holdingPeek = true;
                                }
                                else
                                {
                                    batteryPeekUntilUtc = DateTime.MinValue;
                                    if (canControlSide)
                                    {
                                        bool restored = ApplySideBarLocked();
                                        Log("Battery peek finished -> restored mode=" + SideCfg.Mode + " ok=" + restored);
                                    }
                                }
                            }

                            // 1. If in Fast Recovery OR lease not yet confirmed (e.g. waking from lock screen / 2.4G sleep):
                            if (!holdingPeek && wantsSideControl && (!sideLeaseConfirmed || !SideActive || inFastRecovery))
                            {
                                if (!SideSupported || (SideCfg.Mode == "battery" && BatteryPercent < 0))
                                {
                                    ProbeSideInfoLocked();
                                }
                                if (SideSupported || everConfirmedSideSupported)
                                {
                                    bool ok = ApplySideBarLocked();
                                    if (ok)
                                    {
                                        Log("Side-LED lease restored & confirmed! mode=" + SideCfg.Mode + " conn=" + ConnectionMode + (SideCfg.Mode == "battery" ? (" bat=" + BatteryPercent + "%") : ""));
                                        // Refresh telemetry right after waking so battery/VIA state is fresh too
                                        if ((now - lastTelemetryPoll).TotalSeconds >= 8.0 || ViaVersion == 0)
                                        {
                                            ProbeSideInfoLocked();
                                            // Re-verify sideActive and redraw battery bar if percentage changed after wake
                                            if (!SideActive || (SideCfg.Mode == "battery" && BatteryPercent >= 0 && BatteryPercent != lastRenderedBatteryPercent))
                                            {
                                                ApplySideBarLocked();
                                            }
                                        }
                                        fastRecoveryUntilUtc = DateTime.MinValue;
                                    }
                                }
                            }
                            else if (!holdingPeek && canControlSide && wantsSideControl)
                            {
                                // 2. Confirmed steady-state keepalive (runs continuously even during lock screen!)
                                double elapsed = (now - lastSideKeepalive).TotalSeconds;
                                if (SideCfg.Mode == "battery" || !SideNativeEffects)
                                {
                                    if (elapsed >= 3.0)
                                    {
                                        byte[] req = BuildSidePkt(3); // KEEPALIVE
                                        byte[] rep = ExchangeLocked(req, 500, 2);
                                        if (!IsSideAckOk(req, rep))
                                        {
                                            // Re-establish immediately if expired during lock/RF sleep
                                            ApplySideBarLocked();
                                        }
                                        else
                                        {
                                            lastSideKeepalive = now;
                                            sideLeaseConfirmed = true;
                                            LinkAwake = true;
                                            if (rep.Length >= 10 && rep[9] <= 100 && rep[9] != BatteryPercent)
                                            {
                                                BatteryPercent = rep[9];
                                                NotifyStateChanged();
                                            }
                                            if (SideCfg.Mode == "battery" && BatteryPercent >= 0 && (BatteryPercent != lastRenderedBatteryPercent || SideCfg.Brightness != lastRenderedBatteryBri))
                                            {
                                                Log("Battery changed to " + BatteryPercent + "% -> redrawing side-LED bar");
                                                ApplySideBarLocked();
                                            }
                                        }
                                    }
                                }
                                else
                                {
                                    // v3.1.0 PLAY (60s lease) -> seamlessly renew every 15s (4x safety margin for 2.4G!)
                                    if (elapsed >= 15.0)
                                    {
                                        bool ok = ApplySideBarLocked();
                                        if (!ok)
                                        {
                                            Log("PLAY renewal missed ACK (2.4G sleep/lock?) — arming fast wake recovery");
                                        }
                                    }
                                }
                            }

                            // 3. Telemetry & SideActive watchdog every 10 seconds
                            if (!holdingPeek && (now - lastTelemetryPoll).TotalSeconds >= 10.0)
                            {
                                int prevBat = BatteryPercent;
                                int probe = ProbeSideInfoLocked();
                                if (probe == 1)
                                {
                                    bool batNeedsRedraw = (SideCfg.Mode == "battery" && BatteryPercent >= 0 && (prevBat != BatteryPercent || BatteryPercent != lastRenderedBatteryPercent || SideCfg.Brightness != lastRenderedBatteryBri));
                                    if (wantsSideControl && (!SideActive || !sideLeaseConfirmed || batNeedsRedraw))
                                    {
                                        Log(batNeedsRedraw
                                            ? ("Battery updated (" + BatteryPercent + "%) -> redrawing side-LED bar")
                                            : ("Watchdog detected SideActive=false on awake keyboard -> re-applying " + SideCfg.Mode));
                                        ApplySideBarLocked();
                                    }
                                    if (prevBat != BatteryPercent) NotifyStateChanged();
                                }
                            }

                            // 4. Handle USB<->2.4G switch or USB Selective Suspend zombie handle healing
                            CheckTransportSwitchOrZombieLocked(now);

                            if (prevAwake != LinkAwake || prevActive != SideActive)
                            {
                                NotifyStateChanged();
                            }
                        }
                    }

                    // Adaptive polling cadence:
                    // - Temporary 3s battery peek active: tight wake so original mode restores promptly at 3.0s
                    // - Fast recovery (unlock / wake / keypress): 1.1s for instant side-LED restoration!
                    // - 2.4G sleeping waiting for wake: 2.2s so waking without WM_INPUT still recovers in <=2s!
                    // - Confirmed steady-state: 1.5s lightweight loop tick
                    if (batteryPeekUntilUtc != DateTime.MinValue)
                    {
                        int remMs = (int)(batteryPeekUntilUtc - DateTime.UtcNow).TotalMilliseconds;
                        sleepMs = Math.Max(50, Math.Min(350, remMs + 20));
                    }
                    else if (DateTime.UtcNow < fastRecoveryUntilUtc) sleepMs = 1100;
                    else if (Connected && SideCfg.Mode != "release" && !sideLeaseConfirmed) sleepMs = 2200;
                    else sleepMs = 1500;
                }
                catch { }

                try
                {
                    wakeSignal.Reset();
                    wakeSignal.Wait(sleepMs, token);
                }
                catch (OperationCanceledException) { break; }
                catch { }
            }
        }

        public void PrepareGracefulExit()
        {
            // When user explicitly exits the entire tray daemon:
            // Do NOT send RELEASE if user picked a custom side-LED mode — send one last fresh 60s PLAY
            // so their chosen state persists as long as v3.1.0 RAM firmware allows!
            lock (ioLock)
            {
                if (Connected && SideSupported && SideCfg.Mode != "release")
                {
                    try { ApplySideBarLocked(); } catch { }
                }
            }
        }

        public void Dispose()
        {
            disposed = true;
            try { wakeSignal.Set(); } catch { }
            lock (ioLock) { StopMusicLocked(true); CloseHandleLocked(); }
            try { wakeSignal.Dispose(); } catch { }
        }
    }

    /* =========================================================================
     * HIDDEN MESSAGE-ONLY WINDOW FOR OS POWER / DISPLAY / DEVICE / KEY WAKEUPS
     * ========================================================================= */
    // Raw Input may arrive before GetAsyncKeyState updates. Match right
    // modifiers via E0 and remember only this chord, never the typed stream.
    internal sealed class BatteryShortcut
    {
        private bool rightControl, rightAlt, bHeld;
        internal bool Process(int key, bool extended, bool up, bool bothAsync)
        {
            if (key == 0xA3 || (extended && key == 0x11)) rightControl = !up;
            if (key == 0xA5 || (extended && key == 0x12)) rightAlt = !up;
            if (key != 0x42) return false;
            bool fire = !up && !bHeld && ((rightControl && rightAlt) || bothAsync);
            bHeld = !up;
            return fire;
        }
    }

    internal sealed class DaemonHiddenForm : Form
    {
        private const int WM_POWERBROADCAST = 0x0218;
        private const int PBT_APMRESUMEAUTOMATIC = 0x0012;
        private const int PBT_APMRESUMESUSPEND = 0x0007;
        private const int PBT_POWERSETTINGCHANGE = 0x8013;
        private const int WM_DEVICECHANGE = 0x0219;
        private const int DBT_DEVICEARRIVAL = 0x8000;
        private const int DBT_DEVICEREMOVECOMPLETE = 0x8004;
        private const int DBT_DEVNODES_CHANGED = 0x0007;
        private const int WM_INPUT = 0x00FF;
        private const uint RIDEV_INPUTSINK = 0x00000100;
        private const uint RID_INPUT = 0x10000003u;
        private const uint RIM_TYPEKEYBOARD = 1u;
        private const ushort RI_KEY_BREAK = 0x0001;
        private const ushort VK_B = 0x42;
        private const int VK_RCONTROL = 0xA3;
        private const int VK_RMENU = 0xA5;

        private static readonly Guid GUID_CONSOLE_DISPLAY_STATE = new Guid("6FE69556-704A-47A0-8F24-C28D936FDA47");

        [StructLayout(LayoutKind.Sequential)]
        private struct RAWINPUTDEVICE
        {
            public ushort usUsagePage;
            public ushort usUsage;
            public uint dwFlags;
            public IntPtr hwndTarget;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RAWINPUTHEADER
        {
            public uint dwType;
            public uint dwSize;
            public IntPtr hDevice;
            public IntPtr wParam;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RAWKEYBOARD
        {
            public ushort MakeCode;
            public ushort Flags;
            public ushort Reserved;
            public ushort VKey;
            public uint Message;
            public uint ExtraInformation;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RAWINPUT_KEYBOARD
        {
            public RAWINPUTHEADER header;
            public RAWKEYBOARD keyboard;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct POWERBROADCAST_SETTING
        {
            public Guid PowerSetting;
            public uint DataLength;
            public byte Data;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] pRawInputDevices, uint uiNumDevices, uint cbSize);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint GetRawInputData(IntPtr hRawInput, uint uiCommand, ref RAWINPUT_KEYBOARD pData, ref uint pcbSize, uint cbSizeHeader);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr RegisterPowerSettingNotification(IntPtr hRecipient, ref Guid PowerSettingGuid, int Flags);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UnregisterPowerSettingNotification(IntPtr Handle);

        private IntPtr powerNotifyHandle = IntPtr.Zero;
        private DateTime lastInputTriggerUtc = DateTime.MinValue;
        private DateTime lastDeviceTriggerUtc = DateTime.MinValue;
        private readonly BatteryShortcut batteryShortcut = new BatteryShortcut();

        public Action<string, bool> OnWakeSignal;
        public Func<bool> ShouldTriggerOnKeyActivity;
        public Action OnBatteryPeekHotkey;

        public DaemonHiddenForm()
        {
            ShowInTaskbar = false;
            WindowState = FormWindowState.Minimized;
            Opacity = 0;
            Width = 0;
            Height = 0;
            FormBorderStyle = FormBorderStyle.None;
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try
            {
                Guid g = GUID_CONSOLE_DISPLAY_STATE;
                powerNotifyHandle = RegisterPowerSettingNotification(this.Handle, ref g, 0);
            }
            catch { }

            try
            {
                // Device wake and the right-side battery shortcut only. Do not retain typed text.
                RAWINPUTDEVICE[] rid = new RAWINPUTDEVICE[1];
                rid[0].usUsagePage = 0x01; // Generic Desktop
                rid[0].usUsage = 0x06;     // Keyboard
                rid[0].dwFlags = RIDEV_INPUTSINK;
                rid[0].hwndTarget = this.Handle;
                RegisterRawInputDevices(rid, 1, (uint)Marshal.SizeOf(typeof(RAWINPUTDEVICE)));
            }
            catch { }
        }

        protected override void OnHandleDestroyed(EventArgs e)
        {
            if (powerNotifyHandle != IntPtr.Zero)
            {
                try { UnregisterPowerSettingNotification(powerNotifyHandle); } catch { }
                powerNotifyHandle = IntPtr.Zero;
            }
            base.OnHandleDestroyed(e);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_INPUT)
            {
                DateTime now = DateTime.UtcNow;
                bool triggeredPeek = false;
                try
                {
                    RAWINPUT_KEYBOARD raw = new RAWINPUT_KEYBOARD();
                    uint sz = (uint)Marshal.SizeOf(typeof(RAWINPUT_KEYBOARD));
                    uint hdrSz = (uint)Marshal.SizeOf(typeof(RAWINPUTHEADER));
                    uint res = GetRawInputData(m.LParam, RID_INPUT, ref raw, ref sz, hdrSz);
                    if (res != unchecked((uint)-1) && res > 0 && raw.header.dwType == RIM_TYPEKEYBOARD)
                    {
                        bool isUp = (raw.keyboard.Flags & RI_KEY_BREAK) != 0;
                        int key = raw.keyboard.VKey;
                        bool held = key == VK_B && !isUp &&
                            (GetAsyncKeyState(VK_RCONTROL) & 0x8000) != 0 &&
                            (GetAsyncKeyState(VK_RMENU) & 0x8000) != 0;
                        triggeredPeek = batteryShortcut.Process(key, (raw.keyboard.Flags & 2) != 0, isUp, held);
                        if (triggeredPeek && OnBatteryPeekHotkey != null) OnBatteryPeekHotkey();
                    }
                }
                catch { }

                if (!triggeredPeek && (now - lastInputTriggerUtc).TotalMilliseconds >= 1800)
                {
                    if (ShouldTriggerOnKeyActivity != null && ShouldTriggerOnKeyActivity())
                    {
                        lastInputTriggerUtc = now;
                        if (OnWakeSignal != null) OnWakeSignal("KeyboardActivityWake", false);
                    }
                }
            }
            else if (m.Msg == WM_POWERBROADCAST)
            {
                int wp = m.WParam.ToInt32();
                if (wp == PBT_APMRESUMEAUTOMATIC || wp == PBT_APMRESUMESUSPEND)
                {
                    if (OnWakeSignal != null) OnWakeSignal("WM_POWERBROADCAST_Resume", true);
                }
                else if (wp == PBT_POWERSETTINGCHANGE && m.LParam != IntPtr.Zero)
                {
                    try
                    {
                        POWERBROADCAST_SETTING ps = (POWERBROADCAST_SETTING)Marshal.PtrToStructure(m.LParam, typeof(POWERBROADCAST_SETTING));
                        if (ps.PowerSetting == GUID_CONSOLE_DISPLAY_STATE && ps.Data == 1)
                        {
                            // Display turned ON (lock screen woke up or user returned!)
                            if (OnWakeSignal != null) OnWakeSignal("DisplayPowerOn", false);
                        }
                    }
                    catch { }
                }
            }
            else if (m.Msg == WM_DEVICECHANGE)
            {
                int wp = m.WParam.ToInt32();
                if (wp == DBT_DEVICEARRIVAL || wp == DBT_DEVICEREMOVECOMPLETE || wp == DBT_DEVNODES_CHANGED)
                {
                    DateTime now = DateTime.UtcNow;
                    if ((now - lastDeviceTriggerUtc).TotalMilliseconds >= 1500)
                    {
                        lastDeviceTriggerUtc = now;
                        if (OnWakeSignal != null) OnWakeSignal("WM_DEVICECHANGE(0x" + wp.ToString("X") + ")", false);
                    }
                }
            }
            base.WndProc(ref m);
        }
    }

    /* =========================================================================
     * MODERN WIN11 / OBSIDIAN DARK SYSTEM TRAY FLYOUT MENU (NATIVE GDI+ + DWM)
     * - Crisp DPI-aware layout (4/8px rhythm), custom anti-aliased vector icons
     * - Live hardware header card (Meow logo, connection mode, battery pill)
     * - Interactive pill toggle switch for AutoStart, kbd shortcut badge
     * - Full keyboard nav (Up/Down/Enter/Space/Esc) + subtle ease-out fade
     * ========================================================================= */
    internal sealed class TrayFlyoutForm : Form
    {
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWA_BORDER_COLOR = 34;
        private const int DWMWCP_ROUND = 2;
        private const int CS_DROPSHADOW = 0x00020000;

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        internal sealed class FlyoutItem
        {
            public string Id;
            public string Label;
            public string IconKey;
            public string BadgeText;
            public bool IsPrimary;
            public bool IsToggle;
            public bool ToggleChecked;
            public bool IsDanger;
            public bool DividerBefore;
            public Action OnClick;
            public RectangleF Bounds;
        }

        // Semantic dark obsidian design tokens (matched to Meow Studio Q101 Web Driver)
        private static readonly Color ColBg = Color.FromArgb(20, 22, 28);             // #14161C
        private static readonly Color ColHeaderBg = Color.FromArgb(28, 31, 39);       // #1C1F27
        private static readonly Color ColHeaderBorder = Color.FromArgb(42, 47, 58);   // #2A2F3A
        private static readonly Color ColRowHover = Color.FromArgb(37, 42, 53);       // #252A35
        private static readonly Color ColRowPress = Color.FromArgb(46, 52, 66);       // #2E3442
        private static readonly Color ColDangerHover = Color.FromArgb(49, 27, 32);    // #311B20
        private static readonly Color ColDangerPress = Color.FromArgb(62, 33, 39);    // #3E2127
        private static readonly Color ColDivider = Color.FromArgb(35, 39, 50);        // #232732
        private static readonly Color ColTextPrimary = Color.FromArgb(243, 245, 250); // #F3F5FA
        private static readonly Color ColTextSec = Color.FromArgb(148, 158, 174);     // #949EAE
        private static readonly Color ColTextDanger = Color.FromArgb(255, 107, 114);  // #FF6B72
        private static readonly Color ColTextDangerRest = Color.FromArgb(228, 146, 152);
        private static readonly Color ColAccentBlue = Color.FromArgb(50, 145, 255);   // #3291FF
        private static readonly Color ColStandby = Color.FromArgb(250, 204, 21);      // #FACC15
        private static readonly Color ColBatLow = Color.FromArgb(255, 90, 95);        // #FF5A5F
        private static readonly Color ColToggleOff = Color.FromArgb(53, 59, 72);      // #353B48
        private static readonly Color ColBadgeBg = Color.FromArgb(32, 36, 46);        // #20242E
        private static readonly Color ColBadgeBorder = Color.FromArgb(52, 58, 72);    // #343A48

        private readonly List<FlyoutItem> items = new List<FlyoutItem>();
        private readonly System.Windows.Forms.Timer fadeTimer;
        private Bitmap brandLogoBmp;
        private float dpiScale = 1.0f;
        private bool dwmRoundedOk = false;

        private string appVersion = "1.4.5";
        private bool hwConnected = false;
        private bool hwLinkAwake = false;
        private string hwConnMode = "usb";
        private int hwBattery = -1;

        private int hoveredIndex = -1;
        private int pressedIndex = -1;
        private int keyboardFocusIndex = -1;
        private DateTime lastDismissUtc = DateTime.MinValue;

        private RectangleF headerRect;
        private List<float> dividerYs = new List<float>();

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ClassStyle |= CS_DROPSHADOW;
                cp.ExStyle |= 0x00000080; // WS_EX_TOOLWINDOW (never appears in Alt+Tab)
                return cp;
            }
        }

        public TrayFlyoutForm(string baseDir, double initialDpiScale)
        {
            dpiScale = (float)Math.Max(1.0, Math.Min(3.0, initialDpiScale));
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = ColBg;
            DoubleBuffered = true;
            KeyPreview = true;

            LoadBrandLogo(baseDir);

            fadeTimer = new System.Windows.Forms.Timer();
            fadeTimer.Interval = 15;
            fadeTimer.Tick += (s, e) =>
            {
                double next = Opacity + 0.18;
                if (next >= 1.0)
                {
                    Opacity = 1.0;
                    fadeTimer.Stop();
                }
                else
                {
                    Opacity = next;
                }
            };

            Deactivate += (s, e) => Dismiss();
        }

        private void LoadBrandLogo(string baseDir)
        {
            try
            {
                string png = Path.Combine(baseDir, "assets", "meow_icon_white.png");
                if (File.Exists(png))
                {
                    using (Bitmap src = new Bitmap(png))
                    {
                        brandLogoBmp = new Bitmap(src);
                    }
                }
            }
            catch { }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try
            {
                int dark = 1;
                DwmSetWindowAttribute(this.Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
                int corner = DWMWCP_ROUND;
                dwmRoundedOk = (DwmSetWindowAttribute(this.Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref corner, sizeof(int)) == 0);
                int borderCol = 0x003A2F2A; // BGR for #2A2F3A
                DwmSetWindowAttribute(this.Handle, DWMWA_BORDER_COLOR, ref borderCol, sizeof(int));
            }
            catch { dwmRoundedOk = false; }
        }

        public void SetItems(List<FlyoutItem> newItems)
        {
            items.Clear();
            items.AddRange(newItems);
            RecalculateLayout();
        }

        public void UpdateStatus(string version, bool connected, bool linkAwake, string connMode, int batteryPercent, bool autoStart)
        {
            appVersion = string.IsNullOrWhiteSpace(version) ? "1.4.5" : version;
            hwConnected = connected;
            hwLinkAwake = linkAwake;
            hwConnMode = connMode ?? "usb";
            hwBattery = batteryPercent;
            for (int i = 0; i < items.Count; i++)
            {
                if (items[i].Id == "autostart") items[i].ToggleChecked = autoStart;
            }
            if (Visible) Invalidate();
        }

        private void RecalculateLayout()
        {
            float s = dpiScale;
            float padX = 10f * s;
            float padY = 10f * s;
            float width = 294f * s;
            float innerW = width - padX * 2f;

            float y = padY;
            float headerH = 60f * s;
            headerRect = new RectangleF(padX, y, innerW, headerH);
            y += headerH + 8f * s;

            dividerYs.Clear();
            float rowH = 36f * s;
            float rowGap = 2f * s;
            float divH = 11f * s;

            for (int i = 0; i < items.Count; i++)
            {
                if (items[i].DividerBefore)
                {
                    if (i > 0) y -= rowGap;
                    dividerYs.Add(y + divH * 0.5f);
                    y += divH;
                }
                items[i].Bounds = new RectangleF(padX, y, innerW, rowH);
                y += rowH + rowGap;
            }
            if (items.Count > 0) y -= rowGap;
            y += padY;

            Size = new Size((int)Math.Ceiling(width), (int)Math.Ceiling(y));
        }

        public void ShowAtCursor(double currentDpiScale)
        {
            if (Visible)
            {
                Dismiss();
                return;
            }
            if ((DateTime.UtcNow - lastDismissUtc).TotalMilliseconds < 160) return;

            float nextScale = (float)Math.Max(1.0, Math.Min(3.0, currentDpiScale));
            if (Math.Abs(nextScale - dpiScale) > 0.01f)
            {
                dpiScale = nextScale;
                RecalculateLayout();
            }

            hoveredIndex = -1;
            pressedIndex = -1;
            keyboardFocusIndex = -1;

            Point pt = Cursor.Position;
            Rectangle work = Screen.FromPoint(pt).WorkingArea;
            int margin = (int)Math.Round(10 * dpiScale);

            int x = pt.X - Width / 2;
            if (x + Width > work.Right - margin) x = work.Right - Width - margin;
            if (x < work.Left + margin) x = work.Left + margin;

            int y;
            if (pt.Y >= work.Bottom - 4)
            {
                y = work.Bottom - Height - margin;
            }
            else if (pt.Y - Height - margin >= work.Top)
            {
                y = pt.Y - Height - margin;
            }
            else
            {
                y = Math.Min(work.Bottom - Height - margin, pt.Y + margin);
            }
            if (y < work.Top + margin) y = work.Top + margin;

            Location = new Point(x, y);
            bool animate = SystemInformation.IsMenuAnimationEnabled;
            fadeTimer.Stop();
            Opacity = animate ? 0.05 : 1.0;

            Show();
            SetForegroundWindow(this.Handle);
            Activate();
            Invalidate();
            if (animate) fadeTimer.Start();
        }

        public void Dismiss()
        {
            if (!Visible) return;
            fadeTimer.Stop();
            hoveredIndex = -1;
            pressedIndex = -1;
            keyboardFocusIndex = -1;
            lastDismissUtc = DateTime.UtcNow;
            Hide();
        }

        private int HitTest(Point pt)
        {
            for (int i = 0; i < items.Count; i++)
            {
                if (items[i].Bounds.Contains(pt.X, pt.Y)) return i;
            }
            return -1;
        }

        private void ActivateItem(int idx)
        {
            if (idx < 0 || idx >= items.Count) return;
            FlyoutItem item = items[idx];
            if (item.IsToggle)
            {
                item.ToggleChecked = !item.ToggleChecked;
                if (item.OnClick != null) item.OnClick();
                Invalidate();
            }
            else
            {
                Dismiss();
                if (item.OnClick != null) item.OnClick();
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            int hit = HitTest(e.Location);
            if (hit != hoveredIndex)
            {
                hoveredIndex = hit;
                if (hit >= 0) keyboardFocusIndex = -1;
                Cursor = hit >= 0 ? Cursors.Hand : Cursors.Default;
                Invalidate();
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (hoveredIndex != -1 || pressedIndex != -1)
            {
                hoveredIndex = -1;
                pressedIndex = -1;
                Cursor = Cursors.Default;
                Invalidate();
            }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;
            int hit = HitTest(e.Location);
            if (hit != pressedIndex)
            {
                pressedIndex = hit;
                Invalidate();
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (e.Button != MouseButtons.Left) return;
            int hit = HitTest(e.Location);
            bool shouldTrigger = (hit >= 0 && hit == pressedIndex);
            pressedIndex = -1;
            if (shouldTrigger)
            {
                ActivateItem(hit);
            }
            else
            {
                Invalidate();
            }
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.KeyCode == Keys.Escape)
            {
                e.Handled = true;
                Dismiss();
            }
            else if (e.KeyCode == Keys.Down && items.Count > 0)
            {
                e.Handled = true;
                int cur = keyboardFocusIndex >= 0 ? keyboardFocusIndex : hoveredIndex;
                keyboardFocusIndex = (cur + 1 + items.Count) % items.Count;
                hoveredIndex = keyboardFocusIndex;
                Invalidate();
            }
            else if (e.KeyCode == Keys.Up && items.Count > 0)
            {
                e.Handled = true;
                int cur = keyboardFocusIndex >= 0 ? keyboardFocusIndex : (hoveredIndex >= 0 ? hoveredIndex : 0);
                keyboardFocusIndex = (cur - 1 + items.Count) % items.Count;
                hoveredIndex = keyboardFocusIndex;
                Invalidate();
            }
            else if (e.KeyCode == Keys.Enter || e.KeyCode == Keys.Space)
            {
                int target = keyboardFocusIndex >= 0 ? keyboardFocusIndex : hoveredIndex;
                if (target >= 0)
                {
                    e.Handled = true;
                    ActivateItem(target);
                }
            }
        }

        private static GraphicsPath CreateRoundedRect(RectangleF r, float radius)
        {
            GraphicsPath path = new GraphicsPath();
            float d = Math.Min(radius * 2f, Math.Min(r.Width, r.Height));
            if (d <= 0.5f) { path.AddRectangle(r); return path; }
            path.AddArc(r.X, r.Y, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        private void DrawVectorIcon(Graphics g, string key, RectangleF box, Color col)
        {
            float s = dpiScale;
            float x = box.X;
            float y = box.Y;
            float w = box.Width;
            float h = box.Height;
            using (Pen pen = new Pen(col, 1.55f * s))
            {
                pen.StartCap = LineCap.Round;
                pen.EndCap = LineCap.Round;
                pen.LineJoin = LineJoin.Round;

                if (key == "open")
                {
                    using (GraphicsPath rp = CreateRoundedRect(new RectangleF(x + 1f * s, y + 1.5f * s, w - 2f * s, h - 3f * s), 2.5f * s))
                    {
                        g.DrawPath(pen, rp);
                    }
                    g.DrawLine(pen, x + 1.5f * s, y + 5.5f * s, x + w - 1.5f * s, y + 5.5f * s);
                }
                else if (key == "battery")
                {
                    RectangleF body = new RectangleF(x + 0.5f * s, y + 3.2f * s, w - 3.2f * s, h - 6.4f * s);
                    using (GraphicsPath bp = CreateRoundedRect(body, 2.2f * s))
                    {
                        g.DrawPath(pen, bp);
                    }
                    g.DrawLine(pen, body.Right + 1.8f * s, y + h * 0.38f, body.Right + 1.8f * s, y + h * 0.62f);
                    using (SolidBrush fb = new SolidBrush(col))
                    {
                        g.FillRectangle(fb, body.X + 2.3f * s, body.Y + 2.3f * s, (body.Width - 4.6f * s) * 0.62f, body.Height - 4.6f * s);
                    }
                }
                else if (key == "refresh")
                {
                    RectangleF arc = new RectangleF(x + 1.5f * s, y + 1.5f * s, w - 3f * s, h - 3f * s);
                    g.DrawArc(pen, arc, -35f, 285f);
                    float ax = x + w - 2.3f * s;
                    float ay = y + 3.2f * s;
                    g.DrawLine(pen, ax, ay, ax - 3.4f * s, ay + 0.4f * s);
                    g.DrawLine(pen, ax, ay, ax - 0.6f * s, ay + 3.4f * s);
                }
                else if (key == "browser")
                {
                    RectangleF boxR = new RectangleF(x + 1.5f * s, y + 3.2f * s, w - 4.8f * s, h - 4.8f * s);
                    g.DrawLine(pen, boxR.X, boxR.Y, boxR.X + boxR.Width * 0.5f, boxR.Y);
                    g.DrawLine(pen, boxR.X, boxR.Y, boxR.X, boxR.Bottom);
                    g.DrawLine(pen, boxR.X, boxR.Bottom, boxR.Right, boxR.Bottom);
                    g.DrawLine(pen, boxR.Right, boxR.Bottom, boxR.Right, boxR.Y + boxR.Height * 0.5f);
                    g.DrawLine(pen, x + w * 0.48f, y + h * 0.52f, x + w - 1.5f * s, y + 1.5f * s);
                    g.DrawLine(pen, x + w - 5.2f * s, y + 1.5f * s, x + w - 1.5f * s, y + 1.5f * s);
                    g.DrawLine(pen, x + w - 1.5f * s, y + 1.5f * s, x + w - 1.5f * s, y + 5.2f * s);
                }
                else if (key == "autostart")
                {
                    PointF[] bolt = new PointF[]
                    {
                        new PointF(x + w * 0.56f, y + 1.2f * s),
                        new PointF(x + w * 0.20f, y + h * 0.55f),
                        new PointF(x + w * 0.50f, y + h * 0.55f),
                        new PointF(x + w * 0.42f, y + h - 1.2f * s),
                        new PointF(x + w * 0.80f, y + h * 0.45f),
                        new PointF(x + w * 0.50f, y + h * 0.45f)
                    };
                    g.DrawPolygon(pen, bolt);
                }
                else if (key == "update")
                {
                    float cx = x + w * 0.5f;
                    g.DrawLine(pen, cx, y + 1.8f * s, cx, y + h * 0.68f);
                    g.DrawLine(pen, cx - 3.2f * s, y + h * 0.46f, cx, y + h * 0.70f);
                    g.DrawLine(pen, cx + 3.2f * s, y + h * 0.46f, cx, y + h * 0.70f);
                    g.DrawLine(pen, x + 2f * s, y + h - 3.6f * s, x + 2f * s, y + h - 1.6f * s);
                    g.DrawLine(pen, x + 2f * s, y + h - 1.6f * s, x + w - 2f * s, y + h - 1.6f * s);
                    g.DrawLine(pen, x + w - 2f * s, y + h - 1.6f * s, x + w - 2f * s, y + h - 3.6f * s);
                }
                else if (key == "folder")
                {
                    PointF[] pts = new PointF[]
                    {
                        new PointF(x + 1.5f * s, y + 3.0f * s),
                        new PointF(x + 5.8f * s, y + 3.0f * s),
                        new PointF(x + 7.2f * s, y + 4.8f * s),
                        new PointF(x + w - 1.5f * s, y + 4.8f * s),
                        new PointF(x + w - 1.5f * s, y + h - 2.2f * s),
                        new PointF(x + 1.5f * s, y + h - 2.2f * s)
                    };
                    g.DrawPolygon(pen, pts);
                }
                else if (key == "exit")
                {
                    RectangleF arc = new RectangleF(x + 2f * s, y + 2.5f * s, w - 4f * s, h - 4f * s);
                    g.DrawArc(pen, arc, -55f, 290f);
                    g.DrawLine(pen, x + w * 0.5f, y + 1.2f * s, x + w * 0.5f, y + h * 0.50f);
                }
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

            float s = dpiScale;
            g.Clear(ColBg);

            // Fallback crisp border on Win10 where DWM border color isn't supported
            if (!dwmRoundedOk)
            {
                using (Pen bp = new Pen(ColHeaderBorder, 1f))
                {
                    g.DrawRectangle(bp, 0, 0, Width - 1, Height - 1);
                }
            }

            // 1. Header Status Card
            using (GraphicsPath hp = CreateRoundedRect(headerRect, 11f * s))
            using (SolidBrush hb = new SolidBrush(ColHeaderBg))
            using (Pen hpen = new Pen(ColHeaderBorder, 1f))
            {
                g.FillPath(hb, hp);
                g.DrawPath(hpen, hp);
            }

            // Brand cat logo inside rounded clip
            RectangleF logoR = new RectangleF(headerRect.X + 11f * s, headerRect.Y + (headerRect.Height - 34f * s) * 0.5f, 34f * s, 34f * s);
            if (brandLogoBmp != null)
            {
                GraphicsState gs = g.Save();
                using (GraphicsPath lp = CreateRoundedRect(logoR, 8f * s))
                {
                    g.SetClip(lp);
                    g.DrawImage(brandLogoBmp, logoR);
                }
                g.Restore(gs);
            }
            else
            {
                using (GraphicsPath lp = CreateRoundedRect(logoR, 8f * s))
                using (SolidBrush lb = new SolidBrush(ColAccentBlue))
                {
                    g.FillPath(lb, lp);
                }
            }

            using (StringFormat sfCenter = new StringFormat(StringFormat.GenericTypographic))
            using (Font fTitle = new Font("Microsoft YaHei UI", 13f * s, FontStyle.Bold, GraphicsUnit.Pixel))
            using (Font fVer = new Font("Segoe UI", 10.5f * s, FontStyle.Regular, GraphicsUnit.Pixel))
            using (Font fSub = new Font("Microsoft YaHei UI", 11.2f * s, FontStyle.Regular, GraphicsUnit.Pixel))
            using (Font fBat = new Font("Segoe UI", 11.5f * s, FontStyle.Bold, GraphicsUnit.Pixel))
            using (Font fItem = new Font("Microsoft YaHei UI", 12.6f * s, FontStyle.Regular, GraphicsUnit.Pixel))
            using (Font fItemBold = new Font("Microsoft YaHei UI", 12.6f * s, FontStyle.Bold, GraphicsUnit.Pixel))
            using (Font fBadge = new Font("Microsoft YaHei UI", 10.2f * s, FontStyle.Regular, GraphicsUnit.Pixel))
            using (SolidBrush bPrimary = new SolidBrush(ColTextPrimary))
            using (SolidBrush bSec = new SolidBrush(ColTextSec))
            {
                sfCenter.Alignment = StringAlignment.Center;
                sfCenter.LineAlignment = StringAlignment.Center;
                sfCenter.FormatFlags = StringFormatFlags.NoWrap;

                float tx = logoR.Right + 9f * s;
                string titleTxt = "Meow Studio";
                SizeF titleSz = g.MeasureString(titleTxt, fTitle);
                g.DrawString(titleTxt, fTitle, bPrimary, tx, headerRect.Y + 11f * s);
                g.DrawString("v" + appVersion, fVer, bSec, tx + titleSz.Width - 2f * s, headerRect.Y + 14.3f * s);

                // Live connection dot + status text
                Color dotCol = hwConnected ? ColAccentBlue : ColStandby;
                string modeLabel = hwConnMode == "rf" ? "2.4G" : hwConnMode == "ble" ? "蓝牙" : "USB";
                string subTxt = !hwConnected ? "等待连接键盘"
                              : (hwConnMode == "rf" && !hwLinkAwake) ? "2.4G 待机"
                              : (modeLabel + " 已直连");

                float dotSize = 7f * s;
                float subY = headerRect.Y + 34f * s;
                using (SolidBrush db = new SolidBrush(dotCol))
                {
                    g.FillEllipse(db, tx + 1f * s, subY + 4f * s, dotSize, dotSize);
                }
                g.DrawString(subTxt, fSub, bSec, tx + dotSize + 6f * s, subY);

                // Right-aligned live battery capsule (when connected & battery known)
                if (hwConnected && hwBattery >= 0)
                {
                    int pct = Math.Max(0, Math.Min(100, hwBattery));
                    string batTxt = pct + "%";
                    SizeF batSz = g.MeasureString(batTxt, fBat, 200, sfCenter);
                    float iconW = 16.5f * s;
                    float pillW = 8f * s + iconW + 5f * s + batSz.Width + 8f * s;
                    float pillH = 24f * s;
                    RectangleF pillR = new RectangleF(headerRect.Right - 10f * s - pillW, headerRect.Y + (headerRect.Height - pillH) * 0.5f, pillW, pillH);

                    using (GraphicsPath pp = CreateRoundedRect(pillR, 7f * s))
                    using (SolidBrush pb = new SolidBrush(ColBg))
                    using (Pen ppen = new Pen(ColHeaderBorder, 1f))
                    {
                        g.FillPath(pb, pp);
                        g.DrawPath(ppen, pp);
                    }

                    Color fillCol = pct <= 20 ? ColBatLow : ColAccentBlue;
                    RectangleF bBody = new RectangleF(pillR.X + 7.5f * s, pillR.Y + (pillH - 9f * s) * 0.5f, 14f * s, 9f * s);
                    using (GraphicsPath bp = CreateRoundedRect(bBody, 2f * s))
                    using (Pen bpen = new Pen(fillCol, 1.2f * s))
                    using (SolidBrush bfill = new SolidBrush(fillCol))
                    {
                        g.DrawPath(bpen, bp);
                        g.FillRectangle(bfill, bBody.Right + 0.6f * s, bBody.Y + 2.5f * s, 1.7f * s, 4f * s);
                        float innerW = Math.Max(1.5f * s, (bBody.Width - 3.6f * s) * (pct / 100f));
                        g.FillRectangle(bfill, bBody.X + 1.8f * s, bBody.Y + 1.8f * s, innerW, bBody.Height - 3.6f * s);
                    }
                    RectangleF batTextR = new RectangleF(bBody.Right + 5f * s, pillR.Y, batSz.Width + 2f * s, pillH);
                    g.DrawString(batTxt, fBat, bPrimary, batTextR, sfCenter);
                }

                // 2. Dividers
                using (Pen divPen = new Pen(ColDivider, 1f))
                {
                    for (int d = 0; d < dividerYs.Count; d++)
                    {
                        float dy = (float)Math.Round(dividerYs[d]);
                        g.DrawLine(divPen, 16f * s, dy, Width - 16f * s, dy);
                    }
                }

                // 3. Action Rows
                for (int i = 0; i < items.Count; i++)
                {
                    FlyoutItem item = items[i];
                    RectangleF r = item.Bounds;
                    bool isHover = (i == hoveredIndex);
                    bool isPress = (i == pressedIndex);
                    bool isKbFocus = (i == keyboardFocusIndex);

                    if (isHover || isPress)
                    {
                        Color bg = item.IsDanger
                            ? (isPress ? ColDangerPress : ColDangerHover)
                            : (isPress ? ColRowPress : ColRowHover);
                        using (GraphicsPath rp = CreateRoundedRect(r, 9f * s))
                        using (SolidBrush rb = new SolidBrush(bg))
                        {
                            g.FillPath(rb, rp);
                        }
                    }

                    if (isKbFocus)
                    {
                        RectangleF fr = new RectangleF(r.X + 0.75f, r.Y + 0.75f, r.Width - 1.5f, r.Height - 1.5f);
                        using (GraphicsPath fp = CreateRoundedRect(fr, 9f * s))
                        using (Pen fpen = new Pen(ColAccentBlue, 1.5f * s))
                        {
                            g.DrawPath(fpen, fp);
                        }
                    }

                    Color iconCol = item.IsDanger ? (isHover ? ColTextDanger : ColTextDangerRest)
                                  : item.IsPrimary ? ColAccentBlue
                                  : (isHover ? ColTextPrimary : ColTextSec);
                    Color textCol = item.IsDanger ? (isHover ? ColTextDanger : ColTextDangerRest)
                                  : ColTextPrimary;

                    float iconSz = 15f * s;
                    RectangleF iconBox = new RectangleF(r.X + 12f * s, r.Y + (r.Height - iconSz) * 0.5f, iconSz, iconSz);
                    DrawVectorIcon(g, item.IconKey, iconBox, iconCol);

                    Font useFont = item.IsPrimary ? fItemBold : fItem;
                    SizeF lblSz = g.MeasureString(item.Label, useFont);
                    using (SolidBrush tb = new SolidBrush(textCol))
                    {
                        g.DrawString(item.Label, useFont, tb, iconBox.Right + 10f * s, r.Y + (r.Height - lblSz.Height) * 0.5f);
                    }

                    if (item.IsToggle)
                    {
                        float tw = 34f * s;
                        float th = 19f * s;
                        RectangleF tr = new RectangleF(r.Right - 10f * s - tw, r.Y + (r.Height - th) * 0.5f, tw, th);
                        using (GraphicsPath tp = CreateRoundedRect(tr, th * 0.5f))
                        using (SolidBrush tb = new SolidBrush(item.ToggleChecked ? ColAccentBlue : ColToggleOff))
                        {
                            g.FillPath(tb, tp);
                        }
                        float knob = 15f * s;
                        float kx = item.ToggleChecked ? (tr.Right - knob - 2f * s) : (tr.X + 2f * s);
                        using (SolidBrush kb = new SolidBrush(Color.White))
                        {
                            g.FillEllipse(kb, kx, tr.Y + 2f * s, knob, knob);
                        }
                    }
                    else if (!string.IsNullOrEmpty(item.BadgeText))
                    {
                        SizeF bsz = g.MeasureString(item.BadgeText, fBadge, 200, sfCenter);
                        float bw = bsz.Width + 12f * s;
                        float bh = 20f * s;
                        RectangleF br = new RectangleF(r.Right - 10f * s - bw, r.Y + (r.Height - bh) * 0.5f, bw, bh);
                        using (GraphicsPath bp = CreateRoundedRect(br, 5.5f * s))
                        using (SolidBrush bb = new SolidBrush(ColBadgeBg))
                        using (Pen bpen = new Pen(ColBadgeBorder, 1f))
                        {
                            g.FillPath(bb, bp);
                            g.DrawPath(bpen, bp);
                        }
                        g.DrawString(item.BadgeText, fBadge, bSec, br, sfCenter);
                    }
                }
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                try { if (fadeTimer != null) fadeTimer.Dispose(); } catch { }
                try { if (brandLogoBmp != null) brandLogoBmp.Dispose(); } catch { }
            }
            base.Dispose(disposing);
        }
    }

    static class Program
    {
        private const string AppName = "Meow Studio Q101 驱动";
        private const string MutexName = "Global\\STARBUFF_Q101_Driver_SingleInstance_v1";
        private const string RunRegPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string RunRegKey = "STARBUFF_Q101_Driver";

        private static string BaseDir;
        private static int Port = 4179;
        private static string RemoteManifestUrl = "";
        private static bool AutoCheckOnStartup = false;

        private static HttpListener listener;
        private static NativeHidDaemon hidDaemon;
        private static NotifyIcon trayIcon;
        private static DaemonHiddenForm uiInvoker;
        private static TrayFlyoutForm trayFlyout;
        private static DateTime lastTrayBalloon = DateTime.MinValue;
        private static DateTime lastWindowOpenUtc = DateTime.MinValue;
        private static readonly object updateLock = new object();
        private static CancellationTokenSource cts = new CancellationTokenSource();

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT { public int Left, Top, Right, Bottom; }

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
        [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")] private static extern bool DestroyIcon(IntPtr hIcon);
        [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
        [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
        [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr value);
        [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")] private static extern uint GetDpiForSystem();

        private static void EnablePerMonitorDpiAwareness()
        {
            try
            {
                if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware();
            }
            catch
            {
                try { SetProcessDPIAware(); } catch { }
            }
        }

        private static double GetSystemDpiScale()
        {
            try
            {
                uint dpi = GetDpiForSystem();
                if (dpi >= 72 && dpi <= 480) return dpi / 96.0;
            }
            catch { }
            return 1.0;
        }

        [STAThread]
        static void Main(string[] args)
        {
            EnablePerMonitorDpiAwareness();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;

            BaseDir = AppDomain.CurrentDomain.BaseDirectory;
            LoadConfig();

            bool silent = false;
            foreach (string a in args)
            {
                if (a.Equals("--silent", StringComparison.OrdinalIgnoreCase) ||
                    a.Equals("/silent", StringComparison.OrdinalIgnoreCase))
                {
                    silent = true;
                }
            }

            bool createdNew;
            using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    if (!silent)
                    {
                        bool signaled = false;
                        try
                        {
                            using (WebClient wc = new WebClient())
                            {
                                wc.DownloadString("http://127.0.0.1:" + Port + "/api/window/open");
                                signaled = true;
                            }
                        }
                        catch { }
                        if (!signaled) OpenDriverWindow(false, false);
                    }
                    return;
                }

                if (FirmwareBridge.WindowOpen())
                {
                    if (!silent) MessageBox.Show("请先关闭固件升级器，再打开驱动。",AppName);
                    return;
                }
                hidDaemon = new NativeHidDaemon(BaseDir);
                hidDaemon.OnStateChanged = UpdateTrayStatusText;

                if (!StartLocalServer())
                {
                    MessageBox.Show(
                        "本地端口 " + Port + " 启动失败（可能已被其他程序占用）。\n可在 update-config.json 中修改 port 后重试。",
                        AppName,
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning
                    );
                    return;
                }

                // Hidden UI-thread marshaler + OS Power/Display/Device/2.4G-Key-Wake listener!
                uiInvoker = new DaemonHiddenForm();
                uiInvoker.ShouldTriggerOnKeyActivity = () => hidDaemon != null && hidDaemon.NeedsWakeSync();
                uiInvoker.OnWakeSignal = (reason, forceReopen) =>
                {
                    if (hidDaemon != null) hidDaemon.TriggerFastRecovery(reason, forceReopen, 35);
                };
                uiInvoker.OnBatteryPeekHotkey = () =>
                {
                    if (hidDaemon != null) hidDaemon.TriggerBatteryPeek(3000);
                };
                IntPtr ensureHandle = uiInvoker.Handle;

                InitTrayIcon(!silent);

                // Listen natively to Windows lock/unlock & sleep/resume events!
                SystemEvents.SessionSwitch += (s, e) =>
                {
                    if (e.Reason == SessionSwitchReason.SessionLock)
                    {
                        if (hidDaemon != null) hidDaemon.PushPreLockLease();
                    }
                    else if (e.Reason == SessionSwitchReason.SessionUnlock || e.Reason == SessionSwitchReason.ConsoleConnect)
                    {
                        if (hidDaemon != null) hidDaemon.TriggerFastRecovery("SessionUnlock", true, 45);
                    }
                };
                SystemEvents.PowerModeChanged += (s, e) =>
                {
                    if (e.Mode == PowerModes.Resume)
                    {
                        if (hidDaemon != null) hidDaemon.TriggerFastRecovery("PowerModeResume", true, 45);
                    }
                };

                // Start permanent Native Win32 HID connection & background keepalive immediately!
                hidDaemon.StartBackgroundLoop(cts.Token);

                if (!silent)
                {
                    // Show the 4-layer Welcome Splash ONLY on fresh first launch of the program!
                    OpenDriverWindow(false, true);
                }

                if (AutoCheckOnStartup && !string.IsNullOrWhiteSpace(RemoteManifestUrl))
                {
                    Task.Run(async () =>
                    {
                        try
                        {
                            await Task.Delay(3000, cts.Token);
                            while (!cts.Token.IsCancellationRequested)
                            {
                                CheckAndApplyHotUpdate(false);
                                await Task.Delay(TimeSpan.FromHours(6), cts.Token);
                            }
                        }
                        catch { }
                    });
                }

                uiInvoker.BeginInvoke((Action)(() => SignalUpdateReady(args)));
                Application.Run();
                Cleanup();
            }
        }

        private static void RunOnUi(Action act)
        {
            try
            {
                if (uiInvoker != null && uiInvoker.IsHandleCreated && uiInvoker.InvokeRequired)
                    uiInvoker.BeginInvoke(act);
                else
                    act();
            }
            catch { }
        }

        private static void UpdateTrayStatusText()
        {
            if (trayIcon == null || hidDaemon == null) return;
            RunOnUi(() =>
            {
                try
                {
                    string modeLabel = hidDaemon.ConnectionMode == "rf" ? "2.4G"
                                     : hidDaemon.ConnectionMode == "ble" ? "蓝牙" : "USB";
                    string tip;
                    if (!hidDaemon.Connected)
                    {
                        tip = "未连接";
                    }
                    else
                    {
                        tip = hidDaemon.BatteryPercent >= 0
                            ? (modeLabel + " · 电量 " + hidDaemon.BatteryPercent + "%")
                            : modeLabel;
                    }
                    if (tip.Length > 63) tip = tip.Substring(0, 63);
                    trayIcon.Text = tip;
                    if (trayFlyout != null)
                    {
                        trayFlyout.UpdateStatus(GetLocalVersion(), hidDaemon.Connected, hidDaemon.LinkAwake, hidDaemon.ConnectionMode, hidDaemon.BatteryPercent, IsAutoStartEnabled());
                    }
                }
                catch { }
            });
        }

        private static void LoadConfig()
        {
            try
            {
                string cfgPath = Path.Combine(BaseDir, "update-config.json");
                if (!File.Exists(cfgPath)) return;
                string txt = File.ReadAllText(cfgPath, Encoding.UTF8);

                Match mPort = Regex.Match(txt, "\"port\"\\s*:\\s*(\\d+)");
                if (mPort.Success)
                {
                    int p;
                    if (int.TryParse(mPort.Groups[1].Value, out p) && p >= 1024 && p <= 65535) Port = p;
                }

                Match mUrl = Regex.Match(txt, "\"remoteManifestUrl\"\\s*:\\s*\"([^\"]*)\"");
                if (mUrl.Success) RemoteManifestUrl = mUrl.Groups[1].Value.Trim();

                Match mAuto = Regex.Match(txt, "\"autoCheckOnStartup\"\\s*:\\s*(true|false)", RegexOptions.IgnoreCase);
                if (mAuto.Success) AutoCheckOnStartup = mAuto.Groups[1].Value.Equals("true", StringComparison.OrdinalIgnoreCase);
            }
            catch { }
        }

        private static string GetLocalVersion()
        {
            try
            {
                string vPath = Path.Combine(BaseDir, "version.json");
                if (!File.Exists(vPath)) return "1.3.1";
                string txt = File.ReadAllText(vPath, Encoding.UTF8);
                Match m = Regex.Match(txt, "\"version\"\\s*:\\s*\"([^\"]+)\"");
                return m.Success ? m.Groups[1].Value : "1.3.1";
            }
            catch { return "1.3.1"; }
        }

        private static bool StartLocalServer()
        {
            try
            {
                listener = new HttpListener();
                listener.Prefixes.Add("http://127.0.0.1:" + Port + "/");
                listener.Start();
                Task.Run(() => ServeLoop(cts.Token));
                return true;
            }
            catch { return false; }
        }

        private static async Task ServeLoop(CancellationToken token)
        {
            while (!token.IsCancellationRequested && listener != null && listener.IsListening)
            {
                try
                {
                    HttpListenerContext ctx = await listener.GetContextAsync();
                    ThreadPool.QueueUserWorkItem(delegate { HandleRequest(ctx); });
                }
                catch
                {
                    if (token.IsCancellationRequested) break;
                }
            }
        }

        private static string ReadRequestBody(HttpListenerRequest req)
        {
            using (StreamReader sr = new StreamReader(req.InputStream, Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        private static void HandleRequest(HttpListenerContext ctx)
        {
            try
            {
                string rawPath = ctx.Request.Url.AbsolutePath;
                if (string.IsNullOrEmpty(rawPath) || rawPath == "/") rawPath = "/STARBUFF_Q101_WebDriver.html";

                ctx.Response.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate";
                ctx.Response.Headers["Pragma"] = "no-cache";
                // File preparation and the interactive window accept no client URL, file path or commands.
                if (rawPath == "/api/firmware/prepare" || rawPath == "/api/firmware/check" || rawPath == "/api/firmware/open")
                {
                    var req = ctx.Request;
                    if (!UpdateCore.LocalRequest(req.HttpMethod, req.Url.Authority, req.Headers["Origin"],
                        req.Headers["X-Meow-Firmware"], Port) || req.HasEntityBody || req.ContentLength64 > 0 ||
                        req.Url.Query.Length != 0)
                    {
                        WriteBytes(ctx.Response,403,"text/plain",new byte[0]);
                        return;
                    }
                    string session=req.Headers["X-Meow-Session"];
                    string expected=req.Headers["X-Meow-Image"];
                    var daemon=hidDaemon;
                    // File-only is an explicit user action and makes no claim about any device.
                    bool fileOnly=req.Headers["X-Meow-File-Only"]=="1" && session==null && expected==null;
                    bool launch=req.Headers["X-Meow-Launch"]=="1";
                    if (rawPath=="/api/firmware/open")
                    {
                        var staged=FirmwareBridge.Take(req.Headers["X-Meow-Ticket"],session,expected);
                        if (!launch || fileOnly || staged==null || daemon==null)
                        {
                            WriteBytes(ctx.Response,412,"text/plain",new byte[0]);
                            return;
                        }
                        if (Interlocked.CompareExchange(ref applying,2,0)!=0)
                        {
                            WriteBytes(ctx.Response,409,"text/plain",new byte[0]);
                            return;
                        }
                        bool started=false;
                        try { started=staged.Open(daemon,()=>Interlocked.Exchange(ref applying,0)); }
                        catch (Exception) { }
                        finally { if (!started) Interlocked.Exchange(ref applying,0); }
                        WriteBytes(ctx.Response,started ? 200 : 412,"application/json; charset=utf-8",
                            Encoding.UTF8.GetBytes(started ? "{\"opened\":true}" : "{\"opened\":false}"));
                        return;
                    }
                    if (launch && (fileOnly || rawPath!="/api/firmware/prepare" || FirmwareBridge.WindowOpen() || Volatile.Read(ref applying)!=0))
                    {
                        WriteBytes(ctx.Response,412,"text/plain",new byte[0]);
                        return;
                    }
                    var detection=fileOnly || daemon==null ? new FirmwareProbe.Result() : daemon.CheckFirmware(session);
                    if (rawPath == "/api/firmware/check")
                    {
                        string json=new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(detection);
                        WriteBytes(ctx.Response,200,"application/json; charset=utf-8",Encoding.UTF8.GetBytes(json));
                        return;
                    }
                    if (!fileOnly && !detection.CanGenerate(expected))
                    {
                        WriteBytes(ctx.Response,412,"text/plain",new byte[0]);
                        return;
                    }
                    byte[] image;
                    try { image = Firmware046.Prepare(); }
                    catch (WebException) { WriteBytes(ctx.Response,502,"text/plain",new byte[0]); return; }
                    catch (InvalidDataException) { WriteBytes(ctx.Response,422,"text/plain",new byte[0]); return; }
                    catch (Exception) { WriteBytes(ctx.Response,500,"text/plain",new byte[0]); return; }
                    if (image == null) { WriteBytes(ctx.Response,409,"text/plain",new byte[0]); return; }
                    byte[] vendor=null;
                    if (launch)
                    {
                        try { vendor=FirmwareBridge.Resolve(BaseDir); }
                        catch (Exception) { WriteBytes(ctx.Response,424,"text/plain",new byte[0]); return; }
                    }
                    // The keyboard can be unplugged or replaced during the upstream download.
                    if (!fileOnly && (daemon!=hidDaemon || !daemon.CheckFirmware(session).CanGenerate(expected)))
                    {
                        WriteBytes(ctx.Response,412,"text/plain",new byte[0]);
                        return;
                    }
                    if (launch) ctx.Response.Headers["X-Meow-Ticket"]=FirmwareBridge.Stage(vendor,image,session,expected);
                    ctx.Response.Headers["Content-Disposition"] = "attachment; filename=\"" + Firmware046.FileName + "\"";
                    WriteBytes(ctx.Response,200,"application/octet-stream",image);
                    return;
                }
                // Never expose desktop installation to cross-origin requests or wildcard CORS.
                if (rawPath.Equals("/api/desktop-update",StringComparison.OrdinalIgnoreCase) ||
                    rawPath.Equals("/api/check-update",StringComparison.OrdinalIgnoreCase))
                {
                    var req=ctx.Request;
                    if (!UpdateCore.LocalRequest(req.HttpMethod,req.Url.Authority,req.Headers["Origin"],
                        req.Headers["X-Meow-Update"],Port) || req.ContentLength64>0 || req.HasEntityBody)
                    {
                        WriteBytes(ctx.Response,403,"text/plain",new byte[0]);
                        return;
                    }
                    string result = rawPath.Equals("/api/check-update",StringComparison.OrdinalIgnoreCase) ?
                        CheckAndApplyHotUpdate(false, true) : (BeginDesktopUpdate() ? "{\"ok\":true}" : "{\"ok\":false}");
                    WriteBytes(ctx.Response,200,"application/json; charset=utf-8",Encoding.UTF8.GetBytes(result));
                    return;
                }
                // Spectrum data and capture activation stay inside this local driver window.
                if (rawPath.Equals("/api/main-audio", StringComparison.OrdinalIgnoreCase))
                {
                    var req = ctx.Request;
                    string origin = "http://127.0.0.1:" + Port;
                    if (req.Url.Authority != "127.0.0.1:" + Port || req.Headers["X-Meow-Main"] != "1" ||
                        (!string.IsNullOrEmpty(req.Headers["Origin"]) && req.Headers["Origin"] != origin))
                    {
                        WriteBytes(ctx.Response, 403, "text/plain", new byte[0]);
                        return;
                    }
                    if (req.HttpMethod == "POST")
                    {
                        MusicSettings settings = req.ContentLength64 >= 0 && req.ContentLength64 <= 64 ?
                            MusicSettings.Parse(ReadRequestBody(req)) : null;
                        if (settings == null) { WriteBytes(ctx.Response, 400, "text/plain", new byte[0]); return; }
                        hidDaemon.SetMusic(settings);
                    }
                    else if (req.HttpMethod != "GET") { WriteBytes(ctx.Response, 405, "text/plain", new byte[0]); return; }
                    WriteBytes(ctx.Response, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(hidDaemon.ReadMusic()));
                    return;
                }
                ctx.Response.Headers["Access-Control-Allow-Origin"] = "*";
                ctx.Response.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
                ctx.Response.Headers["Access-Control-Allow-Headers"] = "Content-Type";

                if (ctx.Request.HttpMethod == "OPTIONS")
                {
                    WriteBytes(ctx.Response, 204, "text/plain", new byte[0]);
                    return;
                }

                // --- Native HID Daemon APIs ---
                if (rawPath.Equals("/api/hid/state", StringComparison.OrdinalIgnoreCase))
                {
                    if (ctx.Request.QueryString["refresh"] == "1") hidDaemon.RefreshNow();
                    WriteBytes(ctx.Response, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(hidDaemon.GetStateJson()));
                    return;
                }

                if (rawPath.Equals("/api/hid/packet", StringComparison.OrdinalIgnoreCase))
                {
                    string body = ReadRequestBody(ctx.Request);
                    Match mHex = Regex.Match(body, "\"hex\"\\s*:\\s*\"([0-9a-fA-F]+)\"");
                    if (!mHex.Success)
                    {
                        WriteBytes(ctx.Response, 400, "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false}"));
                        return;
                    }
                    string hex = mHex.Groups[1].Value;
                    byte[] reqBytes = new byte[32];
                    for (int i = 0; i < Math.Min(32, hex.Length / 2); i++)
                    {
                        reqBytes[i] = byte.Parse(hex.Substring(i * 2, 2), NumberStyles.HexNumber);
                    }
                    byte[] rep = hidDaemon.SendRawPacket(reqBytes);
                    if (rep == null)
                    {
                        WriteBytes(ctx.Response, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":false,\"hex\":\"\"}"));
                    }
                    else
                    {
                        string repHex = BitConverter.ToString(rep).Replace("-", "").ToLowerInvariant();
                        WriteBytes(ctx.Response, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":true,\"hex\":\"" + repHex + "\"}"));
                    }
                    return;
                }

                if (rawPath.Equals("/api/hid/sidebar", StringComparison.OrdinalIgnoreCase))
                {
                    string body = ReadRequestBody(ctx.Request);
                    hidDaemon.UpdateSideConfig(body);
                    WriteBytes(ctx.Response, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(hidDaemon.GetStateJson()));
                    return;
                }

                if (rawPath.Equals("/api/version", StringComparison.OrdinalIgnoreCase))
                {
                    string ver = GetLocalVersion();
                    var next = pending;
                    string json = "{\"version\":\"" + EscapeJson(ver) +
                                  "\",\"host\":\"STARBUFF_Q101_Driver.exe\",\"nativeHid\":true,\"port\":" + Port +
                                  ",\"autoStart\":" + (IsAutoStartEnabled() ? "true" : "false") +
                                  ",\"desktopVersion\":\""+UpdateCore.NativeVersion+"\",\"manualUpdate\":true,\"firmwareTarget\":\"0.4.6\",\"firmwareCheck\":1,\"firmwareWindow\":1" +
                                  ",\"desktopUpdate\":\""+(next==null?"":next.version)+"\"" +
                                  ",\"updating\":"+(Volatile.Read(ref applying)==1?"true":"false")+
                                  ",\"hasRemoteUrl\":" + (!string.IsNullOrWhiteSpace(RemoteManifestUrl) ? "true" : "false") + "}";
                    WriteBytes(ctx.Response, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
                    return;
                }

                if (rawPath.Equals("/api/window/open", StringComparison.OrdinalIgnoreCase))
                {
                    RunOnUi(() => OpenDriverWindow(false, false));
                    WriteBytes(ctx.Response, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":true}"));
                    return;
                }

                if (rawPath.Equals("/api/window/tray", StringComparison.OrdinalIgnoreCase))
                {
                    if ((DateTime.UtcNow - lastTrayBalloon).TotalSeconds >= 8 && trayIcon != null)
                    {
                        lastTrayBalloon = DateTime.UtcNow;
                        RunOnUi(() =>
                        {
                            try
                            {
                                trayIcon.ShowBalloonTip(3000, AppName + " 已收起到系统托盘", "后台原生 HID 与 2.4G/USB 侧灯保活持续运行中。单击右下角白底黑猫托盘图标可重新打开，右键可手动退出。", ToolTipIcon.Info);
                            }
                            catch { }
                        });
                    }
                    WriteBytes(ctx.Response, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"ok\":true}"));
                    return;
                }

                // Static hot-reloaded files within BaseDir
                string rel = Uri.UnescapeDataString(rawPath.TrimStart('/')).Replace('/', Path.DirectorySeparatorChar);
                string fullPath = Path.GetFullPath(Path.Combine(BaseDir, rel));
                string normBase = Path.GetFullPath(BaseDir);
                if (!fullPath.StartsWith(normBase, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
                {
                    WriteBytes(ctx.Response, 404, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Not Found"));
                    return;
                }

                string ext = Path.GetExtension(fullPath).ToLowerInvariant();
                string mime = ext == ".html" ? "text/html; charset=utf-8"
                            : ext == ".json" ? "application/json; charset=utf-8"
                            : ext == ".jpg" || ext == ".jpeg" ? "image/jpeg"
                            : ext == ".png" ? "image/png"
                            : ext == ".ico" ? "image/x-icon"
                            : "application/octet-stream";

                byte[] data = File.ReadAllBytes(fullPath);
                WriteBytes(ctx.Response, 200, mime, data);
            }
            catch
            {
                try { ctx.Response.StatusCode = 500; ctx.Response.Close(); } catch { }
            }
        }

        private static void WriteBytes(HttpListenerResponse resp, int status, string contentType, byte[] data)
        {
            resp.StatusCode = status;
            resp.ContentType = contentType;
            resp.ContentLength64 = data.Length;
            using (Stream s = resp.OutputStream)
            {
                s.Write(data, 0, data.Length);
            }
        }

        private static string EscapeJson(string s)
        {
            return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", " ");
        }

        private static volatile UpdateCore.Release pending;
        private static int applying;

        private static void SignalUpdateReady(string[] args)
        {
            Guid token;
            if (args.Length < 2 || args[0] != "--update-ready" || !Guid.TryParseExact(args[1],"N",out token)) return;
            try
            {
                using (var ready = EventWaitHandle.OpenExisting(@"Local\MeowQ101Ready-" + token.ToString("N")))
                    ready.Set();
            }
            catch (WaitHandleCannotBeOpenedException) { }
        }

        private static string CheckAndApplyHotUpdate(bool showDialog, bool manual = false)
        {
            lock (updateLock)
            {
                string current = GetLocalVersion();
                try
                {
                    if (Volatile.Read(ref applying) != 0) throw new IOException("正在更新，请稍候。");
                    // An explicitly requested check is available even on a migrated
                    // 1.4.5 installation. Never silently enable its background checks.
                    string url = (manual || showDialog) && string.IsNullOrWhiteSpace(RemoteManifestUrl)
                        ? UpdateCore.Feed : RemoteManifestUrl;
                    if (string.IsNullOrWhiteSpace(url))
                        throw new IOException("未设置更新源，请从发布页手动下载。");
                    bool official = url == UpdateCore.Feed;
                    byte[] manifest = UpdateCore.Download(url,65536,official);
                    var r = UpdateCore.Parse(Encoding.UTF8.GetString(manifest),official);
                    string local = current.Split('-')[0];
                    if (UpdateCore.NeedsDesktop(r,UpdateCore.NativeVersion,local))
                    {
                        bool notify = pending == null || pending.version != r.version;
                        pending = r;
                        if (showDialog) BeginDesktopUpdate();
                        else if (notify) RunOnUi(() => {
                            if (trayIcon!=null) trayIcon.ShowBalloonTip(5000,"Meow Studio v"+r.version+" 可用",
                                "打开驱动，点击「更新」安装新版桌面程序。",ToolTipIcon.Info);
                        });
                        return "{\"ok\":true,\"desktop\":true,\"version\":\"" + r.version + "\"}";
                    }
                    pending = null;
                    if (UpdateCore.Stable(r.version) <= UpdateCore.Stable(local) ||
                        UpdateCore.Stable(r.version) < UpdateCore.Stable(UpdateCore.NativeVersion))
                    {
                        if (showDialog) MessageBox.Show("已是最新版本 v"+current+"。",AppName);
                        return "{\"ok\":true,\"updated\":false,\"version\":\""+EscapeJson(current)+"\"}";
                    }
                    // Preserve HTML-only hot updates for a compatible runtime.
                    byte[] data = UpdateCore.Download(r.htmlUrl,UpdateCore.MaxPackage,official);
                    if (data.Length < 10000) throw new IOException("界面文件过小。");
                    UpdateCore.Verify(data,r.sha256);
                    UpdateCore.Install(BaseDir,new[]{UpdateCore.Page,UpdateCore.Manifest},new[]{data,manifest},null);
                    UpdateTrayStatusText();
                    if (showDialog) MessageBox.Show("界面已更新至 v"+r.version+"。",AppName);
                    else RunOnUi(() => {
                        if (trayIcon!=null) trayIcon.ShowBalloonTip(3500,AppName,"界面已更新至 v"+r.version+"。",ToolTipIcon.Info);
                    });
                    return "{\"ok\":true,\"updated\":true,\"version\":\""+r.version+"\"}";
                }
                catch (Exception e)
                {
                    if (showDialog) MessageBox.Show(e.Message,AppName,MessageBoxButtons.OK,MessageBoxIcon.Warning);
                    return "{\"ok\":false,\"message\":\""+EscapeJson(e.Message)+"\"}";
                }
            }
        }

        // No client-controlled URL, file path or command line. This also runs
        // when the user chooses Check for updates from the native tray menu.
        static bool BeginDesktopUpdate()
        {
            var release = pending;
            if (release==null || (!string.IsNullOrWhiteSpace(RemoteManifestUrl) && RemoteManifestUrl!=UpdateCore.Feed) ||
                Interlocked.CompareExchange(ref applying,1,0)!=0) return false;
            Task.Run(() => {
                bool handingOff = false;
                try
                {
                    if (MessageBox.Show("将桌面驱动更新至 v"+release.version+" 并重启？\n\n保留配置和快捷方式，键盘固件不会改变。",
                        AppName, MessageBoxButtons.OKCancel,MessageBoxIcon.Information,
                        MessageBoxDefaultButton.Button2) != DialogResult.OK) return;
                    if (Process.GetProcessesByName("MQ80-CS836B-V0109-20241220-Updater").Length>0)
                        throw new IOException("请在键盘固件升级结束后关闭刷机工具，再更新桌面驱动。");
                    var data = UpdateCore.Download(release.upgradeUrl,release.upgradeSize,true);
                    if (data.Length!=release.upgradeSize) throw new IOException("升级助手下载不完整。");
                    UpdateCore.Verify(data,release.upgradeSha256);
                    string dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "MeowStudio","Q101","Updates",release.version);
                    Directory.CreateDirectory(dir);
                    string file=Path.Combine(dir,UpdateCore.Helper);
                    if (File.Exists(file) && (File.GetAttributes(file) & FileAttributes.ReparsePoint)!=0)
                        throw new IOException("更新缓存路径异常。");
                    File.WriteAllBytes(file,data);
                    string token=Guid.NewGuid().ToString("N");
                    using (var ready=new EventWaitHandle(false,EventResetMode.ManualReset,@"Local\MeowQ101Apply-"+token))
                    using (var locked=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read))
                    {
                        UpdateCore.Verify(File.ReadAllBytes(file),release.upgradeSha256);
                        using (var child=Process.Start(new ProcessStartInfo {
                            FileName=file, WorkingDirectory=dir, UseShellExecute=false,
                            Arguments="--from-driver "+Process.GetCurrentProcess().Id+" "+token }))
                        {
                            if (!ready.WaitOne(20000) || child.HasExited)
                                throw new IOException("升级助手未就绪，当前驱动将保持运行。");
                            handingOff=true;
                            RunOnUi(() => Application.Exit());
                        }
                    }
                }
                catch (Exception e)
                {
                    MessageBox.Show("更新未完成。\n"+e.Message,AppName,MessageBoxButtons.OK,MessageBoxIcon.Warning);
                }
                finally { if (!handingOff) Interlocked.Exchange(ref applying,0); }
            });
            return true;
        }

        private static string FindChromiumBrowser()
        {
            string[] candidates = new string[]
            {
                @"C:\Program Files\Google\Chrome\Application\chrome.exe",
                @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Google\Chrome\Application\chrome.exe")
            };
            foreach (string c in candidates) { if (File.Exists(c)) return c; }
            return null;
        }

        private static IntPtr FindDriverWindowHandle()
        {
            IntPtr found = IntPtr.Zero;
            try
            {
                EnumWindows((hWnd, lParam) =>
                {
                    if (!IsWindowVisible(hWnd)) return true;
                    StringBuilder sb = new StringBuilder(256);
                    if (GetWindowText(hWnd, sb, sb.Capacity) > 0)
                    {
                        string title = sb.ToString();
                        if (title.IndexOf("Meow Studio", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            title.IndexOf("PANDAER", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            title.IndexOf("STARBUFF Q101", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            found = hWnd;
                            return false;
                        }
                    }
                    return true;
                }, IntPtr.Zero);
            }
            catch { }
            return found;
        }

        private static void CenterWindowOnPrimaryScreen(IntPtr hWnd, int targetPhysW, int targetPhysH)
        {
            if (hWnd == IntPtr.Zero) return;
            try
            {
                Rectangle work = Screen.FromHandle(hWnd).WorkingArea;
                if (work.Width <= 0 || work.Height <= 0) work = Screen.PrimaryScreen.WorkingArea;
                int w = Math.Min(targetPhysW, Math.Max(800, work.Width - 40));
                int h = Math.Min(targetPhysH, Math.Max(560, work.Height - 40));
                int cx = work.X + Math.Max(0, (work.Width - w) / 2);
                int cy = work.Y + Math.Max(0, (work.Height - h) / 2);
                // SWP_NOZORDER (0x0004) | SWP_SHOWWINDOW (0x0040)
                SetWindowPos(hWnd, IntPtr.Zero, cx, cy, w, h, 0x0004u | 0x0040u);
            }
            catch { }
        }

        private static bool FocusExistingDriverWindow()
        {
            try
            {
                IntPtr found = FindDriverWindowHandle();
                if (found != IntPtr.Zero)
                {
                    if (IsIconic(found)) ShowWindow(found, 9); // SW_RESTORE
                    else ShowWindow(found, 5);                 // SW_SHOW
                    SetForegroundWindow(found);
                    return true;
                }
            }
            catch { }
            return false;
        }

        private static void OpenDriverWindow(bool inDefaultBrowser, bool showWelcome = false)
        {
            if ((DateTime.UtcNow - lastWindowOpenUtc).TotalMilliseconds < 1100) return;
            lastWindowOpenUtc = DateTime.UtcNow;

            if (!inDefaultBrowser && FocusExistingDriverWindow())
            {
                return;
            }

            string url = "http://127.0.0.1:" + Port + "/STARBUFF_Q101_WebDriver.html" + (showWelcome ? "?welcome=1" : "");
            try
            {
                if (!inDefaultBrowser)
                {
                    string browser = FindChromiumBrowser();
                    if (browser != null)
                    {
                        string profileDir = Path.Combine(
                            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                            "STARBUFF_Q101_Driver_Profile"
                        );
                        Directory.CreateDirectory(profileDir);

                        Rectangle work = Screen.PrimaryScreen.WorkingArea;
                        double dpiScale = GetSystemDpiScale();
                        int targetPhysW = Math.Min(work.Width - 60, Math.Max(1024, (int)Math.Round(1480.0 * dpiScale)));
                        int targetPhysH = Math.Min(work.Height - 60, Math.Max(660, (int)Math.Round(900.0 * dpiScale)));
                        int dipW = Math.Max(900, (int)Math.Round(targetPhysW / dpiScale));
                        int dipH = Math.Max(600, (int)Math.Round(targetPhysH / dpiScale));
                        int dipX = Math.Max(0, (int)Math.Round((work.X + (work.Width - targetPhysW) / 2.0) / dpiScale));
                        int dipY = Math.Max(0, (int)Math.Round((work.Y + (work.Height - targetPhysH) / 2.0) / dpiScale));

                        string args = "--app=\"" + url + "\" --user-data-dir=\"" + profileDir +
                                      "\" --window-size=" + dipW + "," + dipH +
                                      " --window-position=" + dipX + "," + dipY +
                                      " --disable-features=CalculateNativeWinOcclusion";
                        Process.Start(new ProcessStartInfo { FileName = browser, Arguments = args, UseShellExecute = false });

                        // Post-launch Win32 centering guard (overrides any Chrome profile cached top-left coords!)
                        Task.Run(async () =>
                        {
                            IntPtr found = IntPtr.Zero;
                            for (int i = 0; i < 70; i++)
                            {
                                await Task.Delay(55);
                                found = FindDriverWindowHandle();
                                if (found != IntPtr.Zero) break;
                            }
                            if (found != IntPtr.Zero)
                            {
                                CenterWindowOnPrimaryScreen(found, targetPhysW, targetPhysH);
                                SetForegroundWindow(found);
                                await Task.Delay(240);
                                CenterWindowOnPrimaryScreen(found, targetPhysW, targetPhysH);
                            }
                        });
                        return;
                    }
                }
                Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
            }
            catch (Exception ex)
            {
                MessageBox.Show("无法打开驱动窗口：" + ex.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        private static bool IsAutoStartEnabled()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunRegPath, false))
                {
                    if (key == null) return false;
                    object val = key.GetValue(RunRegKey);
                    return val != null && !string.IsNullOrWhiteSpace(val.ToString());
                }
            }
            catch { return false; }
        }

        private static void SetAutoStart(bool enable)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunRegPath, true))
                {
                    if (key == null) return;
                    if (enable) key.SetValue(RunRegKey, "\"" + Application.ExecutablePath + "\" --silent");
                    else key.DeleteValue(RunRegKey, false);
                }
                if (trayFlyout != null && hidDaemon != null)
                {
                    trayFlyout.UpdateStatus(GetLocalVersion(), hidDaemon.Connected, hidDaemon.LinkAwake, hidDaemon.ConnectionMode, hidDaemon.BatteryPercent, IsAutoStartEnabled());
                }
            }
            catch { }
        }

        private static Icon CreateBrandTrayIcon()
        {
            // 1. Prefer crisp white-background rounded-square black Meow Studio cat icon PNG -> HICON
            string whitePngPath = Path.Combine(BaseDir, "assets", "meow_icon_white.png");
            if (File.Exists(whitePngPath))
            {
                try
                {
                    using (Bitmap src = new Bitmap(whitePngPath))
                    using (Bitmap bmp = new Bitmap(48, 48, System.Drawing.Imaging.PixelFormat.Format32bppArgb))
                    using (Graphics g = Graphics.FromImage(bmp))
                    {
                        g.SmoothingMode = SmoothingMode.HighQuality;
                        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                        g.Clear(Color.Transparent);
                        g.DrawImage(src, 0, 0, 48, 48);
                        IntPtr hIcon = bmp.GetHicon();
                        try
                        {
                            using (Icon tmp = Icon.FromHandle(hIcon))
                            {
                                return (Icon)tmp.Clone();
                            }
                        }
                        finally { DestroyIcon(hIcon); }
                    }
                }
                catch { }
            }

            // 2. Fallback: embedded multi-size meow_desktop.ico / app.ico
            string meowIco = Path.Combine(BaseDir, "app", "meow_desktop.ico");
            if (File.Exists(meowIco)) { try { return new Icon(meowIco, 32, 32); } catch { } }
            string icoPath = Path.Combine(BaseDir, "app", "app.ico");
            if (File.Exists(icoPath)) { try { return new Icon(icoPath, 32, 32); } catch { } }
            return SystemIcons.Application;
        }

        private static void PromoteTrayIconInWin11()
        {
            try
            {
                using (RegistryKey root = Registry.CurrentUser.OpenSubKey(@"Control Panel\NotifyIconSettings", true))
                {
                    if (root == null) return;
                    foreach (string subName in root.GetSubKeyNames())
                    {
                        try
                        {
                            using (RegistryKey sub = root.OpenSubKey(subName, true))
                            {
                                if (sub == null) continue;
                                object exeObj = sub.GetValue("ExecutablePath");
                                string exePath = exeObj != null ? exeObj.ToString() : "";
                                if (exePath.IndexOf("STARBUFF_Q101_Driver.exe", StringComparison.OrdinalIgnoreCase) >= 0)
                                {
                                    object promoted = sub.GetValue("IsPromoted");
                                    if (promoted == null)
                                    {
                                        sub.SetValue("IsPromoted", 1, RegistryValueKind.DWord);
                                    }
                                }
                            }
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        private static void InitTrayIcon(bool showStartupTip)
        {
            trayFlyout = new TrayFlyoutForm(BaseDir, GetSystemDpiScale());
            List<TrayFlyoutForm.FlyoutItem> menuItems = new List<TrayFlyoutForm.FlyoutItem>
            {
                new TrayFlyoutForm.FlyoutItem
                {
                    Id = "open",
                    Label = "打开驱动窗口",
                    IconKey = "open",
                    IsPrimary = true,
                    OnClick = () => OpenDriverWindow(false)
                },
                new TrayFlyoutForm.FlyoutItem
                {
                    Id = "peek",
                    Label = "侧灯电量速览",
                    IconKey = "battery",
                    BadgeText = "右Ctrl+Alt+B",
                    OnClick = () => { if (hidDaemon != null) hidDaemon.TriggerBatteryPeek(3000); }
                },
                new TrayFlyoutForm.FlyoutItem
                {
                    Id = "reconnect",
                    Label = "刷新 / 重连键盘",
                    IconKey = "refresh",
                    OnClick = () => Task.Run(() => hidDaemon.RefreshNow())
                },
                new TrayFlyoutForm.FlyoutItem
                {
                    Id = "browser",
                    Label = "在默认浏览器中打开",
                    IconKey = "browser",
                    OnClick = () => OpenDriverWindow(true)
                },
                new TrayFlyoutForm.FlyoutItem
                {
                    Id = "autostart",
                    Label = "开机自动静默启动",
                    IconKey = "autostart",
                    IsToggle = true,
                    ToggleChecked = IsAutoStartEnabled(),
                    DividerBefore = true,
                    OnClick = () => SetAutoStart(!IsAutoStartEnabled())
                },
                new TrayFlyoutForm.FlyoutItem
                {
                    Id = "update",
                    Label = "检查更新",
                    IconKey = "update",
                    OnClick = () => Task.Run(() => CheckAndApplyHotUpdate(true))
                },
                new TrayFlyoutForm.FlyoutItem
                {
                    Id = "dir",
                    Label = "打开驱动目录",
                    IconKey = "folder",
                    OnClick = () => { try { Process.Start("explorer.exe", BaseDir); } catch { } }
                },
                new TrayFlyoutForm.FlyoutItem
                {
                    Id = "exit",
                    Label = "彻底退出后台服务",
                    IconKey = "exit",
                    IsDanger = true,
                    DividerBefore = true,
                    OnClick = () => Application.Exit()
                }
            };
            trayFlyout.SetItems(menuItems);

            PromoteTrayIconInWin11();

            trayIcon = new NotifyIcon
            {
                Icon = CreateBrandTrayIcon(),
                Text = "未连接",
                Visible = true
            };
            // Left-click restores driver window; right-click opens modern dark obsidian flyout!
            trayIcon.MouseUp += (s, e) =>
            {
                if (e.Button == MouseButtons.Right)
                {
                    if (trayFlyout != null)
                    {
                        bool conn = hidDaemon != null && hidDaemon.Connected;
                        bool awake = hidDaemon != null && hidDaemon.LinkAwake;
                        string mode = hidDaemon != null ? hidDaemon.ConnectionMode : "usb";
                        int bat = hidDaemon != null ? hidDaemon.BatteryPercent : -1;
                        trayFlyout.UpdateStatus(GetLocalVersion(), conn, awake, mode, bat, IsAutoStartEnabled());
                        trayFlyout.ShowAtCursor(GetSystemDpiScale());
                    }
                }
                else if (e.Button == MouseButtons.Left)
                {
                    if (trayFlyout != null && trayFlyout.Visible) trayFlyout.Dismiss();
                    OpenDriverWindow(false);
                }
            };
            trayIcon.DoubleClick += (s, e) =>
            {
                if (trayFlyout != null && trayFlyout.Visible) trayFlyout.Dismiss();
                OpenDriverWindow(false);
            };

            // Re-check Win11 promotion briefly after NIM_ADD registers the new entry
            Task.Run(async () =>
            {
                await Task.Delay(500);
                PromoteTrayIconInWin11();
            });

            if (showStartupTip)
            {
                try
                {
                    trayIcon.ShowBalloonTip(2500, AppName + " v" + GetLocalVersion() + " 已驻留系统托盘", "USB/2.4G 锁屏防掉线与侧灯自动恢复已启用。单击右下角白底黑猫图标可随时唤回窗口，右键可退出。", ToolTipIcon.Info);
                }
                catch { }
            }
        }

        private static void Cleanup()
        {
            try { if (hidDaemon != null) hidDaemon.PrepareGracefulExit(); } catch { }
            try { cts.Cancel(); } catch { }
            try { if (listener != null) { listener.Stop(); listener.Close(); } } catch { }
            try { if (hidDaemon != null) hidDaemon.Dispose(); } catch { }
            try { if (trayFlyout != null) { trayFlyout.Hide(); trayFlyout.Dispose(); } } catch { }
            try { if (trayIcon != null) { trayIcon.Visible = false; trayIcon.Dispose(); } } catch { }
            try { if (uiInvoker != null) uiInvoker.Dispose(); } catch { }
        }
    }
}

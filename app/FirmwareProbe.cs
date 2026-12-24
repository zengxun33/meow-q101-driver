using System;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace StarbuffQ101Driver
{
    // The VIA and version collections live on different interfaces of one USB composite device.
    internal static class FirmwareProbe
    {
        [StructLayout(LayoutKind.Sequential)]
        struct DeviceInfo { public int Size; public Guid Class; public uint DevInst; public IntPtr Reserved; }
        [DllImport("setupapi.dll", EntryPoint="SetupDiGetDeviceInterfaceDetailW", SetLastError=true)]
        static extern bool GetDetail(IntPtr set, ref Win32Hid.InterfaceData data, IntPtr buffer, uint size, out uint needed, ref DeviceInfo dev);
        [DllImport("cfgmgr32.dll")]
        static extern int CM_Get_Parent(out uint parent, uint node, uint flags);
        [DllImport("cfgmgr32.dll", CharSet=CharSet.Unicode)]
        static extern int CM_Get_Device_ID(uint node, StringBuilder value, int length, uint flags);
        [DllImport("hid.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
        [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_GetProductString(SafeFileHandle h, StringBuilder value, int bytes);
        [DllImport("hid.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
        [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_GetManufacturerString(SafeFileHandle h, StringBuilder value, int bytes);

        static bool Descriptor(SafeFileHandle h)
        {
            if (h.IsInvalid || h.IsClosed) return false;
            var a = new Win32Hid.Attributes { Size = Marshal.SizeOf(typeof(Win32Hid.Attributes)) };
            var product = new StringBuilder(128);
            var maker = new StringBuilder(128);
            if (!Win32Hid.HidD_GetAttributes(h,ref a) || a.Vendor!=0x320f || a.Product!=0x5055 || a.Version!=0x0109 ||
                !HidD_GetProductString(h,product,256) || !HidD_GetManufacturerString(h,maker,256)) return false;
            return product.ToString()=="IQUNIX MQ80 KB" && maker.ToString()=="RDR";
        }

        internal static bool Matches(SafeFileHandle h, bool via)
        {
            IntPtr p;
            if (!Descriptor(h) || !Win32Hid.HidD_GetPreparsedData(h,out p)) return false;
            try
            {
                Win32Hid.Caps c;
                if (Win32Hid.HidP_GetCaps(p,out c)!=0x110000) return false;
                return via ? c.UsagePage==0xff60 && c.Usage==0x61 && c.InputLength==33 && c.OutputLength==33
                    : c.UsagePage==0xffef && c.Usage==0 && c.InputLength==64 && c.OutputLength==64 && c.FeatureLength==64;
            }
            finally { Win32Hid.HidD_FreePreparsedData(p); }
        }

        internal static string VersionPath(string activePath, bool requireWiredOnly=false)
        {
            Guid guid;
            Win32Hid.HidD_GetHidGuid(out guid);
            IntPtr set=Win32Hid.SetupDiGetClassDevs(ref guid,null,IntPtr.Zero,0x12);
            if (set==new IntPtr(-1)) return null;
            string path=null;
            uint keyboard=0;
            bool viaFound=false;
            try
            {
                var iface=new Win32Hid.InterfaceData { Size=Marshal.SizeOf(typeof(Win32Hid.InterfaceData)) };
                for (uint index=0; ; ++index)
                {
                    if (!Win32Hid.SetupDiEnumDeviceInterfaces(set,IntPtr.Zero,ref guid,index,ref iface))
                        return Marshal.GetLastWin32Error()==259 && viaFound ? path : null;
                    uint size;
                    Win32Hid.SetupDiGetDeviceInterfaceDetail(set,ref iface,IntPtr.Zero,0,out size,IntPtr.Zero);
                    if (size<6 || size>65536) return null;
                    IntPtr detail=Marshal.AllocHGlobal((int)size);
                    try
                    {
                        var dev=new DeviceInfo { Size=Marshal.SizeOf(typeof(DeviceInfo)) };
                        Marshal.WriteInt32(detail,IntPtr.Size==8 ? 8 : 6);
                        uint needed;
                        if (!GetDetail(set,ref iface,detail,size,out needed,ref dev)) return null;
                        string candidate=Marshal.PtrToStringUni(IntPtr.Add(detail,4));
                        if (requireWiredOnly && candidate.StartsWith(@"\\?\hid#vid_320f&pid_5088&",StringComparison.OrdinalIgnoreCase)) return null;
                        if (!candidate.StartsWith(@"\\?\hid#vid_320f&pid_5055&",StringComparison.OrdinalIgnoreCase)) continue;
                        uint parent,physical;
                        var id=new StringBuilder(256);
                        if (CM_Get_Parent(out parent,dev.DevInst,0)!=0 || CM_Get_Parent(out physical,parent,0)!=0 ||
                            physical==0 || (keyboard!=0 && keyboard!=physical) ||
                            CM_Get_Device_ID(physical,id,id.Capacity,0)!=0 ||
                            !id.ToString().StartsWith(@"USB\VID_320F&PID_5055\",StringComparison.OrdinalIgnoreCase)) return null;
                        keyboard=physical;
                        bool via=candidate.Equals(activePath,StringComparison.OrdinalIgnoreCase);
                        if (!via && candidate.IndexOf("&mi_02&col04#",StringComparison.OrdinalIgnoreCase)<0) continue;
                        using (var h=Win32Hid.CreateFile(candidate,0,3,IntPtr.Zero,3,0,IntPtr.Zero))
                        {
                            if (!Matches(h,via)) return null;
                            if (via) viaFound=true;
                            else if (path!=null) return null;
                            else path=candidate;
                        }
                    }
                    finally { Marshal.FreeHGlobal(detail); }
                }
            }
            finally { Win32Hid.SetupDiDestroyDeviceInfoList(set); }
        }

        // Only the vendor's "Get Device Fw Version" report. Never accept an opcode or payload.
        internal static byte[] VersionRequest()
        {
            byte[] q=new byte[64];
            q[0]=5;
            q[1]=1;
            for (int i=4; i<=32; ++i) q[i]=0xff;
            return q;
        }

        internal static byte[] ReadVersion(string activePath)
        {
            string path=VersionPath(activePath);
            if (path==null) return null;
            // Exclusive open: back off if the vendor utility owns the interface.
            using (var h=Win32Hid.CreateFile(path,0xc0000000u,0,IntPtr.Zero,3,0x40000000u,IntPtr.Zero))
            {
                if (!Matches(h,false) || !Win32Hid.HidD_FlushQueue(h)) return null;
                byte[] reply=new byte[64];
                if (Win32Hid.Transfer(h,VersionRequest(),true,350)!=64 ||
                    Win32Hid.Transfer(h,reply,false,700)!=64) return null;
                return reply;
            }
        }

        // USB revision 0109 and Version=0 alone are shared. CRC identifies a known image,
        // not the silicon. Require concordant, non-sticky protocol evidence on this handle.
        internal static Result Decode(byte[] report, string side, int build, bool stockReply)
        {
            var result=new Result();
            if (report==null || report.Length!=64 || report[0]!=5 || report[1]!=1 ||
                report[2]!=8 || report[3]!=0) return result;
            uint version=BitConverter.ToUInt32(report,4), crc=BitConverter.ToUInt32(report,8);
            result.version=version.ToString("X8");
            result.crc=crc.ToString("X8");
            if (version!=0) return result;
            if (crc==0xb00c451e && stockReply && build==-1 && side=="")
                result.image="MQ80 V0109";
            else if (!stockReply && crc==0xf2979115 && side=="3.1.0" && build==3)
                result.image="SideHID v3.1.0";
            else if (!stockReply && side=="3.1.105" && build==0x4d05)
            {
                if (crc==0xbc74cd58) result.image="Meow RGB v0.4.3";
                if (crc==0x7a1501eb) result.image="Meow RGB v0.4.4";
                if (crc==0x7ded5bba) result.image="Meow RGB v0.4.5";
                if (crc==0x671429c6) result.image="Meow RGB v0.4.6";
            }
            if (result.image!="") result.status=crc==0x671429c6 ? "current" : "eligible";
            return result;
        }

        internal sealed class Result
        {
            public string status="unknown", image="", version="", crc="";
            internal bool CanGenerate(string expected)
            {
                return status=="eligible" && crc!="" && crc==expected;
            }
        }
    }

    internal sealed partial class NativeHidDaemon
    {
        // Random per-connection nonce only. No device paths or serial numbers go to the UI.
        private volatile string firmwareSession="";
        private bool firmwareStockReply;

        private string ActiveFirmwareSession()
        {
            return Connected && LinkAwake && !pendingReopen && !disposed && connectedPid==0x5055 &&
                ConnectionMode=="usb" && usbKeyboardRevision==0x0109 && ViaVersion==11 &&
                consecutiveTimeouts==0 && hidHandle!=null && !hidHandle.IsInvalid && !hidHandle.IsClosed
                ? firmwareSession : "";
        }

        internal FirmwareProbe.Result CheckFirmware(string session)
        {
            var unknown=new FirmwareProbe.Result();
            if (string.IsNullOrEmpty(session)) return unknown;
            try
            {
                string path;
                SafeFileHandle handle;
                lock (ioLock)
                {
                    if (session!=ActiveFirmwareSession()) return unknown;
                    path=connectedPath;
                    handle=hidHandle;
                }
                // Never hold the VIA/lighting lock across device enumeration or a version read.
                if (!FirmwareProbe.Matches(handle,true)) return unknown;
                byte[] report=FirmwareProbe.ReadVersion(path);
                lock (ioLock)
                {
                    if (session!=ActiveFirmwareSession() || handle!=hidHandle || path!=connectedPath) return unknown;
                    return FirmwareProbe.Decode(report,SideSupported ? SideVersion : "",sideBuild,firmwareStockReply);
                }
            }
            catch { return unknown; }
        }
    }
}

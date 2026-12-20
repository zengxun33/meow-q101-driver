using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Threading;
using System.Threading.Tasks;

namespace StarbuffQ101Driver
{
    // The client supplies neither executables nor image paths. A short-lived ticket is
    // issued only for the explicit "generate and open" action after native verification.
    internal sealed class FirmwareBridge
    {
        internal const string Url = "https://cdn.shopify.com/s/files/1/0676/7853/5986/files/MQ80-CS836B-V0109-20241220.exe.zip?v=1744019164";
        const int ArchiveSize=208120;
        const string ArchiveHash="3ec739425ae8ba492f2da3fb2509daae5bcbef339c706085d42db77ce11bb7cb";
        static readonly object Sync=new object();
        static FirmwareBridge pending;
        readonly string key=Guid.NewGuid().ToString("N");
        readonly Stopwatch age=Stopwatch.StartNew();
        readonly byte[] tool, image;
        readonly string session, crc;

        internal static byte[] Unpack(byte[] zip)
        {
            VendorFiles.Verify(zip,ArchiveSize,ArchiveHash);
            using (var archive=new ZipArchive(new MemoryStream(zip,false),ZipArchiveMode.Read))
            {
                foreach (var entry in archive.Entries)
                {
                    // Never extract using an archive-provided file name.
                    if (entry.Length!=VendorFiles.ToolLength || entry.FullName!=entry.Name ||
                        !entry.Name.EndsWith("MQ80-CS836B-V0109-20241220.exe",StringComparison.Ordinal)) continue;
                    using (var input=entry.Open())
                    using (var reader=new BinaryReader(input))
                    {
                        byte[] data=reader.ReadBytes(VendorFiles.ToolLength);
                        VendorFiles.Verify(data,VendorFiles.ToolLength,VendorFiles.ToolHash);
                        return data;
                    }
                }
            }
            throw new InvalidDataException();
        }

        internal static byte[] Resolve(string root)
        {
            string local=Path.Combine(root,"firmware",VendorFiles.LocalName);
            if (File.Exists(local)) return VendorFiles.Read(local,VendorFiles.ToolLength,VendorFiles.ToolHash);
            return Unpack(UpdateCore.DownloadChecked(Url,ArchiveSize,u=>u.AbsoluteUri==Url));
        }

        FirmwareBridge(byte[] program,byte[] data,string connection,string expected)
        {
            VendorFiles.Verify(program,VendorFiles.ToolLength,VendorFiles.ToolHash);
            VendorFiles.Verify(data,131060,VendorFiles.ImageHash);
            tool=program; image=data; session=connection; crc=expected;
        }

        internal static string Stage(byte[] program,byte[] data,string connection,string expected)
        {
            var item=new FirmwareBridge(program,data,connection,expected);
            lock (Sync) { pending=item; }
            return item.key;
        }

        internal static FirmwareBridge Take(string ticket,string connection,string expected)
        {
            lock (Sync)
            {
                var item=pending;
                if (item==null || item.key!=ticket || item.session!=connection || item.crc!=expected) return null;
                pending=null;
                return item.age.ElapsedMilliseconds<30000 ? item : null;
            }
        }

        internal static bool WindowOpen()
        {
            Mutex mutex;
            try
            {
                if (!Mutex.TryOpenExisting(VendorFiles.WindowMutex,out mutex)) return false;
                mutex.Dispose();
                return true;
            }
            catch { return true; }
        }

        static void Save(string path,byte[] data)
        {
            using (var f=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                f.Write(data,0,data.Length);
        }

        static void Cleanup(string dir)
        {
            // Remove only the three files created here, never recursively remove a directory.
            try
            {
                if ((File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0) return;
                foreach (string name in new[]{VendorFiles.Window,VendorFiles.Library,VendorFiles.Image})
                    File.Delete(Path.Combine(dir,name));
                Directory.Delete(dir,false);
            }
            catch { }
        }

        internal bool Open(NativeHidDaemon daemon,Action finished)
        {
            string dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "MeowStudio","Q101","Firmware",Guid.NewGuid().ToString("N"));
            bool paused=false, started=false;
            try
            {
                if (WindowOpen() || Process.GetProcessesByName(Path.GetFileNameWithoutExtension(VendorFiles.LocalName)).Length!=0)
                    return false;
                Directory.CreateDirectory(dir);
                if ((File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0) return false;
                string exe=Path.Combine(dir,VendorFiles.Window);
                byte[] host;
                using (Stream stream=typeof(FirmwareBridge).Assembly.GetManifestResourceStream("meow-firmware-window"))
                using (var reader=new BinaryReader(stream))
                    host=reader.ReadBytes(checked((int)stream.Length));
                Save(exe,host);
                Save(Path.Combine(dir,VendorFiles.Library),tool);
                Save(Path.Combine(dir,VendorFiles.Image),image);
                using (var locked=new FileStream(exe,FileMode.Open,FileAccess.Read,FileShare.Read))
                {
                    UpdateCore.Verify(File.ReadAllBytes(exe),UpdateCore.Hash(host));
                    if (!daemon.CheckFirmware(session).CanGenerate(crc)) return false;
                    string target=daemon.FirmwareCollection(session);
                    if (target=="") return false;
                    paused=daemon.PauseForFirmware(session);
                    if (!paused) return false;
                    var launch=new ProcessStartInfo {
                        FileName=exe, WorkingDirectory=dir, UseShellExecute=false,
                        WindowStyle=ProcessWindowStyle.Normal
                    };
                    launch.EnvironmentVariables[VendorFiles.DeviceVariable]=target;
                    var child=Process.Start(launch);
                    if (child==null) return false;
                    started=true;
                    Task.Run(()=>{
                        try { using (child) child.WaitForExit(); }
                        finally { Cleanup(dir); daemon.ResumeAfterFirmware(); finished(); }
                    });
                }
                return true;
            }
            finally
            {
                if (!started)
                {
                    if (paused) daemon.ResumeAfterFirmware();
                    Cleanup(dir);
                }
            }
        }
    }

    internal sealed partial class NativeHidDaemon
    {
        private bool firmwarePaused;
        internal string FirmwareCollection(string session)
        {
            string path;
            lock (ioLock)
            {
                if (string.IsNullOrEmpty(session) || session!=ActiveFirmwareSession()) return "";
                path=connectedPath;
            }
            return VendorFiles.Collection(FirmwareProbe.VersionPath(path,true));
        }

        internal bool PauseForFirmware(string session)
        {
            lock (ioLock)
            {
                if (firmwarePaused || string.IsNullOrEmpty(session) || session!=ActiveFirmwareSession()) return false;
                firmwarePaused=true;
                CloseHandleLocked();
                return true;
            }
        }
        internal void ResumeAfterFirmware()
        {
            lock (ioLock)
            {
                firmwarePaused=false;
                if (!disposed) wakeSignal.Set();
            }
        }
    }
}

using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace StarbuffQ101Driver
{
    // This standalone installer has three embedded resources. It never opens HID
    // or downloads files. A legacy desktop user can launch it directly.
    internal static class Upgrade
    {
        const string Title = "Meow Studio · 更新驱动";
        internal static readonly string[] Names = { UpdateCore.Page, UpdateCore.Manifest, UpdateCore.Exe };

        internal static byte[][] Payload()
        {
            var data = new byte[Names.Length][];
            for (int i=0; i<Names.Length; i++)
            {
                using (Stream input = Assembly.GetExecutingAssembly().GetManifestResourceStream(Names[i]))
                using (var buffer = new MemoryStream())
                {
                    if (input == null) throw new InvalidDataException("升级助手缺少文件。");
                    input.CopyTo(buffer);
                    data[i] = buffer.ToArray();
                    UpdateCore.Verify(data[i], BuildHashes.Files[i]);
                }
            }
            return data;
        }

        static string Choose()
        {
            var running = Process.GetProcessesByName(Path.GetFileNameWithoutExtension(UpdateCore.Exe));
            try
            {
                if (running.Length == 1) return Path.GetDirectoryName(running[0].MainModule.FileName);
            }
            finally { foreach (Process p in running) p.Dispose(); }
            using (var dlg = new OpenFileDialog {
                Title = "选择原驱动目录中的 " + UpdateCore.Exe,
                CheckFileExists = true, Filter = "Meow Studio Q101|" + UpdateCore.Exe,
                FileName = UpdateCore.Exe })
            {
                if (dlg.ShowDialog() != DialogResult.OK) return null;
                if (!String.Equals(Path.GetFileName(dlg.FileName), UpdateCore.Exe, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("请选择 Q101 桌面驱动。");
                return Path.GetDirectoryName(dlg.FileName);
            }
        }

        internal static void CheckTarget(string dir)
        {
            string path = Path.Combine(dir, UpdateCore.Exe);
            if (!File.Exists(path) || !File.Exists(Path.Combine(dir,UpdateCore.Page)) ||
                !File.Exists(Path.Combine(dir,UpdateCore.Manifest)))
                throw new IOException("找不到完整的 Q101 驱动，请改用便携版。");
            var version = FileVersionInfo.GetVersionInfo(path);
            var native = new Version(version.FileMajorPart,version.FileMinorPart,version.FileBuildPart);
            var target = UpdateCore.Stable(UpdateCore.NativeVersion);
            if (native > target) throw new IOException("电脑上已有更新的驱动，已取消降级。");
            // A legacy host can have v1.5.0 HTML but a v1.4.x executable.
            var json = File.ReadAllText(Path.Combine(dir,UpdateCore.Manifest));
            var old = new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<UpdateCore.Release>(json);
            if (UpdateCore.Stable(old.version.Split('-')[0]) > target)
                throw new IOException("已有更新的界面，请下载配套的最新升级助手。");
            if ((File.GetAttributes(dir) & FileAttributes.ReparsePoint)!=0)
                throw new IOException("请在原驱动的实际目录中安装。");
        }

        static bool Launch(string dir, bool silent)
        {
            string token=Guid.NewGuid().ToString("N");
            using (var ready=new EventWaitHandle(false,EventResetMode.ManualReset,@"Local\MeowQ101Ready-"+token))
            using (var child = Process.Start(new ProcessStartInfo {
                FileName = Path.Combine(dir,UpdateCore.Exe), WorkingDirectory=dir,
                Arguments = "--update-ready " + token + (silent ? " --silent" : ""),
                UseShellExecute = false }))
            {
                for (int t=0;t<150;t++)
                {
                    if (child.HasExited) return false;
                    if (ready.WaitOne(100)) return !child.WaitForExit(800);
                }
                // A slow process might still own the image. Never kill it or
                // roll back only half the files while it is running.
                if (child.HasExited) return false;
                MessageBox.Show("新驱动仍在启动，暂时不能确认结果。请检查托盘，原文件在驱动目录的 Meow-backup 中。",Title);
                return true;
            }
        }

        [STAThread]
        static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            bool automatic = args.Length==3 && args[0]=="--from-driver";
            try
            {
                using (var mutex = new Mutex(false,@"Local\MeowQ101Install"))
                {
                    try { if (!mutex.WaitOne(0)) return; } catch (AbandonedMutexException) {}
                    var payload = Payload();
                    string dir;
                    if (automatic)
                    {
                        int pid;
                        Guid token;
                        if (!int.TryParse(args[1],out pid) || !Guid.TryParseExact(args[2],"N",out token)) return;
                        using (var parent = Process.GetProcessById(pid))
                        using (var ready = EventWaitHandle.OpenExisting(@"Local\MeowQ101Apply-"+token.ToString("N")))
                        {
                            string file=parent.MainModule.FileName;
                            if (!Path.GetFileName(file).Equals(UpdateCore.Exe,StringComparison.OrdinalIgnoreCase)) return;
                            dir = Path.GetDirectoryName(file);
                            CheckTarget(dir);
                            ready.Set();
                            if (!parent.WaitForExit(30000)) throw new IOException("驱动尚未退出，更新已取消。");
                        }
                    }
                    else
                    {
                        if (args.Length!=0) return;
                        dir = Choose();
                        if (dir==null) return;
                        CheckTarget(dir);
                        if (MessageBox.Show("将原目录中的驱动更新至 v" + UpdateCore.NativeVersion + "？\n\n" + dir +
                            "\n\n保留个人设置，不改键盘固件。",Title,MessageBoxButtons.OKCancel,MessageBoxIcon.Information)
                            != DialogResult.OK) return;
                    }
                    while (Process.GetProcessesByName(Path.GetFileNameWithoutExtension(UpdateCore.Exe)).Length!=0)
                    {
                        if (automatic) throw new IOException("驱动已重新打开，请退出后重试。");
                        if (MessageBox.Show("请右键托盘图标，选择「彻底退出后台服务」，再点「重试」。",Title,
                            MessageBoxButtons.RetryCancel,MessageBoxIcon.Information)!=DialogResult.Retry) return;
                    }
                    CheckTarget(dir);
                    UpdateCore.Install(dir, Names, payload, () => Launch(dir,automatic));
                }
            }
            catch (Exception e)
            {
                MessageBox.Show(e.Message + "\n请检查驱动目录的写入权限，必要时手动打开原驱动或下载便携版。", Title,
                    MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }
    }
}

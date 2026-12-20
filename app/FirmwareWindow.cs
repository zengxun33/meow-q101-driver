using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace StarbuffQ101Driver
{
    // X86 WinForms host for the verified v5.0.2 GUI. No flash API, CLI or automatic
    // Start. Only public controls are used, following the documented "open bin" workflow.
    internal sealed class FirmwareWindow
    {
        readonly Form form;
        readonly string file;
        readonly string expected=Environment.GetEnvironmentVariable(VendorFiles.DeviceVariable);
        readonly Button start;
        readonly RichTextBox log;
        bool released, blocked;

        T ControlByName<T>(string name) where T:Control
        {
            var controls=form.Controls.Find(name,true);
            if (controls.Length!=1 || !(controls[0] is T)) throw new InvalidDataException(name);
            return (T)controls[0];
        }
        FirmwareWindow(Form window,string image)
        {
            form=window;
            file=image;
            start=ControlByName<Button>("OtaStart_button");
            log=ControlByName<RichTextBox>("log_richTextBox");
            if (start.Text!="Start") throw new InvalidDataException();
            form.AcceptButton=null;
            start.EnabledChanged+=(s,e)=>{if (!released && start.Enabled) start.Enabled=false;};
            start.VisibleChanged+=(s,e)=>{if (!released && start.Visible) start.Visible=false;};
            start.Enabled=false;
            start.Visible=false;
            form.Shown+=(s,e)=>form.BeginInvoke((Action)Import);
            log.TextChanged+=(s,e)=>{
                if (log.Text.IndexOf("Device Disconnect",StringComparison.OrdinalIgnoreCase)>=0) Block();
            };
        }

        void Block()
        {
            blocked=true;
            released=false;
            start.Enabled=start.Visible=false;
            form.Text="设备连接发生变化，请等待升级器报告结果";
        }

        bool CorrectDevice()
        {
            string text=log.Text;
            return !blocked && ControlByName<TextBox>("VID_textBox").Text.Trim().ToUpperInvariant()=="320F" &&
                ControlByName<TextBox>("PID_textBox").Text.Trim()=="5055" &&
                ControlByName<TextBox>("ReportID_textBox").Text.Trim()=="05" &&
                ControlByName<TextBox>("interface_textBox").Text.Trim().ToUpperInvariant()=="FFEF" &&
                !string.IsNullOrEmpty(expected) && VendorFiles.Collection(text)==expected &&
                text.IndexOf("Device Connected",StringComparison.OrdinalIgnoreCase)>=0;
        }

        void Import()
        {
            try
            {
                if (!CorrectDevice()) throw new InvalidDataException();
                var menu=ControlByName<MenuStrip>("menuStrip1");
                var mode=(ToolStripMenuItem)menu.Items["advancedModeToolStripMenuItem"];
                var show=ControlByName<Button>("button2");
                var open=ControlByName<Button>("openBin_button");
                if (mode==null || mode.Text!="Debug Mode" || show.Text!="show Debug surface" || open.Text!="open bin")
                    throw new InvalidDataException();
                mode.PerformClick();
                // Public mode documented in the upstream v3.1.0 manual.
                ControlByName<TextBox>("textBox1").Text="telink";
                show.PerformClick();
                if (!open.Visible || !open.Enabled) throw new InvalidDataException();
                using (var picker=new FilePicker(form.Handle,file))
                    open.PerformClick();
                var path=ControlByName<TextBox>("filebinPath_textBox");
                var label=ControlByName<Label>("bin_inf_label");
                if (!VendorFiles.CorrectImage(label.Text,path.Text,file) || !CorrectDevice()) throw new InvalidDataException();
                VendorFiles.Read(file,131060,VendorFiles.ImageHash);
                open.Enabled=false;
                path.ReadOnly=true;
                mode.PerformClick();
                mode.Enabled=false;
                path.TextChanged+=(s,e)=>Block();
                label.TextChanged+=(s,e)=>Block();
                if (blocked) throw new InvalidDataException();
                form.Text="Meow Q101  ·  v0.4.4  ·  7A1501EB  ·  确认后手动点击 Start";
                released=true;
                start.Visible=true;
                start.Enabled=true;
                form.Activate();
            }
            catch
            {
                if (form.IsDisposed) return;
                Block();
                MessageBox.Show(form,"未能核对有线键盘或载入 v0.4.4，已停止。键盘未刷写。\n关闭后可回到驱动单独保存 BIN。","Meow Q101",
                    MessageBoxButtons.OK,MessageBoxIcon.Warning);
                form.Close();
            }
        }

        // Restrict the file selection to the standard modal picker on this UI thread.
        // No keyboard input, global hooks, pointer coordinates or foreground-window targeting.
        internal sealed class FilePicker:IDisposable
        {
            [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,uint command);
            [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
            [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder b,int size);
            [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr parent,int id);
            [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
            [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
            [DllImport("user32.dll")] static extern bool IsChild(IntPtr parent,IntPtr h);
            delegate bool Visitor(IntPtr h, IntPtr param);
            [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent,Visitor callback,IntPtr param);
            [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool SetWindowText(IntPtr h,string text);
            [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder text,int length);
            [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool PostMessage(IntPtr h,uint msg,IntPtr w,IntPtr l);
            readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer { Interval=100 };
            readonly IntPtr owner;
            readonly string file;
            int ticks;
            internal FilePicker(IntPtr form,string path)
            {
                owner=form; file=path;
                timer.Tick+=SelectFile;
                timer.Start();
            }
            static string ClassOf(IntPtr h)
            {
                var text=new StringBuilder(128);
                GetClassName(h,text,text.Capacity);
                return text.ToString();
            }
            void SelectFile(object sender,EventArgs args)
            {
                // A different picker cannot grant permission to flash. The path, hash and label must still match.
                if (++ticks>45) { timer.Stop(); return; }
                IntPtr dialog=GetWindow(owner,6); // GW_ENABLEDPOPUP
                uint p1,p2;
                if (dialog==IntPtr.Zero || dialog==owner || GetWindow(dialog,4)!=owner ||
                    GetWindowThreadProcessId(dialog,out p1)!=GetWindowThreadProcessId(owner,out p2) ||
                    p1!=p2 || ClassOf(dialog)!="#32770" || !IsWindowVisible(dialog)) return;
                IntPtr ok=GetDlgItem(dialog,1), field=IntPtr.Zero;
                if (ClassOf(ok)!="Button" || !IsWindowVisible(ok)) return;
                EnumChildWindows(dialog,(child,param)=>{
                    if (GetDlgCtrlID(child)==1148 && IsWindowVisible(child))
                        EnumChildWindows(child,(edit,unused)=>{
                            if (ClassOf(edit)=="Edit" && IsWindowVisible(edit)) field=edit;
                            return field==IntPtr.Zero;
                        },IntPtr.Zero);
                    return field==IntPtr.Zero;
                },IntPtr.Zero);
                if (field==IntPtr.Zero || !IsChild(dialog,field)) return;
                timer.Stop();
                var text=new StringBuilder(file.Length+2);
                if (!SetWindowText(field,file) || GetWindowText(field,text,text.Capacity)!=file.Length ||
                    text.ToString()!=file || GetDlgItem(dialog,1)!=ok || GetWindow(dialog,4)!=owner) return;
                PostMessage(dialog,0x0111,new IntPtr(1),ok); // WM_COMMAND, IDOK, file picker only
            }
            public void Dispose() { timer.Dispose(); }
        }

        [STAThread]
        static void Main()
        {
            bool first;
            using (var instance=new Mutex(true,VendorFiles.WindowMutex,out first))
            {
                if (!first || string.IsNullOrEmpty(Environment.GetEnvironmentVariable(VendorFiles.DeviceVariable))) return;
                try
                {
                    string dir=AppDomain.CurrentDomain.BaseDirectory;
                    string tool=Path.Combine(dir,VendorFiles.Library);
                    string bin=Path.Combine(dir,VendorFiles.Image);
                    using (var guard=new FileStream(tool,FileMode.Open,FileAccess.Read,FileShare.Read))
                    using (var pinned=new FileStream(bin,FileMode.Open,FileAccess.Read,FileShare.Read))
                    {
                        VendorFiles.Read(tool,VendorFiles.ToolLength,VendorFiles.ToolHash);
                        VendorFiles.Read(bin,131060,VendorFiles.ImageHash);
                        Application.EnableVisualStyles();
                        Application.SetCompatibleTextRenderingDefault(false);
                        var assembly=Assembly.LoadFrom(tool);
                        var type=assembly.GetType("WindowsFormsApplication1.usb_Form",true);
                        var window=new FirmwareWindow((Form)Activator.CreateInstance(type),bin);
                        Application.Run(window.form);
                    }
                }
                catch
                {
                    MessageBox.Show("无法打开已校验的 MQ80 升级器，请回到驱动查看手动步骤。","Meow Q101",
                        MessageBoxButtons.OK,MessageBoxIcon.Warning);
                }
            }
        }
    }
}

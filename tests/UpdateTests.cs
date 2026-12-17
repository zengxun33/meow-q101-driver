using System;
using System.IO;
using System.Reflection;
using System.Text;
using System.Web.Script.Serialization;
using System.Diagnostics;

namespace StarbuffQ101Driver
{
    // Console-only fixture. Does not start a desktop app, contact GitHub or open HID.
    static class UpdateTests
    {
        static void Check(bool ok, string name)
        {
            if (!ok) throw new Exception(name);
        }
        static void Reject(Action test, string name)
        {
            try { test(); } catch { return; }
            throw new Exception("Expected failure: "+name);
        }
        static void Main(string[] args)
        {
            string root=Path.GetFullPath(args[0]);
            string dist=Path.Combine(root,"dist");
            string helper=Path.Combine(dist,UpdateCore.Helper);
            string json=File.ReadAllText(Path.Combine(dist,UpdateCore.Manifest));
            var r=UpdateCore.Parse(json,true);
            Check(UpdateCore.NeedsDesktop(r,"1.0.0",r.version),"web already updated");
            Check(!UpdateCore.NeedsDesktop(r,r.desktopVersion,r.version),"equal version");
            Check(!UpdateCore.NeedsDesktop(r,"1.0.0","99.0.0"),"newer local UI");
            Check(UpdateCore.Parse(json,false).desktopVersion==null,"custom source must be HTML only");
            Check(!UpdateCore.AllowAsset(new Uri("https://github.com/other/driver/releases/file")),"wrong repository");
            Check(!UpdateCore.AllowAsset(new Uri("http://github.com/zengxun33/meow-q101-driver/releases/")),"http");
            Check(UpdateCore.AllowAsset(new Uri(r.upgradeUrl)),"repo");
            Check(UpdateCore.AllowAsset(new Uri("https://release-assets.githubusercontent.com/mock")),"redirect");
            Reject(()=>UpdateCore.Parse(json.Replace(r.upgradeUrl,"https://example.com/d.exe"),true),"unexpected asset");
            Reject(()=>UpdateCore.Parse(json.Replace(r.upgradeSha256,""),true),"missing SHA");
            Reject(()=>UpdateCore.Stable("1.5.0-rc.1"),"pre-release");
            Reject(()=>UpdateCore.Stable("1.5.0/../"),"path");
            string host="127.0.0.1:4179",origin="http://"+host;
            Check(UpdateCore.LocalRequest("POST",host,origin,"1",4179),"native request");
            Check(!UpdateCore.LocalRequest("GET",host,origin,"1",4179),"GET");
            Check(!UpdateCore.LocalRequest("POST",host,null,"1",4179),"no origin");
            Check(!UpdateCore.LocalRequest("POST",host,origin,null,4179),"missing header");
            Check(!UpdateCore.LocalRequest("POST",host,"https://example.org","1",4179),"origin");
            Check(!UpdateCore.LocalRequest("POST","other:4179",origin,"1",4179),"Host");
            byte[] bytes=File.ReadAllBytes(helper);
            Check(bytes.Length==r.upgradeSize,"size");
            UpdateCore.Verify(bytes,r.upgradeSha256);
            bytes[88]^=1;
            Reject(()=>UpdateCore.Verify(bytes,r.upgradeSha256),"altered file");
            Console.WriteLine("PASS manifest, versions, integrity, origin and source checks");

            Assembly packaged=Assembly.Load(File.ReadAllBytes(helper));
            var installer=packaged.GetType("StarbuffQ101Driver.Upgrade");
            var flags=BindingFlags.Static | BindingFlags.NonPublic;
            var payload=(byte[][])installer.GetMethod("Payload",flags).Invoke(null,null);
            string[] names=(string[])installer.GetField("Names",flags).GetValue(null);
            Check(payload.Length==3 && names[0]==UpdateCore.Page && names[1]==UpdateCore.Manifest &&
                names[2]==UpdateCore.Exe && packaged.GetName().Version.ToString(3)==r.desktopVersion,"embedded contents");
            for(int i=0;i<names.Length;i++)
                UpdateCore.Verify(payload[i],UpdateCore.Hash(File.ReadAllBytes(Path.Combine(root,names[i]))));
            UpdateCore.Verify(payload[0],r.sha256);
            Check(AssemblyName.GetAssemblyName(Path.Combine(root,UpdateCore.Exe)).Version.ToString(3)==r.desktopVersion,"native assembly");
            Console.WriteLine("PASS embedded payload equals the release files");
            string test=Path.Combine(dist,"compile","test-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(test);
            string[] old={"old html","old version","old executable"};
            string[] preserved={"driver-state.json","update-config.json","keep.txt"};
            foreach (string f in preserved) File.WriteAllText(Path.Combine(test,f),"unchanged");
            for(int i=0;i<3;i++) File.WriteAllText(Path.Combine(test,names[i]),old[i]);
            Action checkOld=()=>{
                for(int i=0;i<3;i++) Check(File.ReadAllText(Path.Combine(test,names[i]))==old[i],"restore "+names[i]);
            };
            Reject(()=>UpdateCore.Install(test,new[]{"firmware.bin"},new[]{payload[0]},null),"firmware");
            Reject(()=>UpdateCore.Install(test,names,payload,()=>false),"startup failure");
            checkOld();
            using(var locked=File.Open(Path.Combine(test,names[2]),FileMode.Open,FileAccess.Read,FileShare.Read))
                Reject(()=>UpdateCore.Install(test,names,payload,()=>true),"locked executable");
            checkOld();
            string save=UpdateCore.Install(test,names,payload,()=>true);
            for(int i=0;i<3;i++){
                Check(File.ReadAllText(Path.Combine(save,names[i]))==old[i],"backup "+names[i]);
                UpdateCore.Verify(File.ReadAllBytes(Path.Combine(test,names[i])),UpdateCore.Hash(payload[i]));
            }
            foreach(string f in preserved) Check(File.ReadAllText(Path.Combine(test,f))=="unchanged",f);
            installer.GetMethod("CheckTarget",flags).Invoke(null,new object[]{test});
            File.WriteAllText(Path.Combine(test,names[1]),"{\"version\":\"99.0.0\"}");
            Reject(()=>installer.GetMethod("CheckTarget",flags).Invoke(null,new object[]{test}),"downgrade");
            Console.WriteLine("PASS successful install, locked EXE rollback, startup rollback, no settings changes");
        }
    }
}

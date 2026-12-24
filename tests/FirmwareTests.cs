using System;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;

// Exercise the packaged code without starting the application or using HID.
// Pass --live to verify the upstream download, or an input file for an offline check.
class FirmwareTests
{
    const string BaseSha = "5757c625adf427a4932a9fb9e8e7be0e5a4a88311e4484278d771c5c1b29cf0a";
    const string Expected = "1c4dd58ecd49843d59e914b3c6e8e6d6672e3404f8375220447933a5bf4628fa";
    static readonly BindingFlags Flags = BindingFlags.Static | BindingFlags.NonPublic;
    static void Check(bool ok) { if (!ok) throw new Exception("Unexpected firmware test result."); }
    static string Hash(byte[] bytes)
    {
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
    }
    static void Reject(Type fw, byte[] data)
    {
        try { fw.GetMethod("Generate",Flags).Invoke(null,new object[]{data}); }
        catch (TargetInvocationException err) { if (err.InnerException is InvalidDataException) return; throw; }
        throw new Exception("Bad input accepted.");
    }
    static void Detection(Assembly exe)
    {
        var probe=exe.GetType("StarbuffQ101Driver.FirmwareProbe",true);
        var query=(byte[])probe.GetMethod("VersionRequest",Flags).Invoke(null,null);
        Check(query.Length==64 && query[0]==5 && query[1]==1);
        for (int i=2; i<64; ++i) Check(query[i]==(i>=4 && i<=32 ? 255 : 0));
        var report=new byte[64];
        report[0]=5; report[1]=1; report[2]=8;
        Action<uint,string,int,bool,string> expect=(crc,side,build,stock,status)=>{
            BitConverter.GetBytes(crc).CopyTo(report,8);
            var result=probe.GetMethod("Decode",Flags).Invoke(null,new object[]{report,side,build,stock});
            var type=result.GetType();
            Check((string)type.GetField("status").GetValue(result)==status);
            var gate=type.GetMethod("CanGenerate",BindingFlags.Instance|BindingFlags.NonPublic);
            Check((bool)gate.Invoke(result,new object[]{crc.ToString("X8")})==(status=="eligible"));
            Check(!(bool)gate.Invoke(result,new object[]{"00000000"}));
        };
        expect(0xb00c451e,"",-1,true,"eligible");
        expect(0xf2979115,"3.1.0",3,false,"eligible");
        expect(0xbc74cd58,"3.1.105",0x4d05,false,"eligible");
        expect(0x7a1501eb,"3.1.105",0x4d05,false,"eligible");
        expect(0x7ded5bba,"3.1.105",0x4d05,false,"eligible");
        expect(0x7ded5bba,"3.1.0",3,false,"unknown");
        expect(0x5716b578,"3.1.105",0x4d05,false,"unknown");
        expect(0x671429c6,"3.1.105",0x4d05,false,"current");
        expect(0x671429c6,"3.1.105",0x4d04,false,"unknown");
        expect(0x671429c6,"3.1.0",3,false,"unknown");
        expect(0x7a1501ea,"3.1.105",0x4d05,false,"unknown");
        expect(0,"",-1,true,"unknown");
        expect(0xb00c451e,"",-1,false,"unknown");
        expect(0xb00c451e,"3.1.0",3,true,"unknown");
        expect(0xf2979115,"3.1.0",4,false,"unknown");
        expect(0xbc74cd58,"3.1.0",3,false,"unknown");
        for (int i=0; i<8; ++i)
        {
            report[i]^=1;
            expect(0xf2979115,"3.1.0",3,false,"unknown");
            report[i]^=1;
        }
        report=new byte[12];
        expect(0xf2979115,"3.1.0",3,false,"unknown");
        var daemon=exe.GetType("StarbuffQ101Driver.NativeHidDaemon",true);
        object instance=Activator.CreateInstance(daemon,new object[]{Path.GetTempPath()});
        var check=daemon.GetMethod("CheckFirmware",BindingFlags.Instance|BindingFlags.NonPublic);
        var offline=check.Invoke(instance,new object[]{new string('f',32)});
        Check((string)offline.GetType().GetField("status").GetValue(offline)=="unknown");
        Console.WriteLine("PASS fixed version request, CRC/INFO agreement, current/unknown/invalid denied");
    }
    // Verification only: never start a process or communicate with HID.
    static void WindowPackage(Assembly exe, string root, byte[] image)
    {
        var bridge=exe.GetType("StarbuffQ101Driver.FirmwareBridge",true);
        var files=exe.GetType("StarbuffQ101Driver.VendorFiles",true);
        Func<string,string> collection=s=>(string)files.GetMethod("Collection",Flags).Invoke(null,new object[]{s});
        string id="VID_320F&PID_5055&MI_02&COL04#example#";
        Check(collection(id).Length==64 && collection(id)==collection(id.ToLowerInvariant()));
        Check(collection(id+id)==collection(id) && collection(id+id.Replace("example","other"))=="");
        Check(collection(id.Replace("5055","5088"))=="" && collection(id.Replace("COL04","COL03"))=="");
        Func<string,string,bool> imported=(label,name)=>(bool)files.GetMethod("CorrectImage",Flags).Invoke(null,new object[]{label,name,"rgb.bin"});
        string shown="Firmware Verson=0x00\r\ncode_Size=131060(0x1FFF4)code_crc=671429C6";
        Check(imported(shown,"rgb.bin") && !imported(shown,"other.bin") && !imported(shown,""));
        Check(!imported(shown.Replace("671429C6","7DED5BBA"),"rgb.bin") &&
            !imported(shown.Replace("671429C6","7A1501EB"),"rgb.bin") &&
            !imported(shown.Replace("671429C6","B00C451E"),"rgb.bin") &&
            !imported(shown.Replace("131060","126292"),"rgb.bin") && !imported(shown+"0","rgb.bin"));
        using(var host=exe.GetManifestResourceStream("meow-firmware-window"))
            Check(host!=null && host.Length>4096 && host.Length<65536);
        try
        {
            bridge.GetMethod("Unpack",Flags).Invoke(null,new object[]{new byte[208120]});
            throw new Exception("corrupt updater archive accepted");
        }
        catch(TargetInvocationException ex) { if (!(ex.InnerException is InvalidDataException)) throw; }
        var take=bridge.GetMethod("Take",Flags);
        Check(take.Invoke(null,new object[]{"bogus","session","F2979115"})==null);
        var daemon=exe.GetType("StarbuffQ101Driver.NativeHidDaemon",true);
        var obj=Activator.CreateInstance(daemon,new object[]{Path.GetTempPath()});
        var instance=BindingFlags.Instance|BindingFlags.NonPublic;
        Check(!(bool)daemon.GetMethod("PauseForFirmware",instance).Invoke(obj,new object[]{"wrong"}));
        var paused=daemon.GetField("firmwarePaused",instance);
        paused.SetValue(obj,true);
        daemon.GetMethod("ResumeAfterFirmware",instance).Invoke(obj,null);
        Check(!(bool)paused.GetValue(obj));
        if (image==null) return;
        var program=(byte[])bridge.GetMethod("Resolve",Flags).Invoke(null,new object[]{root});
        Check(Hash(program)=="ae26c52d3f4b525870530d7acb387a294b512cae1659038127574dbb7fd1b938");
        string ticket=(string)bridge.GetMethod("Stage",Flags).Invoke(null,new object[]{program,image,"abc","F2979115"});
        Check(take.Invoke(null,new object[]{ticket,"other","F2979115"})==null);
        Check(take.Invoke(null,new object[]{ticket,"abc","B00C451E"})==null);
        Check(take.Invoke(null,new object[]{ticket,"abc","F2979115"})!=null);
        Check(take.Invoke(null,new object[]{ticket,"abc","F2979115"})==null);
        Console.WriteLine("PASS pinned official GUI, image, connection and single-use handoff");
    }
    static void Main(string[] args)
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        var exe = Assembly.Load(File.ReadAllBytes(Path.Combine(args[0],"STARBUFF_Q101_Driver.exe")));
        Detection(exe);
        WindowPackage(exe,null,null);
        var fw = exe.GetType("StarbuffQ101Driver.Firmware046",true);
        var core = exe.GetType("StarbuffQ101Driver.UpdateCore",true);
        string url = (string)fw.GetField("Source",Flags).GetRawConstantValue();
        Func<string,bool> allow = s => (bool)fw.GetMethod("AllowSource",Flags).Invoke(null,new object[]{new Uri(s)});
        Check(allow(url) && !allow(url+"?test") && !allow(url.Replace("v3.1.0","v3.1.1")));
        Check(allow("https://release-assets.githubusercontent.com/package"));
        Check(!allow("http://release-assets.githubusercontent.com/package") &&
              !allow("https://user@release-assets.githubusercontent.com/x") &&
              !allow("https://release-assets.githubusercontent.com.invalid/x"));
        Check(!(bool)core.GetMethod("AllowAsset",Flags).Invoke(null,new object[]{new Uri(url)}));
        using (var s=exe.GetManifestResourceStream("meow-rgb-046.delta"))
            Check(s != null && s.Length > 3000 && s.Length < 8000);
        Reject(fw,new byte[129731]);
        Reject(fw,new byte[129732]);
        Console.WriteLine("PASS source isolation, embedded delta, invalid input rejected");
        if (args.Length < 2) return;
        var data = args[1]=="--live" ? (byte[])fw.GetMethod("Fetch",Flags).Invoke(null,null) : File.ReadAllBytes(args[1]);
        Check(Hash(data)==BaseSha);
        var result=(byte[])fw.GetMethod("Generate",Flags).Invoke(null,new object[]{data});
        Check(Hash(data)==BaseSha && result.Length==131060 && Hash(result)==Expected);
        Check(BitConverter.ToUInt32(result,result.Length-4)==0x671429c6u);
        if(args.Length>2) WindowPackage(exe,args[2],result);
        data[2000]^=1;
        Reject(fw,data);
        Console.WriteLine("PASS v3.1.0 -> RGB 0.4.6, exact tested SHA-256 and CRC 671429C6, tamper rejection");
    }
}

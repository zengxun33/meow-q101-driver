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
    const string Expected = "084ba157ca62008f8ca95dd54e42af3af11835f4215a7d4130fb402920572a78";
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
    static void Main(string[] args)
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        var exe = Assembly.Load(File.ReadAllBytes(Path.Combine(args[0],"STARBUFF_Q101_Driver.exe")));
        var fw = exe.GetType("StarbuffQ101Driver.Firmware044",true);
        var core = exe.GetType("StarbuffQ101Driver.UpdateCore",true);
        string url = (string)fw.GetField("Source",Flags).GetRawConstantValue();
        Func<string,bool> allow = s => (bool)fw.GetMethod("AllowSource",Flags).Invoke(null,new object[]{new Uri(s)});
        Check(allow(url) && !allow(url+"?test") && !allow(url.Replace("v3.1.0","v3.1.1")));
        Check(allow("https://release-assets.githubusercontent.com/package"));
        Check(!allow("http://release-assets.githubusercontent.com/package") &&
              !allow("https://user@release-assets.githubusercontent.com/x") &&
              !allow("https://release-assets.githubusercontent.com.invalid/x"));
        Check(!(bool)core.GetMethod("AllowAsset",Flags).Invoke(null,new object[]{new Uri(url)}));
        using (var s=exe.GetManifestResourceStream("meow-rgb-044.delta"))
            Check(s != null && s.Length > 3000 && s.Length < 8000);
        Reject(fw,new byte[129731]);
        Reject(fw,new byte[129732]);
        Console.WriteLine("PASS source isolation, embedded delta, invalid input rejected");
        if (args.Length < 2) return;
        var data = args[1]=="--live" ? (byte[])fw.GetMethod("Fetch",Flags).Invoke(null,null) : File.ReadAllBytes(args[1]);
        Check(Hash(data)==BaseSha);
        var result=(byte[])fw.GetMethod("Generate",Flags).Invoke(null,new object[]{data});
        Check(Hash(data)==BaseSha && result.Length==131060 && Hash(result)==Expected);
        Check(BitConverter.ToUInt32(result,result.Length-4)==0x7a1501ebu);
        data[2000]^=1;
        Reject(fw,data);
        Console.WriteLine("PASS v3.1.0 -> RGB 0.4.4, exact tested SHA-256 and CRC 7A1501EB, tamper rejection");
    }
}

using System;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace StarbuffQ101Driver
{
    // Read the desktop version from the binary, never from the page's version.json.
    internal static class UpdateCore
    {
        internal const string Exe = "STARBUFF_Q101_Driver.exe";
        internal const string Page = "STARBUFF_Q101_WebDriver.html";
        internal const string Manifest = "version.json";
        internal const string Helper = "Meow-Q101-Upgrade.exe";
        internal const string Repo = "https://github.com/zengxun33/meow-q101-driver/releases/";
        internal const string Feed = Repo + "latest/download/version.json";
        internal const int MaxPackage = 24 * 1024 * 1024;
        internal static string NativeVersion
        {
            get { return typeof(UpdateCore).Assembly.GetName().Version.ToString(3); }
        }

        internal sealed class Release
        {
            public string version {get;set;}
            public string htmlUrl {get;set;}
            public string sha256 {get;set;}
            public string desktopVersion {get;set;}
            public string upgradeUrl {get;set;}
            public string upgradeSha256 {get;set;}
            public int upgradeSize {get;set;}
        }

        internal static Version Stable(string value)
        {
            Version v;
            if (value == null || !Regex.IsMatch(value, @"\A[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}\z") ||
                !Version.TryParse(value, out v) || v.ToString(3) != value ||
                v.Major > 65534 || v.Minor > 65534 || v.Build > 65534)
                throw new InvalidDataException("发布版本号无效。");
            return v;
        }

        internal static string Hash(byte[] bytes)
        {
            using (SHA256 sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
        }

        internal static void Verify(byte[] data, string digest)
        {
            if (!string.Equals(Hash(data), digest, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("SHA-256 校验失败，已取消更新。");
        }

        internal static bool Digest(string s)
        {
            return s != null && Regex.IsMatch(s, @"\A[a-fA-F0-9]{64}\z");
        }

        internal static Release Parse(string text, bool official)
        {
            var r = new JavaScriptSerializer { MaxJsonLength = 65536, RecursionLimit = 8 }
                .Deserialize<Release>(text.TrimStart('\ufeff'));
            if (r == null) throw new InvalidDataException("未找到更新清单。");
            var web = Stable(r.version);
            string root = Repo + "download/v" + r.version + "/";
            Uri page;
            if (!Digest(r.sha256) || !Uri.TryCreate(r.htmlUrl, UriKind.Absolute, out page) ||
                page.Scheme != Uri.UriSchemeHttps || (official && r.htmlUrl != root + Page))
                throw new InvalidDataException("界面文件地址或校验值无效。");
            // A non-default feed can still publish HTML, never executables.
            if (official && r.desktopVersion != null)
            {
                if (Stable(r.desktopVersion) > web || r.upgradeUrl != root + Helper ||
                    !Digest(r.upgradeSha256) || r.upgradeSize < 10000 || r.upgradeSize > MaxPackage)
                    throw new InvalidDataException("桌面更新包信息不完整。");
            }
            else r.desktopVersion = null;
            return r;
        }

        internal static bool NeedsDesktop(Release r, string installed, string localPage)
        {
            return r.desktopVersion != null && Stable(r.desktopVersion) > Stable(installed) &&
                Stable(r.version) >= Stable(localPage);
        }

        internal static bool AllowAsset(Uri address)
        {
            if (!address.IsAbsoluteUri || address.Scheme != Uri.UriSchemeHttps || !address.IsDefaultPort ||
                address.UserInfo.Length != 0 || address.Fragment.Length != 0) return false;
            return (address.Host == "github.com" && address.AbsoluteUri.StartsWith(Repo, StringComparison.Ordinal)) ||
                IsReleaseAssetHost(address);
        }

        internal static bool IsReleaseAssetHost(Uri address)
        {
            return address.Host == "release-assets.githubusercontent.com" || address.Host == "objects.githubusercontent.com" ||
                   address.Host == "github-releases.githubusercontent.com";
        }

        // No cookies or credentials. Only the built-in repository can supply a native upgrade.
        internal static byte[] Download(string url, int limit, bool official)
        {
            return DownloadChecked(url, limit, official ? (Func<Uri,bool>)AllowAsset : null);
        }

        internal static byte[] DownloadChecked(string url, int limit, Func<Uri,bool> allowed)
        {
            Uri next = new Uri(url);
            for (int i=0; i<6; i++)
            {
                if (next.Scheme != Uri.UriSchemeHttps || (allowed != null && !allowed(next)))
                    throw new InvalidDataException("更新地址不受信任。");
                var req = (HttpWebRequest)WebRequest.Create(next);
                req.AllowAutoRedirect = false;
                req.Timeout = req.ReadWriteTimeout = 20000;
                req.UserAgent = "MeowStudio-Q101/" + NativeVersion;
                using (var res = (HttpWebResponse)req.GetResponse())
                {
                    if ((int)res.StatusCode >= 300 && (int)res.StatusCode < 400)
                    {
                        next = new Uri(next, res.Headers[HttpResponseHeader.Location]);
                        continue;
                    }
                    if (res.StatusCode != HttpStatusCode.OK || res.ContentLength > limit)
                        throw new InvalidDataException("更新文件大小或响应异常。");
                    using (var stream = res.GetResponseStream())
                    using (var ms = new MemoryStream())
                    {
                        byte[] buf = new byte[32768];
                        int n;
                        while ((n = stream.Read(buf, 0, buf.Length)) > 0)
                        {
                            if (ms.Length + n > limit) throw new InvalidDataException("更新文件过大。");
                            ms.Write(buf,0,n);
                        }
                        return ms.ToArray();
                    }
                }
            }
            throw new InvalidDataException("更新地址重定向次数过多。");
        }

        internal static bool LocalRequest(string method, string authority, string origin, string marker, int port)
        {
            string local = "127.0.0.1:" + port;
            return method == "POST" && authority == local && origin == "http://" + local && marker == "1";
        }

        // Staging and backup stay on the same volume as the installed files.
        internal static string Install(string dir, string[] names, byte[][] payload, Func<bool> start)
        {
            string save = Path.Combine(dir, "Meow-backup", DateTime.Now.ToString("yyyyMMdd-HHmmss-") + Guid.NewGuid().ToString("N").Substring(0,8));
            if (names.Length != payload.Length || names.Length == 0) throw new InvalidDataException();
            foreach (string name in names)
            {
                if (name != Exe && name != Page && name != Manifest) throw new InvalidDataException();
                var path = Path.Combine(dir,name);
                if (!File.Exists(path) || (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("请确认原驱动目录完整并可写。");
            }
            Directory.CreateDirectory(save);
            int done = 0;
            try
            {
                for (int i=0; i<names.Length; i++)
                {
                    string stage = Path.Combine(save,names[i]+".new");
                    File.WriteAllBytes(stage,payload[i]);
                    Verify(File.ReadAllBytes(stage), Hash(payload[i]));
                }
                foreach (string name in names)
                {
                    string bak = Path.Combine(save,name);
                    File.Replace(bak+".new", Path.Combine(dir,name), bak);
                    done++;
                }
                if (start != null && !start()) throw new IOException("新版驱动未能正常启动。");
                return save;
            }
            catch (Exception e)
            {
                bool recovered = true;
                while (done>0)
                {
                    var name = names[--done];
                    try { File.Replace(Path.Combine(save,name),Path.Combine(dir,name),null); }
                    catch { recovered = false; }
                }
                if (!recovered) throw new IOException("未能完整恢复，请退出驱动并检查备份目录 " + save, e);
                throw new IOException(e.Message + " 原文件已保留或恢复。",e);
            }
            finally
            {
                foreach (string name in names)
                    try { File.Delete(Path.Combine(save,name+".new")); } catch { }
            }
        }
    }
}

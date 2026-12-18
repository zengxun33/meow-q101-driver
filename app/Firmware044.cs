using System;
using System.IO;
using System.Threading;
using System.Web.Script.Serialization;

namespace StarbuffQ101Driver
{
    // File preparation only. No device handles, updater execution or caller-supplied paths.
    internal static class Firmware044
    {
        internal const string Source = "https://github.com/xiaoliu-heng/q101-mq80-battery-bar/releases/download/v3.1.0/MQ80-CS836B-V0109-20241220-BatteryBar-SideHID-v3.1.0-USB-RF-EXPERIMENTAL.bin";
        internal const string FileName = "Meow-Q101-CS836B-V0109-RGB-0.4.4-EXPERIMENTAL.bin";
        internal const string InputHash = "5757c625adf427a4932a9fb9e8e7be0e5a4a88311e4484278d771c5c1b29cf0a";
        internal const string OutputHash = "084ba157ca62008f8ca95dd54e42af3af11835f4215a7d4130fb402920572a78";
        const int InputSize = 129732, OutputSize = 131060;
        static int busy;

        internal static bool AllowSource(Uri u)
        {
            return u.IsAbsoluteUri && u.Scheme == Uri.UriSchemeHttps && u.IsDefaultPort &&
                   u.UserInfo.Length == 0 && u.Fragment.Length == 0 &&
                   (u.AbsoluteUri == Source || UpdateCore.IsReleaseAssetHost(u));
        }

        internal static byte[] Fetch()
        {
            return UpdateCore.DownloadChecked(Source, InputSize, AllowSource);
        }

        // Telink stores the uncomplemented CRC state over all bytes except the final word.
        static void Verify(byte[] image, int size, uint expected, string hash)
        {
            if (image == null || image.Length != size || BitConverter.ToUInt32(image,24) != size ||
                BitConverter.ToUInt32(image,size-4) != expected)
                throw new InvalidDataException();
            UpdateCore.Verify(image,hash);
            uint crc = uint.MaxValue;
            for (int i=0; i<size-4; ++i)
            {
                crc ^= image[i];
                for (int j=0; j<8; ++j)
                    crc = (crc >> 1) ^ ((crc & 1) != 0 ? 0xedb88320u : 0u);
            }
            if (crc != expected) throw new InvalidDataException();
        }

        internal static byte[] Generate(byte[] input)
        {
            Verify(input, InputSize, 0xf2979115u, InputHash);
            var image = new byte[OutputSize];
            Buffer.BlockCopy(input,0,image,0,input.Length);
            using (Stream stream = typeof(Firmware044).Assembly.GetManifestResourceStream("meow-rgb-044.delta"))
            {
                if (stream == null || stream.Length > 16384) throw new InvalidDataException();
                object[][] changes;
                using (var reader = new StreamReader(stream))
                    changes = new JavaScriptSerializer().Deserialize<object[][]>(reader.ReadToEnd());
                int end = 0;
                foreach (object[] row in changes)
                {
                    int offset = (int)row[0];
                    string hex = (string)row[1];
                    if (offset < end || offset > image.Length || hex.Length % 2 != 0 || hex.Length/2 > image.Length-offset)
                        throw new InvalidDataException();
                    end = offset + hex.Length/2;
                    for (int i=0; i<hex.Length; i+=2)
                        image[offset + i/2] = Convert.ToByte(hex.Substring(i,2),16);
                }
            }
            Verify(image,OutputSize,0x7a1501ebu,OutputHash);
            return image;
        }

        internal static byte[] Prepare()
        {
            if (Interlocked.CompareExchange(ref busy,1,0) != 0) return null;
            try { return Generate(Fetch()); }
            finally { Interlocked.Exchange(ref busy,0); }
        }
    }
}

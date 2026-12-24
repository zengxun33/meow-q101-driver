using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Security.Cryptography;

namespace StarbuffQ101Driver
{
    // Shared by the tray and the separate 32-bit interactive window.
    internal static class VendorFiles
    {
        internal const string LocalName = "MQ80-CS836B-V0109-20241220-Updater.exe";
        internal const string ToolHash = "ae26c52d3f4b525870530d7acb387a294b512cae1659038127574dbb7fd1b938";
        internal const int ToolLength = 2580992;
        internal const string Image = "Meow-Q101-CS836B-V0109-RGB-0.4.6-EXPERIMENTAL.bin";
        internal const string ImageHash = "1c4dd58ecd49843d59e914b3c6e8e6d6672e3404f8375220447933a5bf4628fa";
        internal const string Library = "IQUNIX-MQ80.vendor";
        internal const string Window = "Meow-Q101-Firmware.exe";
        internal const string WindowMutex = @"Local\MeowStudio-Q101-Firmware-Window";
        // Bind the GUI to the same HID collection without logging or transmitting the path.
        internal const string DeviceVariable="MEOW_Q101_EXPECTED_COLLECTION";
        internal static string Collection(string text)
        {
            var matches=Regex.Matches(text ?? "",
                @"vid_320f&pid_5055&mi_02&col04#[^#\s]+#",RegexOptions.IgnoreCase |
                RegexOptions.CultureInvariant);
            if (matches.Count==0) return "";
            string first=matches[0].Value.ToUpperInvariant();
            foreach (Match found in matches)
                if (!string.Equals(first,found.Value,StringComparison.OrdinalIgnoreCase)) return "";
            using (var sha=SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(System.Text.Encoding.UTF8.GetBytes(first))).Replace("-","");
        }

        internal static bool CorrectImage(string label,string selected,string required)
        {
            return string.Equals(selected,required,StringComparison.OrdinalIgnoreCase) &&
                Regex.IsMatch(label,@"\bcode_Size\s*=\s*131060\s*\(0x1FFF4\)\s*code_crc\s*=\s*671429C6\s*\z",
                    RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        }

        internal static void Verify(byte[] data, int length, string expected)
        {
            if (data==null || data.Length!=length) throw new InvalidDataException();
            using (var sha=SHA256.Create())
                if (!string.Equals(BitConverter.ToString(sha.ComputeHash(data)).Replace("-",""),expected,StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException();
        }
        internal static byte[] Read(string file, int length, string hash)
        {
            var f=new FileInfo(file);
            if ((f.Attributes & FileAttributes.ReparsePoint)!=0 || f.Length!=length) throw new InvalidDataException();
            byte[] data=File.ReadAllBytes(file);
            Verify(data,length,hash);
            return data;
        }
    }
}

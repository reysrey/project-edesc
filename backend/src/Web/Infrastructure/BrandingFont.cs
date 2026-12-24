using System.Buffers;
using System.IO.Compression;
using System.Text;
using static System.Buffers.Binary.BinaryPrimitives;

namespace KaizenBoard.Web.Infrastructure;

// Проверяем контейнер, обязательные таблицы и границы данных до публикации шрифта.
// Загрузку начертаний и разбор глифов выполняет браузер.
internal static class BrandingFont
{
    internal const string Error = "Выберите корректный файл шрифта WOFF2, TTF или OTF до 1 МиБ.";
    private const int MaxBytes = 1024 * 1024;
    private const int MaxExpanded = 8 * MaxBytes;
    private const uint TrueType = 0x00010000;
    private const uint OpenType = 0x4f54544f; // OTTO

    public static bool IsValid(string value)
    {
        int comma = value.IndexOf(',');
        if (comma is < 0 or > 22)
            return false;
        var type = value[..comma];
        var data = value.AsSpan(comma + 1);
        if (type is not ("data:font/woff2;base64" or "data:font/ttf;base64" or "data:font/otf;base64")
            || data.Length > (MaxBytes + 2) / 3 * 4 || data.ContainsAny(" \t\r\n"))
            return false;
        var bytes = new byte[data.Length / 4 * 3];
        if (!Convert.TryFromBase64Chars(data, bytes, out int length) || length is < 12 or > MaxBytes)
            return false;
        var font = bytes.AsSpan(0, length);
        return type switch
        {
            "data:font/woff2;base64" => IsWoff2(font),
            "data:font/ttf;base64" => IsSfnt(font, TrueType),
            "data:font/otf;base64" => IsSfnt(font, OpenType),
            _ => false
        };
    }

    private static bool HasTables(HashSet<string> tags, uint flavor) =>
        tags.IsSupersetOf(["head", "hhea", "hmtx", "maxp", "cmap", "name", "OS/2", "post"]) &&
        (flavor == TrueType ? tags.Contains("glyf") && tags.Contains("loca") :
            tags.Contains("CFF ") || tags.Contains("CFF2"));

    private static bool IsSfnt(ReadOnlySpan<byte> font, uint flavor)
    {
        int count = ReadUInt16BigEndian(font[4..]);
        int directoryEnd = 12 + count * 16;
        if (ReadUInt32BigEndian(font) != flavor || count > 256 || directoryEnd > font.Length)
            return false;
        var tags = new HashSet<string>();
        var ranges = new List<(int Start, int End)>(count);
        for (int i = 0; i < count; i++)
        {
            var entry = font[(12 + i * 16)..];
            string tag = Encoding.ASCII.GetString(entry[..4]);
            int offset = ReadInt32BigEndian(entry[8..]);
            int size = ReadInt32BigEndian(entry[12..]);
            if (!tags.Add(tag) || offset < directoryEnd || offset % 4 != 0 ||
                size <= 0 || size > font.Length - offset)
                return false;
            if (tag == "head" && (size < 54 || ReadUInt32BigEndian(font[(offset + 12)..]) != 0x5F0F3CF5))
                return false;
            ranges.Add((offset, offset + size));
        }
        ranges.Sort();
        for (int i = 1; i < ranges.Count; i++)
            if (ranges[i - 1].End > ranges[i].Start)
                return false;
        return HasTables(tags, flavor);
    }

    // В WOFF2 первые 63 тега заданы индексом, остальные записаны явно.
    private static readonly string[] KnownTags =
    [
        "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf",
        "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT",
        "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT",
        "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar",
        "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd",
        "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill"
    ];

    private static bool IsWoff2(ReadOnlySpan<byte> font)
    {
        if (font.Length < 48 || !font.StartsWith("wOF2"u8) || ReadInt32BigEndian(font[8..]) != font.Length)
            return false;
        uint flavor = ReadUInt32BigEndian(font[4..]);
        int count = ReadUInt16BigEndian(font[12..]);
        int compressed = ReadInt32BigEndian(font[20..]);
        if (flavor is not (TrueType or OpenType) || count > 256 || compressed <= 0)
            return false;

        var tags = new HashSet<string>();
        int pos = 48, expanded = 0, original = 12 + 16 * count;
        for (int i = 0; i < count; i++)
        {
            if (pos >= font.Length)
                return false;
            byte flags = font[pos++];
            int index = flags & 63;
            if (index == 63 && font.Length - pos < 4)
                return false;
            string tag = index == 63 ? Encoding.ASCII.GetString(font.Slice(pos, 4)) : KnownTags[index];
            if (index == 63)
                pos += 4;
            if (!tags.Add(tag) || !ReadSize(font, ref pos, out int size) || size == 0)
                return false;
            original += (size + 3) & ~3;
            if (original > MaxExpanded)
                return false;
            int version = flags >> 6;
            bool outlines = tag is "glyf" or "loca";
            if (version != (outlines ? 3 : 0))
            {
                if (!(outlines && version == 0 || tag == "hmtx" && version == 1) ||
                    !ReadSize(font, ref pos, out size) || (tag == "loca") != (size == 0))
                    return false;
            }
            expanded += size;
            if (expanded > MaxExpanded)
                return false;
        }
        if (!HasTables(tags, flavor) || original != ReadInt32BigEndian(font[16..]) || compressed > font.Length - pos)
            return false;
        int end = pos + compressed;
        foreach (int block in new[] { 28, 40 }) // Метаданные и необязательные данные производителя.
        {
            int offset = ReadInt32BigEndian(font[block..]);
            int size = ReadInt32BigEndian(font[(block + 4)..]);
            if (offset == 0 && size == 0)
                continue;
            if (offset != ((end + 3) & ~3) || size <= 0 || size > font.Length - offset)
                return false;
            end = offset + size;
        }
        if (font.Length - end > 3)
            return false;
        using var decoder = new BrotliDecoder();
        Span<byte> buffer = stackalloc byte[4096];
        var stream = font.Slice(pos, compressed);
        while (true)
        {
            var status = decoder.Decompress(stream, buffer, out int consumed, out int written);
            stream = stream[consumed..];
            expanded -= written;
            if (status == OperationStatus.Done)
                return expanded == 0 && stream.IsEmpty;
            if (status != OperationStatus.DestinationTooSmall || expanded < 0 || written == 0)
                return false;
        }
    }

    private static bool ReadSize(ReadOnlySpan<byte> data, ref int pos, out int size)
    {
        size = 0;
        while (pos < data.Length && size <= MaxExpanded >> 7)
        {
            byte b = data[pos++];
            if (size == 0 && b == 0x80)
                return false;
            size = (size << 7) | (b & 127);
            if (b < 128)
                return size <= MaxExpanded;
        }
        return false;
    }
}

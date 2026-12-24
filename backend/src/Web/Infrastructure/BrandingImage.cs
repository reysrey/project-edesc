using static System.Buffers.Binary.BinaryPrimitives;

namespace KaizenBoard.Web.Infrastructure;

// Сохраняем только data URL растровых изображений. Проверяем контейнер и размеры
// без распаковки пользовательского файла на сервере.
internal static class BrandingImage
{
    internal const string Error = "Выберите PNG, JPEG или WebP до 2 МиБ и 25 мегапикселей.";
    private const int MaxBytes = 2 * 1024 * 1024;

    public static bool IsValid(string value)
    {
        int comma = value.IndexOf(',');
        if (comma is < 0 or > 23)
            return false;
        var type = value[..comma];
        var data = value.AsSpan(comma + 1);
        if (type is not ("data:image/png;base64" or "data:image/jpeg;base64" or "data:image/webp;base64")
            || data.Length > (MaxBytes + 2) / 3 * 4 || data.ContainsAny(" \r\n\t"))
            return false;
        var bytes = new byte[data.Length / 4 * 3];
        if (!Convert.TryFromBase64Chars(data, bytes, out var length) || length > MaxBytes)
            return false;
        var image = bytes.AsSpan(0, length);
        return type switch
        {
            "data:image/png;base64" => IsPng(image),
            "data:image/jpeg;base64" => IsJpeg(image),
            "data:image/webp;base64" => IsWebP(image),
            _ => false
        };
    }

    private static bool SizeOk(int width, int height) =>
        width > 0 && height > 0 && (long)width * height <= 25_000_000;

    private static bool IsPng(ReadOnlySpan<byte> image)
    {
        if (image.Length < 45 || image[0] != 0x89 || !image[1..8].SequenceEqual("PNG\r\n\x1a\n"u8)
            || ReadInt32BigEndian(image[8..]) != 13 || !image[12..16].SequenceEqual("IHDR"u8)
            || !SizeOk(ReadInt32BigEndian(image[16..]), ReadInt32BigEndian(image[20..])))
            return false;

        var chunks = image[33..];
        bool pixels = false;
        while (chunks.Length >= 12)
        {
            var size = ReadInt32BigEndian(chunks);
            if (size < 0 || size > chunks.Length - 12)
                return false;
            var tag = chunks[4..8];
            if (tag.SequenceEqual("IEND"u8))
                return pixels && size == 0 && chunks.Length == 12;
            if (tag.SequenceEqual("IHDR"u8) || tag.SequenceEqual("acTL"u8))
                return false;
            pixels |= size > 0 && tag.SequenceEqual("IDAT"u8);
            chunks = chunks[(size + 12)..];
        }
        return false;
    }

    private static bool IsJpeg(ReadOnlySpan<byte> image)
    {
        if (image.Length < 16 || image[0] != 0xff || image[1] != 0xd8 ||
            image[^2] != 0xff || image[^1] != 0xd9)
            return false;
        var segments = image[2..^2];
        bool frame = false;
        while (segments.Length >= 4 && segments[0] == 0xff)
        {
            if (segments[1] == 0xff)
            {
                segments = segments[1..];
                continue;
            }
            int size = ReadUInt16BigEndian(segments[2..]);
            if (size < 2 || size > segments.Length - 2)
                return false;
            if (segments[1] == 0xda)
                return frame && size >= 6 && segments.Length > size + 2;
            if (segments[1] is 0xc0 or 0xc1 or 0xc2)
            {
                if (size < 8 || !SizeOk(ReadUInt16BigEndian(segments[7..]), ReadUInt16BigEndian(segments[5..])))
                    return false;
                frame = true;
            }
            segments = segments[(size + 2)..];
        }
        return false;
    }

    private static bool IsWebP(ReadOnlySpan<byte> image)
    {
        if (image.Length < 26 || !image[..4].SequenceEqual("RIFF"u8) ||
            ReadInt32LittleEndian(image[4..]) != image.Length - 8 || !image[8..12].SequenceEqual("WEBP"u8))
            return false;

        var chunks = image[12..];
        bool pixels = false;
        while (chunks.Length >= 8)
        {
            var size = ReadInt32LittleEndian(chunks[4..]);
            if (size < 0 || size > chunks.Length - 8 || size + size % 2 > chunks.Length - 8)
                return false;
            var tag = chunks[..4];
            var body = chunks.Slice(8, size);
            if (tag.SequenceEqual("VP8X"u8))
            {
                if (size != 10 || (body[0] & 2) != 0 ||
                    !SizeOk(1 + (ReadInt32LittleEndian(body[4..]) & 0xffffff),
                        1 + (ReadInt32LittleEndian(body[6..]) >> 8 & 0xffffff)))
                    return false;
            }
            else if (tag.SequenceEqual("VP8 "u8))
            {
                if (size <= 10 || body[3] != 0x9d || body[4] != 1 || body[5] != 0x2a ||
                    !SizeOk(ReadUInt16LittleEndian(body[6..]) & 0x3fff, ReadUInt16LittleEndian(body[8..]) & 0x3fff))
                    return false;
                pixels = true;
            }
            else if (tag.SequenceEqual("VP8L"u8))
            {
                if (size <= 5 || body[0] != 0x2f)
                    return false;
                var dimensions = ReadInt32LittleEndian(body[1..]);
                if (!SizeOk(1 + (dimensions & 0x3fff), 1 + (dimensions >> 14 & 0x3fff)))
                    return false;
                pixels = true;
            }
            chunks = chunks[(8 + size + size % 2)..];
        }
        return pixels && chunks.IsEmpty;
    }
}

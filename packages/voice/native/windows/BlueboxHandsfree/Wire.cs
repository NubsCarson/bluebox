using System.Buffers;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace Bluebox.Handsfree;

internal static class Wire
{
    private static readonly object Gate = new();
    private static readonly Stream Output = Console.OpenStandardOutput();
    private static readonly JsonWriterOptions Options = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public static event Action? Broken;

    public static void Send(Action<Utf8JsonWriter> fill)
    {
        var buffer = new ArrayBufferWriter<byte>(256);
        using (var writer = new Utf8JsonWriter(buffer, Options))
        {
            writer.WriteStartObject();
            fill(writer);
            writer.WriteEndObject();
        }
        var broken = false;
        lock (Gate)
        {
            try
            {
                Output.Write(buffer.WrittenSpan);
                Output.WriteByte((byte)'\n');
                Output.Flush();
            }
            catch (Exception error) when (error is IOException or ObjectDisposedException or UnauthorizedAccessException)
            {
                broken = true;
            }
        }
        if (broken) Broken?.Invoke();
    }

    public static void Ready(string address, string name, bool canDial, int rate) =>
        Send(writer =>
        {
            writer.WriteString("event", "ready");
            writer.WriteStartObject("phone");
            writer.WriteString("address", address);
            writer.WriteString("name", name);
            writer.WriteEndObject();
            writer.WriteBoolean("canDial", canDial);
            writer.WriteNumber("rate", rate);
        });

    public static void Call(string state, string? number) =>
        Send(writer =>
        {
            writer.WriteString("event", "call");
            writer.WriteString("state", state);
            if (!string.IsNullOrEmpty(number)) writer.WriteString("number", number);
        });

    public static void Audio(bool open) =>
        Send(writer =>
        {
            writer.WriteString("event", "audio");
            writer.WriteBoolean("open", open);
        });

    public static void Pcm(ReadOnlySpan<byte> data)
    {
        var copy = data.ToArray();
        Send(writer =>
        {
            writer.WriteString("event", "pcm");
            writer.WriteBase64String("data", copy);
        });
    }

    public static void Error(string message, bool fatal)
    {
        Log(message);
        Send(writer =>
        {
            writer.WriteString("event", "error");
            writer.WriteString("message", message);
            writer.WriteBoolean("fatal", fatal);
        });
    }

    public static void Log(string line)
    {
        try
        {
            Console.Error.WriteLine($"[bluebox-handsfree] {line}");
        }
        catch (Exception error) when (error is IOException or ObjectDisposedException)
        {
        }
    }
}

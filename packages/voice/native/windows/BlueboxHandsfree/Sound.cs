using System.Buffers.Binary;
using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace Bluebox.Handsfree;

internal sealed class Resampler
{
    private readonly int from;
    private readonly int to;
    private readonly double step;
    private readonly float[] window;
    private int windowAt;
    private double position;
    private float last;

    public Resampler(int from, int to)
    {
        this.from = from;
        this.to = to;
        step = (double)from / to;
        window = new float[from > to ? Math.Max(1, (int)Math.Round((double)from / to)) : 1];
    }

    public void Reset()
    {
        Array.Clear(window);
        windowAt = 0;
        position = 0;
        last = 0;
    }

    private float Smooth(float sample)
    {
        if (window.Length == 1) return sample;
        window[windowAt] = sample;
        windowAt = (windowAt + 1) % window.Length;
        var sum = 0f;
        foreach (var value in window) sum += value;
        return sum / window.Length;
    }

    public void Push(ReadOnlySpan<float> input, List<float> output)
    {
        if (input.Length == 0) return;
        if (from == to)
        {
            foreach (var sample in input) output.Add(sample);
            return;
        }
        var smooth = new float[input.Length];
        for (var index = 0; index < input.Length; index++) smooth[index] = Smooth(input[index]);
        while (true)
        {
            var whole = (int)Math.Floor(position);
            if (whole + 1 >= smooth.Length) break;
            var before = whole < 0 ? last : smooth[whole];
            var after = smooth[whole + 1];
            output.Add(before + (after - before) * (float)(position - whole));
            position += step;
        }
        last = smooth[^1];
        position -= smooth.Length;
    }
}

internal sealed class Playout : IWaveProvider
{
    private const int Capacity = SoundPath.Rate * 20;

    private readonly object gate = new();
    private readonly float[] ring = new float[Capacity];
    private readonly Resampler up;
    private readonly List<float> ready = new();
    private readonly int channels;
    private int head;
    private int count;

    public Playout(int rate, int channels)
    {
        this.channels = channels;
        WaveFormat = WaveFormat.CreateIeeeFloatWaveFormat(rate, channels);
        up = new Resampler(SoundPath.Rate, rate);
    }

    public WaveFormat WaveFormat { get; }

    public void Enqueue(ReadOnlySpan<byte> pcm)
    {
        lock (gate)
        {
            for (var offset = 0; offset + 1 < pcm.Length; offset += 2)
            {
                if (count == Capacity)
                {
                    head = (head + 1) % Capacity;
                    count--;
                }
                ring[(head + count) % Capacity] = BinaryPrimitives.ReadInt16LittleEndian(pcm.Slice(offset, 2)) / 32768f;
                count++;
            }
        }
    }

    public void Flush()
    {
        lock (gate)
        {
            head = 0;
            count = 0;
            ready.Clear();
            up.Reset();
        }
    }

    public int Read(byte[] buffer, int offset, int length)
    {
        var frames = length / (4 * channels);
        lock (gate)
        {
            var step = (double)SoundPath.Rate / WaveFormat.SampleRate;
            while (ready.Count < frames)
            {
                var need = Math.Max(1, (int)Math.Ceiling((frames - ready.Count) * step) + 1);
                var chunk = new float[need];
                var take = Math.Min(need, count);
                for (var index = 0; index < take; index++) chunk[index] = ring[(head + index) % Capacity];
                head = (head + take) % Capacity;
                count -= take;
                up.Push(chunk, ready);
            }
            var at = offset;
            for (var frame = 0; frame < frames; frame++)
            {
                for (var channel = 0; channel < channels; channel++)
                {
                    BinaryPrimitives.WriteSingleLittleEndian(buffer.AsSpan(at, 4), ready[frame]);
                    at += 4;
                }
            }
            ready.RemoveRange(0, frames);
            Array.Clear(buffer, at, offset + length - at);
        }
        return length;
    }
}

internal sealed class SoundPath : IDisposable
{
    public const int Rate = 16000;
    private const int FrameBytes = Rate / 50 * 2;

    private readonly MMDevice captureDevice;
    private readonly MMDevice renderDevice;
    private readonly WasapiCapture capture;
    private readonly WasapiOut output;
    private readonly Playout playout;
    private readonly Resampler down;
    private readonly List<float> heard = new();
    private readonly byte[] frame = new byte[FrameBytes];
    private readonly Action<string> stopped;
    private int frameFill;
    private int closed;

    private SoundPath(MMDevice captureDevice, MMDevice renderDevice, Action<string> stopped)
    {
        this.captureDevice = captureDevice;
        this.renderDevice = renderDevice;
        this.stopped = stopped;
        capture = new WasapiCapture(captureDevice, false, 40);
        down = new Resampler(capture.WaveFormat.SampleRate, Rate);
        using (var client = renderDevice.AudioClient)
        {
            var mix = client.MixFormat;
            playout = new Playout(mix.SampleRate, mix.Channels);
        }
        output = new WasapiOut(renderDevice, AudioClientShareMode.Shared, false, 60);
    }

    public static SoundPath Open(MMDevice captureDevice, MMDevice renderDevice, Action<string> stopped)
    {
        SoundPath path;
        try
        {
            path = new SoundPath(captureDevice, renderDevice, stopped);
        }
        catch
        {
            Quietly(() => captureDevice.Dispose());
            Quietly(() => renderDevice.Dispose());
            throw;
        }
        try
        {
            path.capture.DataAvailable += path.Heard;
            path.capture.RecordingStopped += (_, ended) => path.Stopped(ended.Exception);
            path.output.PlaybackStopped += (_, ended) => path.Stopped(ended.Exception);
            path.output.Init(path.playout);
            path.capture.StartRecording();
            path.output.Play();
            return path;
        }
        catch
        {
            path.Dispose();
            throw;
        }
    }

    public string CaptureName => SoundDevices.NameOf(captureDevice);

    public string RenderName => SoundDevices.NameOf(renderDevice);

    public void Play(ReadOnlySpan<byte> pcm) => playout.Enqueue(pcm);

    public void Flush() => playout.Flush();

    private void Stopped(Exception? error)
    {
        if (Volatile.Read(ref closed) != 0) return;
        stopped(error?.Message ?? "the sound device stopped");
    }

    private void Heard(object? sender, WaveInEventArgs heardNow)
    {
        if (Volatile.Read(ref closed) != 0) return;
        var format = capture.WaveFormat;
        var bytesPerSample = format.BitsPerSample / 8;
        var frameSize = bytesPerSample * format.Channels;
        if (frameSize == 0) return;
        var frames = heardNow.BytesRecorded / frameSize;
        var mono = new float[frames];
        var data = heardNow.Buffer.AsSpan(0, frames * frameSize);
        for (var index = 0; index < frames; index++)
        {
            var sum = 0f;
            for (var channel = 0; channel < format.Channels; channel++)
            {
                sum += Sample(data.Slice(index * frameSize + channel * bytesPerSample, bytesPerSample), format.Encoding);
            }
            mono[index] = sum / format.Channels;
        }
        heard.Clear();
        down.Push(mono, heard);
        foreach (var sample in heard)
        {
            var value = (short)Math.Clamp((int)MathF.Round(sample * 32767f), short.MinValue, short.MaxValue);
            BinaryPrimitives.WriteInt16LittleEndian(frame.AsSpan(frameFill, 2), value);
            frameFill += 2;
            if (frameFill == FrameBytes)
            {
                Wire.Pcm(frame);
                frameFill = 0;
            }
        }
    }

    private static float Sample(ReadOnlySpan<byte> bytes, WaveFormatEncoding encoding)
    {
        if (encoding == WaveFormatEncoding.IeeeFloat)
        {
            return bytes.Length == 8
                ? (float)BinaryPrimitives.ReadDoubleLittleEndian(bytes)
                : BinaryPrimitives.ReadSingleLittleEndian(bytes);
        }
        return bytes.Length switch
        {
            1 => (bytes[0] - 128) / 128f,
            2 => BinaryPrimitives.ReadInt16LittleEndian(bytes) / 32768f,
            3 => ((bytes[0] | (bytes[1] << 8) | ((sbyte)bytes[2] << 16)) / 8388608f),
            4 => BinaryPrimitives.ReadInt32LittleEndian(bytes) / 2147483648f,
            _ => 0f,
        };
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref closed, 1) != 0) return;
        Quietly(() => capture.StopRecording());
        Quietly(() => output.Stop());
        Quietly(() => capture.Dispose());
        Quietly(() => output.Dispose());
        Quietly(() => captureDevice.Dispose());
        Quietly(() => renderDevice.Dispose());
    }

    private static void Quietly(Action action)
    {
        try
        {
            action();
        }
        catch (Exception error)
        {
            Wire.Log($"closing sound: {error.Message}");
        }
    }
}

internal sealed record Sound(string Id, string Name, bool Input, bool Output);

internal static class SoundDevices
{
    public const string DefaultMatch = "Hands-Free";

    public static string NameOf(MMDevice device)
    {
        try
        {
            return device.FriendlyName;
        }
        catch (Exception)
        {
            return "";
        }
    }

    public static string AdapterOf(MMDevice device)
    {
        try
        {
            var adapter = device.DeviceFriendlyName;
            return string.IsNullOrWhiteSpace(adapter) ? NameOf(device) : adapter.Trim();
        }
        catch (Exception)
        {
            return NameOf(device);
        }
    }

    public static IReadOnlyList<Sound>? List()
    {
        try
        {
            using var enumerator = new MMDeviceEnumerator();
            var hears = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var speaks = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var order = new List<string>();
            foreach (var (flow, into) in new[] { (DataFlow.Capture, hears), (DataFlow.Render, speaks) })
            {
                foreach (var device in enumerator.EnumerateAudioEndPoints(flow, DeviceState.Active))
                {
                    using (device)
                    {
                        var adapter = AdapterOf(device);
                        if (adapter.Length == 0) continue;
                        if (!hears.Contains(adapter) && !speaks.Contains(adapter)) order.Add(adapter);
                        into.Add(adapter);
                    }
                }
            }
            return order.Select(adapter => new Sound(adapter, adapter, hears.Contains(adapter), speaks.Contains(adapter))).ToList();
        }
        catch (Exception error)
        {
            Wire.Log($"listing the sound devices failed: {error.Message}");
            return null;
        }
    }

    public static MMDevice? Pick(DataFlow flow, string? wanted, string phoneName)
    {
        using var enumerator = new MMDeviceEnumerator();
        var match = string.IsNullOrWhiteSpace(wanted) ? DefaultMatch : wanted.Trim();
        MMDevice? best = null;
        var bestScore = 0;
        foreach (var device in enumerator.EnumerateAudioEndPoints(flow, DeviceState.Active))
        {
            var name = NameOf(device);
            var score = 0;
            if (string.Equals(AdapterOf(device), match, StringComparison.OrdinalIgnoreCase))
            {
                score = 3;
            }
            else if (name.Contains(match, StringComparison.OrdinalIgnoreCase))
            {
                score = phoneName.Length > 0 && name.Contains(phoneName, StringComparison.OrdinalIgnoreCase) ? 2 : 1;
            }
            if (score > bestScore)
            {
                best?.Dispose();
                best = device;
                bestScore = score;
            }
            else
            {
                device.Dispose();
            }
        }
        return best;
    }
}

internal sealed class SoundKeeper
{
    private static readonly TimeSpan Every = TimeSpan.FromMilliseconds(400);
    private static readonly TimeSpan SayMissingAfter = TimeSpan.FromSeconds(8);

    private readonly object gate = new();
    private readonly string? wantedDevice;
    private readonly string phoneName;
    private readonly bool soundOnly;
    private SoundPath? path;
    private volatile bool wanted;
    private DateTime? wantedSince;
    private bool saidMissing;

    public SoundKeeper(string? wantedDevice, string phoneName, bool soundOnly)
    {
        this.wantedDevice = wantedDevice;
        this.phoneName = phoneName;
        this.soundOnly = soundOnly;
    }

    public void Want(bool open) => wanted = open;

    public void Play(ReadOnlySpan<byte> pcm)
    {
        lock (gate) path?.Play(pcm);
    }

    public void Flush()
    {
        lock (gate) path?.Flush();
    }

    public async Task RunAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            Step();
            try
            {
                await Task.Delay(Every, stop);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
        Close();
    }

    private void Step()
    {
        if (!wanted)
        {
            wantedSince = null;
            saidMissing = false;
            Close();
            return;
        }
        lock (gate)
        {
            if (path is not null) return;
        }
        wantedSince ??= DateTime.UtcNow;
        var problem = TryOpen();
        if (problem.Length == 0)
        {
            wantedSince = null;
            saidMissing = false;
            return;
        }
        if (!saidMissing && DateTime.UtcNow - wantedSince > SayMissingAfter)
        {
            saidMissing = true;
            Wire.Error(problem, false);
        }
    }

    private string TryOpen()
    {
        var match = string.IsNullOrWhiteSpace(wantedDevice) ? SoundDevices.DefaultMatch : wantedDevice.Trim();
        MMDevice? captureDevice = null;
        MMDevice? renderDevice = null;
        try
        {
            captureDevice = SoundDevices.Pick(DataFlow.Capture, wantedDevice, phoneName);
            renderDevice = SoundDevices.Pick(DataFlow.Render, wantedDevice, phoneName);
            if (captureDevice is null || renderDevice is null)
            {
                captureDevice?.Dispose();
                renderDevice?.Dispose();
                return $"Windows shows no sound device named \"{match}\" for the phone, so the call's sound cannot reach Bluebox. " +
                    "Check under Settings, System, Sound that the phone's Hands-Free microphone and speakers are listed and not disabled." +
                    (soundOnly
                        ? " With adb control Bluebox does not hold the phone's hands-free link itself, so Windows lists them only while Phone Link (or another app) is linked to the phone for calls: link the phone there first."
                        : "");
            }
            var opened = SoundPath.Open(captureDevice, renderDevice, WhenStopped);
            lock (gate) path = opened;
            Wire.Log($"sound open: hearing \"{opened.CaptureName}\", speaking into \"{opened.RenderName}\"");
            Wire.Audio(true);
            return "";
        }
        catch (Exception error)
        {
            Wire.Log($"opening sound failed: {error.Message}");
            return $"Windows did not open the phone's \"{match}\" sound device: {error.Message.ReplaceLineEndings(" ")}";
        }
    }

    private void WhenStopped(string why)
    {
        Wire.Log($"sound stopped: {why}");
        Task.Run(Close);
    }

    public void Close()
    {
        SoundPath? closing;
        lock (gate)
        {
            closing = path;
            path = null;
        }
        if (closing is null) return;
        closing.Dispose();
        Wire.Audio(false);
    }
}

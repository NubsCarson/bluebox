using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using Windows.Devices.Bluetooth;

namespace Bluebox.Handsfree;

internal sealed record Options(string Phone, string? AudioDevice, bool Bluetooth);

internal static class Program
{
    private const string Usage = "usage: bluebox-handsfree list | run --phone <address> [--audio-device <name>] [--control none]";
    private const string SoundOnly = "This run carries sound only (--control none), so it cannot dial, answer or hang up.";
    private const string NotReady = "The hands-free bridge is not ready yet, so that command was ignored.";
    private static readonly TimeSpan ConnectWait = TimeSpan.FromSeconds(12);
    private static readonly TimeSpan ChainWait = TimeSpan.FromMilliseconds(1500);
    private const int CloseWithinMs = 6000;
    private const int CloseWithinWhenForcedMs = 3500;
    private static readonly TimeSpan ForcedWait = TimeSpan.FromMilliseconds(4500);
    private static readonly TimeSpan InterruptWait = TimeSpan.FromSeconds(9);

    private static readonly CancellationTokenSource Stop = new();
    private static readonly TaskCompletionSource Finished = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private static readonly object ChainGate = new();
    private static Task chain = Task.CompletedTask;
    private static int exitCode;
    private static int closeWithinMs = CloseWithinMs;
    private static volatile CallControl? live;
    private static volatile SoundKeeper? liveSound;
    private static bool saidBadSound;

    private static async Task<int> Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "list")
        {
            return await ListAsync();
        }
        if (args.Length >= 1 && args[0] == "run" && ParseRun(args) is { } options)
        {
            var code = 1;
            try
            {
                code = await RunAsync(options, args);
            }
            catch (Exception error)
            {
                Wire.Error($"The hands-free bridge stopped on an error: {error.Message.ReplaceLineEndings(" ")}", true);
            }
            Finished.TrySetResult();
            Environment.Exit(code);
            return code;
        }
        Console.Error.WriteLine(Usage);
        return 2;
    }

    private static Options? ParseRun(string[] args)
    {
        string? phone = null;
        string? audioDevice = null;
        var bluetooth = true;
        for (var index = 1; index < args.Length; index++)
        {
            if (index + 1 >= args.Length) return null;
            var value = args[index + 1];
            switch (args[index])
            {
                case "--phone":
                    phone = value;
                    break;
                case "--audio-device":
                    audioDevice = value;
                    break;
                case "--control" when value is "none" or "bluetooth":
                    bluetooth = value == "bluetooth";
                    break;
                default:
                    return null;
            }
            index++;
        }
        return string.IsNullOrWhiteSpace(phone) ? null : new Options(phone.Trim(), audioDevice, bluetooth);
    }

    private static async Task<int> ListAsync()
    {
        PhoneList list;
        try
        {
            list = await Phones.ListAsync();
        }
        catch (Exception error)
        {
            list = new PhoneList(
                "missing",
                Array.Empty<Phone>(),
                new[] { $"Windows did not list the phones: {error.Message.ReplaceLineEndings(" ")}" },
                Array.Empty<Block>(),
                null);
        }
        Wire.Send(writer =>
        {
            writer.WriteString("adapter", list.Adapter);
            writer.WriteStartArray("phones");
            foreach (var phone in list.Phones)
            {
                writer.WriteStartObject();
                writer.WriteString("address", phone.Address);
                writer.WriteString("name", phone.Name);
                writer.WriteBoolean("connected", phone.Connected);
                writer.WriteEndObject();
            }
            writer.WriteEndArray();
            writer.WriteStartArray("problems");
            foreach (var problem in list.Problems) writer.WriteStringValue(problem);
            writer.WriteEndArray();
            writer.WriteStartArray("blocks");
            foreach (var block in list.Blocks)
            {
                writer.WriteStartObject();
                writer.WriteString("message", block.Message);
                writer.WriteString("control", block.Control);
                writer.WriteEndObject();
            }
            writer.WriteEndArray();
            if (list.Sounds is { } sounds)
            {
                writer.WriteStartArray("sounds");
                foreach (var sound in sounds)
                {
                    writer.WriteStartObject();
                    writer.WriteString("id", sound.Id);
                    writer.WriteString("name", sound.Name);
                    writer.WriteBoolean("input", sound.Input);
                    writer.WriteBoolean("output", sound.Output);
                    writer.WriteEndObject();
                }
                writer.WriteEndArray();
            }
        });
        return 0;
    }

    private static void RequestStop(int code)
    {
        if (code != 0) Interlocked.CompareExchange(ref exitCode, code, 0);
        try
        {
            Stop.Cancel();
        }
        catch (ObjectDisposedException)
        {
        }
    }

    private static int Fatal(string message)
    {
        Wire.Error(message, true);
        return 1;
    }

    private static List<PosixSignalRegistration> HookSignals()
    {
        void Handle(PosixSignalContext context)
        {
            var forced = context.Signal is PosixSignal.SIGHUP or PosixSignal.SIGTERM;
            if (forced) Interlocked.Exchange(ref closeWithinMs, CloseWithinWhenForcedMs);
            context.Cancel = true;
            RequestStop(0);
            Finished.Task.Wait(forced ? ForcedWait : InterruptWait);
        }
        return new[] { PosixSignal.SIGINT, PosixSignal.SIGQUIT, PosixSignal.SIGHUP, PosixSignal.SIGTERM }
            .Select(signal => PosixSignalRegistration.Create(signal, Handle))
            .ToList();
    }

    private static async Task<int> RunAsync(Options options, string[] args)
    {
        if (options.Bluetooth)
        {
            if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 22000))
            {
                return Fatal(Identity.NeedsWindows11Sentence);
            }
            if (!Identity.Has())
            {
                if (Identity.WasRelaunched())
                {
                    return Fatal("Windows registered Bluebox's identity but did not give it to the hands-free bridge. Run the Bluebox installer again so that bluebox-handsfree.exe and AppxManifest.xml are from the same build.");
                }
                var refusal = await Identity.RegisterAsync();
                if (refusal.Length > 0) return Fatal(refusal);
                var relaunched = await Identity.RelaunchAsync(args);
                return relaunched == -1 ? Fatal("The hands-free bridge could not start itself again after registering its identity.") : relaunched;
            }
        }

        var signals = HookSignals();
        Wire.Broken += () => RequestStop(0);
        Identity.WatchParent(() => RequestStop(0));
        StartReader();

        var problems = new List<string>();
        if (await Phones.AdapterAsync(problems) != "on") return Fatal(problems[0]);
        using var device = await Phones.FindAsync(options.Phone);
        if (device is null)
        {
            return Fatal("That phone is not paired with this computer. Pair it under Settings, Bluetooth & devices, then choose it again in Bluebox.");
        }
        var address = Phones.FormatAddress(device.BluetoothAddress);
        var name = device.Name ?? "";
        var sound = new SoundKeeper(options.AudioDevice, name, !options.Bluetooth);
        CallControl? control = null;
        Task soundTask = Task.CompletedTask;
        Task watchTask = Task.CompletedTask;
        try
        {
            if (options.Bluetooth)
            {
                var (connected, problem) = await CallControl.ConnectAsync(device.BluetoothAddress, options.Phone, sound, Stop.Token);
                if (connected is null) return Stop.IsCancellationRequested ? exitCode : Fatal(problem);
                control = connected;
            }
            else if (!await WaitConnectedAsync(device))
            {
                return Stop.IsCancellationRequested
                    ? exitCode
                    : Fatal("The phone is not connected to this computer over Bluetooth. Keep it near with Bluetooth on; for sound only, Phone Link (or another app) must hold the phone's hands-free link.");
            }
            if (Stop.IsCancellationRequested) return exitCode;

            live = control;
            liveSound = sound;
            Wire.Ready(address, name, control?.CanDial ?? false, SoundPath.Rate);
            device.ConnectionStatusChanged += (changed, _) =>
            {
                if (changed.ConnectionStatus == BluetoothConnectionStatus.Connected || Stop.IsCancellationRequested) return;
                Wire.Error("The phone dropped its Bluetooth connection, so the hands-free bridge stopped.", true);
                RequestStop(1);
            };
            soundTask = Task.Run(() => sound.RunAsync(Stop.Token));
            if (control is not null) watchTask = Task.Run(() => control.WatchAsync(Stop.Token));

            try
            {
                await Task.Delay(Timeout.Infinite, Stop.Token);
            }
            catch (OperationCanceledException)
            {
            }
            return exitCode;
        }
        finally
        {
            RequestStop(0);
            var within = TimeSpan.FromMilliseconds(Volatile.Read(ref closeWithinMs));
            var leaving = control?.HangUpAsync(true) ?? Task.CompletedTask;
            Task pending;
            lock (ChainGate) pending = chain;
            await Task.WhenAny(Task.WhenAll(pending, leaving), Task.Delay(ChainWait));
            if (control is not null) await control.CloseAsync(within - ChainWait);
            await Task.WhenAny(Task.WhenAll(watchTask, soundTask), Task.Delay(ChainWait));
            sound.Close();
            foreach (var signal in signals) signal.Dispose();
        }
    }

    private static async Task<bool> WaitConnectedAsync(BluetoothDevice device)
    {
        var deadline = DateTime.UtcNow + ConnectWait;
        while (device.ConnectionStatus != BluetoothConnectionStatus.Connected)
        {
            if (DateTime.UtcNow > deadline || Stop.IsCancellationRequested) return false;
            try
            {
                await Task.Delay(500, Stop.Token);
            }
            catch (OperationCanceledException)
            {
                return false;
            }
        }
        return true;
    }

    private static void StartReader()
    {
        var thread = new Thread(() =>
        {
            try
            {
                using var reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
                while (!Stop.IsCancellationRequested && reader.ReadLine() is { } line)
                {
                    if (line.Trim().Length > 0) Handle(line);
                }
            }
            catch (Exception error) when (error is IOException or ObjectDisposedException or UnauthorizedAccessException)
            {
                Wire.Log($"reading commands stopped: {error.Message}");
            }
            RequestStop(0);
        })
        {
            IsBackground = true,
            Name = "commands",
        };
        thread.Start();
    }

    private static void Then(Func<Task> action)
    {
        lock (ChainGate)
        {
            chain = chain.ContinueWith(_ => Stop.IsCancellationRequested ? Task.CompletedTask : action(), TaskScheduler.Default).Unwrap();
        }
    }

    private static void Handle(string line)
    {
        string command;
        string? number = null;
        byte[]? pcm = null;
        try
        {
            using var parsed = JsonDocument.Parse(line);
            var root = parsed.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("cmd", out var named) || named.ValueKind != JsonValueKind.String)
            {
                Wire.Error("A command without a \"cmd\" name was ignored.", false);
                return;
            }
            command = named.GetString() ?? "";
            if (command == "dial" && root.TryGetProperty("number", out var dialed) && dialed.ValueKind == JsonValueKind.String)
            {
                number = dialed.GetString();
            }
            if (command == "pcm" && root.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.String)
            {
                data.TryGetBytesFromBase64(out pcm);
            }
        }
        catch (JsonException)
        {
            Wire.Error("A command that is not one JSON object on one line was ignored.", false);
            return;
        }

        if (command == "quit")
        {
            RequestStop(0);
            return;
        }
        var control = live;
        if (liveSound is not { } sound)
        {
            Wire.Error(NotReady, false);
            return;
        }
        switch (command)
        {
            case "pcm":
                if (pcm is not null)
                {
                    sound.Play(pcm);
                }
                else if (!saidBadSound)
                {
                    saidBadSound = true;
                    Wire.Error("A pcm command without base64 sound in \"data\" was ignored.", false);
                }
                break;
            case "flush":
                sound.Flush();
                break;
            case "dial":
                if (control is null) Wire.Error(SoundOnly, false);
                else if (number is null) Wire.Error("A dial command without a \"number\" was ignored.", false);
                else Then(() => control.DialAsync(number));
                break;
            case "answer":
                if (control is null) Wire.Error(SoundOnly, false);
                else Then(control.AnswerAsync);
                break;
            case "hangup":
                if (control is null) Wire.Error(SoundOnly, false);
                else Then(() => control.HangUpAsync(false));
                break;
            case "mine":
                if (control is null)
                {
                    Wire.Log("a call was marked as Bluebox's own; this run carries sound only, so it opens the call's sound and leaves ending the call to adb");
                    sound.Want(true);
                }
                else
                {
                    control.Mine();
                }
                break;
            default:
                Wire.Error($"The command \"{(command.Length > 40 ? command[..40] : command)}\" is not one the hands-free bridge knows.", false);
                break;
        }
    }
}

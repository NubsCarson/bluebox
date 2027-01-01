using System.Text.RegularExpressions;
using Windows.ApplicationModel.Calls;
using Windows.Devices.Enumeration;

namespace Bluebox.Handsfree;

internal sealed partial class CallControl
{
    private const int AccessDenied = unchecked((int)0x80070005);
    private static readonly TimeSpan LineWait = TimeSpan.FromSeconds(12);
    private static readonly TimeSpan EndWait = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan PollEvery = TimeSpan.FromSeconds(1);
    private const long MineWaitMs = 20_000;
    private const int LeavingEnds = 3;
    private const long UnseenWaitMs = 2500;

    private const string RefusedBySystem =
        "Windows refused to let Bluebox use this phone's calls. Either another app such as Phone Link already holds the phone " +
        "(unlink the phone there, then remove it under Settings, Bluetooth & devices and pair it again), " +
        "or this version of Windows keeps Bluetooth calling for Microsoft's own apps. " +
        "With an Android phone you can use adb control instead; Bluebox does not work around this refusal.";

    private const string RefusedByPerson =
        "Phone calls are switched off for apps on this computer. Allow them under Settings, Privacy & security, Phone calls, then try again.";

    [GeneratedRegex("^\\+?[0-9*#]{1,32}$")]
    private static partial Regex NumberPattern();

    private sealed class Tracked
    {
        public required PhoneCall Call { get; init; }
        public required string Id { get; init; }
        public bool Ours { get; set; }
        public bool Dialed { get; set; }
        public Task<bool>? Ending { get; set; }
        public int Ends { get; set; }
        public string? Number { get; set; }
        public string State { get; set; } = "";
    }

    private readonly PhoneLineTransportDevice transport;
    private readonly PhoneLine line;
    private readonly SoundKeeper sound;
    private readonly object gate = new();
    private readonly Dictionary<string, Tracked> calls = new();
    private readonly SemaphoreSlim refreshing = new(1, 1);
    private readonly HashSet<string> before;
    private long mineUntil;
    private string? dialPending;

    private CallControl(PhoneLineTransportDevice transport, PhoneLine line, SoundKeeper sound, HashSet<string> before)
    {
        this.transport = transport;
        this.line = line;
        this.sound = sound;
        this.before = before;
    }

    public bool CanDial => line.CanDial;

    public static async Task<(CallControl? Control, string Problem)> ConnectAsync(ulong? address, string wanted, SoundKeeper sound, CancellationToken stop)
    {
        var transports = await Phones.CallTransportsAsync();
        if (stop.IsCancellationRequested) return (null, "");
        var entry = address is { } known
            ? transports.FirstOrDefault(candidate => Phones.Carries(candidate, known))
            : transports.FirstOrDefault(candidate => Matches(candidate, wanted));
        if (entry is null)
        {
            return (null,
                "Windows does not offer this phone's calls. Pair the phone under Settings, Bluetooth & devices, allow calls when the phone asks, and keep it near and unlocked.");
        }
        PhoneLineTransportDevice? transport = null;
        var registered = false;
        try
        {
            transport = PhoneLineTransportDevice.FromId(entry.Id);
            if (transport is null) return (null, RefusedBySystem);
            var access = await transport.RequestAccessAsync();
            if (stop.IsCancellationRequested) return (null, "");
            if (access == DeviceAccessStatus.DeniedByUser) return (null, RefusedByPerson);
            if (access != DeviceAccessStatus.Allowed)
            {
                Wire.Log($"phone line access: {access}");
                return (null, RefusedBySystem);
            }
            if (!transport.IsRegistered()) transport.RegisterApp();
            registered = true;
            var connected = await transport.ConnectAsync();
            if (stop.IsCancellationRequested)
            {
                Unregister(transport);
                return (null, "");
            }
            if (!connected)
            {
                Unregister(transport);
                return (null,
                    "The phone did not take the hands-free connection. Keep it near and unlocked with Bluetooth on. " +
                    "If Phone Link is linked to this phone, unlink it there first, then remove the phone under Settings, Bluetooth & devices and pair it again.");
            }
        }
        catch (Exception error)
        {
            Wire.Log($"connecting the phone line failed: {error.Message} (0x{error.HResult:X8})");
            if (registered && transport is not null) Unregister(transport);
            return (null, error.HResult == AccessDenied || error is UnauthorizedAccessException
                ? RefusedBySystem
                : $"Windows could not connect this phone's calls: {error.Message.ReplaceLineEndings(" ")}");
        }
        try
        {
            var line = await FindLineAsync(transport, stop);
            if (stop.IsCancellationRequested)
            {
                Unregister(transport);
                return (null, "");
            }
            if (line is null)
            {
                Unregister(transport);
                return (null,
                    $"The phone connected, but Windows showed no phone line for it within {LineWait.TotalSeconds:0} seconds. Check that the phone has service and allows calls for this computer in its Bluetooth settings.");
            }
            var control = new CallControl(transport, line, sound, await CallsUpAsync(line));
            PhoneCallManager.CallStateChanged += control.OnCallStateChanged;
            return (control, "");
        }
        catch (Exception error)
        {
            Wire.Log($"finding the phone line failed: {error.Message} (0x{error.HResult:X8})");
            Unregister(transport);
            return (null, error.HResult == AccessDenied || error is UnauthorizedAccessException
                ? RefusedBySystem
                : $"Windows could not open this phone's line: {error.Message.ReplaceLineEndings(" ")}");
        }
    }

    private static bool Matches(DeviceInformation candidate, string wanted) =>
        string.Equals(candidate.Id, wanted, StringComparison.OrdinalIgnoreCase) ||
        string.Equals(candidate.Name, wanted, StringComparison.OrdinalIgnoreCase);

    private static async Task<PhoneLine?> FindLineAsync(PhoneLineTransportDevice transport, CancellationToken stop)
    {
        var found = new TaskCompletionSource<PhoneLine?>(TaskCreationOptions.RunContinuationsAsynchronously);
        var store = await PhoneCallManager.RequestStoreAsync();
        var watcher = store.RequestLineWatcher();
        async void Consider(PhoneLineWatcher sender, PhoneLineWatcherEventArgs added)
        {
            try
            {
                var candidate = await PhoneLine.FromIdAsync(added.LineId);
                if (candidate is not null && string.Equals(candidate.TransportDeviceId, transport.DeviceId, StringComparison.OrdinalIgnoreCase))
                {
                    found.TrySetResult(candidate);
                }
            }
            catch (Exception error)
            {
                Wire.Log($"reading a phone line failed: {error.Message}");
            }
        }
        watcher.LineAdded += Consider;
        watcher.LineUpdated += Consider;
        watcher.Start();
        try
        {
            return await found.Task.WaitAsync(LineWait, stop);
        }
        catch (Exception error) when (error is TimeoutException or OperationCanceledException)
        {
            return null;
        }
        finally
        {
            watcher.LineAdded -= Consider;
            watcher.LineUpdated -= Consider;
            watcher.Stop();
        }
    }

    private static async Task<HashSet<string>> CallsUpAsync(PhoneLine line)
    {
        var up = new HashSet<string>();
        try
        {
            var result = await line.GetAllActivePhoneCallsAsync();
            if (result.OperationStatus != PhoneLineOperationStatus.Succeeded) return up;
            foreach (var call in result.AllActivePhoneCalls)
            {
                if (StateOf(call) != "ended") up.Add(call.CallId);
            }
        }
        catch (Exception error)
        {
            Wire.Log($"reading the calls that were already up failed: {error.Message}");
        }
        return up;
    }

    private static void Unregister(PhoneLineTransportDevice transport)
    {
        try
        {
            transport.UnregisterApp();
        }
        catch (Exception error)
        {
            Wire.Log($"leaving the hands-free role failed: {error.Message}");
        }
    }

    public async Task WatchAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            await RefreshAsync();
            try
            {
                await Task.Delay(PollEvery, stop);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }

    private void OnCallStateChanged(object? sender, object change) => _ = RefreshAsync();

    private Task RefreshAsync() => RefreshAsync(Timeout.InfiniteTimeSpan);

    private async Task RefreshAsync(TimeSpan within)
    {
        if (!await refreshing.WaitAsync(within)) return;
        try
        {
            HashSet<string> known;
            lock (gate) known = calls.Keys.ToHashSet();
            var result = await line.GetAllActivePhoneCallsAsync().AsTask().WaitAsync(within);
            if (result.OperationStatus != PhoneLineOperationStatus.Succeeded) return;
            var seen = new HashSet<string>();
            foreach (var call in result.AllActivePhoneCalls)
            {
                seen.Add(call.CallId);
                bool tracked;
                lock (gate) tracked = calls.ContainsKey(call.CallId);
                if (!tracked && StateOf(call) == "ended") continue;
                Note(Track(call, false, null));
            }
            List<Tracked> gone;
            lock (gate) gone = calls.Values.Where(tracked => known.Contains(tracked.Id) && !seen.Contains(tracked.Id)).ToList();
            foreach (var tracked in gone) Ended(tracked);
        }
        catch (Exception error)
        {
            Wire.Log($"reading the calls failed: {error.Message}");
        }
        finally
        {
            refreshing.Release();
        }
    }

    private Tracked Track(PhoneCall call, bool ours, string? number)
    {
        Tracked tracked;
        var added = false;
        var dialed = ours;
        var state = StateOf(call);
        lock (gate)
        {
            if (!calls.TryGetValue(call.CallId, out tracked!))
            {
                tracked = new Tracked { Call = call, Id = call.CallId };
                calls[call.CallId] = tracked;
                added = true;
                if (!ours && MayClaim(tracked.Id, state))
                {
                    ours = true;
                    mineUntil = 0;
                }
                else if (!ours && IsPendingDial(tracked.Id, state))
                {
                    ours = true;
                    dialed = true;
                    number ??= dialPending;
                }
            }
            if (ours) tracked.Ours = true;
            if (dialed) tracked.Dialed = true;
            tracked.Number ??= number;
        }
        if (added)
        {
            var watched = tracked;
            call.StatusChanged += (_, _) => Note(watched);
        }
        return tracked;
    }

    private static string StateOf(PhoneCallStatus status) =>
        status switch
        {
            PhoneCallStatus.Incoming => "incoming",
            PhoneCallStatus.Dialing => "dialing",
            PhoneCallStatus.Talking or PhoneCallStatus.Held => "active",
            _ => "ended",
        };

    private static string StateOf(PhoneCall call)
    {
        try
        {
            return StateOf(call.Status);
        }
        catch (Exception)
        {
            return "ended";
        }
    }

    private bool MayClaim(string id, string state) =>
        mineUntil > Environment.TickCount64 &&
        state is "dialing" or "active" &&
        !before.Contains(id) &&
        !calls.Values.Any(tracked => tracked.Ours);

    private bool IsPendingDial(string id, string state) =>
        dialPending is not null &&
        state is "dialing" or "active" &&
        !before.Contains(id) &&
        !calls.Values.Any(tracked => tracked.Ours);

    private bool Speaks(Tracked tracked) => tracked.Ours || !calls.Values.Any(other => other.Ours);

    private static string? NumberOf(PhoneCall call)
    {
        try
        {
            var number = call.GetPhoneCallInfo()?.PhoneNumber;
            return string.IsNullOrWhiteSpace(number) ? null : number;
        }
        catch (Exception)
        {
            return null;
        }
    }

    private void Note(Tracked tracked)
    {
        var state = StateOf(tracked.Call);
        if (state == "ended")
        {
            Ended(tracked);
            return;
        }
        var number = NumberOf(tracked.Call);
        bool changed;
        bool takeSound;
        bool speaks;
        bool dialedFirst;
        lock (gate)
        {
            if (!calls.ContainsKey(tracked.Id)) return;
            tracked.Number = number ?? tracked.Number;
            changed = tracked.State != state;
            dialedFirst = tracked.Ours && tracked.Dialed && tracked.State.Length == 0 && state == "active";
            tracked.State = state;
            takeSound = changed && tracked.Ours && state == "active";
            speaks = changed && Speaks(tracked);
        }
        if (speaks && dialedFirst) Wire.Call("dialing", tracked.Number);
        if (speaks) Wire.Call(state, tracked.Number);
        if (takeSound) _ = TakeSoundAsync(tracked, false);
        UpdateSound();
    }

    private void Ended(Tracked tracked)
    {
        bool speaks;
        lock (gate) speaks = calls.Remove(tracked.Id) && Speaks(tracked);
        if (speaks) Wire.Call("ended", tracked.Number);
        UpdateSound();
    }

    private void UpdateSound()
    {
        bool open;
        lock (gate) open = calls.Values.Any(tracked => tracked.Ours && tracked.State is "dialing" or "active");
        sound.Want(open);
    }

    private async Task TakeSoundAsync(Tracked tracked, bool say)
    {
        try
        {
            if (tracked.Call.AudioDevice == PhoneCallAudioDevice.LocalDevice) return;
            var moved = await tracked.Call.ChangeAudioDeviceAsync(PhoneCallAudioDevice.LocalDevice);
            if (moved != PhoneCallOperationStatus.Succeeded)
            {
                Wire.Log($"moving the call's sound to this computer: {moved}");
                if (say) Wire.Error("The call is up, but Windows did not move its sound to this computer. Bluebox will try once more when the call connects.", false);
            }
        }
        catch (Exception error)
        {
            Wire.Log($"moving the call's sound failed: {error.Message}");
        }
    }

    public async Task DialAsync(string number)
    {
        if (!NumberPattern().IsMatch(number))
        {
            Wire.Error("That is not a phone number Bluebox can dial: it may hold only digits, *, # and a leading +.", false);
            return;
        }
        await RefreshAsync();
        bool busy;
        lock (gate) busy = calls.Count > 0;
        if (busy)
        {
            Wire.Error("The phone already has a call, so Bluebox did not dial another.", false);
            return;
        }
        if (!line.CanDial)
        {
            Wire.Error("The phone's line cannot dial right now. Check that the phone has service.", false);
            return;
        }
        try
        {
            lock (gate) dialPending = number;
            var result = await line.DialWithResultAsync(number, number);
            if (result.DialCallStatus != PhoneCallOperationStatus.Succeeded || result.DialedCall is null)
            {
                Wire.Error($"The phone did not place the call ({result.DialCallStatus}).", false);
                return;
            }
            var tracked = Track(result.DialedCall, true, number);
            Note(tracked);
            await TakeSoundAsync(tracked, true);
            UpdateSound();
        }
        catch (Exception error)
        {
            Wire.Error($"The phone did not place the call: {error.Message.ReplaceLineEndings(" ")}", false);
        }
        finally
        {
            lock (gate) dialPending = null;
        }
    }

    public async Task AnswerAsync()
    {
        Tracked? ringing;
        lock (gate) ringing = calls.Values.FirstOrDefault(tracked => tracked.State == "incoming");
        if (ringing is null)
        {
            Wire.Error("No call is ringing, so there was nothing to answer.", false);
            return;
        }
        try
        {
            var answered = await ringing.Call.AcceptIncomingAsync();
            if (answered != PhoneCallOperationStatus.Succeeded)
            {
                Wire.Error($"The phone did not answer the call ({answered}).", false);
                return;
            }
            lock (gate) ringing.Ours = true;
            await TakeSoundAsync(ringing, true);
            Note(ringing);
        }
        catch (Exception error)
        {
            Wire.Error($"The phone did not answer the call: {error.Message.ReplaceLineEndings(" ")}", false);
        }
    }

    public void Mine()
    {
        Tracked? claimed;
        lock (gate)
        {
            if (calls.Values.Any(tracked => tracked.Ours)) return;
            var up = calls.Values.Where(tracked => !before.Contains(tracked.Id) && tracked.State is "dialing" or "active").ToList();
            claimed = up.FirstOrDefault(tracked => tracked.State == "dialing") ?? up.FirstOrDefault();
            if (claimed is null) mineUntil = Environment.TickCount64 + MineWaitMs;
            else claimed.Ours = true;
        }
        if (claimed is null)
        {
            _ = RefreshAsync();
            return;
        }
        if (claimed.State == "active") _ = TakeSoundAsync(claimed, false);
        UpdateSound();
    }

    public async Task HangUpAsync(bool leaving)
    {
        List<Task<bool>> ending;
        lock (gate)
        {
            ending = calls.Values.Where(tracked => tracked.Ours).Select(tracked => End(tracked, leaving)).ToList();
        }
        if (ending.Count == 0 && !leaving) Wire.Log("no call of Bluebox's own is up, so nothing was hung up");
        await Task.WhenAll(ending);
    }

    private Task<bool> End(Tracked tracked, bool leaving)
    {
        if (tracked.Ending is { } going && (!going.IsCompleted || (leaving && (going.Result || tracked.Ends >= LeavingEnds))))
        {
            return going;
        }
        tracked.Ends++;
        return tracked.Ending = Task.Run(() => EndAsync(tracked));
    }

    private static async Task<bool> EndAsync(Tracked tracked)
    {
        try
        {
            var ended = await tracked.Call.EndAsync().AsTask().WaitAsync(EndWait);
            if (ended != PhoneCallOperationStatus.Succeeded) Wire.Log($"ending a call: {ended}");
            return ended == PhoneCallOperationStatus.Succeeded;
        }
        catch (Exception error)
        {
            Wire.Log($"ending a call failed: {error.Message}");
            return false;
        }
    }

    private static TimeSpan Left(long deadline, TimeSpan most)
    {
        var left = TimeSpan.FromMilliseconds(Math.Max(50, deadline - Environment.TickCount64));
        return left < most ? left : most;
    }

    public async Task CloseAsync(TimeSpan within)
    {
        var deadline = Environment.TickCount64 + (long)within.TotalMilliseconds;
        PhoneCallManager.CallStateChanged -= OnCallStateChanged;
        var unseenUntil = Math.Min(deadline, Environment.TickCount64 + UnseenWaitMs);
        var stillUp = true;
        try
        {
            while (true)
            {
                await RefreshAsync(Left(deadline, TimeSpan.FromSeconds(2)));
                var ending = HangUpAsync(true);
                bool unseen;
                lock (gate)
                {
                    stillUp = calls.Values.Any(tracked => tracked.Ours);
                    unseen = !stillUp && (dialPending is not null || mineUntil > Environment.TickCount64);
                }
                if (unseen ? Environment.TickCount64 >= unseenUntil : !stillUp || Environment.TickCount64 >= deadline) break;
                await Task.WhenAny(ending, Task.Delay(Left(deadline, TimeSpan.FromMilliseconds(200))));
                await Task.Delay(Left(deadline, TimeSpan.FromMilliseconds(200)));
            }
        }
        catch (Exception error)
        {
            Wire.Log($"closing the phone line failed: {error.Message}");
        }
        if (stillUp) Wire.Error("Bluebox could not confirm that the call was hung up. Look at the phone now and end the call there if it is still up.", false);
        Unregister(transport);
    }
}

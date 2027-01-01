using System.Buffers;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text.Encodings.Web;
using System.Text.Json;
using Windows.Security.Credentials.UI;

namespace Bluebox.Approve;

internal sealed record Answer(bool Approved, string Detail);

internal static class Program
{
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(45);
    private static int answered;

    private static int Main(string[] args)
    {
        Answer answer;
        try
        {
            answer = args.Length == 1 && args[0].Trim().Length > 0
                ? Ask(args[0])
                : new Answer(false, "bluebox-approve takes the question as its one argument");
        }
        catch (Exception error)
        {
            answer = new Answer(false, $"Windows could not ask: {error.Message.ReplaceLineEndings(" ")}");
        }
        Say(answer);
        return 0;
    }

    private static void Say(Answer answer)
    {
        if (Interlocked.Exchange(ref answered, 1) != 0) return;
        var buffer = new ArrayBufferWriter<byte>(128);
        using (var writer = new Utf8JsonWriter(buffer, new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
        {
            writer.WriteStartObject();
            writer.WriteBoolean("approved", answer.Approved);
            writer.WriteString("detail", answer.Detail);
            writer.WriteEndObject();
        }
        using var output = Console.OpenStandardOutput();
        output.Write(buffer.WrittenSpan);
        output.WriteByte((byte)'\n');
        output.Flush();
    }

    private static Answer Ask(string question)
    {
        if (Native.GetSystemMetrics(Native.RemoteSession) != 0)
        {
            return new Answer(false, "this is a remote session, and only a person at the computer itself can say yes");
        }
        if (!Environment.UserInteractive || !Native.ProcessIdToSessionId(Native.GetCurrentProcessId(), out var session) || session == 0)
        {
            return new Answer(false, "this program runs without a desktop, so there is nobody it can ask");
        }

        var availability = UserConsentVerifier.CheckAvailabilityAsync().AsTask().WaitAsync(Limit).GetAwaiter().GetResult();
        switch (availability)
        {
            case UserConsentVerifierAvailability.Available:
                return OnWindowThread(owner => AskHello(owner, question));
            case UserConsentVerifierAvailability.DisabledByPolicy:
                return new Answer(false, "Windows Hello is disabled by policy on this computer");
            case UserConsentVerifierAvailability.DeviceBusy:
                return new Answer(false, "Windows Hello is busy; try again in a moment");
            case UserConsentVerifierAvailability.DeviceNotPresent:
            case UserConsentVerifierAvailability.NotConfiguredForUser:
                return OnWindowThread(owner => AskPassword(owner, question));
            default:
                return new Answer(false, $"Windows Hello answered {availability}");
        }
    }

    private static Answer OnWindowThread(Func<IntPtr, Answer> ask)
    {
        var done = new TaskCompletionSource<Answer>(TaskCreationOptions.RunContinuationsAsynchronously);
        var thread = new Thread(() =>
        {
            try
            {
                using var owner = OwnerWindow.Create();
                done.TrySetResult(ask(owner.Handle));
            }
            catch (Exception error)
            {
                done.TrySetResult(new Answer(false, $"Windows could not ask: {error.Message.ReplaceLineEndings(" ")}"));
            }
        })
        {
            IsBackground = true,
            Name = "approval window",
        };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        if (done.Task.Wait(Limit + TimeSpan.FromSeconds(5))) return done.Task.Result;
        Say(new Answer(false, "nobody answered within 45 seconds"));
        Environment.Exit(0);
        return new Answer(false, "nobody answered within 45 seconds");
    }

    private static Answer AskHello(IntPtr owner, string question)
    {
        var operation = UserConsentVerifierInterop.RequestVerificationForWindowAsync(owner, question);
        var task = operation.AsTask();
        var deadline = DateTime.UtcNow + Limit;
        while (!task.IsCompleted)
        {
            if (DateTime.UtcNow > deadline)
            {
                operation.Cancel();
                return new Answer(false, "nobody answered within 45 seconds");
            }
            OwnerWindow.Pump(50);
        }
        if (task.IsFaulted || task.IsCanceled)
        {
            return new Answer(false, $"Windows Hello failed: {task.Exception?.GetBaseException().Message.ReplaceLineEndings(" ") ?? "cancelled"}");
        }
        return task.Result switch
        {
            UserConsentVerificationResult.Verified => new Answer(true, "Windows Hello"),
            UserConsentVerificationResult.Canceled => new Answer(false, "the person closed the Windows Hello window"),
            UserConsentVerificationResult.RetriesExhausted => new Answer(false, "Windows Hello did not recognise the person after several tries"),
            UserConsentVerificationResult.DisabledByPolicy => new Answer(false, "Windows Hello is disabled by policy on this computer"),
            UserConsentVerificationResult.DeviceBusy => new Answer(false, "Windows Hello is busy; try again in a moment"),
            _ => new Answer(false, $"Windows Hello answered {task.Result}"),
        };
    }

    private static Answer AskPassword(IntPtr owner, string question)
    {
        var info = new Native.CredUiInfo
        {
            Size = Marshal.SizeOf<Native.CredUiInfo>(),
            Parent = owner,
            MessageText = question,
            CaptionText = "Bluebox asks for your yes",
            Banner = IntPtr.Zero,
        };
        uint package = 0;
        var save = false;
        var shown = Native.CredUIPromptForWindowsCredentialsW(
            ref info, 0, ref package, IntPtr.Zero, 0, out var packed, out var packedSize, ref save,
            Native.EnumerateCurrentUser | Native.SecurePrompt);
        if (shown == Native.Cancelled) return new Answer(false, "the person closed the Windows password window");
        if (shown != 0) return new Answer(false, $"Windows could not show its password window ({new Win32Exception(shown).Message})");

        const int Room = 513;
        var user = Marshal.AllocHGlobal(Room * sizeof(char));
        var domain = Marshal.AllocHGlobal(Room * sizeof(char));
        var password = Marshal.AllocHGlobal(Room * sizeof(char));
        try
        {
            Native.Zero(user, Room * sizeof(char));
            Native.Zero(domain, Room * sizeof(char));
            Native.Zero(password, Room * sizeof(char));
            int userRoom = Room, domainRoom = Room, passwordRoom = Room;
            if (!Native.CredUnPackAuthenticationBufferW(Native.ProtectedCredentials, packed, packedSize, user, ref userRoom, domain, ref domainRoom, password, ref passwordRoom))
            {
                return new Answer(false, $"Windows did not hand over what was typed ({new Win32Exception(Marshal.GetLastWin32Error()).Message})");
            }
            if (Marshal.ReadInt16(password) == 0)
            {
                return new Answer(false, "this account has a blank password, which proves nothing; set a password or Windows Hello first");
            }
            var typedUser = Marshal.PtrToStringUni(user) ?? "";
            var typedDomain = Marshal.PtrToStringUni(domain) ?? "";
            var (account, realm) = Split(typedUser, typedDomain);
            if (!Native.LogonUserW(account, realm, password, Native.LogonInteractive, Native.ProviderDefault, out var token))
            {
                var code = Marshal.GetLastWin32Error();
                return new Answer(false, code == Native.LogonFailure
                    ? "the password was wrong"
                    : $"Windows did not accept the password ({new Win32Exception(code).Message})");
            }
            try
            {
                using var typed = new WindowsIdentity(token);
                using var current = WindowsIdentity.GetCurrent();
                return typed.User is { } typedUserId && current.User is { } currentUserId && typedUserId.Equals(currentUserId)
                    ? new Answer(true, "Windows password")
                    : new Answer(false, "the password belongs to another account than the one that is signed in");
            }
            finally
            {
                Native.CloseHandle(token);
            }
        }
        finally
        {
            Native.Zero(password, Room * sizeof(char));
            Native.Zero(user, Room * sizeof(char));
            Native.Zero(domain, Room * sizeof(char));
            Marshal.FreeHGlobal(password);
            Marshal.FreeHGlobal(user);
            Marshal.FreeHGlobal(domain);
            if (packed != IntPtr.Zero)
            {
                Native.Zero(packed, (int)packedSize);
                Marshal.FreeCoTaskMem(packed);
            }
        }
    }

    private static (string Account, string? Realm) Split(string user, string domain)
    {
        var slash = user.IndexOf('\\');
        if (slash > 0) return (user[(slash + 1)..], user[..slash]);
        if (user.Contains('@')) return (user, null);
        return (user, domain.Length > 0 ? domain : ".");
    }
}

internal sealed class OwnerWindow : IDisposable
{
    private const string ClassName = "BlueboxApproveOwner";
    private static readonly Native.WindowProcedure Procedure = Native.DefWindowProcW;
    private static bool registered;

    private OwnerWindow(IntPtr handle) => Handle = handle;

    public IntPtr Handle { get; }

    public static OwnerWindow Create()
    {
        var module = Native.GetModuleHandleW(null);
        if (!registered)
        {
            var windowClass = new Native.WindowClass
            {
                Size = Marshal.SizeOf<Native.WindowClass>(),
                Procedure = Marshal.GetFunctionPointerForDelegate(Procedure),
                Instance = module,
                ClassName = ClassName,
            };
            if (Native.RegisterClassExW(ref windowClass) == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
            registered = true;
        }
        var x = Native.GetSystemMetrics(Native.ScreenWidth) / 2;
        var y = Native.GetSystemMetrics(Native.ScreenHeight) / 2;
        var handle = Native.CreateWindowExW(
            Native.TopMost | Native.ToolWindow, ClassName, "Bluebox", Native.Popup,
            x, y, 1, 1, IntPtr.Zero, IntPtr.Zero, module, IntPtr.Zero);
        if (handle == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        Native.ShowWindow(handle, Native.ShowNormal);
        BringForward(handle);
        Pump(0);
        return new OwnerWindow(handle);
    }

    private static void BringForward(IntPtr handle)
    {
        var front = Native.GetForegroundWindow();
        var frontThread = front == IntPtr.Zero ? 0 : Native.GetWindowThreadProcessId(front, out _);
        var here = Native.GetCurrentThreadId();
        var attached = frontThread != 0 && frontThread != here && Native.AttachThreadInput(frontThread, here, true);
        Native.SetWindowPos(handle, Native.TopMostHandle, 0, 0, 0, 0, Native.NoMove | Native.NoSize | Native.ShowWindowFlag);
        Native.BringWindowToTop(handle);
        Native.SetForegroundWindow(handle);
        if (attached) Native.AttachThreadInput(frontThread, here, false);
    }

    public static void Pump(int waitMs)
    {
        if (waitMs > 0) Native.MsgWaitForMultipleObjectsEx(0, IntPtr.Zero, (uint)waitMs, Native.AllInput, Native.InputAvailable);
        while (Native.PeekMessageW(out var message, IntPtr.Zero, 0, 0, Native.Remove))
        {
            Native.TranslateMessage(ref message);
            Native.DispatchMessageW(ref message);
        }
    }

    public void Dispose() => Native.DestroyWindow(Handle);
}

internal static class Native
{
    public const int RemoteSession = 0x1000;
    public const int ScreenWidth = 0;
    public const int ScreenHeight = 1;
    public const uint TopMost = 0x00000008;
    public const uint ToolWindow = 0x00000080;
    public const uint Popup = 0x80000000;
    public const int ShowNormal = 1;
    public const uint NoSize = 0x0001;
    public const uint NoMove = 0x0002;
    public const uint ShowWindowFlag = 0x0040;
    public const uint Remove = 0x0001;
    public const uint AllInput = 0x04FF;
    public const uint InputAvailable = 0x0004;
    public const uint EnumerateCurrentUser = 0x200;
    public const uint SecurePrompt = 0x1000;
    public const uint ProtectedCredentials = 0x1;
    public const int Cancelled = 1223;
    public const int LogonFailure = 1326;
    public const uint LogonInteractive = 2;
    public const uint ProviderDefault = 0;
    public static readonly IntPtr TopMostHandle = new(-1);

    [UnmanagedFunctionPointer(CallingConvention.Winapi)]
    public delegate IntPtr WindowProcedure(IntPtr window, uint message, IntPtr wide, IntPtr lengthy);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct WindowClass
    {
        public int Size;
        public uint Style;
        public IntPtr Procedure;
        public int ClassExtra;
        public int WindowExtra;
        public IntPtr Instance;
        public IntPtr Icon;
        public IntPtr Cursor;
        public IntPtr Background;
        public string? MenuName;
        public string ClassName;
        public IntPtr SmallIcon;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Point
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Message
    {
        public IntPtr Window;
        public uint Id;
        public IntPtr Wide;
        public IntPtr Lengthy;
        public uint Time;
        public Point Where;
        public uint Extra;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct CredUiInfo
    {
        public int Size;
        public IntPtr Parent;
        public string MessageText;
        public string CaptionText;
        public IntPtr Banner;
    }

    [DllImport("user32.dll")]
    public static extern int GetSystemMetrics(int index);

    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentProcessId();

    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentThreadId();

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool ProcessIdToSessionId(uint process, out uint session);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr GetModuleHandleW(string? name);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool CloseHandle(IntPtr handle);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern ushort RegisterClassExW(ref WindowClass windowClass);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern IntPtr CreateWindowExW(
        uint extendedStyle, string className, string title, uint style, int x, int y, int width, int height,
        IntPtr parent, IntPtr menu, IntPtr instance, IntPtr parameter);

    [DllImport("user32.dll")]
    public static extern IntPtr DefWindowProcW(IntPtr window, uint message, IntPtr wide, IntPtr lengthy);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool DestroyWindow(IntPtr window);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool ShowWindow(IntPtr window, int command);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool BringWindowToTop(IntPtr window);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool SetForegroundWindow(IntPtr window);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool AttachThreadInput(uint from, uint to, [MarshalAs(UnmanagedType.Bool)] bool attach);

    [DllImport("user32.dll")]
    public static extern uint MsgWaitForMultipleObjectsEx(uint count, IntPtr handles, uint milliseconds, uint wakeMask, uint flags);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool PeekMessageW(out Message message, IntPtr window, uint first, uint last, uint remove);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool TranslateMessage(ref Message message);

    [DllImport("user32.dll")]
    public static extern IntPtr DispatchMessageW(ref Message message);

    [DllImport("credui.dll", CharSet = CharSet.Unicode)]
    public static extern int CredUIPromptForWindowsCredentialsW(
        ref CredUiInfo info, int authError, ref uint authPackage, IntPtr inBuffer, uint inBufferSize,
        out IntPtr outBuffer, out uint outBufferSize, [MarshalAs(UnmanagedType.Bool)] ref bool save, uint flags);

    [DllImport("credui.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool CredUnPackAuthenticationBufferW(
        uint flags, IntPtr buffer, uint bufferSize, IntPtr user, ref int userRoom, IntPtr domain, ref int domainRoom,
        IntPtr password, ref int passwordRoom);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool LogonUserW(string user, string? domain, IntPtr password, uint logonType, uint provider, out IntPtr token);

    public static void Zero(IntPtr memory, int bytes)
    {
        for (var offset = 0; offset < bytes; offset++) Marshal.WriteByte(memory, offset, 0);
    }
}

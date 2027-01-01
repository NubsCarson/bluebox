using System.Diagnostics;
using System.Runtime.InteropServices;
using Windows.Management.Deployment;

namespace Bluebox.Handsfree;

internal static class Identity
{
    public const string RelaunchedMarker = "BLUEBOX_HANDSFREE_RELAUNCHED";
    public const string ParentMarker = "BLUEBOX_HANDSFREE_PARENT";

    private const int NoPackage = 15700;
    private const int PolicyRefused = unchecked((int)0x80073CFF);
    private const int NotTrusted = unchecked((int)0x800B0109);
    private const int NoSignature = unchecked((int)0x800B0100);
    private const int BadSignature = unchecked((int)0x80073CF0);
    private const int AccessDenied = unchecked((int)0x80070005);

    private const string PackageName = "Bluebox.Handsfree";
    private const string DeveloperModeKey = @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock";
    private const string DeveloperModeValue = "AllowDevelopmentWithoutDevLicense";

    private const string DeveloperModeSentence =
        "Windows did not let Bluebox register the identity it needs to use your phone's calls. " +
        "Switch on Developer Mode under Settings, System, For developers, then try the call again. " +
        "With an Android phone you can instead use adb control, which needs no identity.";

    public const string DeveloperModeOffSentence =
        "Developer Mode is off on this computer, and Windows needs it to give Bluebox the identity for placing calls through a phone over Bluetooth. " +
        "Switch it on under Settings, System, For developers. " +
        "With an Android phone you can instead use adb control, which needs neither.";

    public const string NeedsWindows11Sentence =
        "Placing calls through a phone over Bluetooth needs Windows 11. With an Android phone you can use adb control on this computer instead, which does not.";

    public static bool MayRegister()
    {
        try
        {
            if (new PackageManager().FindPackagesForUser("", PackageName, "CN=Bluebox").Any()) return true;
        }
        catch (Exception error)
        {
            Wire.Log($"looking for Bluebox's identity failed: {error.Message}");
        }
        return DeveloperModeOn() ?? true;
    }

    private static bool? DeveloperModeOn()
    {
        try
        {
            return Microsoft.Win32.Registry.GetValue(DeveloperModeKey, DeveloperModeValue, 0) is int allowed && allowed == 1;
        }
        catch (Exception error)
        {
            Wire.Log($"reading whether Developer Mode is on failed: {error.Message}");
            return null;
        }
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetCurrentPackageFullName(ref int length, char[]? name);

    public static bool Has()
    {
        var length = 0;
        return GetCurrentPackageFullName(ref length, null) != NoPackage;
    }

    public static bool WasRelaunched() => Environment.GetEnvironmentVariable(RelaunchedMarker) == "1";

    public static async Task<string> RegisterAsync()
    {
        var root = AppContext.BaseDirectory;
        var manifest = Path.Combine(root, "AppxManifest.xml");
        if (!File.Exists(manifest))
        {
            return $"The file AppxManifest.xml is missing beside bluebox-handsfree.exe in {root}. Run the Bluebox installer again.";
        }
        try
        {
            var options = new RegisterPackageOptions
            {
                ExternalLocationUri = new Uri(root),
                DeveloperMode = true,
                ForceUpdateFromAnyVersion = true,
            };
            var result = await new PackageManager().RegisterPackageByUriAsync(new Uri(manifest), options);
            if (result.ExtendedErrorCode is { } error)
            {
                Wire.Log($"identity registration failed: {result.ErrorText} (0x{error.HResult:X8})");
                return Explain(error.HResult, result.ErrorText);
            }
            return "";
        }
        catch (Exception error)
        {
            Wire.Log($"identity registration failed: {error.Message} (0x{error.HResult:X8})");
            return Explain(error.HResult, error.Message);
        }
    }

    private static string Explain(int code, string text) =>
        code switch
        {
            PolicyRefused or NotTrusted or NoSignature or BadSignature or AccessDenied => DeveloperModeSentence,
            _ when DeveloperModeOn() == false => $"{DeveloperModeSentence} Windows said: {OneLine(text)} (0x{code:X8}).",
            _ => "Windows did not register the identity Bluebox needs for this phone's calls: " +
                $"{OneLine(text)} (0x{code:X8}). Run the Bluebox installer again; with an Android phone you can use adb control instead.",
        };

    private static string OneLine(string text)
    {
        var line = (text ?? "").ReplaceLineEndings(" ").Trim();
        if (line.Length == 0) return "Windows gave no reason";
        return line.Length > 300 ? line[..300] : line;
    }

    public static async Task<int> RelaunchAsync(string[] args)
    {
        var path = Environment.ProcessPath;
        if (path is null) return -1;
        var start = new ProcessStartInfo(path) { UseShellExecute = false };
        foreach (var arg in args) start.ArgumentList.Add(arg);
        start.Environment[RelaunchedMarker] = "1";
        start.Environment[ParentMarker] = Environment.ProcessId.ToString();
        Console.CancelKeyPress += (_, press) => press.Cancel = true;
        using var child = Process.Start(start);
        if (child is null) return -1;
        await child.WaitForExitAsync();
        return child.ExitCode;
    }

    public static void WatchParent(Action gone)
    {
        if (!int.TryParse(Environment.GetEnvironmentVariable(ParentMarker), out var parentId)) return;
        try
        {
            var parent = Process.GetProcessById(parentId);
            parent.EnableRaisingEvents = true;
            parent.Exited += (_, _) => gone();
            if (parent.HasExited) gone();
        }
        catch (Exception error) when (error is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            gone();
        }
    }
}

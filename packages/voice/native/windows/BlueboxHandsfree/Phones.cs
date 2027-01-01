using System.Globalization;
using System.Text.RegularExpressions;
using Windows.ApplicationModel.Calls;
using Windows.Devices.Bluetooth;
using Windows.Devices.Bluetooth.Rfcomm;
using Windows.Devices.Enumeration;
using Windows.Devices.Radios;

namespace Bluebox.Handsfree;

internal sealed record Phone(string Address, string Name, bool Connected);

internal sealed record Block(string Message, string Control);

internal sealed record PhoneList(
    string Adapter,
    IReadOnlyList<Phone> Phones,
    IReadOnlyList<string> Problems,
    IReadOnlyList<Block> Blocks,
    IReadOnlyList<Sound>? Sounds);

internal static partial class Phones
{
    private const uint AudioGatewayService = 0x111F;

    [GeneratedRegex("^([0-9A-Fa-f]{2})[:-]?([0-9A-Fa-f]{2})[:-]?([0-9A-Fa-f]{2})[:-]?([0-9A-Fa-f]{2})[:-]?([0-9A-Fa-f]{2})[:-]?([0-9A-Fa-f]{2})$")]
    private static partial Regex AddressPattern();

    public static string FormatAddress(ulong address)
    {
        var hex = address.ToString("X12", CultureInfo.InvariantCulture);
        return string.Join(":", Enumerable.Range(0, 6).Select(index => hex.Substring(index * 2, 2)));
    }

    public static ulong? ParseAddress(string text)
    {
        var match = AddressPattern().Match(text.Trim());
        if (!match.Success) return null;
        var hex = string.Concat(Enumerable.Range(1, 6).Select(index => match.Groups[index].Value));
        return ulong.Parse(hex, NumberStyles.HexNumber, CultureInfo.InvariantCulture);
    }

    public static string AddressHex(ulong address) => address.ToString("X12", CultureInfo.InvariantCulture);

    public static async Task<string> AdapterAsync(List<string> problems)
    {
        try
        {
            var adapter = await BluetoothAdapter.GetDefaultAsync();
            if (adapter is null)
            {
                problems.Add("This computer has no Bluetooth. Bluebox needs it to reach your phone.");
                return "missing";
            }
            var radio = await adapter.GetRadioAsync();
            if (radio is null || radio.State != RadioState.On)
            {
                problems.Add("Bluetooth is switched off. Switch it on under Settings, Bluetooth & devices.");
                return "off";
            }
            return "on";
        }
        catch (Exception error)
        {
            Wire.Log($"reading the Bluetooth adapter failed: {error.Message}");
            problems.Add("Windows did not say whether Bluetooth is on. Check Settings, Bluetooth & devices.");
            return "missing";
        }
    }

    public static async Task<IReadOnlyList<DeviceInformation>> CallTransportsAsync()
    {
        try
        {
            var selector = PhoneLineTransportDevice.GetDeviceSelector(PhoneLineTransport.Bluetooth);
            return await DeviceInformation.FindAllAsync(selector);
        }
        catch (Exception error)
        {
            Wire.Log($"listing the phone call devices failed: {error.Message}");
            return Array.Empty<DeviceInformation>();
        }
    }

    public static bool Carries(DeviceInformation transport, ulong address) =>
        transport.Id.Contains(AddressHex(address), StringComparison.OrdinalIgnoreCase);

    private static async Task<bool> OffersCallsAsync(BluetoothDevice device)
    {
        try
        {
            var service = RfcommServiceId.FromShortId(AudioGatewayService);
            var found = await device.GetRfcommServicesForIdAsync(service, BluetoothCacheMode.Cached);
            return found.Error == BluetoothError.Success && found.Services.Count > 0;
        }
        catch (Exception error)
        {
            Wire.Log($"asking {device.Name} for its services failed: {error.Message}");
            return false;
        }
    }

    public static async Task<PhoneList> ListAsync()
    {
        var problems = new List<string>();
        var phones = new List<Phone>();
        var blocks = new List<Block>();
        var sounds = SoundDevices.List();
        var adapter = await AdapterAsync(problems);
        if (adapter == "missing") return new PhoneList(adapter, phones, problems, blocks, sounds);
        try
        {
            var transports = await CallTransportsAsync();
            var paired = await DeviceInformation.FindAllAsync(BluetoothDevice.GetDeviceSelectorFromPairingState(true));
            foreach (var entry in paired)
            {
                using var device = await BluetoothDevice.FromIdAsync(entry.Id);
                if (device is null) continue;
                var offers = transports.Any(transport => Carries(transport, device.BluetoothAddress)) || await OffersCallsAsync(device);
                if (!offers) continue;
                var name = string.IsNullOrWhiteSpace(device.Name) ? entry.Name : device.Name;
                phones.Add(new Phone(FormatAddress(device.BluetoothAddress), name, device.ConnectionStatus == BluetoothConnectionStatus.Connected));
            }
        }
        catch (Exception error)
        {
            Wire.Log($"listing paired phones failed: {error.Message}");
            problems.Add("Windows did not list the paired Bluetooth devices. Check Settings, Privacy & security, Bluetooth.");
        }
        if (phones.Count == 0 && problems.Count == 0)
        {
            problems.Add("No paired phone offers its calls over Bluetooth. Pair your phone under Settings, Bluetooth & devices, and allow calls when the phone asks.");
        }
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 22000))
        {
            blocks.Add(new Block(Identity.NeedsWindows11Sentence, "bluetooth"));
        }
        else if (!Identity.Has() && !Identity.MayRegister())
        {
            blocks.Add(new Block(Identity.DeveloperModeOffSentence, "bluetooth"));
        }
        problems.AddRange(blocks.Select(block => block.Message));
        return new PhoneList(adapter, phones, problems, blocks, sounds);
    }

    public static async Task<BluetoothDevice?> FindAsync(string wanted)
    {
        if (ParseAddress(wanted) is { } address)
        {
            return await BluetoothDevice.FromBluetoothAddressAsync(address);
        }
        var paired = await DeviceInformation.FindAllAsync(BluetoothDevice.GetDeviceSelectorFromPairingState(true));
        foreach (var entry in paired)
        {
            if (!string.Equals(entry.Id, wanted, StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(entry.Name, wanted, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }
            return await BluetoothDevice.FromIdAsync(entry.Id);
        }
        return null;
    }
}

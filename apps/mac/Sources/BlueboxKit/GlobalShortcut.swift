import AppKit
import Carbon.HIToolbox

public struct Shortcut: Codable, Equatable, Sendable {
    public let letter: String
    public let key: Int
    private let held: UInt

    public var holding: NSEvent.ModifierFlags { NSEvent.ModifierFlags(rawValue: held) }

    public init(letter: String, key: Int, holding: NSEvent.ModifierFlags) {
        self.letter = letter
        self.key = key
        held = holding.intersection([.control, .option, .shift, .command]).rawValue
    }

    /// Nil for a key that is needed for writing: without Command, Control or Option it would be gone in every app.
    public init?(_ press: NSEvent) {
        let holding = press.modifierFlags.intersection([.control, .option, .shift, .command])
        guard !holding.intersection([.control, .option, .command]).isEmpty, let letter = Shortcut.name(of: Int(press.keyCode), press.charactersIgnoringModifiers) else { return nil }
        self.init(letter: letter, key: Int(press.keyCode), holding: holding)
    }

    private static func name(of key: Int, _ typed: String?) -> String? {
        let named = [kVK_Space: "Space", kVK_Return: "Return", kVK_Tab: "Tab", kVK_Delete: "Delete", kVK_LeftArrow: "←", kVK_RightArrow: "→", kVK_UpArrow: "↑", kVK_DownArrow: "↓"]
        if let name = named[key] { return name }
        guard let letter = typed?.uppercased().trimmingCharacters(in: .whitespacesAndNewlines), letter.count == 1, letter.unicodeScalars.allSatisfy({ $0.value > 32 && $0.value < 0xF700 }) else { return nil }
        return letter
    }

    public static let usual = Shortcut(letter: "Space", key: kVK_Space, holding: .option)
    /// Offered one after the other when another app has the usual one.
    static let spares = [NSEvent.ModifierFlags([.control, .option]), [.option, .shift], [.control, .shift], [.control, .option, .shift]].map { Shortcut(letter: "Space", key: kVK_Space, holding: $0) }

    /// The one to offer in place of `taken`.
    public static func spare(for taken: Shortcut, isFree: (Shortcut) -> Bool) -> Shortcut? { ([usual] + spares).first { $0 != taken && isFree($0) } }

    private static let signs: [(flag: NSEvent.ModifierFlags, sign: String, carbon: Int)] = [
        (.control, "⌃", controlKey), (.option, "⌥", optionKey), (.shift, "⇧", shiftKey), (.command, "⌘", cmdKey),
    ]

    /// One word for each key that is pressed.
    public var keys: [String] { Shortcut.signs.filter { holding.contains($0.flag) }.map(\.sign) + [letter] }

    /// As it stands in a menu: ⌥Space
    public var words: String { keys.joined() }

    /// Option Space, for a sentence or a screen reader.
    public var spoken: String {
        let names = ["⌃": "Control", "⌥": "Option", "⇧": "Shift", "⌘": "Command"]
        return keys.map { names[$0] ?? $0 }.joined(separator: " ")
    }

    var carbonModifiers: UInt32 { Shortcut.signs.filter { holding.contains($0.flag) }.reduce(0) { $0 | UInt32($1.carbon) } }
}

/// One shortcut that works in every app and needs no permission. It ends with this object.
@MainActor
public final class GlobalShortcut {
    private nonisolated(unsafe) var hotKey: EventHotKeyRef?
    private nonisolated(unsafe) var handler: EventHandlerRef?
    private let press: @MainActor () -> Void
    let id: EventHotKeyID

    private static let signature: OSType = 0x426C_7565
    private static var count: UInt32 = 0

    /// False when another app holds these keys for itself. An app that would share them can't be seen.
    public static func isFree(_ shortcut: Shortcut) -> Bool {
        var key: EventHotKeyRef?
        let answer = RegisterEventHotKey(UInt32(shortcut.key), shortcut.carbonModifiers, EventHotKeyID(signature: signature, id: 0), GetApplicationEventTarget(), OptionBits(kEventHotKeyExclusive), &key)
        if let key { UnregisterEventHotKey(key) }
        return answer == noErr
    }

    /// Nil when macOS does not give this shortcut away.
    public init?(_ shortcut: Shortcut = .usual, press: @escaping @MainActor () -> Void) {
        self.press = press
        GlobalShortcut.count += 1
        id = EventHotKeyID(signature: GlobalShortcut.signature, id: GlobalShortcut.count)
        var pressed = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let installed = InstallEventHandler(GetApplicationEventTarget(), { _, event, owner in
            guard let event, let owner else { return OSStatus(eventNotHandledErr) }
            var id = EventHotKeyID()
            let status = GetEventParameter(
                event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &id
            )
            guard status == noErr else { return status }
            let number = id.id
            return MainActor.assumeIsolated { Unmanaged<GlobalShortcut>.fromOpaque(owner).takeUnretainedValue().wasPressed(number) }
        }, 1, &pressed, Unmanaged.passUnretained(self).toOpaque(), &handler)
        guard installed == noErr else { return nil }
        guard RegisterEventHotKey(UInt32(shortcut.key), shortcut.carbonModifiers, id, GetApplicationEventTarget(), 0, &hotKey) == noErr else { return nil }
    }

    deinit {
        if let hotKey { UnregisterEventHotKey(hotKey) }
        if let handler { RemoveEventHandler(handler) }
    }

    private func wasPressed(_ number: UInt32) -> OSStatus {
        guard number == id.id else { return OSStatus(eventNotHandledErr) }
        press()
        return noErr
    }
}

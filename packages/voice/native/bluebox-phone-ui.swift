import AppKit
import ApplicationServices
import Foundation

private let helperVersion = 2

private let allowedBundleIds: Set<String> = [
    "com.apple.mobilephone",
    "com.apple.FaceTime",
    "com.apple.notificationcenterui",
]

private let callLabels: [String] = [
    "call",
    "click to call",
    "accept",
    "answer",
    "facetime audio",
    "dial",
]

private let endLabels: [String] = [
    "end",
    "end call",
    "hang up",
    "leave",
    "decline",
]

private let clickToCallText = "click to call"

private let closeLabels: Set<String> = [
    "close",
    "cancel",
    "dismiss",
    "clear",
    "x",
]

private let settingsPaneUrls: [String: String] = [
    "accessibility": "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
    "contacts": "x-apple.systempreferences:com.apple.preference.security?Privacy_Contacts",
    "microphone": "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
    "audio": "x-apple.systempreferences:com.apple.preference.security?Privacy_AudioCapture",
    "screen": "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
]

private func emitJson(_ object: Any, exitCode: Int32 = 0) -> Never {
    if let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
       let text = String(data: data, encoding: .utf8) {
        print(text)
    } else {
        print("{\"ok\":false,\"error\":\"serialization_failed\"}")
    }
    exit(exitCode)
}

private func axString(_ element: AXUIElement, _ attr: String) -> String {
    var value: CFTypeRef?
    let err = AXUIElementCopyAttributeValue(element, attr as CFString, &value)
    guard err == .success, let str = value as? String else { return "" }
    return str.trimmingCharacters(in: .whitespacesAndNewlines)
}

private func axChildren(_ element: AXUIElement) -> [AXUIElement] {
    var value: CFTypeRef?
    let err = AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &value)
    guard err == .success, let arr = value as? [AXUIElement] else { return [] }
    return arr
}

private struct ButtonCandidate {
    let element: AXUIElement
    let bundleId: String
    let appName: String
    let title: String
    let description: String
    let help: String
    let identifier: String
    let inCallBanner: Bool
    let clickToCall: Bool

    var json: [String: Any] {
        [
            "bundleId": bundleId,
            "appName": appName,
            "title": title,
            "description": description,
            "help": help,
            "identifier": identifier,
            "inCallBanner": inCallBanner,
            "clickToCall": clickToCall,
        ]
    }
}

private func collectWindowButtons(
    root: AXUIElement,
    bundleId: String,
    appName: String,
    maxNodes: Int = 600
) -> [ButtonCandidate] {
    var queue: [AXUIElement] = [root]
    var visited = 0
    var staticTexts: [String] = []
    var rawButtons: [(AXUIElement, String, String, String, String)] = []

    while !queue.isEmpty && visited < maxNodes {
        let current = queue.removeFirst()
        visited += 1
        let role = axString(current, kAXRoleAttribute)
        if role == kAXStaticTextRole {
            let val = axString(current, kAXValueAttribute)
            if !val.isEmpty { staticTexts.append(val.lowercased()) }
        } else if role == kAXButtonRole {
            let title = axString(current, kAXTitleAttribute)
            let desc = axString(current, kAXDescriptionAttribute)
            let help = axString(current, kAXHelpAttribute)
            let ident = axString(current, kAXIdentifierAttribute)
            rawButtons.append((current, title, desc, help, ident))
        }
        let children = axChildren(current)
        if !children.isEmpty {
            queue.append(contentsOf: children)
        }
    }

    let isNotificationCenter = bundleId == "com.apple.notificationcenterui"
    let bannerMentionsCall = staticTexts.contains {
        $0.contains("click to call") || $0.contains("incoming call") || $0.contains("facetime") || $0.contains("calling")
    }

    let bannerAsksToCall = isNotificationCenter && staticTexts.contains { $0.contains(clickToCallText) }

    return rawButtons.map { (el, title, desc, help, ident) in
        ButtonCandidate(
            element: el,
            bundleId: bundleId,
            appName: appName,
            title: title,
            description: desc,
            help: help,
            identifier: ident,
            inCallBanner: isNotificationCenter && bannerMentionsCall,
            clickToCall: bannerAsksToCall
        )
    }
}

private func runningTelephonyApps() -> [NSRunningApplication] {
    NSWorkspace.shared.runningApplications.filter { app in
        guard let bid = app.bundleIdentifier else { return false }
        return allowedBundleIds.contains(bid)
    }
}

private func inspectAllButtons() -> ([String: Any], [ButtonCandidate]) {
    let apps = runningTelephonyApps()
    var appSummaries: [[String: Any]] = []
    var buttons: [ButtonCandidate] = []
    for app in apps {
        let bid = app.bundleIdentifier ?? ""
        let name = app.localizedName ?? bid
        let axApp = AXUIElementCreateApplication(app.processIdentifier)
        var windowsRef: CFTypeRef?
        let winErr = AXUIElementCopyAttributeValue(axApp, kAXWindowsAttribute as CFString, &windowsRef)
        let windows = (winErr == .success ? (windowsRef as? [AXUIElement]) : nil) ?? []
        for win in windows {
            buttons.append(contentsOf: collectWindowButtons(root: win, bundleId: bid, appName: name))
        }
        appSummaries.append([
            "bundleId": bid,
            "name": name,
            "pid": Int(app.processIdentifier),
            "windowCount": windows.count,
        ])
    }
    return (
        [
            "trusted": AXIsProcessTrusted(),
            "bundlePath": Bundle.main.bundlePath,
            "bundleId": Bundle.main.bundleIdentifier ?? "",
            "apps": appSummaries,
            "buttons": buttons.map { $0.json },
        ],
        buttons
    )
}

private func isCloseLike(_ candidate: ButtonCandidate) -> Bool {
    let fields = [candidate.title, candidate.description, candidate.help, candidate.identifier]
        .map { $0.lowercased() }
        .filter { !$0.isEmpty }
    return fields.contains { f in closeLabels.contains(f) || f.contains("close") || f.contains("dismiss") || f.contains("cancel") }
}

private func mentionsClickToCall(_ element: AXUIElement, maxNodes: Int = 200) -> Bool {
    var queue: [AXUIElement] = [element]
    var visited = 0
    while !queue.isEmpty && visited < maxNodes {
        let current = queue.removeFirst()
        visited += 1
        let texts = [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute].map { axString(current, $0).lowercased() }
        if texts.contains(where: { $0.contains(clickToCallText) }) { return true }
        queue.append(contentsOf: axChildren(current))
    }
    return false
}

private func closeAction(of element: AXUIElement) -> String? {
    var names: CFArray?
    guard AXUIElementCopyActionNames(element, &names) == .success, let actions = names as? [String] else { return nil }
    return actions.first { $0.lowercased().hasPrefix("name:close") }
}

private func callBannerWindows() -> [AXUIElement] {
    runningTelephonyApps()
        .filter { $0.bundleIdentifier == "com.apple.notificationcenterui" }
        .flatMap { app -> [AXUIElement] in
            var windowsRef: CFTypeRef?
            let axApp = AXUIElementCreateApplication(app.processIdentifier)
            guard AXUIElementCopyAttributeValue(axApp, kAXWindowsAttribute as CFString, &windowsRef) == .success else { return [] }
            return (windowsRef as? [AXUIElement]) ?? []
        }
        .filter { mentionsClickToCall($0, maxNodes: 600) }
}

private func closeCallBanner(in window: AXUIElement) -> Bool {
    var queue: [AXUIElement] = [window]
    var target: (AXUIElement, String)?
    while !queue.isEmpty {
        let current = queue.removeFirst()
        guard mentionsClickToCall(current) else { continue }
        if let action = closeAction(of: current) { target = (current, action) }
        queue.append(contentsOf: axChildren(current))
    }
    guard let (element, action) = target else { return false }
    return AXUIElementPerformAction(element, action as CFString) == .success
}

private func dismissCallBanner() -> Never {
    let windows = callBannerWindows()
    if windows.isEmpty {
        emitJson(["ok": false, "trusted": true, "error": "button_not_found", "action": "dismiss"], exitCode: 4)
    }
    let closed = windows.filter { closeCallBanner(in: $0) }.count == windows.count
    for _ in 0..<10 where closed && !callBannerWindows().isEmpty {
        usleep(100_000)
    }
    let gone = closed && callBannerWindows().isEmpty
    emitJson(
        gone
            ? ["ok": true, "action": "dismiss"]
            : ["ok": false, "trusted": true, "error": "banner_not_closed", "action": "dismiss"],
        exitCode: gone ? 0 : 5
    )
}

private func matchesWordBoundary(_ field: String, target: String) -> Bool {
    if field == target || field.hasPrefix(target + " ") || field.hasSuffix(" " + target) {
        return true
    }
    return field.contains(" " + target + " ")
}

private func matchesAction(_ candidate: ButtonCandidate, targets: [String], allowBannerFallback: Bool) -> Bool {
    if isCloseLike(candidate) { return false }
    let fields = [candidate.title, candidate.description, candidate.help, candidate.identifier]
        .map { $0.lowercased() }
        .filter { !$0.isEmpty }
    for field in fields {
        for target in targets {
            if matchesWordBoundary(field, target: target) {
                return true
            }
        }
    }
    if allowBannerFallback && candidate.inCallBanner {
        return true
    }
    return false
}

private func openSystemSettingsPane(_ pane: String) -> Bool {
    guard let rawUrl = settingsPaneUrls[pane.lowercased()], let url = URL(string: rawUrl) else {
        return false
    }
    return NSWorkspace.shared.open(url)
}

private func main() {
    let args = Array(CommandLine.arguments.dropFirst())
    let sub = args.first ?? "doctor"

    if sub == "--help" || sub == "-h" {
        print("Usage: bluebox-phone-ui <doctor|setup|open-pane <accessibility|contacts|microphone|audio>|status|press --action call|end|dismiss>")
        exit(0)
    }

    if sub == "open-pane" {
        let pane = args.count >= 2 ? args[1] : "accessibility"
        let opened = openSystemSettingsPane(pane)
        emitJson([
            "ok": opened,
            "pane": pane,
            "url": settingsPaneUrls[pane.lowercased()] ?? "",
        ], exitCode: opened ? 0 : 2)
    }

    if sub == "setup" {
        let promptKey = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
        let trusted = AXIsProcessTrustedWithOptions([promptKey: true] as CFDictionary)
        let opened = trusted ? false : openSystemSettingsPane("accessibility")
        emitJson([
            "ok": true,
            "trusted": trusted,
            "openedSettings": opened,
            "bundlePath": Bundle.main.bundlePath,
            "bundleId": Bundle.main.bundleIdentifier ?? "",
            "hint": trusted
                ? "BlueboxHelper already has Accessibility permission."
                : "Toggle BlueboxHelper ON in System Settings -> Privacy & Security -> Accessibility.",
        ])
    }

    let trusted = AXIsProcessTrusted()
    if sub == "doctor" {
        let apps = runningTelephonyApps().map { app in
            [
                "bundleId": app.bundleIdentifier ?? "",
                "name": app.localizedName ?? "",
                "pid": Int(app.processIdentifier),
            ] as [String: Any]
        }
        emitJson([
            "ok": true,
            "version": helperVersion,
            "trusted": trusted,
            "bundlePath": Bundle.main.bundlePath,
            "bundleId": Bundle.main.bundleIdentifier ?? "",
            "scopedBundleIds": Array(allowedBundleIds).sorted(),
            "runningApps": apps,
            "hint": trusted
                ? "Accessibility granted; non-activating AXPress ready for NotificationCenter, Phone, and FaceTime."
                : "Run 'bluebox setup --open accessibility' to enable BlueboxHelper in System Settings -> Privacy & Security -> Accessibility.",
        ])
    }

    if !trusted {
        emitJson(
            [
                "ok": false,
                "trusted": false,
                "error": "accessibility_not_granted",
                "bundlePath": Bundle.main.bundlePath,
                "hint": "Run 'bluebox setup --open accessibility' to toggle BlueboxHelper ON, or click Call/End manually.",
            ],
            exitCode: 3
        )
    }

    let (summary, buttons) = inspectAllButtons()
    if sub == "status" {
        var payload = summary
        payload["ok"] = true
        emitJson(payload)
    }

    if sub == "press" {
        var action = ""
        if let idx = args.firstIndex(of: "--action"), idx + 1 < args.count {
            action = args[idx + 1].lowercased()
        } else if args.count >= 2 {
            action = args[1].lowercased()
        }
        if action == "dismiss" {
            dismissCallBanner()
        }
        let targets: [String]
        let allowBannerFallback: Bool
        switch action {
        case "call", "dial":
            targets = callLabels
            allowBannerFallback = true
        case "end", "hangup":
            targets = endLabels
            allowBannerFallback = false
        default:
            emitJson(["ok": false, "error": "invalid_action", "hint": "Use --action call, --action end or --action dismiss"], exitCode: 2)
        }

        let match =
            buttons.first(where: { matchesAction($0, targets: targets, allowBannerFallback: false) })
            ?? (allowBannerFallback ? buttons.first(where: { matchesAction($0, targets: targets, allowBannerFallback: true) }) : nil)

        guard let target = match else {
            emitJson(
                [
                    "ok": false,
                    "trusted": true,
                    "error": "button_not_found",
                    "action": action,
                    "visibleButtons": buttons.map { $0.json },
                ],
                exitCode: 4
            )
        }

        let err = AXUIElementPerformAction(target.element, kAXPressAction as CFString)
        if err == .success {
            emitJson([
                "ok": true,
                "action": action,
                "pressed": target.json,
                "backgroundAXPress": true,
            ])
        } else {
            emitJson(
                [
                    "ok": false,
                    "action": action,
                    "error": "ax_press_failed",
                    "axError": Int(err.rawValue),
                    "target": target.json,
                ],
                exitCode: 5
            )
        }
    }

    emitJson(["ok": false, "error": "unknown_subcommand", "subcommand": sub], exitCode: 2)
}

main()

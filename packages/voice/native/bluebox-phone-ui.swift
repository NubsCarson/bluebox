import AppKit
import ApplicationServices
import Foundation

private let allowedBundleIds: Set<String> = [
    "com.apple.mobilephone",
    "com.apple.FaceTime",
]

private let callLabels: [String] = [
    "call",
    "audio",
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
    let identifier: String

    var searchText: String {
        [title, description, identifier]
            .filter { !$0.isEmpty }
            .joined(separator: " ")
            .lowercased()
    }

    var json: [String: Any] {
        [
            "bundleId": bundleId,
            "appName": appName,
            "title": title,
            "description": description,
            "identifier": identifier,
        ]
    }
}

private func collectButtons(
    root: AXUIElement,
    bundleId: String,
    appName: String,
    maxNodes: Int = 400
) -> [ButtonCandidate] {
    var queue: [AXUIElement] = [root]
    var visited = 0
    var results: [ButtonCandidate] = []
    while !queue.isEmpty && visited < maxNodes {
        let current = queue.removeFirst()
        visited += 1
        let role = axString(current, kAXRoleAttribute)
        if role == kAXButtonRole {
            let title = axString(current, kAXTitleAttribute)
            let desc = axString(current, kAXDescriptionAttribute)
            let ident = axString(current, kAXIdentifierAttribute)
            if !title.isEmpty || !desc.isEmpty || !ident.isEmpty {
                results.append(
                    ButtonCandidate(
                        element: current,
                        bundleId: bundleId,
                        appName: appName,
                        title: title,
                        description: desc,
                        identifier: ident
                    )
                )
            }
        }
        let children = axChildren(current)
        if !children.isEmpty {
            queue.append(contentsOf: children)
        }
    }
    return results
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
            buttons.append(contentsOf: collectButtons(root: win, bundleId: bid, appName: name))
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
            "apps": appSummaries,
            "buttons": buttons.map { $0.json },
        ],
        buttons
    )
}

private func matchesAction(_ candidate: ButtonCandidate, targets: [String]) -> Bool {
    let titleLower = candidate.title.lowercased()
    let descLower = candidate.description.lowercased()
    for target in targets {
        if titleLower == target || descLower == target {
            return true
        }
        if titleLower.hasPrefix(target + " ") || descLower.hasPrefix(target + " ") {
            return true
        }
    }
    return false
}

private func main() {
    let args = Array(CommandLine.arguments.dropFirst())
    let sub = args.first ?? "doctor"

    if sub == "--help" || sub == "-h" {
        print("Usage: bluebox-phone-ui <doctor|status|press --action call|end>")
        exit(0)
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
            "trusted": trusted,
            "scopedBundleIds": Array(allowedBundleIds).sorted(),
            "runningApps": apps,
            "hint": trusted
                ? "Accessibility granted; non-activating AXPress ready for Phone/FaceTime."
                : "Grant Accessibility in System Settings -> Privacy & Security -> Accessibility for hands-free Call/End press.",
        ])
    }

    if !trusted {
        emitJson(
            [
                "ok": false,
                "trusted": false,
                "error": "accessibility_not_granted",
                "hint": "Enable Accessibility for your terminal/Bluebox in System Settings -> Privacy & Security -> Accessibility, or click Call/End manually.",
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
        let targets: [String]
        switch action {
        case "call", "dial":
            targets = callLabels
        case "end", "hangup":
            targets = endLabels
        default:
            emitJson(["ok": false, "error": "invalid_action", "hint": "Use --action call or --action end"], exitCode: 2)
        }

        guard let match = buttons.first(where: { matchesAction($0, targets: targets) }) else {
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

        let err = AXUIElementPerformAction(match.element, kAXPressAction as CFString)
        if err == .success {
            emitJson([
                "ok": true,
                "action": action,
                "pressed": match.json,
                "backgroundAXPress": true,
            ])
        } else {
            emitJson(
                [
                    "ok": false,
                    "action": action,
                    "error": "ax_press_failed",
                    "axError": Int(err.rawValue),
                    "target": match.json,
                ],
                exitCode: 5
            )
        }
    }

    emitJson(["ok": false, "error": "unknown_subcommand", "subcommand": sub], exitCode: 2)
}

main()

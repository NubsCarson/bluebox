// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / The Call window of the Mac is pressed only for the number of this call, and waits no longer than a minute"
import AppKit
import ApplicationServices
import Contacts
import CoreAudio
import CoreWLAN
import Foundation

private let helperVersion = 8

private let notificationCenter = "com.apple.notificationcenterui"

private let phoneApps: Set<String> = [
    "com.apple.mobilephone",
    "com.apple.FaceTime",
]

private let allowedBundleIds = phoneApps.union([notificationCenter])

private let telephony = "/System/Library/PrivateFrameworks/TelephonyUtilities.framework"
private let continuityWords = "/System/Library/PrivateFrameworks/CMContinuityCaptureCore.framework/Versions/A/Resources/Localizable.loctable"
private let bannerWords = "/System/iOSSupport/System/Library/PrivateFrameworks/FaceTimeNotificationUI.framework/Versions/A/Resources/Localizable.loctable"
private let secondsForTheFacts = 1.0
private let phoneKeys = Array("123456789*0#")
private let mostKeysAtOnce = 12
private let pauseBehindAKey: useconds_t = 250_000
private let pauseOfAComma: useconds_t = 500_000
private let looksUntilTheKeypadIsThere = 20
private let pauseBetweenLooks: useconds_t = 100_000

private enum Trouble: String {
    case notReached = "NotReached"
    case noDirectLink = "NoDirectLink"
    case onAnotherCall = "OnAnotherCall"
    case otherAccount = "OtherAccount"
    case notAllowed = "NotAllowed"
}

private let troubleKeys: [(String, Trouble)] = [
    ("ALERT_RELAY_FAILED_LEARN_MORE_GUIDANCE_MESSAGE", .notReached),
    ("ALERT_RELAY_FAILED_NO_REMOTE_NETWORK_MESSAGE", .noDirectLink),
    ("ALERT_THUMPER_FAILED_", .noDirectLink),
    ("ALERT_HOST_DEVICE_BUSY_MESSAGE", .onAnotherCall),
    ("ALERT_CLIENT_DEVICE_BUSY_MESSAGE", .onAnotherCall),
    ("ALERT_RELAY_FAILED_RELAY_DEVICE_UNAVAILABLE_ACCOUNTS_MESSAGE", .otherAccount),
    ("ALERT_RELAY_FAILED_RELAY_DEVICE_UNAVAILABLE_ENABLE_MESSAGE", .notAllowed),
]
private let mostPartsOfAnAlert = 14
private let titleBarButtons: Set<String> = [kAXCloseButtonSubrole, kAXMinimizeButtonSubrole, kAXZoomButtonSubrole, "AXFullScreenButton", kAXToolbarButtonSubrole]

private let callLabels: Set<String> = [
    "call", "click to call", "dial",
    "anrufen", "appeler", "llamar", "chiama", "ligar", "chamar", "bel", "bellen", "ring", "ring upp", "ring op", "ring opp", "soita",
    "zadzwoń", "połącz", "позвонить", "вызвать", "зателефонувати", "подзвонити", "ara", "発信", "電話をかける", "拨打", "撥打", "呼叫", "통화", "전화", "전화 걸기",
]

private let endLabels: [String] = [
    "end",
    "end call",
    "hang up",
    "leave",
    "decline",
    "beenden", "auflegen", "raccrocher", "terminer", "colgar", "finalizar", "termina", "riaggancia", "encerrar", "desligar", "terminar", "hang op", "ophangen", "beëindig",
    "avsluta", "lägg på", "afslut", "læg på", "avslutt", "legg på", "lopeta", "zakończ", "rozłącz", "завершить", "завершити", "bitir", "sonlandır",
    "終了", "通話を終了", "结束", "挂断", "結束", "掛斷", "종료", "통화 종료",
]

private let clickToCallText = "click to call"
private let callPopUpMark = "facetime_notification"
private let stackingIdentifier = "AXStackingIdentifier"
private let directionMarks: Set<UInt32> = Set(0x202A...0x202E).union(0x2066...0x2069)
private let somebodyIsCallingLabels: [String] = [
    "accept", "answer", "decline",
    "annehmen", "ablehnen", "accepter", "répondre", "refuser", "aceptar", "contestar", "responder", "rechazar", "accetta", "rispondi", "rifiuta", "aceitar", "atender", "recusar", "rejeitar",
    "accepteer", "neem op", "opnemen", "weiger", "weigeren", "svara", "acceptera", "avvisa", "avböj", "besvar", "accepter", "afvis", "svar", "godta", "avvis", "avslå", "vastaa", "hyväksy", "hylkää",
    "odbierz", "akceptuj", "odrzuć", "принять", "ответить", "отклонить", "прийняти", "відповісти", "відхилити", "kabul et", "yanıtla", "reddet",
    "応答", "承認", "拒否", "辞退", "接受", "接听", "接聽", "拒绝", "拒絕", "응답", "수락", "승인", "거절",
]

private let closeLabels: Set<String> = [
    "close",
    "cancel",
    "dismiss",
    "clear",
    "x",
    "abbrechen",
    "annuler",
    "cancelar",
    "annulla",
    "annuleer",
    "annuleren",
    "avbryt",
    "annuller",
    "kumoa",
    "anuluj",
    "отменить",
    "отмена",
    "скасувати",
    "vazgeç",
    "キャンセル",
    "取消",
    "취소",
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

private struct Node {
    let role: String
    let title: String
    let value: String
    let description: String
    let help: String
    let identifier: String
    let marks: [String]
    let isEscape: Bool
    let parent: Int?
    var children: [Int] = []

    var isButton: Bool { role == kAXButtonRole && titleBarButtons.isDisjoint(with: marks) }
    var texts: [String] { [title, value, description, help, identifier].filter { !$0.isEmpty } }
    var labels: [String] { [title, description, help, identifier].map { plain($0).lowercased() }.filter { !$0.isEmpty } }
}

private struct Window {
    let bundleId: String
    let appName: String
    let nodes: [Node]
    let actions: (Int) -> [String]
    let perform: (Int, String) -> AXError

    func closing(_ node: Int) -> String? { actions(node).first { $0.lowercased().hasPrefix("name:close") } }
}

private struct Place {
    let window: Int
    let node: Int
}

private enum WhoseCall {
    case thisCall
    case anotherNumber
    case noNumber
}

private struct PopUp {
    let window: Int
    let root: Int
    let buttons: [Int]
    let numbers: [String]
    let call: Int?
    let cancel: Int?
    let trouble: Trouble?
    let names: Set<String>

    func whose(_ wanted: Wanted) -> WhoseCall {
        guard !numbers.isEmpty else { return trouble == nil && names.contains(wanted.name) ? .thisCall : .noNumber }
        guard let number = wanted.number else { return .thisCall }
        return numbers.allSatisfy { isSameNumber($0, number) } ? .thisCall : .anotherNumber
    }
}

private struct Wanted {
    let number: String?
    let name: String
}

private func plain(_ text: String) -> String {
    let shown = text.unicodeScalars.filter { $0.properties.generalCategory != .format }
    return String(String.UnicodeScalarView(shown))
        .map { $0.isWhitespace ? " " : String($0) }
        .joined()
        .trimmingCharacters(in: .whitespaces)
}

private func partsOfAName(_ text: String) -> [String] {
    plain(text).split { ",:?\u{2022}\u{00B7}\u{201C}\u{201D}\"".contains($0) }.map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
}

private func namesShown(by node: Node) -> [String] {
    guard !node.isButton else { return [] }
    let texts = node.texts.flatMap { $0.components(separatedBy: .newlines) }
    return (texts.map(plain) + texts.flatMap(partsOfAName)).filter { !isAWordOfMacOS($0) }
}

private func isAWordOfMacOS(_ text: String) -> Bool {
    let word = text.lowercased()
    return word.isEmpty || callLabels.contains(word) || closeLabels.contains(word) || endLabels.contains(word) || ["phone", "facetime", "iphone", "avatarview"].contains(word)
}

private func asRead(_ text: String) -> String {
    plain(text).lowercased().map { "\u{2010}\u{2011}".contains($0) ? "-" : String($0) }.joined()
}

private enum WordsOfMacOS {
    static let onTheKeypadButton = inEveryLanguage("KEYPAD")
    static let onTheEndButton = inEveryLanguage("END")

    private static func inEveryLanguage(_ key: String) -> Set<String> {
        let everyLanguage = NSDictionary(contentsOfFile: bannerWords) as? [String: Any] ?? [:]
        return Set(everyLanguage.values.compactMap { ($0 as? [String: Any])?[key] as? String }.map(asRead))
    }

    static let troubles: [String: Trouble] = {
        var found: [String: Trouble] = [:]
        let everyLanguage = NSDictionary(contentsOfFile: telephony + "/Versions/A/Resources/TelephonyUtilities.loctable") as? [String: Any] ?? [:]
        for case let words as [String: Any] in everyLanguage.values {
            for (key, text) in words {
                guard let text = text as? String, let (_, trouble) = troubleKeys.first(where: { key.hasPrefix($0.0) }) else { continue }
                found[asRead(text)] = trouble
            }
        }
        return found
    }()
}

private func trouble(in node: Node, amongOtherWords: Bool) -> Trouble? {
    node.texts.lazy.map(asRead).compactMap { text in
        WordsOfMacOS.troubles[text] ?? (amongOtherWords ? WordsOfMacOS.troubles.first { text.contains($0.key) }?.value : nil)
    }.first
}

private func phoneNumbers(in text: String) -> [String] {
    var found: [String] = []
    var current = ""
    let keep = {
        if (7...15).contains(current.filter(\.isNumber).count) { found.append(current) }
        current = ""
    }
    for part in text.unicodeScalars.split(whereSeparator: { directionMarks.contains($0.value) }) {
        for character in plain(String(String.UnicodeScalarView(part))) {
            if let digit = character.wholeNumberValue, digit < 10 {
                current += String(digit)
            } else if character == "+" {
                keep()
                current = "+"
            } else if current.isEmpty || !" ().-/\u{2010}\u{2011}\u{2012}\u{2013}".contains(character) {
                keep()
            }
        }
        keep()
    }
    return found
}

private func isSameNumber(_ shown: String, _ wanted: String) -> Bool {
    let shownDigits = shown.filter(\.isNumber)
    let wantedDigits = wanted.filter(\.isNumber)
    if shownDigits == wantedDigits { return !wantedDigits.isEmpty }
    if shown.hasPrefix("+") { return false }
    if shownDigits.count == 10 && wantedDigits == "1" + shownDigits { return true }
    guard shownDigits.hasPrefix("0"), !shownDigits.hasPrefix("00") else { return false }
    return [shownDigits, String(shownDigits.dropFirst())].contains { local in
        local.count >= 7 && wantedDigits.hasSuffix(local) && (1...3).contains(wantedDigits.count - local.count)
    }
}

private func matchesWordBoundary(_ field: String, target: String) -> Bool {
    field == target || field.hasPrefix(target + " ") || field.hasSuffix(" " + target) || field.contains(" " + target + " ")
}

private func isCloseLike(_ node: Node) -> Bool {
    node.labels.contains { label in
        closeLabels.contains(label) || label.contains("close") || label.contains("dismiss") || label.contains("cancel")
    }
}

private func says(_ node: Node, anyOf targets: [String]) -> Bool {
    !isCloseLike(node) && node.labels.contains { label in targets.contains { matchesWordBoundary(label, target: $0) } }
}

private func everything(under root: Int, of nodes: [Node]) -> [Int] {
    var all = [root]
    var at = 0
    while at < all.count {
        all.append(contentsOf: nodes[all[at]].children)
        at += 1
    }
    return all
}

private func isAnswering(_ node: Node) -> Bool {
    node.isButton && node.labels.contains { label in somebodyIsCallingLabels.contains { matchesWordBoundary(label, target: $0) } }
}

private func standsWhereSomebodyCalls(_ at: Int, in nodes: [Node]) -> Bool {
    guard let parent = nodes[at].parent else { return false }
    let buttons = nodes[parent].children.filter { nodes[$0].isButton }
    return buttons.count > 1 && buttons.filter { isAnswering(nodes[$0]) }.count > (says(nodes[at], anyOf: ["decline"]) ? 1 : 0)
}

private func hasTheCallMark(_ node: Node) -> Bool {
    ([node.identifier] + node.marks).contains { plain($0).lowercased().contains(callPopUpMark) }
}

private func isAskingToCall(_ node: Node) -> Bool {
    hasTheCallMark(node) || node.texts.contains { plain($0).lowercased().contains(clickToCallText) }
}

private func everyParent(of at: Int, in nodes: [Node]) -> [Int] {
    var above: [Int] = []
    while let parent = nodes[above.last ?? at].parent { above.append(parent) }
    return above
}

private func popUp(around anchor: Int, in window: Window, at place: Int) -> PopUp {
    let nodes = window.nodes
    let buttonsUnder = { (root: Int) in everything(under: root, of: nodes).filter { nodes[$0].isButton } }
    var root = anchor
    while buttonsUnder(root).isEmpty, let parent = nodes[root].parent { root = parent }
    let buttons = buttonsUnder(root)
    let hasTheMark = everything(under: root, of: nodes).contains { hasTheCallMark(nodes[$0]) } || everyParent(of: root, in: nodes).contains { hasTheCallMark(nodes[$0]) }
    let closing = buttons.first { isCloseLike(nodes[$0]) }
    let named = buttons.first { !callLabels.isDisjoint(with: nodes[$0].labels) }
    let theOther = { (known: Int?) in hasTheMark && buttons.count == 2 && known != nil ? buttons.first { $0 != known } : nil }
    let call = named ?? theOther(closing)
    return PopUp(
        window: place,
        root: root,
        buttons: buttons,
        numbers: everything(under: root, of: nodes).flatMap { nodes[$0].texts.flatMap(phoneNumbers) },
        call: call,
        cancel: call == nil ? nil : closing ?? theOther(named),
        trouble: hasTheMark ? everything(under: root, of: nodes).lazy.compactMap { trouble(in: nodes[$0], amongOtherWords: true) }.first : nil,
        names: Set((everything(under: root, of: nodes) + everyParent(of: root, in: nodes)).flatMap { namesShown(by: nodes[$0]) })
    )
}

private func failedAlert(in window: Window, at place: Int) -> PopUp? {
    let nodes = window.nodes
    guard phoneApps.contains(window.bundleId), !nodes.contains(where: isAnswering) else { return nil }
    let buttonsUnder = { (root: Int) in everything(under: root, of: nodes).filter { nodes[$0].isButton } }
    let told = nodes.indices.lazy.filter { nodes[$0].role == kAXStaticTextRole }.compactMap { at in trouble(in: nodes[at], amongOtherWords: false).map { (at, $0) } }.first
    let root = told.map { at, _ in ([at] + everyParent(of: at, in: nodes)).first { !buttonsUnder($0).isEmpty } ?? 0 } ?? 0
    let buttons = buttonsUnder(root)
    guard (1...2).contains(buttons.count) else { return nil }
    let isShortAndNamesTheIPhone = nodes.count <= mostPartsOfAnAlert
        && nodes.contains { $0.role == kAXStaticTextRole && $0.value.contains("iPhone") }
        && nodes.allSatisfy { $0.texts.flatMap(phoneNumbers).isEmpty }
    guard told != nil || isShortAndNamesTheIPhone else { return nil }
    let cancel = buttons.first { nodes[$0].isEscape } ?? buttons.first { isCloseLike(nodes[$0]) } ?? (buttons.count == 1 ? buttons[0] : nil)
    return PopUp(window: place, root: root, buttons: buttons, numbers: [], call: nil, cancel: cancel, trouble: told?.1 ?? .notReached, names: [])
}

private func callPopUps(in windows: [Window]) -> [PopUp] {
    var found: [PopUp] = []
    for (at, window) in windows.enumerated() {
        for (node, seen) in window.nodes.enumerated() where isAskingToCall(seen) {
            let one = popUp(around: node, in: window, at: at)
            let somebodyCalls = one.buttons.contains { isAnswering(window.nodes[$0]) }
            let isAMessage = one.call == nil && !hasTheCallMark(seen) && !everyParent(of: node, in: window.nodes).contains { hasTheCallMark(window.nodes[$0]) }
            if somebodyCalls || isAMessage || found.contains(where: { $0.window == at && $0.buttons == one.buttons }) { continue }
            found.append(one)
        }
    }
    return found
}

private func words(_ value: AnyObject) -> String {
    (value as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
}

private func readWindow(_ root: AXUIElement, bundleId: String, appName: String, maxNodes: Int = 600) -> Window {
    let asked = [
        kAXRoleAttribute, kAXTitleAttribute, kAXValueAttribute, kAXDescriptionAttribute, kAXHelpAttribute, kAXIdentifierAttribute, kAXSubroleAttribute,
        stackingIdentifier, kAXChildrenAttribute,
    ]
    var escape: CFTypeRef?
    AXUIElementCopyAttributeValue(root, kAXCancelButtonAttribute as CFString, &escape)
    var elements: [AXUIElement] = [root]
    var parents: [Int?] = [nil]
    var nodes: [Node] = []
    while nodes.count < elements.count {
        let at = nodes.count
        var answer: CFArray?
        let got = AXUIElementCopyMultipleAttributeValues(elements[at], asked as CFArray, AXCopyMultipleAttributeOptions(), &answer) == .success
        let values = got ? (answer as? [AnyObject] ?? []) : []
        let text = { (index: Int) in index < values.count ? words(values[index]) : "" }
        nodes.append(
            Node(
                role: text(0), title: text(1), value: text(2), description: text(3), help: text(4), identifier: text(5), marks: [text(6), text(7)],
                isEscape: escape.map { CFEqual($0, elements[at]) } ?? false, parent: parents[at]
            )
        )
        if let parent = parents[at] { nodes[parent].children.append(at) }
        let children = values.count == asked.count ? (values[8] as? [AXUIElement] ?? []) : []
        for child in children where elements.count < maxNodes {
            elements.append(child)
            parents.append(at)
        }
    }
    return Window(
        bundleId: bundleId,
        appName: appName,
        nodes: nodes,
        actions: { at in
            var names: CFArray?
            return AXUIElementCopyActionNames(elements[at], &names) == .success ? (names as? [String] ?? []) : []
        },
        perform: { at, action in AXUIElementPerformAction(elements[at], action as CFString) }
    )
}

private final class PretendScreen: @unchecked Sendable {
    private let all: [String: Any]
    private let record: String?
    private var now: [[String: Any]]
    init(_ file: String) {
        all = FileManager.default.contents(atPath: file).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any] ?? [:]
        record = all["record"] as? String
        now = all["windows"] as? [[String: Any]] ?? []
    }
    var windows: [Window] { now.map { pretendWindow($0, press: press) } }
    private func press(_ element: [String: Any]) {
        if let record, let file = FileHandle(forWritingAtPath: record) {
            file.seekToEndOfFile()
            file.write(Data(((element["description"] as? String ?? element["title"] as? String ?? "") + "\n").utf8))
        }
        if let next = element["leadsTo"] as? String { now = (all["later"] as? [String: Any])?[next] as? [[String: Any]] ?? [] }
    }
}

private func pretendWindow(_ window: [String: Any], press: @escaping ([String: Any]) -> Void) -> Window {
    var trees: [([String: Any], Int?)] = [(window["root"] as? [String: Any] ?? [:], nil)]
    var nodes: [Node] = []
    var actions: [[String]] = []
    while nodes.count < trees.count {
        let (tree, parent) = trees[nodes.count]
        let at = nodes.count
        let text = { (name: String) in tree[name] as? String ?? "" }
        nodes.append(
            Node(
                role: text("role"), title: text("title"), value: text("value"), description: text("description"), help: text("help"),
                identifier: text("identifier"), marks: [text("subrole")], isEscape: tree["isEscape"] as? Bool ?? false, parent: parent
            )
        )
        actions.append(tree["actions"] as? [String] ?? [])
        if let parent { nodes[parent].children.append(at) }
        trees.append(contentsOf: (tree["children"] as? [[String: Any]] ?? []).map { ($0, at) })
    }
    return Window(
        bundleId: window["bundleId"] as? String ?? notificationCenter,
        appName: "Pretend",
        nodes: nodes,
        actions: { actions[$0] },
        perform: { at, _ in
            press(trees[at].0)
            return .success
        }
    )
}

private func runningTelephonyApps() -> [NSRunningApplication] {
    NSWorkspace.shared.runningApplications.filter { app in
        guard let bid = app.bundleIdentifier else { return false }
        return allowedBundleIds.contains(bid)
    }
}

private func seenWindows(of apps: [NSRunningApplication]) -> [Window] {
    apps.flatMap { app -> [Window] in
        let bid = app.bundleIdentifier ?? ""
        var windowsRef: CFTypeRef?
        let axApp = AXUIElementCreateApplication(app.processIdentifier)
        guard AXUIElementCopyAttributeValue(axApp, kAXWindowsAttribute as CFString, &windowsRef) == .success else { return [] }
        return ((windowsRef as? [AXUIElement]) ?? []).map { readWindow($0, bundleId: bid, appName: app.localizedName ?? bid) }
    }
}

private func phoneKey(of node: Node) -> Character? {
    guard node.isButton, let label = [node.title, node.description].map(plain).first(where: { !$0.isEmpty }), let first = label.first else { return nil }
    let isAlone = label.dropFirst().first.map { !$0.isLetter && !$0.isNumber && $0 != ":" } ?? true
    if let digit = first.wholeNumberValue, digit < 10 { return isAlone ? Character(String(digit)) : nil }
    return label.count <= 2 && "*＊#＃".contains(first) ? ("*＊".contains(first) ? "*" : "#") : nil
}

private func keypad(under root: Int, of nodes: [Node]) -> [Character: Int] {
    let digits = phoneKeys.filter(\.isNumber)
    for group in everything(under: root, of: nodes) {
        let buttons = nodes[group].children.filter { nodes[$0].isButton }
        let named = buttons.compactMap { at in phoneKey(of: nodes[at]).map { ($0, at) } }
        guard Set(named.map(\.0)).count == named.count, digits.allSatisfy({ digit in named.contains { $0.0 == digit } }) else { continue }
        let stand = buttons.count == phoneKeys.count ? Array(zip(phoneKeys, buttons)) : named
        guard named.allSatisfy({ key, at in stand.contains { $0.0 == key && $0.1 == at } }) else { continue }
        return Dictionary(uniqueKeysWithValues: stand)
    }
    return [:]
}

private struct RunningCall {
    let window: Int
    let isTheBanner: Bool
    let numbers: [String]
    let keys: [Character: Int]
    let opensTheKeypad: Int?
    let back: Int?

    init(end: Place, in windows: [Window]) {
        let nodes = windows[end.window].nodes
        let banner = everyParent(of: end.node, in: nodes).last { hasTheCallMark(nodes[$0]) }
        let root = banner ?? 0
        let all = everything(under: root, of: nodes)
        isTheBanner = banner != nil
        let buttons = all.filter { nodes[$0].isButton }
        window = end.window
        numbers = all.flatMap { nodes[$0].texts.flatMap(phoneNumbers) }
        let open = keypad(under: root, of: nodes)
        let others = buttons.filter { !open.values.contains($0) && !isEnding($0, in: nodes) }
        keys = open
        opensTheKeypad = open.isEmpty ? others.first { nodes[$0].texts.map(asRead).contains(where: WordsOfMacOS.onTheKeypadButton.contains) } : nil
        back = !open.isEmpty && others.count == 1 ? others[0] : nil
    }
}

private func describe(_ place: Place, in windows: [Window], ours: [PopUp]) -> [String: Any] {
    let window = windows[place.window]
    let node = window.nodes[place.node]
    let isOnOurs = ours.contains { $0.window == place.window && everything(under: $0.root, of: window.nodes).contains(place.node) }
    return [
        "bundleId": window.bundleId,
        "appName": window.appName,
        "title": node.title,
        "description": node.description,
        "help": node.help,
        "identifier": node.identifier,
        "inCallBanner": isOnOurs,
        "clickToCall": isOnOurs,
        "endsTheCall": isEnding(place.node, in: window.nodes),
    ]
}

private func isEnding(_ at: Int, in nodes: [Node]) -> Bool {
    let isCalledEnd = says(nodes[at], anyOf: endLabels) || nodes[at].texts.map(asRead).contains(where: WordsOfMacOS.onTheEndButton.contains)
    return nodes[at].isButton && isCalledEnd && !standsWhereSomebodyCalls(at, in: nodes)
}

private func closeAction(for popUp: PopUp, in window: Window) -> Place? {
    let nodes = window.nodes
    let above = everyParent(of: popUp.root, in: nodes)
    let asking = everything(under: popUp.root, of: nodes).reversed().filter { at in
        everything(under: at, of: nodes).contains { isAskingToCall(nodes[$0]) }
    }
    return (asking + above).first { window.closing($0) != nil }.map { Place(window: popUp.window, node: $0) }
}

private func takeAway(_ popUp: PopUp, in window: Window) -> Place? {
    let button = popUp.cancel.map { Place(window: popUp.window, node: $0) }
    guard let place = button ?? closeAction(for: popUp, in: window) else { return nil }
    let action = button == nil ? (window.closing(place.node) ?? kAXPressAction) : kAXPressAction
    return window.perform(place.node, action) == .success ? place : nil
}

private func openSystemSettingsPane(_ pane: String) -> Bool {
    guard let rawUrl = settingsPaneUrls[pane.lowercased()], let url = URL(string: rawUrl) else {
        return false
    }
    return NSWorkspace.shared.open(url)
}

private struct Look {
    let windows: [Window]
    let popUps: [PopUp]
    let alerts: [PopUp]
    let wanted: Wanted

    init(_ windows: [Window], wanted: Wanted) {
        self.windows = windows
        self.wanted = wanted
        popUps = callPopUps(in: windows)
        alerts = windows.enumerated().compactMap { failedAlert(in: $1, at: $0) }
    }

    var ours: [PopUp] { popUps.filter { $0.whose(wanted) != .anotherNumber } }
    var failed: [PopUp] { alerts + ours.filter { $0.trouble != nil } }
    var troubleJson: [String: Any] { failed.first?.trouble.map { ["trouble": $0.rawValue] } ?? [:] }

    var buttons: [Place] {
        windows.enumerated().flatMap { at, window in window.nodes.indices.filter { window.nodes[$0].isButton }.map { Place(window: at, node: $0) } }
    }

    var buttonsJson: [[String: Any]] {
        let ours = ours
        return buttons.map { describe($0, in: windows, ours: ours) }
    }

    var popUpsJson: [[String: Any]] {
        popUps.map { one in
            let whose = one.whose(wanted)
            return ["showsWhom": whose != .noNumber, "isForThisCall": whose == .thisCall, "canBePressed": one.call != nil]
        }
    }

    var runningCalls: [RunningCall] {
        let all = buttons.filter { isEnding($0.node, in: windows[$0.window].nodes) }.map { RunningCall(end: $0, in: windows) }
        let banners = all.filter(\.isTheBanner)
        return banners.isEmpty ? all : banners
    }

    var ourCall: RunningCall? {
        let running = runningCalls
        if let number = wanted.number, let ours = running.first(where: { !$0.numbers.isEmpty && $0.numbers.allSatisfy { isSameNumber($0, number) } }) { return ours }
        return running.count == 1 && running[0].numbers.isEmpty ? running[0] : nil
    }

    func whyNotPressed() -> (error: String, hint: String) {
        if popUps.isEmpty { return ("button_not_found", "There is no Call window on the screen.") }
        if popUps.allSatisfy({ $0.whose(wanted) == .anotherNumber }) {
            return ("another_number", "The Call window on the screen is for another number, so it was not pressed.")
        }
        if ours.allSatisfy({ $0.whose(wanted) == .noNumber }) {
            return ("no_number_shown", "The Call window on the screen shows no number and no name that Bluebox knows, so it was not pressed.")
        }
        return ("button_not_found", "The Call window on the screen has no button that Bluebox knows.")
    }
}

private func refuse(_ action: String, _ error: String, look: Look, hint: String = "", exitCode: Int32) -> Never {
    emitJson(
        [
            "ok": false,
            "trusted": true,
            "error": error,
            "action": action,
            "hint": hint,
            "popUps": look.popUpsJson,
            "visibleButtons": look.buttonsJson,
        ].merging(look.troubleJson) { $1 },
        exitCode: exitCode
    )
}

private func press(_ place: Place, action: String, look: Look) -> Never {
    let target = describe(place, in: look.windows, ours: look.ours)
    let err = look.windows[place.window].perform(place.node, kAXPressAction)
    if err == .success {
        emitJson(["ok": true, "action": action, "pressed": target, "backgroundAXPress": true])
    }
    emitJson(["ok": false, "action": action, "error": "ax_press_failed", "axError": Int(err.rawValue), "target": target], exitCode: 5)
}

private func pressCall(_ look: Look) -> Never {
    guard look.wanted.number != nil else {
        refuse("call", "number_needed", look: look, hint: "Use --number with the number of this call.", exitCode: 2)
    }
    if let popUp = look.popUps.first(where: { $0.whose(look.wanted) == .thisCall && $0.call != nil }), let call = popUp.call {
        press(Place(window: popUp.window, node: call), action: "call", look: look)
    }
    let (error, hint) = look.whyNotPressed()
    refuse("call", error, look: look, hint: hint, exitCode: 4)
}

private func pressEnd(_ look: Look) -> Never {
    guard let end = look.buttons.first(where: { isEnding($0.node, in: look.windows[$0.window].nodes) }) else {
        refuse("end", "button_not_found", look: look, exitCode: 4)
    }
    press(end, action: "end", look: look)
}

private func pressKeys(_ keys: String, look: Look, again: () -> Look) -> Never {
    var pressed = ""
    let tell = { (error: String?) -> Never in
        let answer: [String: Any] = ["ok": error == nil, "trusted": true, "action": "keys", "pressed": pressed, "backgroundAXPress": true]
        emitJson(answer.merging(error.map { ["error": $0] } ?? [:]) { $1 }, exitCode: error == nil ? 0 : 4)
    }
    let wanted = keys.filter { $0 != "," }
    guard look.wanted.number != nil else { tell("number_needed") }
    guard !wanted.isEmpty, wanted.count <= mostKeysAtOnce, keys.allSatisfy({ phoneKeys.contains($0) || $0 == "," }) else { tell("no_phone_keys") }
    guard let call = look.ourCall else { tell(look.runningCalls.isEmpty ? "no_running_call" : "another_number") }
    let press = { (at: Int, call: RunningCall, look: Look) in look.windows[call.window].perform(at, kAXPressAction) == .success }
    let weOpenIt = call.keys.isEmpty
    if weOpenIt {
        guard let button = call.opensTheKeypad, press(button, call, look) else { tell("keypad_not_found") }
        let isThere = (0..<looksUntilTheKeypadIsThere).contains { _ in
            usleep(pauseBetweenLooks)
            return again().ourCall?.keys.isEmpty == false
        }
        guard isThere else { tell("keypad_not_found") }
    }
    for key in keys {
        if key == "," {
            usleep(pauseOfAComma)
            continue
        }
        let now = again()
        guard let call = now.ourCall, let at = call.keys[key], press(at, call, now) else { tell("keypad_went_away") }
        pressed.append(key)
        usleep(pauseBehindAKey)
    }
    let last = again()
    if weOpenIt, let call = last.ourCall, let back = call.back { _ = press(back, call, last) }
    tell(nil)
}

private func dismiss(_ look: Look, onlyFailed: Bool, again: () -> Look) -> Never {
    let asked = { (look: Look) in onlyFailed ? look.failed : look.ours + look.alerts }
    let ours = asked(look)
    if ours.isEmpty { refuse("dismiss", "button_not_found", look: look, hint: look.whyNotPressed().hint, exitCode: 4) }
    let closed = ours.compactMap { takeAway($0, in: look.windows[$0.window]) }
    let allClosed = closed.count == ours.count
    var left = allClosed ? again() : look
    for _ in 0..<10 where allClosed && !asked(left).isEmpty {
        usleep(100_000)
        left = again()
    }
    if asked(left).isEmpty {
        emitJson(["ok": true, "action": "dismiss", "closed": closed.map { describe($0, in: look.windows, ours: ours) }])
    }
    refuse("dismiss", "banner_not_closed", look: left, exitCode: 5)
}

private let wordsOfTheBanner = "/System/iOSSupport/System/Library/PrivateFrameworks/FaceTimeNotificationUI.framework/Versions/A/Resources/Localizable.loctable"
private let secondsBetweenLooks = 0.4
private let secondsBetweenLooksWhileItRings = 0.2
private let looksUntilItIsToldAgain = 25

private enum WordsForACaller {
    private static let banner = read(wordsOfTheBanner)
    private static let callers = read(telephony + "/Versions/A/Resources/TelephonyUtilities.loctable")
    static let answer = said(banner) { $0 == "ANSWER" }.union(["answer", "accept"])
    static let end = said(banner) { $0 == "END" }.union(["end", "end call"])
    static let answerAsAudio = said(banner) { $0 == "ANSWER_AS_AUDIO" }.union(["answer as audio"])
    static let screening = said(banner) { ["CALL_SCREENING_INFO", "RECEPTIONIST_SECONDARY_INFO", "STOP_LIVE_VOICEMAIL_CONTROL"].contains($0) }.union(["screening call"])
    static let hidden = said(callers) { ["BLOCKED", "UNKNOWN", "UNKNOWN_LABEL", "MAYBE_PRIVATE"].contains($0) }.union(["no caller id", "unknown", "unknown caller", "private"])
    static let suspicious = said(callers) { $0.hasPrefix("MAYBE_") && !$0.hasPrefix("MAYBE_NICKNAME") && $0 != "MAYBE_PRIVATE" }.union(["spam"])
    static let maybe = (said(callers) { $0.hasPrefix("MAYBE_NICKNAME") } + ["maybe: %@"]).map { $0.components(separatedBy: "%@") }.filter { $0.count == 2 && $0.joined().count > 1 }
    static let notAName = said(banner) { _ in true }.union(["phone", "facetime", "iphone", "avatarview", "notification center", "from your iphone", "mobile", "incoming call"])

    private static func read(_ file: String) -> [[String: Any]] {
        (NSDictionary(contentsOfFile: file) as? [String: Any] ?? [:]).values.compactMap { $0 as? [String: Any] }
    }

    private static func said(_ everyLanguage: [[String: Any]], _ isWanted: (String) -> Bool) -> Set<String> {
        Set(everyLanguage.flatMap { words in words.filter { isWanted($0.key) }.values.compactMap { ($0 as? String).map(asRead) } }.filter { !$0.isEmpty })
    }
}

private struct SomebodyWhoCalls {
    let window: Int
    let answer: Int
    let shown: String
    let number: String
    let kind: String
    let isFaceTime: Bool
    let isScreened: Bool

    var json: [String: Any] {
        ["shown": shown, "number": number, "kind": kind, "isFaceTime": isFaceTime, "isScreened": isScreened]
    }
}

private func isOnlyAGuess(_ shown: String) -> Bool {
    WordsForACaller.maybe.contains { around in asRead(shown).hasPrefix(around[0].trimmingCharacters(in: .whitespaces)) && asRead(shown).hasSuffix(around[1].trimmingCharacters(in: .whitespaces)) }
}

private func aCallRuns(in window: Window) -> Bool {
    window.nodes.contains { $0.isButton && !WordsForACaller.end.isDisjoint(with: $0.labels.map(asRead)) }
}

private func somebodyWhoCalls(in window: Window, at place: Int) -> [SomebodyWhoCalls] {
    let nodes = window.nodes
    let isAnswer = { (node: Node) in node.isButton && !WordsForACaller.answer.isDisjoint(with: node.labels.map(asRead)) }
    guard !aCallRuns(in: window) else { return [] }
    return nodes.indices.filter { isAnswer(nodes[$0]) }.map { answer in
        let above = everyParent(of: answer, in: nodes)
        let banner = above.first { hasTheCallMark(nodes[$0]) } ?? above.first { root in
            everything(under: root, of: nodes).contains { !nodes[$0].isButton && !(nodes[$0].title + nodes[$0].value + nodes[$0].description).isEmpty }
        } ?? answer
        let all = everything(under: banner, of: nodes)
        let texts = all.filter { !nodes[$0].isButton }.flatMap { [nodes[$0].title, nodes[$0].value, nodes[$0].description] }.filter { !$0.isEmpty }
        let parts = texts.flatMap { $0.components(separatedBy: CharacterSet(charactersIn: ",\n\u{2022}\u{00B7}")) }.map(plain).filter { !$0.isEmpty }
        let numbers = texts.flatMap(phoneNumbers)
        let isSaid = { (words: Set<String>) in parts.contains { words.contains(asRead($0)) } || texts.contains { words.contains(asRead($0)) } }
        let isAStranger = isSaid(WordsForACaller.hidden) || isSaid(WordsForACaller.suspicious) || parts.contains(where: isOnlyAGuess)
        let isForFaceTime = { (text: String) in asRead(text).contains("facetime") && !asRead(text).contains("facetime_") }
        let name = parts.first { part in
            phoneNumbers(in: part).isEmpty && !WordsForACaller.notAName.contains(asRead(part)) && !isForFaceTime(part) && part.contains(where: \.isLetter)
        }
        let shownNumber = parts.first { !phoneNumbers(in: $0).isEmpty }
        return SomebodyWhoCalls(
            window: place,
            answer: answer,
            shown: shownNumber ?? name ?? "",
            number: numbers.first ?? "",
            kind: !numbers.isEmpty ? "Number" : isAStranger ? "Hidden" : name == nil ? "Unclear" : "Name",
            isFaceTime: texts.contains(where: isForFaceTime) || all.contains { nodes[$0].isButton && !WordsForACaller.answerAsAudio.isDisjoint(with: nodes[$0].labels.map(asRead)) },
            isScreened: texts.contains { text in WordsForACaller.screening.contains { asRead(text).contains($0) } }
        )
    }
}

private func somebodyTalksOnThisMac() -> Bool {
    var everyProcess = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyProcessObjectList, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &everyProcess, 0, nil, &size) == noErr else { return false }
    var processes = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &everyProcess, 0, nil, &size, &processes) == noErr else { return false }
    let runs = { (process: AudioObjectID, selector: AudioObjectPropertySelector) -> Bool in
        var asked = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var isRunning: UInt32 = 0
        var bytes = UInt32(MemoryLayout<UInt32>.size)
        return AudioObjectGetPropertyData(process, &asked, 0, nil, &bytes, &isRunning) == noErr && isRunning != 0
    }
    return processes.contains { runs($0, kAudioProcessPropertyIsRunningInput) && runs($0, kAudioProcessPropertyIsRunningOutput) }
}

private func whoCalls(in windows: [Window]) -> [SomebodyWhoCalls] {
    windows.enumerated().flatMap { somebodyWhoCalls(in: $1, at: $0) }
}

private func whatRings(in windows: [Window], isPretended: Bool) -> [String: Any] {
    [
        "ok": true,
        "trusted": true,
        "calls": whoCalls(in: windows).map(\.json),
        "aCallRuns": windows.contains(where: aCallRuns),
        "somebodyTalks": !isPretended && somebodyTalksOnThisMac(),
    ]
}

private func pressAnswer(for caller: String, in windows: [Window]) -> Never {
    guard let one = whoCalls(in: windows).first(where: { $0.shown == plain(caller) && !$0.isFaceTime && !$0.isScreened }) else {
        emitJson(["ok": false, "trusted": true, "action": "answer", "error": "button_not_found", "hint": "Nobody with this name or number calls any more."], exitCode: 4)
    }
    let err = windows[one.window].perform(one.answer, kAXPressAction)
    emitJson(["ok": err == .success, "trusted": true, "action": "answer", "axError": Int(err.rawValue)], exitCode: err == .success ? 0 : 5)
}

private func watchForCalls(until isOver: () -> Bool) -> Never {
    var told = ""
    var looks = 0
    while !isOver() {
        let windows = seenWindows(of: runningTelephonyApps())
        let now = whatRings(in: windows, isPretended: false)
        let text = (try? JSONSerialization.data(withJSONObject: now, options: [.sortedKeys])).flatMap { String(data: $0, encoding: .utf8) } ?? "{\"ok\":false}"
        looks += 1
        if text != told || looks >= looksUntilItIsToldAgain {
            (told, looks) = (text, 0)
            print(text)
            fflush(stdout)
        }
        let rings = (now["calls"] as? [Any])?.isEmpty == false
        RunLoop.current.run(until: Date(timeIntervalSinceNow: rings ? secondsBetweenLooksWhileItRings : secondsBetweenLooks))
    }
    exit(0)
}

private final class Facts: @unchecked Sendable {
    private let lock = NSLock()
    private var known: [String: any Sendable] = [:]
    var all: [String: any Sendable] { lock.withLock { known } }
    func note(_ name: String, _ fact: (any Sendable)?) { lock.withLock { known[name] = fact } }
}

private func hasAnAddress(_ interface: String) -> Bool {
    var first: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&first) == 0 else { return true }
    defer { freeifaddrs(first) }
    var next = first
    while let one = next?.pointee {
        if let address = one.ifa_addr, String(cString: one.ifa_name) == interface, [AF_INET, AF_INET6].contains(Int32(address.pointee.sa_family)) { return true }
        next = one.ifa_next
    }
    return false
}

private func wifiIsOn() -> Bool? {
    guard let wifi = CWWiFiClient.shared().interface(), let name = wifi.interfaceName else { return nil }
    return wifi.powerOn() || hasAnAddress(name)
}

private func soundDevices() -> [AudioObjectID] {
    var devices = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &devices, 0, nil, &size) == noErr else { return [] }
    var found = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
    return AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &devices, 0, nil, &size, &found) == noErr ? found : []
}

private func isMicrophoneOfAPhone(_ device: AudioObjectID) -> Bool {
    var transport = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyTransportType, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var kind: UInt32 = 0
    var size = UInt32(MemoryLayout<UInt32>.size)
    guard AudioObjectGetPropertyData(device, &transport, 0, nil, &size, &kind) == noErr else { return false }
    return [kAudioDeviceTransportTypeContinuityCaptureWired, kAudioDeviceTransportTypeContinuityCaptureWireless].contains(kind)
        && soundWords(of: device, kAudioDevicePropertyModelUID).contains("iPhone")
}

private func soundWords(of device: AudioObjectID, _ selector: AudioObjectPropertySelector) -> String {
    var asked = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var words: Unmanaged<CFString>?
    var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    guard AudioObjectGetPropertyData(device, &asked, 0, nil, &size, &words) == noErr else { return "" }
    return words?.takeRetainedValue() as String? ?? ""
}

private func nameOfThePhone(inMicrophone shown: String) -> String? {
    let everyLanguage = NSDictionary(contentsOfFile: continuityWords) as? [String: Any] ?? [:]
    let around = everyLanguage.values
        .compactMap { ($0 as? [String: Any])?["MICROPHONE_NAME_IPHONE"] as? String }
        .map { plain($0).components(separatedBy: "%@") }
        .filter { $0.count == 2 }
        .sorted { $0.joined().count > $1.joined().count }
    let name = plain(shown)
    guard let words = around.first(where: { name.count > $0.joined().count && name.hasPrefix($0[0]) && name.hasSuffix($0[1]) }) else { return nil }
    return String(name.dropFirst(words[0].count).dropLast(words[1].count))
}

private func nameInTheWifi(of phone: String) -> String? {
    let letters = phone.filter { $0 != "'" && $0 != "\u{2019}" }
    guard letters.allSatisfy(\.isASCII) else { return nil }
    let words = letters.split { !$0.isLetter && !$0.isNumber }
    let name = words.joined(separator: "-")
    return name.isEmpty || name.count > 63 ? nil : name
}

private func factsOfTheLine() -> [String: any Sendable] {
    let facts = Facts()
    let isRead = DispatchSemaphore(value: 0)
    DispatchQueue.global().async {
        facts.note("wifiIsOn", wifiIsOn())
        facts.note("wifi", CWWiFiClient.shared().interface()?.interfaceName)
        facts.note("iPhone", soundDevices().first(where: isMicrophoneOfAPhone).flatMap { nameOfThePhone(inMicrophone: soundWords(of: $0, kAudioObjectPropertyName)) }.flatMap(nameInTheWifi))
        if dlopen(telephony + "/TelephonyUtilities", RTLD_NOW) != nil, let source = NSClassFromString("TUCallCapabilities") {
            let flag = { (name: String) -> Bool? in
                typealias Ask = @convention(c) (AnyClass, Selector) -> Bool
                let selector = NSSelectorFromString(name)
                guard let method = class_getClassMethod(source, selector) else { return nil }
                return unsafeBitCast(method_getImplementation(method), to: Ask.self)(source, selector)
            }
            facts.note("callsFromIPhoneAreOn", flag("isRelayCallingEnabled"))
            facts.note("callsWithoutIPhone", flag("isThumperCallingCurrentlyAvailable"))
        }
        isRead.signal()
    }
    _ = isRead.wait(timeout: .now() + secondsForTheFacts)
    return facts.all
}

private func whoHasTheNumber(_ number: String) -> [String: Any] {
    guard !number.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return ["ok": true, "mayLook": false, "authorized": false] }
    guard CNContactStore.authorizationStatus(for: .contacts) == .authorized else { return ["ok": true, "mayLook": false, "authorized": false] }
    let name = { (contact: CNContact) in
        let whole = plain(CNContactFormatter.string(from: contact, style: .fullName) ?? "")
        return whole.isEmpty ? plain(contact.organizationName) : whole
    }
    let asked = CNContactFetchRequest(keysToFetch: [CNContactFormatter.descriptorForRequiredKeys(for: .fullName), CNContactOrganizationNameKey as CNKeyDescriptor, CNContactPhoneNumbersKey as CNKeyDescriptor])
    var names: [String] = []
    var holders: [String] = []
    do {
        try CNContactStore().enumerateContacts(with: asked) { contact, _ in
            names.append(name(contact))
            if contact.phoneNumbers.contains(where: { phoneNumbers(in: $0.value.stringValue).contains { isSameNumber($0, number) } }) { holders.append(name(contact)) }
        }
    } catch {
        return ["ok": true, "mayLook": false]
    }
    let holder = holders.first ?? ""
    let isUsable = !holder.isEmpty && !isAWordOfMacOS(holder)
    let sameName = names.filter { other in ([other] + partsOfAName(other)).contains { $0.caseInsensitiveCompare(holder) == .orderedSame } }
    return ["ok": true, "mayLook": true, "withTheNumber": holders.count, "withTheName": isUsable ? sameName.count : 0, "name": isUsable ? holder : ""]
}

private func main() {
    let args = Array(CommandLine.arguments.dropFirst())
    let sub = args.first ?? "doctor"
    let given = { (name: String) in args.firstIndex(of: name).flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil } }

    if sub == "--help" || sub == "-h" {
        print("Usage: bluebox-phone-ui <doctor [--line]|setup|open-pane <accessibility|contacts|microphone|audio>|contact --number <number>|status [--number <number>] [--name <name>]|press --action call --number <number> [--name <name>]|press --action keys --keys <0-9*#,> --number <number>|press --action end|incoming [--watch --owner <pid> [--while <file>]]|press --action answer --caller <name or number as shown>|press --action dismiss [--number <number>] [--only failed]>")
        exit(0)
    }

    if sub == "name-in-wifi", let shown = given("--microphone") {
        emitJson(["ok": true, "iPhone": nameOfThePhone(inMicrophone: shown).flatMap(nameInTheWifi) ?? ""])
    }

    if sub == "contact", let number = given("--number") {
        emitJson(whoHasTheNumber(number))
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
    let apps = runningTelephonyApps()
    if sub == "doctor" {
        let line = args.contains("--line") ? ["line": factsOfTheLine()] : [:]
        emitJson(([
            "ok": true,
            "version": helperVersion,
            "trusted": trusted,
            "bundlePath": Bundle.main.bundlePath,
            "bundleId": Bundle.main.bundleIdentifier ?? "",
            "scopedBundleIds": Array(allowedBundleIds).sorted(),
            "runningApps": apps.map { app in
                [
                    "bundleId": app.bundleIdentifier ?? "",
                    "name": app.localizedName ?? "",
                    "pid": Int(app.processIdentifier),
                ] as [String: Any]
            },
            "hint": trusted
                ? "Accessibility granted; non-activating AXPress ready for NotificationCenter, Phone, and FaceTime."
                : "Run 'bluebox setup --open accessibility' to enable BlueboxHelper in System Settings -> Privacy & Security -> Accessibility.",
        ] as [String: Any]).merging(line) { $1 })
    }

    let pretend = given("--pretend").map(PretendScreen.init)

    if !trusted && pretend == nil {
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

    let wanted = Wanted(number: given("--number"), name: plain(given("--name") ?? ""))
    let lookNow = { Look(pretend?.windows ?? seenWindows(of: apps), wanted: wanted) }
    let look = lookNow()
    if sub == "status" {
        emitJson([
            "ok": true,
            "trusted": trusted,
            "bundlePath": Bundle.main.bundlePath,
            "bundleId": Bundle.main.bundleIdentifier ?? "",
            "apps": apps.map { app in
                [
                    "bundleId": app.bundleIdentifier ?? "",
                    "name": app.localizedName ?? "",
                    "pid": Int(app.processIdentifier),
                    "windowCount": look.windows.filter { $0.bundleId == app.bundleIdentifier }.count,
                ] as [String: Any]
            },
            "popUps": look.popUpsJson,
            "buttons": look.buttonsJson,
        ].merging(look.troubleJson) { $1 })
    }

    if sub == "incoming" {
        guard args.contains("--watch"), pretend == nil else { emitJson(whatRings(in: look.windows, isPretended: pretend != nil)) }
        let owner = given("--owner").flatMap { pid_t($0) }
        let file = given("--while")
        watchForCalls(until: { file.map { !FileManager.default.fileExists(atPath: $0) } ?? false || owner.map { kill($0, 0) != 0 && errno == ESRCH } ?? (getppid() == 1) })
    }

    if sub == "press" {
        switch (given("--action") ?? (args.count >= 2 ? args[1] : "")).lowercased() {
        case "answer": pressAnswer(for: given("--caller") ?? "", in: look.windows)
        case "call", "dial": pressCall(look)
        case "end", "hangup": pressEnd(look)
        case "keys": pressKeys(given("--keys") ?? "", look: look, again: lookNow)
        case "dismiss": dismiss(look, onlyFailed: given("--only") == "failed", again: { pretend == nil ? lookNow() : Look([], wanted: wanted) })
        default: emitJson(["ok": false, "error": "invalid_action", "hint": "Use --action call, --action keys, --action end or --action dismiss"], exitCode: 2)
        }
    }

    emitJson(["ok": false, "error": "unknown_subcommand", "subcommand": sub], exitCode: 2)
}

main()

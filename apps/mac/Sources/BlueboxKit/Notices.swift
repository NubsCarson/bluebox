// spec/console/calls.md, "Story: Call somebody from my own phone / The answer is the headline, and a good one needs a sentence of the other side"
import Foundation
import UserNotifications

public enum Notice: Equatable, Sendable {
    case answer(Errand, Outcome)
    case lookAtYourIPhone(who: String)

    public var title: String {
        switch self {
        case let .answer(errand, outcome): errand.places.count == 1 ? "\(outcome.words): \(errand.who)" : outcome.words
        case .lookAtYourIPhone: "Please look at your iPhone"
        }
    }

    public var words: String {
        switch self {
        case let .answer(errand, outcome):
            errand.headline(outcome) == outcome.words ? outcome.more : errand.headline(outcome)
        case let .lookAtYourIPhone(who): "Bluebox can't tell if the call with \(who) is over. If you still see it there, press the red button."
        }
    }

    /// Which buttons it has.
    public var kind: Kind? {
        guard case let .answer(_, outcome) = self else { return nil }
        return outcome == .gotIt ? .gotIt : .notYet
    }

    public enum Kind: String, CaseIterable, Sendable {
        case gotIt = "got-it"
        case notYet = "not-yet"

        public var buttons: [Button] { self == .gotIt ? [.copy, .words] : [.again, .words] }
    }

    public enum Button: String, Sendable {
        case copy
        case again
        case words

        public var title: String {
            switch self {
            case .copy: "Copy"
            case .again: "Try again"
            case .words: "Read the talk"
            }
        }

        var sign: String {
            switch self {
            case .copy: "doc.on.doc"
            case .again: "phone.arrow.up.right"
            case .words: "text.bubble"
            }
        }
    }

    /// "Dr. Lee: Tuesday at 10:30"
    public var toCopy: String {
        guard case let .answer(errand, outcome) = self else { return words }
        let answer = errand.bigWords(outcome)
        return errand.places.count == 1 ? "\(errand.who): \(answer)" : answer
    }

    public var errandId: String? {
        if case let .answer(errand, _) = self { errand.id } else { nil }
    }
}

/// Tells the person something while they do something else.
@MainActor
public protocol Teller: AnyObject {
    /// Comes with the first answer, so the Mac asks for its permission when it makes sense.
    func prepare()
    func tell(_ notice: Notice)
    /// The next call takes the place of an answer that nobody has read yet.
    func remind(_ notice: Notice)
}

@MainActor
public final class MacNotices: NSObject, Teller, UNUserNotificationCenterDelegate {
    /// A press on a notice or on one of its buttons, with the errand it is about.
    public var onPress: @MainActor (_ errandId: String?, _ button: Notice.Button?) -> Void = { _, _ in }
    /// The answer is on the screen already, in the window or at the top. Then a sound is enough.
    public var isSeenAnyway: @MainActor (Notice) -> Bool = { _ in false }
    /// The person looks at the window right now.
    public var isInFront: @MainActor () -> Bool = { false }
    public var isLoud: @MainActor () -> Bool = { true }
    public var makeASound: @MainActor () -> Void = {}

    private let center: UNUserNotificationCenter
    private static let errand = "errand"
    private static let looking = "look-at-your-iphone"

    /// Only an app with a name can put up notices. Anything else would end the process.
    public init?(bundle: Bundle = .main) {
        guard bundle.bundleURL.pathExtension == "app", bundle.bundleIdentifier != nil else { return nil }
        center = .current()
        super.init()
        center.delegate = self
        center.setNotificationCategories(Set(Notice.Kind.allCases.map { kind in
            UNNotificationCategory(
                identifier: kind.rawValue,
                actions: kind.buttons.map { UNNotificationAction(identifier: $0.rawValue, title: $0.title, options: $0 == .copy ? [] : .foreground, icon: UNNotificationActionIcon(systemImageName: $0.sign)) },
                intentIdentifiers: [], hiddenPreviewsBodyPlaceholder: "An answer is here", options: []
            )
        }))
    }

    public func prepare() {
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    /// They were looked at in the app, so they need not lie around any more.
    public func takeAway(_ errandIds: [String]) { center.removeDeliveredNotifications(withIdentifiers: errandIds) }

    public func tell(_ notice: Notice) {
        if isSeenAnyway(notice) { return makeASound() }
        putUp(notice, isLoud: isLoud())
    }

    public func remind(_ notice: Notice) { if !isInFront() { putUp(notice, isLoud: false) } }

    private func putUp(_ notice: Notice, isLoud: Bool) {
        let content = UNMutableNotificationContent()
        content.title = notice.title
        content.body = notice.words
        content.sound = isLoud ? .default : nil
        if let kind = notice.kind { content.categoryIdentifier = kind.rawValue }
        if let errandId = notice.errandId { content.userInfo = [MacNotices.errand: errandId] }
        center.add(UNNotificationRequest(identifier: notice.errandId ?? MacNotices.looking, content: content, trigger: nil))
    }

    public nonisolated func userNotificationCenter(
        _: UNUserNotificationCenter,
        willPresent _: UNNotification,
        withCompletionHandler present: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        present([.banner, .sound])
    }

    public nonisolated func userNotificationCenter(
        _: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler done: @escaping () -> Void
    ) {
        let errandId = response.notification.request.content.userInfo["errand"] as? String
        let button = Notice.Button(rawValue: response.actionIdentifier)
        Task { @MainActor in onPress(errandId, button) }
        done()
    }
}

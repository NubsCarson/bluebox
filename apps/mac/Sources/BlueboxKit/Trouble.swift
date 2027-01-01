// spec/console/calls.md, "Story: Call somebody from my own phone"
import Foundation

/// Why it does not go on, in words for the person, and what helps.
public struct Trouble: Equatable, Sendable {
    public enum Help: Equatable, Sendable {
        case writeAgain
        case pressAgain
        case openPage(URL)
        case getThisMacReady
        case lookAtTheIPhone
    }

    public let code: String
    public let words: String
    public let help: Help

    init(_ code: String, _ words: String, _ help: Help) {
        self.code = code
        self.words = words
        self.help = help
    }
}

extension Trouble {
    static let freeCallIsUsed = "FREE_CALL_IS_USED"
    static let freeTriesAreUsed = "FREE_TRIES_ARE_USED"
    static let nothingWritten = Trouble("nothing_written", "Write who to call, and what for.", .writeAgain)
    static let noTask = Trouble("no_task", "And what should Bluebox ask them?", .writeAgain)
    static let noReply = Trouble("no_reply", "Write a short answer first.", .writeAgain)
    static let notRead = Trouble("no_answer", "Bluebox did not answer. Nobody was called. Press Return again.", .pressAgain)
    static let nobodyWasCalled = Trouble("nobody_was_called", "Bluebox stopped for a moment, so nobody was called. Everything you wrote is still here.", .pressAgain)
    static let stopped = Trouble("stopped", "Bluebox stopped for a moment. Everything you wrote is still here.", .pressAgain)
    static let stillWaiting = Trouble("still_waiting", "This one was still waiting. It took a while, so nobody was called.", .pressAgain)
    static let readyNow = Trouble("ready_now", "Everything is ready. Call now?", .pressAgain)
    static let notChanged = Trouble("no_answer", "Bluebox did not answer. Look again in a moment.", .pressAgain)

    static func tooLong(by letters: Int) -> Trouble {
        Trouble("too_long", "That's a bit long. Take out about \(letters) \(letters == 1 ? "letter" : "letters").", .writeAgain)
    }

    private static func account(_ code: String, _ words: String, _ page: String) -> Trouble {
        Trouble(code, words, URL(string: "https://app.blueboxphone.com/\(page)").map(Help.openPage) ?? .pressAgain)
    }

    private static let known: [String: Trouble] = Dictionary(uniqueKeysWithValues: [
        Trouble("person_required", "No yes, so nobody was called. Everything is still here.", .pressAgain),
        Trouble("stopped", "You stopped it, so nobody was called.", .pressAgain),
        Trouble("audio_lease_busy", "Your phone line is busy, so nobody was called. End the other call first.", .pressAgain),
        Trouble("no_phone", "Your Mac can't reach your iPhone. Bring it close, and put both on the same Wi-Fi.", .pressAgain),
        Trouble("wifi_off", "The Wi-Fi of this Mac is off. Turn it on, and put your iPhone on the same one.", .pressAgain),
        Trouble("calls_from_iphone_off", "This Mac is not set to call with your iPhone. Open the app Phone or FaceTime, then its Settings, and tick “Calls from iPhone”.", .pressAgain),
        Trouble("cannot_hang_up", "Your Mac took back one OK, so nobody was called. Bluebox calls nobody when it can't hang up.", .getThisMacReady),
        Trouble("too_old", "A part of Bluebox is older than this app. Quit Bluebox and open it again.", .pressAgain),
        Trouble("locked", "This Mac's Bluebox did not know the app. Quit Bluebox and open it again.", .pressAgain),
        account("NO_KEY", "Connect your account first. Your wish waits here.", "calls?to=key"),
        account("SIGN_IN", "Connect your account again. Your wish waits here.", "calls?to=key"),
        account("NO_MONEY", "You have no minutes left. Your wish waits here.", "plans#more"),
        account("NO_PLAN", "You need a plan to call. Your wish waits here.", "plans"),
        account(freeCallIsUsed, "Your free call is used. Calls go on for \(SetUpWords.price) a month. Your wish waits here.", "plans"),
        account(freeTriesAreUsed, "Your three free tries are used. Calls go on for \(SetUpWords.price) a month. Your wish waits here.", "plans"),
        account("FREE_LIMIT", "Free calls are used up for today. Try tomorrow, or start for \(SetUpWords.price).", "plans"),
        Trouble("FREE_BUSY", "Many free calls are running right now. Try again in ten minutes, or start for \(SetUpWords.price).", .pressAgain),
        account("NO_VOICE", "Your Bluebox needs a voice first. Your wish waits here.", "voice"),
        account("NOT_FOUND", "Your Bluebox needs a voice first. Your wish waits here.", "voice"),
        account("FROZEN", "Your account is on hold, so no calls can go out.", "account"),
        account("DAY_LIMIT", "You reached your limit for today.", "billing"),
        Trouble("NO_ANSWER", "Bluebox can't reach your account. Is this Mac online?", .pressAgain),
    ].map { ($0.code, $0) })

    var leadsToTheSetUp: Bool { help == .getThisMacReady || ["NO_KEY", "SIGN_IN"].contains(code) }
    var isAboutMoney: Bool { ["NO_MONEY", "NO_PLAN", Trouble.freeCallIsUsed, Trouble.freeTriesAreUsed, "FREE_LIMIT"].contains(code) }

    static func minutesAreThere(_ minutes: Int, who: String) -> Trouble {
        Trouble("minutes_are_there", "You have \(minutes == 1 ? "one minute" : "\(minutes) minutes"). Call \(who)?", .pressAgain)
    }

    init(_ error: any Error, otherwise: Trouble) {
        guard case let .refused(said, words) = error as? HomeTrouble else { self = otherwise; return }
        let code = said != "NO_PLAN" ? said : words.contains("free tries") ? Trouble.freeTriesAreUsed : words.contains("free call") ? Trouble.freeCallIsUsed : said
        let help = code == "policy_denied" ? Help.getThisMacReady : otherwise.help
        self = Trouble.known[code] ?? Trouble(code, words.isEmpty ? otherwise.words : words, help)
    }
}

extension Wish {
    static let longestTask = 300

    /// The Mac's own window must show the whole task, so a longer one is not sent.
    var trouble: Trouble? {
        if bare.what.isEmpty { return bare.who.isEmpty ? .nothingWritten : .noTask }
        let tooMany = bare.what.utf16.count - Wish.longestTask
        return tooMany > 0 ? .tooLong(by: tooMany) : nil
    }
}

private let clock = #"(?:at|around|by|before|after) \d{1,2}(?::\d{2})?(?: ?[ap]\.?m\b\.?)?"#
private let day = #"(?:(?:this|next|on) )?(?:today|tonight|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|weekend|week|month)(?: (?:morning|afternoon|evening|night))?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}"#
private let dayOrTime = #"\b(?:(?:\#(day))(?:,? \#(clock))?|\#(clock)(?: (?:\#(day)))?)(?![\p{L}\d])"#

// spec/console/calls.md, "Story: Call somebody from my own phone / A saved wish is one press away, and what changes each time is asked first"
/// "Friday at 7" of last week is not the Friday of this week, so a saved wish asks for it again.
public func partThatChanges(in what: String) -> Range<String.Index>? {
    what.range(of: dayOrTime, options: [.regularExpression, .caseInsensitive])
}

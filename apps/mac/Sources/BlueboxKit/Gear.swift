// spec/core/home.md, "Story: Pick who speaks for me and see what I have left"; spec/mac/index.md, "Story: See and manage everything without the website"
import Foundation
import Observation

// spec/mac/index.md, "Story: Get this Mac ready without Terminal / The first call is free, and nobody is asked for a plan before it"
public enum FreeCallAnswer: String, Sendable {
    case isThere = "ItIsThere"
    case isUsedUp = "ItIsUsedUp"
    case triesAreUsed = "TheTriesAreUsed"
    case usedUpForToday = "UsedUpForToday"
    case tooManyAtOnce = "TooManyAtOnce"
    case noFreeCalls = "NoFreeCalls"

    /// This person has not had it yet, even if it can't begin right now.
    public var isStillTheirs: Bool { [.isThere, .usedUpForToday, .tooManyAtOnce].contains(self) }
}

public struct Account: Equatable, Sendable {
    public let plan: String?
    public let minutesLeft: Int?
    public let renewsAt: Date?
    public let endsAt: Date?
    public let email: String?
    /// Nil with a plan, and when the service says nothing about it.
    public let free: FreeCallAnswer?
    /// Nil when the service did not say it. The price is called planned only while the service says that nothing is for sale.
    public let isOnSale: Bool?
    public var hasOnlyTheFreeCall: Bool { plan == nil && free == .isThere }
    /// The own voice speaks with a plan only. Until then a ready one does.
    public var needsAPlanForAVoice: Bool { plan == nil && free != nil }

    public init(plan: String? = nil, minutesLeft: Int? = nil, renewsAt: Date? = nil, endsAt: Date? = nil, email: String? = nil, free: FreeCallAnswer? = nil, isOnSale: Bool? = nil) {
        (self.plan, self.minutesLeft, self.renewsAt, self.endsAt, self.email, self.free, self.isOnSale) = (plan, minutesLeft, renewsAt, endsAt, email, free, isOnSale)
    }

    public static let nobody = Account()
}

/// Whether Bluebox picks up calls to the iPhone, in the words of the program.
public struct PickingUp: Equatable, Sendable {
    public let isOn: Bool
    public let words: [String]

    public init(isOn: Bool, words: [String]) { (self.isOn, self.words) = (isOn, words) }
}

public enum PickUpChange: String, Sendable {
    case look
    case on
    case off
}

public func readPickingUp(_ data: Data) throws -> PickingUp {
    let answer = try Fields(data)
    guard answer.names.contains("isOn") else { throw NotUnderstood() }
    return PickingUp(isOn: answer.isTrue("isOn"), words: answer.texts("inWords"))
}

public protocol GearService: Sendable {
    func account() async throws -> Account
    func call(for name: String) async throws
    func save(number: String, as name: String) async throws
    func forget(number: String) async throws
    func askFirst(_ asks: Bool) async throws
    func signOut() async throws
    func pickUp(_ change: PickUpChange) async throws -> PickingUp
}

public func readAccount(_ data: Data) throws -> Account {
    let answer = try Fields(data)
    guard answer.names.contains("minutesLeft") else { throw NotUnderstood() }
    return Account(
        plan: answer.textIfAny("plan"), minutesLeft: answer.number("minutesLeft").map { Int($0) }, renewsAt: answer.time("renewsAt"), endsAt: answer.time("endsAt"),
        email: answer.textIfAny("email"), free: answer.names.contains("freeCall") ? FreeCallAnswer(rawValue: answer.inside("freeCall").text("answer")) : nil,
        isOnSale: answer.names.contains("isOnSale") ? answer.isTrue("isOnSale") : nil
    )
}

extension HomeErrands: GearService {
    public func account() async throws -> Account { try await understand(ask("account", waits: Wait.look), readAccount) }
    public func call(for name: String) async throws { try await act("setCallerName", ["name": name]) }
    public func save(number: String, as name: String) async throws { try await act("saveNumber", ["destination": number, "name": name]) }
    public func forget(number: String) async throws { try await act("forgetNumber", ["destination": number]) }
    public func askFirst(_ asks: Bool) async throws { try await act("setAsksFirst", ["asks": asks], waits: Wait.person) }
    public func signOut() async throws { _ = try await ask("key", "DELETE", waits: Wait.work) }
    public func pickUp(_ change: PickUpChange) async throws -> PickingUp {
        try await understand(ask("pick-up", "POST", ["change": change.rawValue], waits: change == .look ? Wait.look : Wait.person), readPickingUp)
    }
}

@MainActor
@Observable
public final class GearRoom {
    public enum Fold: Sendable {
        case numbers
        case saved
        case delete
    }

    public private(set) var account: Account?
    public private(set) var isDeleting = false
    /// Nil until the program has said it.
    public private(set) var pickingUp: PickingUp?
    public private(set) var isChangingPickUp = false
    /// Signed out, but it can still come back.
    private var isLeaving = false
    public var fold: Fold?

    @ObservationIgnored private var service: (any HomeService)?
    @ObservationIgnored private let board: Switchboard
    @ObservationIgnored private let bin: Bin
    private var goneNumbers: Set<String> = []
    private var goneSaved: Set<String> = []

    public init(board: Switchboard, bin: Bin) { (self.board, self.bin) = (board, bin) }

    @discardableResult
    public func reached(_ service: (any HomeService)?) -> Task<Void, Never> {
        self.service = service
        return look()
    }

    /// An account that can't be asked right now stays as it was seen last.
    @discardableResult
    public func look() -> Task<Void, Never> {
        guard let service else { return Task {} }
        return Task {
            if let next = try? await service.account(), !isLeaving, next != account { account = next }
            if let next = try? await service.pickUp(.look), !isChangingPickUp, next != pickingUp { pickingUp = next }
        }
    }

    // spec/mac/index.md, "Story: See and manage everything without the website / One switch lets Bluebox pick up, and it shows what the program says"
    @discardableResult
    public func pickUp(_ isOn: Bool) -> Task<Void, Never> {
        guard let service, !isChangingPickUp else { return Task {} }
        isChangingPickUp = true
        return Task {
            defer { isChangingPickUp = false }
            do { pickingUp = try await service.pickUp(isOn ? .on : .off) } catch {
                switch error as? HomeTrouble {
                case .refused("no_name", _): bin.say("Write your name above first. Callers hear whose phone it is.")
                case let .refused(_, words) where !words.isEmpty: bin.say(words)
                default: bin.say("That didn't work. Your phone just rings.")
                }
            }
        }
    }

    public var pickUpWords: String {
        guard let pickingUp, pickingUp.isOn else { return "Until midnight, as you had it last time. At first that is only numbers that are not in your Contacts. It's new: no real caller has tried it yet." }
        return pickingUp.words.prefix(2).joined(separator: " ")
    }

    public var numbers: [SavedNumber] { board.numbers.filter { !goneNumbers.contains($0.number) } }
    public var saved: [SavedErrand] { board.saved.filter { !goneSaved.contains($0.id) } }
    public var isSignedIn: Bool { account.map { $0 != .nobody } ?? true }

    /// Never a zero that is not true.
    public var headline: Headline {
        guard let account else { return Headline("One moment.", "I'm asking how many minutes you have.") }
        guard account != .nobody else { return Headline("Not signed in yet.", "Everything that works without an account works.") }
        if account.plan == nil {
            switch account.free {
            case .isThere, .tooManyAtOnce: return Headline("First call free.", "At most 3 minutes, and hold music counts. Then \(SetUpWords.price) a month\(account.isOnSale == false ? " (planned)" : "").")
            case .usedUpForToday: return Headline("Free calls are used up for today.", "Try tomorrow, or start for \(SetUpWords.price).")
            case .triesAreUsed: return Headline("Your three free tries are used.", "Calls go on for \(SetUpWords.price) a month.")
            case .isUsedUp: return Headline("Your free call is used.", "Calls go on for \(SetUpWords.price) a month.")
            case .noFreeCalls, nil: break
            }
        }
        let plan = account.plan.map { $0.prefix(1).uppercased() + $0.dropFirst() }
        var below = plan.map { ["\($0)."] } ?? []
        if let ends = account.endsAt { below.append("It ends on \(GearRoom.day(ends)).") } else if let new = account.renewsAt { below.append("New ones come on \(GearRoom.day(new)).") }
        let left = account.minutesLeft.map { $0 == 0 ? "No minutes left." : $0 == 1 ? "One minute left." : "\($0) minutes left." }
        return Headline(left ?? plan.map { "You have \($0)." } ?? "Signed in.", left == nil && !below.isEmpty ? below.dropFirst().joined(separator: " ") : below.joined(separator: " "))
    }

    private static func day(_ date: Date) -> String { date.formatted(.verbatimIn("LLLL d", .current)) }

    // MARK: Changes

    private func change(_ otherwise: String = "That didn't work. Try it again in a moment.", _ work: @escaping @Sendable (any HomeService) async throws -> Void) {
        guard let service else { return bin.say(otherwise) }
        Task {
            do { try await work(service) } catch {
                if case let .refused(code, words) = error as? HomeTrouble, !words.isEmpty, code != "person_required" { bin.say(words) } else { bin.say(otherwise) }
            }
            await board.look()
        }
    }

    public func callFor(_ name: String) {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, name != board.callerName else { return }
        change { try await $0.call(for: name) }
    }

    public func askFirst(_ asks: Bool) { change("It stays as it was.") { try await $0.askFirst(asks) } }

    public func save(number: String, as name: String) {
        let (number, name) = (number.trimmingCharacters(in: .whitespacesAndNewlines), name.trimmingCharacters(in: .whitespacesAndNewlines))
        guard !number.isEmpty else { return }
        change { try await $0.save(number: number, as: name) }
    }

    public func delete(_ one: SavedNumber) {
        goneNumbers.insert(one.number)
        bin.put("\(one.name.isEmpty ? phoneWords(one.number) : one.name) is deleted.") { [weak self] in
            self?.goneNumbers.remove(one.number)
        } forGood: { [weak self, service, board] in
            defer { self?.goneNumbers.remove(one.number) }
            do { try await service?.forget(number: one.number) } catch { return "This number could not be deleted. It is still there." }
            await board.look()
            return nil
        }
    }

    /// The program knows no rename: the new name is saved first, then the old one goes.
    public func rename(_ one: SavedErrand, to name: String) {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, name != one.name else { return }
        Task {
            if let trouble = await board.save(one.wish, as: name).value { return bin.say(trouble.words) }
            _ = await board.forget(one).value
        }
    }

    public func delete(_ one: SavedErrand) {
        goneSaved.insert(one.id)
        bin.put("“\(one.name)” is deleted.") { [weak self] in
            self?.goneSaved.remove(one.id)
        } forGood: { [weak self, board] in
            defer { self?.goneSaved.remove(one.id) }
            return await board.forget(one).value == nil ? nil : "“\(one.name)” could not be deleted. It is still there."
        }
    }

    /// A call that runs needs the account.
    public var maySignOut: Bool { !board.isBusy && !board.isAhead }

    public func signOut() {
        guard let service, let before = account, maySignOut else { return }
        (account, isLeaving) = (.nobody, true)
        bin.put("You are signed out.") { [weak self] in
            self?.account = before
            self?.isLeaving = false
        } forGood: { [weak self] in
            defer { self?.isLeaving = false }
            do { try await service.signOut() } catch {
                self?.account = before
                return "That didn't work. You are still signed in."
            }
            return nil
        }
    }

    // MARK: Gone for good

    /// Nothing goes while somebody may be on the line.
    public var mayDeleteAll: Bool { !board.isBusy && !isDeleting }

    @discardableResult
    public func deleteAllCalls() -> Task<Bool, Never> {
        guard let service, mayDeleteAll else { return Task { false } }
        isDeleting = true
        return Task {
            defer { isDeleting = false }
            do { try await service.forgetAllCalls() } catch {
                if case let .refused(_, words) = error as? HomeTrouble, !words.isEmpty { bin.say(words) } else { bin.say("Your calls could not be deleted. They are still there.") }
                return false
            }
            await board.look()
            bin.say("All calls are deleted. Your settings, your saved calls and who said never to call again stay.")
            return true
        }
    }

    /// Calls, numbers, saved calls, my own voice and the account on this Mac. The plan stays until it is ended on app.blueboxphone.com.
    @discardableResult
    public func deleteEverything() -> Task<Bool, Never> {
        guard let service, mayDeleteAll else { return Task { false } }
        isDeleting = true
        let (numbers, saved) = (board.numbers, board.saved)
        return Task {
            defer { isDeleting = false }
            do {
                if let off = try? await service.pickUp(.off) { pickingUp = off }
                try await service.forgetAllCalls()
                for one in numbers { try await service.forget(number: one.number) }
                for one in saved { try await service.forget(savedId: one.id) }
                for voice in try await service.voices().all where voice.isOwn { _ = try await service.delete(voice: voice.id) }
                try await service.signOut()
            } catch {
                await board.lookAgain()
                look()
                bin.say("Not everything could be deleted. Hold the button once more.")
                return false
            }
            account = .nobody
            board.forgetWhatWasWritten()
            await board.lookAgain()
            return true
        }
    }
}

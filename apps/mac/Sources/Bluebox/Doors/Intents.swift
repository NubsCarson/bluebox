// spec/mac/index.md, "Story: Ask for a call from wherever I am / Every other door only fills in the bar"
import AppIntents
import BlueboxKit

/// What Spotlight and the Shortcuts app can do with Bluebox. It reaches the app through this one.
@MainActor
final class SpotlightDoor {
    static let shared = SpotlightDoor()
    weak var desk: Desk?

    /// The app may just have started for this.
    func whenOpen() async -> Desk? {
        for _ in 0..<100 where desk == nil { try? await Task.sleep(for: .milliseconds(50)) }
        return desk
    }
}

struct WriteAMission: AppIntent {
    static let title: LocalizedStringResource = "Make a Call for Me"
    static let description = IntentDescription("Puts your words into Bluebox. It calls when you press Return there.")
    static let openAppWhenRun = true

    @available(macOS 26, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    @Parameter(title: "Mission", description: "Who to call, and what for", requestValueDialog: "Who should I call, and what for?")
    var mission: String

    static var parameterSummary: some ParameterSummary { Summary("Let Bluebox call: \(\.$mission)") }

    @MainActor
    func perform() async throws -> some IntentResult {
        await SpotlightDoor.shared.whenOpen()?.bring(mission)
        return .result()
    }
}

/// Only the name leaves the app. Answers, talks and numbers stay out of Spotlight, because everybody at this Mac can read it.
struct SavedMission: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Saved Call"
    static let defaultQuery = SavedMissions()

    let id: String
    let name: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct SavedMissions: EntityStringQuery {
    @MainActor private func all() async -> [SavedMission] { await SpotlightDoor.shared.whenOpen()?.board.saved.map { SavedMission(id: $0.id, name: $0.name) } ?? [] }

    func entities(for ids: [String]) async throws -> [SavedMission] { await all().filter { ids.contains($0.id) } }
    func entities(matching words: String) async throws -> [SavedMission] { await all().filter { $0.name.localizedStandardContains(words) } }
    func suggestedEntities() async throws -> [SavedMission] { await all() }
}

struct UseASavedOne: AppIntent {
    static let title: LocalizedStringResource = "Use a Saved Call"
    static let description = IntentDescription("Puts a saved call into Bluebox. It calls when you press Return there.")
    static let openAppWhenRun = true

    @available(macOS 26, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    @Parameter(title: "Saved call") var saved: SavedMission

    static var parameterSummary: some ParameterSummary { Summary("Let Bluebox do \(\.$saved)") }

    @MainActor
    func perform() async throws -> some IntentResult {
        if let desk = await SpotlightDoor.shared.whenOpen(), let one = desk.board.saved.first(where: { $0.id == saved.id }) { desk.bring(one.wish.sentence) }
        return .result()
    }
}

struct HangUpNow: AppIntent {
    static let title: LocalizedStringResource = "Hang Up"
    static let description = IntentDescription("Ends the call that Bluebox makes, and everything that would come after it.")

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let board = await SpotlightDoor.shared.whenOpen()?.board, board.stopWords != nil else { return .result(dialog: "Nobody is on the line.") }
        await board.hangUp().value
        if case .lookAtYourIPhone = board.moment { return .result(dialog: "Please look at your iPhone.") }
        return .result(dialog: "The call is over.")
    }
}

struct BlueboxShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: WriteAMission(), phrases: ["Make a call with \(.applicationName)", "Let \(.applicationName) call"], shortTitle: "Make a Call for Me", systemImageName: "phone.arrow.up.right")
        AppShortcut(intent: UseASavedOne(), phrases: ["Use a saved call in \(.applicationName)"], shortTitle: "Use a Saved Call", systemImageName: "bookmark")
        AppShortcut(intent: HangUpNow(), phrases: ["Hang up \(.applicationName)"], shortTitle: "Hang Up", systemImageName: "phone.down")
    }
}

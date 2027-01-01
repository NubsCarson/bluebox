// spec/mac/index.md, "Story: Ask for a call from wherever I am / Every other door only fills in the bar"
import AppKit
import BlueboxKit
import Observation
import SwiftUI
import UniformTypeIdentifiers

/// The ways in from other apps: Services, a drop, a pasted picture, the icon in the Dock, a copied number. Each of them only fills in the bar.
@MainActor
@Observable
final class Doors: NSObject {
    static let types: [UTType] = [.vCard, .image, .fileURL, .utf8PlainText]

    /// A picture is being read.
    private(set) var isReading = false
    /// Only that there is one. It is read when the person presses Paste.
    private(set) var copiedNumber: String?
    @ObservationIgnored weak var desk: Desk?
    @ObservationIgnored private var seenPaste = -1

    // MARK: Services

    @objc func letBlueboxCall(_ board: NSPasteboard, userData _: String, error _: AutoreleasingUnsafeMutablePointer<NSString?>) {
        if let words = board.string(forType: .string) { take(wordsForTheBar(from: words)) }
    }

    // MARK: Files and drops

    func open(_ files: [URL]) {
        guard let file = files.first, let data = try? Data(contentsOf: file), data.count < 40_000_000 else { return }
        read(data, as: UTType(filenameExtension: file.pathExtension) ?? .data)
    }

    func take(_ things: [NSItemProvider]) -> Bool {
        for type in Doors.types {
            guard let thing = things.first(where: { $0.hasItemConformingToTypeIdentifier(type.identifier) }) else { continue }
            isReading = true
            _ = thing.loadDataRepresentation(for: type) { [weak self] data, _ in
                Task { @MainActor in
                    self?.isReading = false
                    guard let data else { return }
                    if type == .fileURL, let file = URL(dataRepresentation: data, relativeTo: nil) { self?.open([file]) } else { self?.read(data, as: type) }
                }
            }
            return true
        }
        return false
    }

    private func read(_ data: Data, as type: UTType) {
        if type.conforms(to: .vCard) { return take(wordsForTheBar(card: data)) }
        guard type.conforms(to: .image) else { return take(String(data: data, encoding: .utf8).map(wordsForTheBar(from:)) ?? .nothing) }
        isReading = true
        Task {
            let found = await wordsForTheBar(picture: data)
            isReading = false
            take(found)
        }
    }

    private func take(_ found: FoundWords) {
        guard let desk else { return }
        switch found {
        case let .words(words): desk.bring(words)
        case .nothing:
            desk.bring("")
            desk.bin.say("I found no phone number in it.")
        case let .several(found): askWhich(found)
        }
    }

    /// Several numbers: a small menu under the pointer, and the picked one stands in the bar.
    private func askWhich(_ found: [String]) {
        let menu = NSMenu(title: "Which one?")
        menu.addItem(.sectionHeader(title: "Which one?"))
        for words in found {
            let row = menu.addItem(withTitle: words, action: #selector(picked), keyEquivalent: "")
            row.target = self
        }
        menu.popUp(positioning: nil, at: NSEvent.mouseLocation, in: nil)
    }

    @objc private func picked(_ row: NSMenuItem) { desk?.bring("Call \(row.title) and ") }

    // MARK: The copied number

    /// macOS only says that there is a number. The clipboard itself is read when somebody presses Paste.
    func lookAtTheClipboard() {
        guard #available(macOS 15.4, *) else { return }
        let count = NSPasteboard.general.changeCount
        guard count != seenPaste else { return }
        seenPaste = count
        copiedNumber = nil
        Task {
            let kinds = try? await NSPasteboard.general.detectedPatterns(for: [\.phoneNumbers])
            if kinds?.isEmpty == false, count == NSPasteboard.general.changeCount { copiedNumber = "You copied a number" }
        }
    }

    func paste(_ words: String) {
        copiedNumber = nil
        take(wordsForTheBar(from: words))
    }
}

struct CopiedNumber: View {
    let words: String
    let desk: Desk
    @Environment(Doors.self) private var doors

    var body: some View {
        HStack(spacing: 12) {
            Text(words).words(15.5).foregroundStyle(Ink.soft)
            Spacer(minLength: 0)
            PasteButton(payloadType: String.self) { found in
                let first = found.first ?? ""
                Task { @MainActor in doors.paste(first) }
            }
            .labelStyle(.titleOnly)
            .buttonBorderShape(.capsule)
            .controlSize(.regular)
        }
        .frame(minHeight: 38)
    }
}

private struct TakesDrops: ViewModifier {
    let desk: Desk
    @Binding var isOver: Bool
    @Environment(Doors.self) private var doors

    func body(content: Content) -> some View {
        content.onDrop(of: Doors.types, isTargeted: $isOver) { doors.take($0) }
    }
}

extension View {
    func takesDrops(_ desk: Desk, isOver: Binding<Bool>) -> some View { modifier(TakesDrops(desk: desk, isOver: isOver)) }
}

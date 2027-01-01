import AppKit
import BlueboxKit

/// Only in the pretend app: everything that can go another way, so that somebody can look at it without waiting for a bad day.
@MainActor
final class PretendMenu: NSObject {
    typealias Turn = (title: String, turn: @MainActor () async -> Void)

    private let title: String
    private let turns: [Turn]

    init(_ title: String, _ turns: [Turn]) { (self.title, self.turns) = (title, turns) }

    var item: NSMenuItem {
        let holder = NSMenuItem()
        holder.submenu = NSMenu(title: title)
        for (at, one) in turns.enumerated() {
            let row = NSMenuItem(title: one.title, action: one.title.isEmpty ? nil : #selector(pressed), keyEquivalent: "")
            (row.target, row.tag) = (self, at)
            holder.submenu?.addItem(one.title.isEmpty ? .separator() : row)
        }
        return holder
    }

    @objc private func pressed(_ row: NSMenuItem) {
        let turn = turns[row.tag].turn
        Task { await turn() }
    }
}

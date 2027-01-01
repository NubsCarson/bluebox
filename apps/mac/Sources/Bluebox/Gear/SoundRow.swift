// spec/mac/sound.md, "Story: Speak into a call without another maker's program / There is always a way on"
import BlueboxKit
import SwiftUI

struct SoundRow: View {
    let isInACall: @MainActor () -> Bool
    @State private var work = SoundPartWork()
    @State private var problem = ""

    private var words: SoundPartWords { SoundPartWords(work.need, work.state) }

    var body: some View {
        Group {
            if work.isThere {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 14) {
                        Text("The Bluebox sound").words(16, .medium).foregroundStyle(Ink.text)
                        Spacer(minLength: 10)
                        if let press = words.press { Button(press) { Task { problem = ""; await work.add() } }.buttonStyle(Key(kind: .second, high: 34)) }
                        Button("Remove it") { Task { problem = await work.remove()?.words ?? "" } }.buttonStyle(QuietKey()).padding(.trailing, -8)
                    }
                    .frame(minHeight: 50)
                    if work.need != .nothing || work.state != .resting || !problem.isEmpty {
                        Text(problem.isEmpty ? words.text : problem).words(14.5).foregroundStyle(Ink.soft).fixedSize(horizontal: false, vertical: true).padding(.bottom, 12)
                    }
                    Hairline()
                }
                .disabled(work.state == .working)
            }
        }
        .onAppear {
            work.hasOwnCall = { [isInACall] in isInACall() }
            work.look()
        }
    }
}

// spec/console/calls.md, "Story: Call somebody from my own phone / The answer is the headline, and a good one needs a sentence of the other side"
import BlueboxKit
import SwiftUI

/// Under the answer: who said it, their own sentence, and what can be done with it.
struct AnswerStage: View {
    let desk: Desk
    let errand: Errand
    let outcome: Outcome
    var isSmall = false
    @Environment(\.fixedTime) private var fixed

    private var best: CalledPlace? { errand.places.first { $0.ending == errand.ending } ?? errand.places.first }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !isSmall { who.padding(.bottom, errand.proof == nil ? 18 : 16) }
            if let proof = errand.proof { Quote(words: proof, size: isSmall ? 18 : 22, said: said(proof)).padding(.bottom, 22) }
            AnswerKeys(desk: desk, errand: errand, outcome: outcome, isSmall: isSmall)
            if errand.places.count > 1 { PlaceList(errand: errand).padding(.top, 20) }
            if let words = errand.freeCallWords { FreeCallLine(words: words, size: isSmall ? 14 : 15) { desk.showPlans() }.padding(.top, 20) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var who: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(errand.places.count == 1 ? errand.who : "\(countWords(errand.places.count)) places").words(17, .semibold).foregroundStyle(Ink.text).lineLimit(1)
            if errand.places.count == 1, let number = errand.places.first?.number { Text(phoneWords(number)).words(15).monospacedDigit().foregroundStyle(Ink.faint) }
            Spacer(minLength: 0)
            Text(timeWords(errand.startedAt, now: fixed ?? .now)).words(14).monospacedDigit().foregroundStyle(Ink.faint)
        }
    }

    private func said(_ proof: String) -> String? {
        guard let best else { return nil }
        let talk = desk.board.said(with: best)
        guard let line = talk.first(where: { $0.speaker == .them && $0.words.contains(proof) }), let at = line.at, let began = talk.first?.at else { return "\(best.who) said that." }
        return "\(best.who) said that at \(clockWords(at.timeIntervalSince(began)))."
    }
}

/// One quiet line. Only the price in it can be pressed.
private struct FreeCallLine: View {
    let words: String
    let size: Double
    let showPlans: () -> Void

    var body: some View {
        let hasPrice = words.hasSuffix(SetUpWords.fromPrice)
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(hasPrice ? String(words.dropLast(SetUpWords.fromPrice.count + 1)) : words).words(size).foregroundStyle(Ink.soft)
            if hasPrice { Button(SetUpWords.fromPrice, action: showPlans).buttonStyle(QuietKey(size: size, color: Ink.blue)) }
        }
    }
}

struct AnswerKeys: View {
    let desk: Desk
    let errand: Errand
    let outcome: Outcome
    var isSmall = false

    private var isNothing: Bool { outcome.triesAgainFirst }

    var body: some View {
        HStack(spacing: 10) {
            if isNothing {
                Button("Try again") { desk.again(errand) }.buttonStyle(Key())
                Button("Leave it") { desk.done() }.buttonStyle(QuietKey())
            } else {
                Button("Done") { desk.done() }.buttonStyle(Key())
                if outcome != .youHungUp { SaveKey(isSaved: desk.isSaved(errand)) { desk.save(errand) } }
            }
            if errand.places.contains(where: { !desk.board.said(with: $0).isEmpty }) { Button("Every word") { desk.everyWord(of: errand) }.buttonStyle(QuietKey()) }
            Spacer(minLength: 0)
            if !isNothing {
                Button { desk.copyAnswer(errand) } label: { Image(systemName: "doc.on.doc") }.buttonStyle(RoundKey()).help("Copy the answer").accessibilityLabel("Copy the answer")
                Button { desk.again(errand) } label: { Image(systemName: "phone.arrow.up.right") }.buttonStyle(RoundKey()).help("Call again").accessibilityLabel("Call again")
            }
            if !isSmall { Button { desk.delete(errand) } label: { Image(systemName: "trash") }.buttonStyle(RoundKey()).help("Delete").accessibilityLabel("Delete this call") }
        }
    }
}

/// The same four with a right click, at Home and in Calls.
struct AnswerMenu: View {
    let again: () -> Void
    let copy: () -> Void
    let copyAll: () -> Void
    let delete: () -> Void

    var body: some View {
        Button("Call again", action: again)
        Button("Copy the answer", action: copy)
        Button("Copy every word", action: copyAll)
        Divider()
        Button("Delete", role: .destructive, action: delete)
    }
}

struct SaveKey: View {
    let isSaved: Bool
    let press: () -> Void

    var body: some View {
        Button(action: press) {
            HStack(spacing: 7) {
                if isSaved { Tick(side: 12) }
                Text(isSaved ? "Saved" : "Save this")
            }
        }
        .buttonStyle(Key(kind: .second))
        .disabled(isSaved)
        .moves(Motion.snappy, isSaved)
    }
}

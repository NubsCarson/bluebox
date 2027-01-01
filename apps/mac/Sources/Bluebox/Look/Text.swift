import BlueboxKit
import SwiftUI

/// The one sentence on top of every place, with one quiet line below it.
struct Head: View {
    let headline: Headline
    var size = 44.0

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            Text(headline.line)
                .title(size)
                .foregroundStyle(Ink.text)
                .monospacedDigit()
                .contentTransition(headline.line.contains(where: \.isNumber) ? .numericText(countsDown: true) : .identity)
                .fixedSize(horizontal: false, vertical: true)
                .swaps(headline.line.filter { !$0.isNumber })
                .accessibilityAddTraits(.isHeader)
            if !headline.below.isEmpty {
                Text(headline.below)
                    .words(17)
                    .lineSpacing(3)
                    .foregroundStyle(Ink.soft)
                    .fixedSize(horizontal: false, vertical: true)
                    .swaps(headline.below)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .moves(Motion.smooth, headline)
        .modifier(SaysAloud(words: "\(headline.line) \(headline.below)", id: headline.line.filter { !$0.isNumber }))
    }
}

/// A screen reader hears the headline when it changes, but never the call itself.
private struct SaysAloud: ViewModifier {
    let words: String
    let id: String

    func body(content: Content) -> some View {
        content.onChange(of: id) { AccessibilityNotification.Announcement(words).post() }
    }
}

/// Their sentence. The quote mark hangs outside the column.
struct Quote: View {
    let words: String
    var size = 22.0
    var said: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text("\(words)”")
                .words(size)
                .lineSpacing(size * 0.22)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
                .hangingQuote { Text("“").words(size) }
                .foregroundStyle(Ink.text)
            if let said { Text(said).words(14).foregroundStyle(Ink.faint).monospacedDigit() }
        }
    }
}

extension View {
    /// The first mark stands outside, so all lines begin at the same edge.
    func hangingQuote(_ mark: () -> some View) -> some View {
        overlay(alignment: .topLeading) { mark().fixedSize().alignmentGuide(.leading) { $0.width }.accessibilityHidden(true) }
    }
}

/// Text in which the searched words are marked.
struct Marked: View {
    let words: String
    let search: String
    @Environment(\.colorScheme) private var scheme

    var body: some View { Text(marked) }

    private var marked: AttributedString {
        var text = AttributedString(words)
        for hit in hits(of: search, in: words) {
            guard let range = Range(hit, in: text) else { continue }
            text[range].backgroundColor = Ink.hit.of(scheme)
        }
        return text
    }
}

struct Hairline: View {
    var body: some View { Rectangle().fill(Ink.hair).frame(height: 1).accessibilityHidden(true) }
}

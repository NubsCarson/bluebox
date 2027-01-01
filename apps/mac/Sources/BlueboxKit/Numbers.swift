// spec/mac/index.md, "Story: Ask for a call from wherever I am / Every other door only fills in the bar"
import Contacts
import Foundation
import Vision

/// What somebody dropped, pasted or selected, turned into words for the bar. Nothing leaves this Mac, and nobody is called by it.
public enum FoundWords: Equatable, Sendable {
    case words(String)
    /// Several numbers. The person says which one.
    case several([String])
    case nothing
}

private let mostLetters = 20_000

/// The phone numbers in a text, each once, five at most.
public func numbers(in text: String) -> [String] {
    let text = String(text.prefix(mostLetters))
    guard let looker = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.phoneNumber.rawValue) else { return [] }
    var found: [String] = []
    for hit in looker.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
        guard let number = hit.phoneNumber, (7...15).contains(number.filter(\.isNumber).count), !found.contains(where: { $0.filter(\.isNumber) == number.filter(\.isNumber) }) else { continue }
        found.append(number.trimmingCharacters(in: .whitespaces))
    }
    return Array(found.prefix(mostPlaces))
}

/// A sentence stays a sentence. A long text is only looked through for numbers.
public func wordsForTheBar(from text: String) -> FoundWords {
    let whole = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if whole.isEmpty { return .nothing }
    let found = numbers(in: whole)
    let line = whole.split(whereSeparator: \.isNewline).joined(separator: " ")
    if found.count == 1, line.count <= 40, line.filter(\.isNumber).count >= line.filter(\.isLetter).count { return .words("Call \(found[0]) and ") }
    if line.count <= Wish.longestTask { return .words(line) }
    return found.isEmpty ? .nothing : found.count == 1 ? .words("Call \(found[0]) and ") : .several(found)
}

/// A contact card gives a name and its numbers. No permission for the address book is needed for that.
public func wordsForTheBar(card: Data) -> FoundWords {
    guard let people = try? CNContactVCardSerialization.contacts(with: card), let one = people.first else { return .nothing }
    let name = CNContactFormatter.string(from: one, style: .fullName) ?? one.organizationName
    let found = one.phoneNumbers.map(\.value.stringValue).filter { $0.filter(\.isNumber).count >= 7 }
    guard let number = found.first else { return name.isEmpty ? .nothing : .words("Call \(name) and ") }
    return found.count == 1 ? .words("Call \([name, number].filter { !$0.isEmpty }.joined(separator: " ")) and ") : .several(found.prefix(mostPlaces).map { "\(name) \($0)" })
}

/// Reads a screenshot or a photo of a card on this Mac. The picture is not kept.
public func wordsForTheBar(picture: Data) async -> FoundWords {
    await Task.detached(priority: .userInitiated) {
        let question = VNRecognizeTextRequest()
        question.recognitionLevel = .accurate
        guard (try? VNImageRequestHandler(data: picture).perform([question])) != nil else { return .nothing }
        let lines = (question.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        let found = numbers(in: lines.joined(separator: "\n"))
        guard let number = found.first else { return .nothing }
        if found.count > 1 { return .several(found) }
        // On a card or a sign the name stands above the number, and it is the first line with letters in it.
        let name = lines.first { line in line.filter(\.isLetter).count >= 3 && numbers(in: line).isEmpty && !line.contains("@") && line.count <= 40 }
        return .words("Call \([name, number].compactMap(\.self).joined(separator: " ")) and ")
    }.value
}

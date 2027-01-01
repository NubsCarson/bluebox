// spec/mac/updates.md, "Story: Stay fresh without thinking about it / An update never goes in during a call"
import Foundation

public enum UpdateAnswer: Equatable, Sendable {
    case goesInNow
    case waitsForTheCall
    case waitsForAQuietMoment
}

public let quietMinutesBeforeAnUpdate = 10

public func updateAnswer(lineIsQuiet: Bool, missionGoesOn: Bool, personSaidNow: Bool, windowIsOpen: Bool, quietMinutes: Int) -> UpdateAnswer {
    if !lineIsQuiet || missionGoesOn { return .waitsForTheCall }
    if personSaidNow { return .goesInNow }
    return !windowIsOpen && quietMinutes >= quietMinutesBeforeAnUpdate ? .goesInNow : .waitsForAQuietMoment
}

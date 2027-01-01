// spec/mac/index.md, "Story: Get this Mac ready without Terminal"
import Foundation
import Testing

@testable import BlueboxKit

@Suite struct TheAnswerAboutTheAccount {
    private func read(_ status: Int, _ json: String) -> SetUpFacts.Account { Home.readSetUpAccount(status: status, data: Data(json.utf8)) }

    @Test func aPlanIsTheOnlyTick() {
        #expect(read(200, #"{"plan":"Bluebox","minutesLeft":87,"renewsAt":1800000000000,"endsAt":null,"email":"ann@example.com"}"#) == .paid)
        #expect(read(200, #"{"plan":null,"minutesLeft":0,"renewsAt":null,"endsAt":null,"email":"ann@example.com"}"#) == .noPlan)
        for (answer, account) in [("ItIsThere", SetUpFacts.Account.free), ("UsedUpForToday", .free), ("TooManyAtOnce", .free), ("ItIsUsedUp", .noPlan), ("TheTriesAreUsed", .noPlan), ("NoFreeCalls", .noPlan), ("SomethingNewer", .noPlan)] {
            #expect(read(200, #"{"plan":null,"minutesLeft":0,"email":"ann@example.com","freeCall":{"answer":"\#(answer)","triesLeft":3}}"#) == account)
        }
        #expect(read(200, #"{"plan":"Bluebox","minutesLeft":87,"email":"ann@example.com","freeCall":null}"#) == .paid)
        #expect(read(200, #"{"plan":null,"minutesLeft":null,"renewsAt":null,"endsAt":null,"email":null}"#) == .signedOut)
    }

    @Test func aRefusalSaysWhatIsMissingAndSilenceIsNotSignedOut() {
        #expect(read(409, #"{"ok":false,"error":"SIGN_IN","message":"x"}"#) == .signedOut)
        #expect(read(409, #"{"ok":false,"error":"NO_KEY","message":"x"}"#) == .signedOut)
        #expect(read(409, #"{"ok":false,"error":"NO_PLAN","message":"x"}"#) == .noPlan)
        #expect(read(409, #"{"ok":false,"error":"NO_ANSWER","message":"x"}"#) == .noAnswer)
        #expect(read(500, "nothing") == .noAnswer)
    }
}

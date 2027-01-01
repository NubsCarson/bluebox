// spec/mac/index.md, "Story: Use Bluebox like any other app"
import Foundation
import Testing

@testable import BlueboxKit

private let mom = PhoneCall(id: "call-1", number: "+14155550123", name: "Mom")

private func snapshot(status: String, mode: String = "MacContinuity", end: String? = nil, names: [String: String] = [:]) throws -> Data {
    try JSONSerialization.data(withJSONObject: [
        "mode": "live",
        "call": ["calls": [["callId": "call-1", "destination": "+14155550123", "mode": mode, "status": status]]],
        "metadata": ["names": names, "callEnds": end.map { ["call-1": $0] } ?? [:]],
    ] as [String: Any])
}

@Suite struct TheLine {
    @Test(arguments: ["CallPrepared", "CallCompleted", "CallEnded", "CallFailed", "CallKilled"])
    func aCallThatHasNotBegunOrIsOverIsQuiet(status: String) throws {
        #expect(try readLine(snapshot(status: status)) == .quiet)
    }

    @Test(arguments: ["CallArming", "CallArmed", "CallLive", "SomethingNewer"])
    func everyOtherStateCountsAsACall(status: String) throws {
        #expect(try readLine(snapshot(status: status, names: ["+14155550123": "Mom"])) == .onThePhone(mom))
    }

    @Test func aRehearsalIsNoPhoneCall() throws {
        #expect(try readLine(snapshot(status: "CallLive", mode: "Rehearsal")) == .quiet)
    }

    @Test func anUnprovedHangUpComesBeforeEverythingElse() throws {
        let line = try readLine(snapshot(status: "CallLive", end: "MaybeOnTheLine"))
        #expect(line == .maybeOnThePhone(PhoneCall(id: "call-1", number: "+14155550123", name: "")))
        #expect(line.call?.who == "+14155550123")
    }

    @Test(arguments: ["{}", "[]", "nothing", #"{"mode":"live"}"#])
    func anythingElseIsNoAnswer(words: String) {
        #expect(throws: (any Error).self) { try readLine(Data(words.utf8)) }
    }
}

// spec/mac/index.md, "Story: Use Bluebox like any other app / Bluebox never quits while a call may still be on the line"
@Suite struct Quitting {
    @Test func onlyAQuietLineLetsItQuit() {
        for before in [Line.quiet, .onThePhone(mom), .maybeOnThePhone(mom)] {
            #expect(mayQuit(now: .quiet, before: before, couldHoldACall: true) == .quit)
            #expect(mayQuit(now: .onThePhone(mom), before: before, couldHoldACall: true) == .hangUpFirst(mom))
            #expect(mayQuit(now: .maybeOnThePhone(mom), before: before, couldHoldACall: true) == .settleFirst(mom))
            #expect(mayQuit(now: .quiet, before: before, couldHoldACall: true, betweenTwo: "Mom") == .stopFirst("Mom"))
            #expect(mayQuit(now: .onThePhone(mom), before: before, couldHoldACall: true, betweenTwo: "Dad") == .hangUpFirst(mom))
        }
    }

    /// A wish that was sent and not called yet is worth one question.
    @Test func aWaitingWishIsAskedAboutAndACallComesFirst() {
        let waiting = ["Ask the gym if I can bring my dog", "Call Mom"]
        for before in [Line.quiet, .onThePhone(mom)] {
            #expect(mayQuit(now: .quiet, before: before, couldHoldACall: true, waiting: waiting) == .wishesWait(2, first: waiting[0]))
            #expect(mayQuit(now: .onThePhone(mom), before: before, couldHoldACall: true, waiting: waiting) == .hangUpFirst(mom))
            #expect(mayQuit(now: .maybeOnThePhone(mom), before: before, couldHoldACall: true, waiting: waiting) == .settleFirst(mom))
            #expect(mayQuit(now: .quiet, before: before, couldHoldACall: true, betweenTwo: "Mom", waiting: waiting) == .stopFirst("Mom"))
        }
        #expect(mayQuit(now: nil, before: .quiet, couldHoldACall: false, waiting: waiting) == .wishesWait(2, first: waiting[0]))
        #expect(mayQuit(now: nil, before: .quiet, couldHoldACall: true, waiting: waiting) == .personLooks(nil))
    }

    @Test func withoutAnAnswerAPersonLooksAtTheIPhone() {
        #expect(mayQuit(now: nil, before: .quiet, couldHoldACall: true) == .personLooks(nil))
        #expect(mayQuit(now: nil, before: .onThePhone(mom), couldHoldACall: false) == .personLooks(mom))
        #expect(mayQuit(now: nil, before: .maybeOnThePhone(mom), couldHoldACall: false) == .personLooks(mom))
        #expect(mayQuit(now: nil, before: .quiet, couldHoldACall: false) == .quit)
    }
}

// spec/mac/index.md, "Story: Use Bluebox like any other app / Bluebox comes back by itself, but not for ever"
@Suite struct ComingBack {
    @Test func itWaitsLongerEachTimeAndThenGivesUp() {
        var restarts = Restarts()
        let start = Date(timeIntervalSince1970: 0)
        let nexts = (0..<6).map { restarts.next(endedAt: start.addingTimeInterval(Double($0) * 10)) }
        #expect(nexts == [.again(after: 1), .again(after: 2), .again(after: 5), .again(after: 10), .again(after: 20), .givesUp])
    }

    @Test func fiveCalmMinutesAreANewBeginning() {
        var restarts = Restarts()
        let start = Date(timeIntervalSince1970: 0)
        for _ in 0..<5 { _ = restarts.next(endedAt: start) }
        #expect(restarts.next(endedAt: start.addingTimeInterval(301)) == .again(after: 1))
    }
}

// spec/mac/index.md, "Story: Use Bluebox like any other app / No link can dial"
@Suite struct WhereALinkGoes {
    private func goes(_ address: String) throws -> Way { try way(to: #require(URL(string: address))) }

    @Test func toTheBrowserOrToMail() throws {
        #expect(try goes("https://app.blueboxphone.com/plans#more") == .inTheBrowser)
        #expect(try goes("mailto:help@blueboxphone.com") == .inTheBrowser)
    }

    @Test(arguments: ["tel:+14155550123", "facetime-audio://+14155550123", "http://127.0.0.1:4291/", "http://example.com/", "file:///etc/hosts", "x-apple.systempreferences:com.apple.preference"])
    func orNowhere(address: String) throws {
        #expect(try goes(address) == .nowhere)
    }

    @Test func aDiskImageIsNoPlaceToStay() {
        #expect(isPlaceToStay(URL(fileURLWithPath: "/Applications/Bluebox.app")))
        #expect(!isPlaceToStay(URL(fileURLWithPath: "/Volumes/Bluebox/Bluebox.app")))
        #expect(!isPlaceToStay(URL(fileURLWithPath: "/private/var/folders/x/T/AppTranslocation/1/d/Bluebox.app")))
    }
}

// spec/mac/index.md, "Story: Use Bluebox like any other app"
@Suite struct TheStart {
    @Test func theDataFolderIsTheUsualOneUnlessAnotherIsNamed() {
        let home = URL(fileURLWithPath: "/Users/ann", isDirectory: true)
        #expect(Launch(arguments: ["Bluebox"], homeDir: home).dataDir.path == "/Users/ann/.bluebox")
        let named = Launch(arguments: ["Bluebox", "--data-dir", "/tmp/a", "--port", "5460"], homeDir: home)
        #expect(named.dataDir.path == "/tmp/a")
        #expect(named.port == 5460)
        #expect(Launch(arguments: ["Bluebox", "--port", "99999"], homeDir: home).port == nil)
    }

    /// A try never opens the real data folder, unless somebody names it.
    @Test func aPretendStartHasAFolderOfItsOwn() {
        let home = URL(fileURLWithPath: "/Users/ann", isDirectory: true)
        let tries = [Launch(arguments: ["Bluebox", "--pretend"], homeDir: home), Launch(arguments: ["Bluebox"], homeDir: home, alwaysPretends: true), Launch(arguments: ["Bluebox", "--pictures", "/tmp/p"], homeDir: home)]
        #expect(tries.allSatisfy { $0.pretends && $0.dataDir.lastPathComponent == "bluebox-pretend" })
        #expect(!Launch(arguments: ["Bluebox", "--real"], homeDir: home, alwaysPretends: true).pretends)
    }
}

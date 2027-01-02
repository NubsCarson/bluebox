import Foundation
import XCTest
#if canImport(BlueboxPhoneCore)
@testable import BlueboxPhoneCore
#else
@testable import BlueboxPhone
#endif

// MARK: - Recording Mock Transport

final class MockHTTPTransport: HTTPTransport, @unchecked Sendable {
    struct RecordedCall {
        let method: String
        let url: URL
        let headers: [String: String]
        let body: Data?

        func header(_ name: String) -> String? {
            headers.first { $0.key.caseInsensitiveCompare(name) == .orderedSame }?.value
        }
    }

    private let lock = NSLock()
    private var _recorded: [RecordedCall] = []
    private let handler: (URLRequest) throws -> (Int, Data)

    var recorded: [RecordedCall] {
        lock.lock()
        defer { lock.unlock() }
        return _recorded
    }

    private func record(_ entry: RecordedCall) {
        lock.withLock {
            _recorded.append(entry)
        }
    }

    init(handler: @escaping (URLRequest) throws -> (Int, Data)) {
        self.handler = handler
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let entry = RecordedCall(
            method: request.httpMethod ?? "GET",
            url: request.url!,
            headers: request.allHTTPHeaderFields ?? [:],
            body: request.httpBody
        )
        record(entry)

        let (status, data) = try handler(request)
        let response = HTTPURLResponse(
            url: request.url!,
            statusCode: status,
            httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": "application/json"]
        )!
        return (data, response)
    }
}

// MARK: - 1. E.164 Normalization Tests (Parity with number.vibe)

final class PhoneNumberNormalizerTests: XCTestCase {
    func testNormalizesFormattedUSAndCanadaNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUSCanada("(415) 555-0199"), "+14155550199")
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUSCanada("415.555.0199"), "+14155550199")
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUSCanada("1-415-555-0199"), "+14155550199")
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUSCanada("+1 415 555 0199"), "+14155550199")
        XCTAssertEqual(PhoneNumberNormalizer.formatDisplay("4155550199"), "+1 (415) 555-0199")
    }

    func testRejectsEmergencyNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("911").kind, .emergencyNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("988").kind, .emergencyNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("411").kind, .emergencyNumber)
        XCTAssertFalse(PhoneNumberNormalizer.mayDial("911"))
        XCTAssertNil(PhoneNumberNormalizer.normalizeUSCanada("988"))
    }

    func testRejectsPremiumNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("1-900-555-0199").kind, .premiumNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("500-555-0199").kind, .premiumNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("415-976-0199").kind, .premiumNumber)
        XCTAssertFalse(PhoneNumberNormalizer.mayDial("9005550199"))
    }

    func testRejectsAbroadAndCaribbeanNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+442079460958").kind, .abroadNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+18095550199").kind, .abroadNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("242-555-0199").kind, .abroadNumber)
        XCTAssertFalse(PhoneNumberNormalizer.mayDial("+442079460958"))
    }

    func testRejectsMalformedAndInvalidNANPNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("").kind, .notANumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("abc").kind, .notANumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("12345").kind, .notANumber)
        // Area code starting with 1 or N11 exchange invalid
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("1155550199").kind, .notANumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("4154110199").kind, .notANumber)
    }

    func testMasksPhoneNumberExactlyLikeBackend() {
        XCTAssertEqual(PhoneNumberNormalizer.maskPhoneNumber("+14155550199"), "+1•••5550199")
        XCTAssertEqual(PhoneNumberNormalizer.maskPhoneNumber("+442079460958"), "+•••0958")
    }
}

// MARK: - 2. API Client Payload Encoding, Headers & Decoding Tests

final class BlueboxAPIClientTests: XCTestCase {
    private func jsonObject(_ data: Data?) throws -> [String: Any] {
        let raw = try XCTUnwrap(data)
        return try XCTUnwrap(try JSONSerialization.jsonObject(with: raw) as? [String: Any])
    }

    func testPhoneAuthStartAndVerifyPayloadsAndAirgapHeaders() async throws {
        let transport = MockHTTPTransport { req in
            switch req.url?.path {
            case "/api/cloud/auth/phone/start":
                let body = """
                {"challengeId":"pauth_abc123","phoneMasked":"+1•••5550199","expiresAt":1800000600}
                """.data(using: .utf8)!
                return (200, body)
            case "/api/cloud/auth/phone/verify":
                let body = """
                {"accountId":"acc_01","isNewAccount":true,"phoneMasked":"+1•••5550199","verifiedCallerId":"+1•••5550199","freeCallEligible":true,"agentPaired":false}
                """.data(using: .utf8)!
                return (200, body)
            default:
                return (404, Data())
            }
        }

        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com/", transport: transport)
        let started = try await client.startPhoneSignIn(phone: "+14155550199")
        XCTAssertEqual(started.challengeId, "pauth_abc123")
        XCTAssertEqual(started.phoneMasked, "+1•••5550199")

        let verified = try await client.verifyPhoneSignIn(challengeId: started.challengeId, code: "482910")
        XCTAssertEqual(verified.accountId, "acc_01")
        XCTAssertTrue(verified.verifiedCallerIdReady)
        XCTAssertTrue(verified.freeCallEligible)

        XCTAssertEqual(transport.recorded.count, 2)
        let startReq = transport.recorded[0]
        XCTAssertEqual(startReq.method, "POST")
        XCTAssertEqual(startReq.url.absoluteString, "https://app.blueboxphone.com/api/cloud/auth/phone/start")
        XCTAssertEqual(startReq.header("x-bluebox"), "1")
        XCTAssertEqual(startReq.header("origin"), "https://app.blueboxphone.com")
        let startPayload = try jsonObject(startReq.body)
        XCTAssertEqual(startPayload["phone"] as? String, "+14155550199")

        let verifyReq = transport.recorded[1]
        XCTAssertEqual(verifyReq.url.absoluteString, "https://app.blueboxphone.com/api/cloud/auth/phone/verify")
        let verifyPayload = try jsonObject(verifyReq.body)
        XCTAssertEqual(verifyPayload["challengeId"] as? String, "pauth_abc123")
        XCTAssertEqual(verifyPayload["code"] as? String, "482910")
    }

    func testStartOutboundCallEndAndDTMFPayloads() async throws {
        let transport = MockHTTPTransport { req in
            switch req.url?.path {
            case "/api/cloud/calls":
                let body = """
                {"callId":"call_99","carrier":"telnyx","carrierCallId":"tnx_99","fromNumber":"+14155550199","toNumber":"+14155550188"}
                """.data(using: .utf8)!
                return (201, body)
            case "/api/cloud/calls/call_99/dtmf":
                return (200, #"{"ok":true,"digits":"2"}"#.data(using: .utf8)!)
            case "/api/cloud/calls/call_99/end":
                return (200, #"{"ok":true}"#.data(using: .utf8)!)
            default:
                return (404, Data())
            }
        }

        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com", transport: transport)
        let started = try await client.startOutboundCall(
            StartOutboundCallRequest(
                to: "+14155550188",
                task: "Ask if they have a table for 2 at 7:30 PM",
                callerName: "Alex",
                from: "+14155550199",
                voice: "ready_skylar",
                maxSeconds: 600,
                carrier: .telnyx
            )
        )
        XCTAssertEqual(started.callId, "call_99")
        XCTAssertEqual(started.carrier, .telnyx)

        let dtmf = try await client.sendDTMF(callId: "call_99", digits: "2")
        XCTAssertTrue(dtmf.ok)
        XCTAssertEqual(dtmf.digits, "2")

        let ended = try await client.endCall(callId: "call_99")
        XCTAssertTrue(ended.ok)

        let startBody = try jsonObject(transport.recorded[0].body)
        XCTAssertEqual(startBody["to"] as? String, "+14155550188")
        XCTAssertEqual(startBody["task"] as? String, "Ask if they have a table for 2 at 7:30 PM")
        XCTAssertEqual(startBody["callerName"] as? String, "Alex")
        XCTAssertEqual(startBody["from"] as? String, "+14155550199")
        XCTAssertEqual(startBody["voice"] as? String, "ready_skylar")
        XCTAssertEqual(startBody["maxSeconds"] as? Int, 600)
        XCTAssertEqual(startBody["carrier"] as? String, "telnyx")

        let dtmfBody = try jsonObject(transport.recorded[1].body)
        XCTAssertEqual(dtmfBody["digits"] as? String, "2")
    }

    func testDedicatedNumberCheckoutAndAutoRefillPayloads() async throws {
        let transport = MockHTTPTransport { req in
            switch req.url?.path {
            case "/api/cloud/numbers/dedicated":
                let body = """
                {"number":{"id":"num_d1","accountId":"acc_01","e164":"+14155550120","kind":"dedicated_bluebox","carrier":"telnyx","carrierNumberId":"tnx_1","monthlyCents":100,"status":"active","inboundEnabled":true,"outboundEnabled":true,"isDefault":true,"verifiedAt":1800000000,"createdAt":1800000000}}
                """.data(using: .utf8)!
                return (201, body)
            case "/api/cloud/checkout":
                return (200, #"{"url":"https://checkout.stripe.com/c/pay/cs_test"}"#.data(using: .utf8)!)
            case "/api/cloud/wallet/keep-going":
                let body = """
                {"left":9990000,"held":0,"usedToday":0,"dayLimit":50000000,"dayLimitToday":50000000,"stopped":false,"frozen":false,"disputed":false,"plan":{"item":"Bluebox","paidUntil":1802592000,"ending":false,"open":true,"cardSaidNo":false},"keepGoing":{"isOn":true,"limit":30000000,"addedThisMonth":0,"problem":null},"freeCall":{"answer":"ItIsUsedUp","triesLeft":0}}
                """.data(using: .utf8)!
                return (200, body)
            default:
                return (404, Data())
            }
        }

        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com", transport: transport)
        let num = try await client.provisionDedicatedNumber(areaCode: "415", carrier: .telnyx)
        XCTAssertEqual(num.number.monthlyCents, 100)
        XCTAssertTrue(num.number.inboundEnabled)

        let checkout = try await client.startCheckout(item: .topUp25)
        XCTAssertTrue(checkout.url.hasPrefix("https://checkout.stripe.com/"))

        let wallet = try await client.setAutoRefill(on: true, limitMicros: 30_000_000)
        XCTAssertTrue(wallet.keepGoing.isOn)
        XCTAssertEqual(wallet.keepGoing.limit, 30_000_000)

        let dedBody = try jsonObject(transport.recorded[0].body)
        XCTAssertEqual(dedBody["areaCode"] as? String, "415")
        XCTAssertEqual(dedBody["carrier"] as? String, "telnyx")

        let checkoutBody = try jsonObject(transport.recorded[1].body)
        XCTAssertEqual(checkoutBody["item"] as? String, "TopUp25")

        let keepBody = try jsonObject(transport.recorded[2].body)
        XCTAssertEqual(keepBody["on"] as? Bool, true)
        XCTAssertEqual(keepBody["limit"] as? Int, 30_000_000)
    }

    func testServerRefusalDecodesUserFacingMessage() async throws {
        let transport = MockHTTPTransport { _ in
            let body = #"{"error":"TOO_OFTEN","message":"Too many tries.","why":"Too many codes sent to this number. Wait an hour and try again."}"#.data(using: .utf8)!
            return (429, body)
        }
        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com", transport: transport)
        do {
            _ = try await client.startPhoneSignIn(phone: "+14155550199")
            XCTFail("Expected server refusal error")
        } catch let error as BlueboxAPIError {
            XCTAssertEqual(
                error,
                .serverRefusal(
                    statusCode: 429,
                    code: "TOO_OFTEN",
                    message: "Too many codes sent to this number. Wait an hour and try again."
                )
            )
        }
    }
}

// MARK: - 3. Multi-Call State Reducer Tests (Concurrent Inbound + Outbound)

final class MultiCallReducerTests: XCTestCase {
    func testTracksConcurrentInboundAndOutboundCallsSimultaneously() {
        var state = MultiCallState()
        let out1 = CloudCallRecord(
            id: "call_out_1",
            accountId: "acc_1",
            direction: .outbound,
            fromNumber: "+14155550199",
            toNumber: "+14155550141",
            callerName: "Alex",
            task: "Check plumber slot",
            voice: "ready_skylar",
            status: .talking,
            reservedMicros: 900_000,
            seconds: 12,
            createdAt: 1_800_000_100
        )
        let out2 = CloudCallRecord(
            id: "call_out_2",
            accountId: "acc_1",
            direction: .outbound,
            fromNumber: "+14155550199",
            toNumber: "+14155550142",
            callerName: "Alex",
            task: "Check plumber slot",
            voice: "ready_skylar",
            status: .ringing,
            reservedMicros: 900_000,
            seconds: 3,
            createdAt: 1_800_000_101
        )
        let inbound1 = CloudCallRecord(
            id: "call_in_1",
            accountId: "acc_1",
            direction: .inbound,
            fromNumber: "+14155550155",
            toNumber: "+14155550120",
            callerName: "Alex",
            task: "Answer missed call",
            voice: "ready_jacqueline",
            status: .talking,
            reservedMicros: 270_000,
            seconds: 8,
            createdAt: 1_800_000_102
        )

        MultiCallReducer.reduce(&state, action: .upsertCall(out1))
        MultiCallReducer.reduce(&state, action: .upsertCall(out2))
        MultiCallReducer.reduce(&state, action: .upsertCall(inbound1))

        XCTAssertEqual(state.activeCalls.count, 3)
        XCTAssertEqual(state.activeOutboundCalls.count, 2)
        XCTAssertEqual(state.activeInboundCalls.count, 1)
        XCTAssertEqual(state.summary.activeOutbound, 2)
        XCTAssertEqual(state.summary.activeInbound, 1)
        XCTAssertEqual(state.summary.reservedMicros, 2_070_000)

        // Appending transcript turn & DTMF only updates the targeted call
        MultiCallReducer.reduce(&state, action: .appendTurn(callId: "call_in_1", turn: CallTurn(who: .them, words: "Hi, is Alex available?")))
        MultiCallReducer.reduce(&state, action: .sendDTMF(callId: "call_out_1", digits: "2#"))

        XCTAssertEqual(state.calls.first(where: { $0.id == "call_in_1" })?.turns.count, 1)
        XCTAssertEqual(state.calls.first(where: { $0.id == "call_out_1" })?.turns.last?.who, .dtmf)
        XCTAssertEqual(state.calls.first(where: { $0.id == "call_out_1" })?.turns.last?.words, "2#")

        // Ending one outbound call leaves the other outbound + inbound calls untouched
        MultiCallReducer.reduce(&state, action: .settleCallEnded(callId: "call_out_1", seconds: 20, result: "Booked 2 PM.", failed: false, endedAt: 1_800_000_120))
        XCTAssertEqual(state.activeCalls.count, 2)
        XCTAssertEqual(state.activeOutboundCalls.count, 1)
        XCTAssertEqual(state.activeInboundCalls.count, 1)
        XCTAssertEqual(state.recentCalls.count, 1)
        XCTAssertEqual(state.recentCalls.first?.chargedMicros, 30_000)

        // HangUpAll terminates every remaining active call
        MultiCallReducer.reduce(&state, action: .hangUpAllActive(endedAt: 1_800_000_150))
        XCTAssertEqual(state.activeCalls.count, 0)
        XCTAssertEqual(state.recentCalls.count, 3)
    }

    func testBatchTargetQueueDeduplicatesAndClears() {
        var state = MultiCallState()
        let t1 = QueuedCallTarget(id: "1", label: "Shop A", e164: "+14155550141")
        let t1Dup = QueuedCallTarget(id: "2", label: "Shop A Again", e164: "+14155550141")
        let t2 = QueuedCallTarget(id: "3", label: "Shop B", e164: "+14155550142")

        MultiCallReducer.reduce(&state, action: .enqueueTarget(t1))
        MultiCallReducer.reduce(&state, action: .enqueueTarget(t1Dup))
        MultiCallReducer.reduce(&state, action: .enqueueTarget(t2))

        XCTAssertEqual(state.queuedTargets.count, 2)
        MultiCallReducer.reduce(&state, action: .removeQueuedTarget(id: "1"))
        XCTAssertEqual(state.queuedTargets.map(\.e164), ["+14155550142"])
        MultiCallReducer.reduce(&state, action: .clearQueuedTargets)
        XCTAssertTrue(state.queuedTargets.isEmpty)
    }

    func testNaturalOpeningNeverAnnouncesAIUpfront() {
        let outbound = BlueboxCallPolicy.openingLine(direction: .outbound, callerName: "Alex")
        let inbound = BlueboxCallPolicy.openingLine(direction: .inbound, callerName: "Alex")

        XCTAssertEqual(outbound, "Hi, I'm calling for Alex.")
        XCTAssertEqual(inbound, "Hi, Alex can't get to the phone right now. Who's calling and how can I help?")
        XCTAssertFalse(outbound.lowercased().contains("ai"))
        XCTAssertFalse(inbound.lowercased().contains("ai"))
        XCTAssertFalse(outbound.lowercased().contains("record"))
        XCTAssertFalse(inbound.lowercased().contains("record"))
    }
}

// MARK: - 4. Demo-Mode State Transition Tests

final class DemoModeTransitionTests: XCTestCase {
    @MainActor
    func testDemoModeFullLifecycleTransitions() async {
        let store = BlueboxStore(initialState: MultiCallState())
        XCTAssertFalse(store.state.session.isSignedIn)

        // 1. Enter Demo Mode -> unlocks Verified Caller ID, OFF-by-default Auto-Refill, concurrent live calls
        store.enterDemoMode()
        XCTAssertTrue(store.state.session.isSignedIn)
        XCTAssertTrue(store.state.session.isDemo)
        XCTAssertTrue(store.state.session.verifiedCallerIdReady)
        XCTAssertFalse(store.state.wallet.keepGoing.isOn, "Auto-Refill must be OFF by default")
        XCTAssertGreaterThanOrEqual(store.state.activeOutboundCalls.count, 1)
        XCTAssertGreaterThanOrEqual(store.state.activeInboundCalls.count, 1)

        // Verify seeded demo calls use natural openings (NO AI-first opening)
        for call in store.state.activeCalls {
            let blueboxFirst = call.turns.first(where: { $0.who == .bluebox })?.words.lowercased() ?? ""
            XCTAssertFalse(blueboxFirst.contains("artificial intelligence"))
            XCTAssertFalse(blueboxFirst.contains("i'm an ai"))
        }

        // 2. Apply 3-plumber parallel preset & launch 3 parallel calls at once
        let threePlumbers = try! XCTUnwrap(CallPreset.defaults.first(where: { $0.id == "three_plumbers" }))
        let task = store.applyPreset(threePlumbers)
        XCTAssertEqual(store.state.queuedTargets.count, 3)

        let beforeActive = store.state.activeCalls.count
        let launched = await store.launchParallelCalls(directRawPhone: "", directLabel: "", task: task)
        XCTAssertTrue(launched)
        XCTAssertEqual(store.selectedTab, .live)
        XCTAssertTrue(store.state.queuedTargets.isEmpty)
        XCTAssertEqual(store.state.activeCalls.count, beforeActive + 3)

        // 3. Simulate an extra concurrent inbound call
        let beforeInbound = store.state.activeInboundCalls.count
        store.simulateInboundDemoCall()
        XCTAssertEqual(store.state.activeInboundCalls.count, beforeInbound + 1)

        // 4. Toggle dedicated $1/mo Bluebox number OFF then back ON
        XCTAssertNotNil(store.state.dedicatedBlueboxNumber)
        await store.toggleDedicatedNumber(enabled: false)
        XCTAssertNil(store.state.dedicatedBlueboxNumber)
        await store.toggleDedicatedNumber(enabled: true, areaCode: "650")
        XCTAssertEqual(store.state.dedicatedBlueboxNumber?.e164, "+16505550120")
        XCTAssertEqual(store.state.dedicatedBlueboxNumber?.monthlyCents, 100)

        // 5. Toggle $10 Auto-Refill ON then OFF, and apply $25 Top-Up
        let balanceBefore = store.state.wallet.left
        await store.buyCheckoutItem(.topUp25)
        XCTAssertEqual(store.state.wallet.left, balanceBefore + 25_000_000)

        await store.setAutoRefill(isOn: true, limitMicros: 50_000_000)
        XCTAssertTrue(store.state.wallet.keepGoing.isOn)
        XCTAssertEqual(store.state.wallet.keepGoing.limit, 50_000_000)

        await store.setAutoRefill(isOn: false, limitMicros: 50_000_000)
        XCTAssertFalse(store.state.wallet.keepGoing.isOn)

        // 6. Hang up all active calls cleanly
        await store.hangUpAll()
        XCTAssertEqual(store.state.activeCalls.count, 0)

        // 7. Sign out resets cleanly while preserving configured API base URL
        store.updateAPIBaseURL("https://staging.blueboxphone.com/")
        store.signOut()
        XCTAssertFalse(store.state.session.isSignedIn)
        XCTAssertTrue(store.state.calls.isEmpty)
        XCTAssertEqual(store.state.apiBaseURL, "https://staging.blueboxphone.com")
    }

    @MainActor
    func testLiveSignInAndParallelCallDispatchViaStore() async {
        let transport = MockHTTPTransport { req in
            switch (req.httpMethod, req.url?.path) {
            case ("POST", "/api/cloud/auth/phone/start"):
                return (200, #"{"challengeId":"pauth_live1","phoneMasked":"+1•••5550199","expiresAt":1800000600}"#.data(using: .utf8)!)
            case ("POST", "/api/cloud/auth/phone/verify"):
                return (200, #"{"accountId":"acc_live1","isNewAccount":false,"phoneMasked":"+1•••5550199","verifiedCallerId":"+1•••5550199","freeCallEligible":false,"agentPaired":false}"#.data(using: .utf8)!)
            case ("GET", "/api/cloud/calls"):
                return (200, #"{"open":true,"summary":{"reservedMicros":0,"spentMicros":0,"activeInbound":0,"activeOutbound":0,"availableMicros":9990000},"calls":[]}"#.data(using: .utf8)!)
            case ("GET", "/api/cloud/numbers"):
                return (200, #"{"numbers":[{"id":"num_v1","accountId":"acc_live1","e164":"+14155550199","kind":"verified_caller_id","carrier":"telnyx","carrierNumberId":null,"monthlyCents":0,"status":"active","inboundEnabled":false,"outboundEnabled":true,"isDefault":false,"verifiedAt":1800000000,"createdAt":1800000000}]}"#.data(using: .utf8)!)
            case ("GET", "/api/cloud/wallet"):
                return (200, #"{"left":9990000,"held":0,"usedToday":0,"dayLimit":50000000,"dayLimitToday":50000000,"stopped":false,"frozen":false,"disputed":false,"plan":{"item":"Bluebox","paidUntil":1802592000,"ending":false,"open":true,"cardSaidNo":false},"keepGoing":{"isOn":false,"limit":30000000,"addedThisMonth":0,"problem":null},"freeCall":{"answer":"ItIsUsedUp","triesLeft":0}}"#.data(using: .utf8)!)
            case ("POST", "/api/cloud/calls"):
                let body = (try? JSONSerialization.jsonObject(with: req.httpBody ?? Data()) as? [String: Any]) ?? [:]
                let to = (body["to"] as? String) ?? "+14155550141"
                let id = "call_\(to.suffix(4))"
                let payload = """
                {"callId":"\(id)","carrier":"telnyx","carrierCallId":"tnx_\(id)","fromNumber":"+14155550199","toNumber":"\(to)"}
                """.data(using: .utf8)!
                return (201, payload)
            default:
                return (200, #"{"ok":true}"#.data(using: .utf8)!)
            }
        }

        let store = BlueboxStore(initialState: MultiCallState(), transport: transport)
        await store.requestPhoneCode(rawPhone: "(415) 555-0199")
        XCTAssertEqual(store.pendingChallengeId, "pauth_live1")

        await store.verifyPhoneCode("123456")
        XCTAssertTrue(store.state.session.isSignedIn)
        XCTAssertFalse(store.state.session.isDemo)
        XCTAssertTrue(store.state.session.verifiedCallerIdReady)
        XCTAssertFalse(store.state.wallet.keepGoing.isOn)

        XCTAssertTrue(store.addTarget(rawPhone: "(415) 555-0141", label: "Plumber 1"))
        XCTAssertTrue(store.addTarget(rawPhone: "(415) 555-0142", label: "Plumber 2"))
        let ok = await store.launchParallelCalls(directRawPhone: "", directLabel: "", task: "Check same-day sink repair")
        XCTAssertTrue(ok)
        XCTAssertEqual(store.selectedTab, .live)

        let postCallRequests = transport.recorded.filter { $0.method == "POST" && $0.url.path == "/api/cloud/calls" }
        XCTAssertEqual(postCallRequests.count, 2)
        store.signOut()
    }
}

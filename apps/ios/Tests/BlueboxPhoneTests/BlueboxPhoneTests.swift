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
        lock.withLock { _recorded }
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

// MARK: - 1. E.164 US-Only Normalization Tests (Parity with PR #20 `number.vibe`)

final class PhoneNumberNormalizerTests: XCTestCase {
    func testNormalizesFormattedUSNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUS("(415) 555-0199"), "+14155550199")
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUS("415.555.0199"), "+14155550199")
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUS("1-415-555-0199"), "+14155550199")
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUS("+1 415 555 0199"), "+14155550199")
        XCTAssertEqual(PhoneNumberNormalizer.formatDisplay("4155550199"), "+1 (415) 555-0199")
    }

    func testRejectsAllEmergencyShortCodes() {
        for code in ["911", "933", "988", "411", "112", "999", "000", "110", "118", "119"] {
            XCTAssertEqual(PhoneNumberNormalizer.readNumber(code).kind, .emergencyNumber, "Expected emergency for \(code)")
            XCTAssertFalse(PhoneNumberNormalizer.mayDial(code))
            XCTAssertNil(PhoneNumberNormalizer.normalizeUS(code))
        }
    }

    func testRejectsPremiumNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("1-900-555-0199").kind, .premiumNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("500-555-0199").kind, .premiumNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("415-976-0199").kind, .premiumNumber)
        XCTAssertFalse(PhoneNumberNormalizer.mayDial("9005550199"))
    }

    func testRejectsAbroadCaribbeanAndCanadianNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+442079460958").kind, .abroadNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+18095550199").kind, .abroadNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("242-555-0199").kind, .abroadNumber)
        // Canadian area codes rejected under US-only PR #20 parity
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+14165550199").kind, .abroadNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("604-555-0199").kind, .abroadNumber)
        XCTAssertFalse(PhoneNumberNormalizer.mayDial("+14165550199"))
    }

    func testRejectsMalformedAndInvalidNANPNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("").kind, .notANumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("abc").kind, .notANumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("12345").kind, .notANumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("1155550199").kind, .notANumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("4154110199").kind, .notANumber)
    }

    func testMasksPhoneNumberExactlyLikeBackend() {
        XCTAssertEqual(PhoneNumberNormalizer.maskPhoneNumber("+14155550199"), "+1•••5550199")
        XCTAssertEqual(PhoneNumberNormalizer.maskPhoneNumber("+442079460958"), "+•••0958")
    }
}

// MARK: - 2. API Client Contract Tests (Health, Email Auth, Bearer `/v1/*`, Voices, `releasing`)

final class BlueboxAPIClientTests: XCTestCase {
    private func jsonObject(_ data: Data?) throws -> [String: Any] {
        let raw = try XCTUnwrap(data)
        return try XCTUnwrap(try JSONSerialization.jsonObject(with: raw) as? [String: Any])
    }

    func testHealthCapabilitiesAndEmailSignInFlow() async throws {
        let transport = MockHTTPTransport { req in
            switch (req.httpMethod, req.url?.path) {
            case ("GET", "/v1/health"):
                let body = """
                {"ok":true,"service":"bluebox-cloud","api_version":"v1","capabilities":{"voice":true,"ears":true,"brain":true,"find":true,"cloud_calls":true,"phone_sms_auth":false,"remote_mcp":true}}
                """.data(using: .utf8)!
                return (200, body)
            case ("POST", "/api/cloud/codes"):
                return (200, #"{"codeId":"code_abc","mailGoesTo":"Everybody"}"#.data(using: .utf8)!)
            case ("POST", "/api/cloud/sessions"):
                return (200, #"{"id":"acc_email_1","email":"alex@example.com","owner":false}"#.data(using: .utf8)!)
            case ("DELETE", "/api/cloud/sessions"):
                return (200, #"null"#.data(using: .utf8)!)
            default:
                return (404, Data())
            }
        }

        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com/", transport: transport)
        let health = try await client.fetchHealth()
        XCTAssertTrue(health.ok)
        XCTAssertTrue(health.capabilities.cloudCalls)
        XCTAssertFalse(health.capabilities.phoneSmsAuth)

        let started = try await client.startEmailSignIn(email: "alex@example.com")
        XCTAssertEqual(started.codeId, "code_abc")

        let account = try await client.verifyEmailSignIn(codeId: started.codeId, code: "123456", agreedVersion: 1)
        XCTAssertEqual(account.id, "acc_email_1")
        XCTAssertEqual(account.email, "alex@example.com")

        try await client.signOutSession()

        let codeReq = transport.recorded[1]
        XCTAssertEqual(codeReq.header("x-bluebox"), "1")
        XCTAssertEqual(codeReq.header("origin"), "https://app.blueboxphone.com")
        let codeBody = try jsonObject(codeReq.body)
        XCTAssertEqual(codeBody["email"] as? String, "alex@example.com")

        let sessionBody = try jsonObject(transport.recorded[2].body)
        XCTAssertEqual(sessionBody["codeId"] as? String, "code_abc")
        XCTAssertEqual(sessionBody["code"] as? String, "123456")
        XCTAssertEqual(sessionBody["agreed"] as? Int, 1)

        XCTAssertEqual(transport.recorded[3].method, "DELETE")
        XCTAssertEqual(transport.recorded[3].url.path, "/api/cloud/sessions")
    }

    func testBearerAPIKeyRoutesThroughV1AndDecodesSnakeCaseCalls() async throws {
        let transport = MockHTTPTransport { req in
            switch (req.httpMethod, req.url?.path) {
            case ("GET", "/v1/calls"):
                let body = """
                {
                  "open": true,
                  "summary": {"reservedMicros": 900000, "spentMicros": 0, "activeInbound": 0, "activeOutbound": 1, "availableMicros": 9090000},
                  "calls": [{
                    "id": "call_v1_1",
                    "direction": "outbound",
                    "carrier": "twilio",
                    "from": "+14155550120",
                    "to": "+14155550188",
                    "caller_name": "Alex",
                    "task": "Book dinner",
                    "voice": "cartesia:db6b0ed5-d5d3-463d-ae85-518a07d3c2b4",
                    "status": "talking",
                    "carrier_call_id": "CA12345",
                    "seconds": 15,
                    "max_seconds": 600,
                    "reserved_micros": 900000,
                    "charged_micros": 0,
                    "broke": false,
                    "ending": false,
                    "result": "",
                    "created_at": 1800000000,
                    "ended_at": null,
                    "turns": [{"who": "bluebox", "words": "Hi, I'm calling for Alex."}]
                  }]
                }
                """.data(using: .utf8)!
                return (200, body)
            case ("POST", "/v1/calls"):
                return (201, #"{"id":"call_v1_2","callId":"call_v1_2","carrier":"twilio","carrierCallId":"CA99","from":"+14155550120","to":"+14155550188"}"#.data(using: .utf8)!)
            default:
                return (404, Data())
            }
        }

        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com", bearerToken: "bbx_key_aaaaaaaaaaaa", transport: transport)
        let listed = try await client.listCalls()
        XCTAssertEqual(listed.calls.count, 1)
        let call = try XCTUnwrap(listed.calls.first)
        XCTAssertEqual(call.fromNumber, "+14155550120")
        XCTAssertEqual(call.toNumber, "+14155550188")
        XCTAssertEqual(call.callerName, "Alex")
        XCTAssertEqual(VoiceOption.displayName(for: call.voice), "Skylar")

        let placed = try await client.startOutboundCall(
            StartOutboundCallRequest(to: "+14155550188", task: "Book dinner", callerName: "Alex", voice: "ready_skylar")
        )
        XCTAssertEqual(placed.callId, "call_v1_2")
        XCTAssertEqual(transport.recorded[0].header("Authorization"), "Bearer bbx_key_aaaaaaaaaaaa")
        XCTAssertEqual(transport.recorded[1].url.path, "/v1/calls")
    }

    func testDecodesReleasingAndUnknownPhoneNumberStatusesSafely() async throws {
        let transport = MockHTTPTransport { _ in
            let body = """
            {"numbers":[
              {"id":"num_1","accountId":"acc_1","e164":"+14155550120","kind":"dedicated_bluebox","carrier":"twilio","carrierNumberId":"PN123","monthlyCents":115,"status":"releasing","inboundEnabled":true,"outboundEnabled":true,"isDefault":true,"verifiedAt":1800000000,"createdAt":1800000000},
              {"id":"num_2","accountId":"acc_1","e164":"+14155550121","kind":"dedicated_bluebox","carrier":"telnyx","carrierNumberId":"TN123","monthlyCents":100,"status":"migrating_future","inboundEnabled":false,"outboundEnabled":false,"isDefault":false,"verifiedAt":null,"createdAt":1800000000}
            ]}
            """.data(using: .utf8)!
            return (200, body)
        }

        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com", transport: transport)
        let res = try await client.listNumbers()
        XCTAssertEqual(res.numbers.count, 2)
        XCTAssertEqual(res.numbers[0].status, .releasing)
        XCTAssertEqual(res.numbers[1].status, .unknown("migrating_future"))
    }

    func testFetchesRealAccountVoicesAndMapsProviderIDs() async throws {
        let transport = MockHTTPTransport { _ in
            let body = """
            {
              "voices": [{"id": "voice_own_1", "name": "Alex Clone", "createdAt": 1800000000}],
              "ready": [
                {"id": "ready_skylar", "name": "Skylar", "line": "Warm and friendly"},
                {"id": "ready_daniel", "name": "Daniel", "line": "Calm and steady"}
              ],
              "speaksUnasked": "voice_own_1",
              "allowed": 1,
              "mayAdd": false,
              "maySpeak": true
            }
            """.data(using: .utf8)!
            return (200, body)
        }

        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com", transport: transport)
        let view = try await client.fetchVoices()
        let options = view.toVoiceOptions()
        XCTAssertEqual(options.count, 3)
        XCTAssertEqual(options[0].id, "voice_own_1")
        XCTAssertTrue(options[0].isOwnVoice)
        XCTAssertFalse(options.contains(where: { $0.id == "own_voice" }))
        XCTAssertEqual(VoiceOption.displayName(for: "cartesia:9626c31c-bec5-4cca-baa8-f8ba9e84c8bc", catalog: options), "Jacqueline")
        XCTAssertEqual(VoiceOption.displayName(for: "cartesia:custom-cloned-id", catalog: options), "Alex Clone")
    }

    func testServerRefusalDecodesNeutralMessageForNoPlan() async throws {
        let transport = MockHTTPTransport { _ in
            let body = #"{"error":"NO_PLAN","message":"This needs a plan."}"#.data(using: .utf8)!
            return (402, body)
        }
        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com", transport: transport)
        do {
            _ = try await client.startOutboundCall(StartOutboundCallRequest(to: "+14155550188", task: "Test", callerName: "Alex"))
            XCTFail("Expected NO_PLAN error")
        } catch let error as BlueboxAPIError {
            XCTAssertEqual(error.refusalCode, "NO_PLAN")
            XCTAssertFalse(error.localizedDescription.contains("$"))
        }
    }
}

// MARK: - 3. Reducer & Call Policy Tests

final class MultiCallReducerTests: XCTestCase {
    func testTracksInboundAndOutboundStateAndTranscriptsCleanly() {
        var state = MultiCallState()
        let out1 = CloudCallRecord(
            id: "call_out_1",
            accountId: "acc_1",
            direction: .outbound,
            fromNumber: "+14155550120",
            toNumber: "+14155550141",
            callerName: "Alex",
            task: "Check plumber slot",
            voice: "ready_skylar",
            status: .talking,
            reservedMicros: 900_000,
            seconds: 12,
            createdAt: 1_800_000_100
        )

        MultiCallReducer.reduce(&state, action: .upsertCall(out1))
        XCTAssertEqual(state.activeCalls.count, 1)
        XCTAssertEqual(state.activeOutboundCalls.count, 1)

        MultiCallReducer.reduce(&state, action: .appendTurn(callId: "call_out_1", turn: CallTurn(who: .them, words: "Mission Plumbing speaking.")))
        MultiCallReducer.reduce(&state, action: .sendDTMF(callId: "call_out_1", digits: "2#"))
        XCTAssertEqual(state.calls.first?.turns.count, 2)
        XCTAssertEqual(state.calls.first?.turns.last?.who, .dtmf)

        MultiCallReducer.reduce(&state, action: .settleCallEnded(callId: "call_out_1", seconds: 20, result: "Booked 2 PM.", failed: false, endedAt: 1_800_000_120))
        XCTAssertEqual(state.activeCalls.count, 0)
        XCTAssertEqual(state.recentCalls.count, 1)
        XCTAssertTrue(state.recentCalls[0].formattedTranscriptForSharing(voices: state.availableVoices).contains("Booked 2 PM."))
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

// MARK: - 4. Store Lifecycle, Persistent Session, Deep Links & Offline Preview Tests

final class DemoModeTransitionTests: XCTestCase {
    @MainActor
    func testOfflinePreviewFullLifecycle() async {
        let store = BlueboxStore(initialState: MultiCallState(), tokenStore: InMemoryTokenStore())
        XCTAssertFalse(store.state.session.isSignedIn)

        store.enterDemoMode()
        XCTAssertTrue(store.state.session.isSignedIn)
        XCTAssertTrue(store.state.session.isDemo)
        XCTAssertEqual(store.state.activeCalls.count, 1)

        // Cannot start a 2nd call while 1 call is already active (1-at-a-time parity)
        let blocked = await store.placeCall(rawPhone: "(415) 555-0188", label: "Shop", task: "Check hours")
        XCTAssertFalse(blocked)

        // Hang up active call -> now placing 1 new call succeeds
        await store.hangUpAll()
        XCTAssertEqual(store.state.activeCalls.count, 0)

        let preset = try! XCTUnwrap(CallPreset.defaults.first)
        let applied = store.applyPreset(preset)
        let placed = await store.placeCall(rawPhone: applied.phone, label: applied.label, task: applied.task)
        XCTAssertTrue(placed)
        XCTAssertEqual(store.selectedTab, .live)
        XCTAssertEqual(store.state.activeCalls.count, 1)

        // Toggle dedicated number OFF then ON
        await store.toggleDedicatedNumber(enabled: false)
        XCTAssertNil(store.state.dedicatedBlueboxNumber)
        await store.toggleDedicatedNumber(enabled: true, areaCode: "650")
        XCTAssertEqual(store.state.dedicatedBlueboxNumber?.e164, "+16505550120")

        await store.signOut()
        XCTAssertFalse(store.state.session.isSignedIn)
        XCTAssertTrue(store.state.calls.isEmpty)
    }

    @MainActor
    func testBootstrapRestoresKeychainAPIKeyAndHandlesSignOut() async {
        let tokenStore = InMemoryTokenStore(initialKey: "bbx_key_bbbbbbbbbbbb")
        let transport = MockHTTPTransport { req in
            switch (req.httpMethod, req.url?.path) {
            case ("GET", "/v1/health"):
                return (200, #"{"ok":true,"capabilities":{"cloud_calls":true,"phone_sms_auth":false}}"#.data(using: .utf8)!)
            case ("GET", "/v1/calls"):
                return (200, #"{"open":true,"summary":{"reservedMicros":0,"spentMicros":0,"activeInbound":0,"activeOutbound":0,"availableMicros":9000000},"calls":[]}"#.data(using: .utf8)!)
            case ("GET", "/v1/numbers"):
                return (200, #"{"numbers":[{"id":"num_tw","accountId":"acc_1","e164":"+14155550120","kind":"dedicated_bluebox","carrier":"twilio","carrierNumberId":"PN1","monthlyCents":115,"status":"active","inboundEnabled":true,"outboundEnabled":true,"isDefault":true,"verifiedAt":1800000000,"createdAt":1800000000}]}"#.data(using: .utf8)!)
            case ("GET", "/api/cloud/voices"):
                return (403, #"{"error":"NOT_ALLOWED","why":"Use web"}"#.data(using: .utf8)!)
            default:
                return (200, #"{"ok":true}"#.data(using: .utf8)!)
            }
        }

        let store = BlueboxStore(initialState: MultiCallState(), transport: transport, tokenStore: tokenStore)
        await store.bootstrapIfNeeded()

        XCTAssertTrue(store.state.session.isSignedIn)
        XCTAssertTrue(store.state.session.usesAPIKey)
        XCTAssertTrue(store.state.isTwilioOnlyCarrier)
        XCTAssertFalse(store.state.capabilities.phoneSmsAuth)
        XCTAssertEqual(store.state.availableVoices.count, VoiceOption.readyCatalog.count)

        await store.signOut()
        XCTAssertFalse(store.state.session.isSignedIn)
        XCTAssertNil(tokenStore.loadAPIKey())
    }

    @MainActor
    func testEmailSignInSyncsVoicesAndDeepLinkPrefillsDialer() async {
        let transport = MockHTTPTransport { req in
            switch (req.httpMethod, req.url?.path) {
            case ("GET", "/v1/health"):
                return (200, #"{"ok":true,"capabilities":{"cloud_calls":true,"phone_sms_auth":false}}"#.data(using: .utf8)!)
            case ("POST", "/api/cloud/codes"):
                return (200, #"{"codeId":"code_live1","mailGoesTo":"Everybody"}"#.data(using: .utf8)!)
            case ("POST", "/api/cloud/sessions"):
                return (200, #"{"id":"acc_live1","email":"alex@example.com","owner":false}"#.data(using: .utf8)!)
            case ("GET", "/api/cloud/calls"):
                return (200, #"{"open":true,"summary":{"reservedMicros":0,"spentMicros":0,"activeInbound":0,"activeOutbound":0,"availableMicros":9990000},"calls":[]}"#.data(using: .utf8)!)
            case ("GET", "/api/cloud/numbers"):
                return (200, #"{"numbers":[]}"#.data(using: .utf8)!)
            case ("GET", "/api/cloud/wallet"):
                return (200, #"{"left":9990000,"held":0,"usedToday":0,"dayLimit":50000000,"dayLimitToday":50000000,"stopped":false,"frozen":false,"disputed":false,"plan":{"item":"Bluebox","paidUntil":1802592000,"ending":false,"open":true,"cardSaidNo":false},"keepGoing":{"isOn":false,"limit":30000000,"addedThisMonth":0,"problem":null}}"#.data(using: .utf8)!)
            case ("GET", "/api/cloud/voices"):
                return (200, #"{"voices":[{"id":"voice_cloned_7","name":"My Voice","createdAt":1800000000}],"ready":[{"id":"ready_skylar","name":"Skylar","line":"Warm and friendly"}],"speaksUnasked":"voice_cloned_7","allowed":1,"mayAdd":false,"maySpeak":true}"#.data(using: .utf8)!)
            case ("DELETE", "/api/cloud/sessions"):
                return (200, #"null"#.data(using: .utf8)!)
            default:
                return (200, #"{"ok":true}"#.data(using: .utf8)!)
            }
        }

        let store = BlueboxStore(initialState: MultiCallState(), transport: transport, tokenStore: InMemoryTokenStore())
        await store.requestEmailCode(rawEmail: "alex@example.com")
        XCTAssertEqual(store.pendingEmailCodeId, "code_live1")

        await store.verifyEmailCode("654321", agreed: true)
        XCTAssertTrue(store.state.session.isSignedIn)
        XCTAssertEqual(store.state.availableVoices.first?.id, "voice_cloned_7")
        XCTAssertEqual(store.state.selectedVoiceId, "voice_cloned_7")

        await store.handleDeepLink(URL(string: "blueboxphone://call?to=4155550188&task=Check%20hours")!)
        XCTAssertEqual(store.selectedTab, .dial)
        XCTAssertEqual(store.prefillPhone, "4155550188")
        XCTAssertEqual(store.prefillTask, "Check hours")

        await store.signOut()
        XCTAssertTrue(transport.recorded.contains(where: { $0.method == "DELETE" && $0.url.path == "/api/cloud/sessions" }))
    }
}

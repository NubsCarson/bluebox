import XCTest
#if canImport(BlueboxPhoneCore)
@testable import BlueboxPhoneCore
#else
@testable import BlueboxPhone
#endif

// MARK: - Deterministic Mock HTTP Transport (Strictly Real `apps/cloud` Server Shapes)

private final class MockHTTPTransport: HTTPTransport, @unchecked Sendable {
    typealias Handler = @Sendable (URLRequest) throws -> (Int, Data)
    private let lock = NSLock()
    private var capturedRequests: [URLRequest] = []
    private let handler: Handler

    init(handler: @escaping Handler) {
        self.handler = handler
    }

    var requests: [URLRequest] {
        lock.withLock { capturedRequests }
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        lock.withLock { capturedRequests.append(request) }
        let (status, data) = try handler(request)
        let response = HTTPURLResponse(
            url: request.url ?? URL(string: "https://app.blueboxphone.com")!,
            statusCode: status,
            httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": "application/json"]
        )!
        return (data, response)
    }
}

private func jsonData(_ object: Any) -> Data {
    try! JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
}

// MARK: - 1. Phone Number Normalizer (Exact `spec/cloud/find.md` Allowlist & Paste Cleaning)

final class PhoneNumberNormalizerTests: XCTestCase {
    func testNormalizesFormattedUSAndUnicodePastedNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUS("(415) 555-0199"), "+14155550199")
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUS("1-650-555-0123"), "+16505550123")
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUS("+1 800 555 0142"), "+18005550142")
        // Non-breaking space (\u{00A0}), en-dash (\u{2013}), and invisible LRM/RLM direction marks
        XCTAssertEqual(PhoneNumberNormalizer.normalizeUS("\u{200E}(415)\u{00A0}555\u{2013}0188\u{200F}"), "+14155550188")
        XCTAssertEqual(PhoneNumberNormalizer.formatDisplay("+14155550199"), "+1 (415) 555-0199")
    }

    func testRejectsAllEmergencyShortCodes() {
        for code in ["911", "988", "933", "411", "112", "999", "000", "110", "118", "119"] {
            let parsed = PhoneNumberNormalizer.readNumber(code)
            XCTAssertEqual(parsed.kind, .emergencyNumber, "Expected \(code) to be blocked as emergency")
            XCTAssertFalse(parsed.mayDial)
            XCTAssertNil(PhoneNumberNormalizer.normalizeUS(code))
        }
    }

    func testRejectsPremiumNumbers() {
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("1-900-555-0199").kind, .premiumNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("415-976-1234").kind, .premiumNumber)
        XCTAssertNil(PhoneNumberNormalizer.normalizeUS("9005550199"))
    }

    func testMatchesServerAllowlistAndRejectsCanadaCaribbeanTerritoriesAndUnassigned() {
        // UK / Non-NANP
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+44 20 7946 0958").kind, .abroadNumber)
        // Caribbean
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+1 876 555 0199").kind, .abroadNumber)
        // Canada (Toronto, Montreal, Vancouver)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+1 416 555 0199").kind, .abroadNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+1 514 555 0199").kind, .abroadNumber)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+1 604 555 0199").kind, .abroadNumber)
        // US territories excluded from `spec/cloud/find.md:mayBeOffered` (PR, USVI, Guam)
        for territory in ["+1 787 555 0199", "+1 939 555 0199", "+1 340 555 0199", "+1 671 555 0199"] {
            let parsed = PhoneNumberNormalizer.readNumber(territory)
            XCTAssertEqual(parsed.kind, .abroadNumber, "Expected territory \(territory) to be rejected like server")
            XCTAssertNil(PhoneNumberNormalizer.normalizeUS(territory))
            XCTAssertTrue(PhoneNumberNormalizer.validationMessage(for: territory)?.contains("territories") == true)
        }
        // Unassigned NANP area code (e.g. 200)
        XCTAssertEqual(PhoneNumberNormalizer.readNumber("+1 200 555 0199").kind, .abroadNumber)
    }

    func testMasksPhoneNumberExactlyLikeBackend() {
        XCTAssertEqual(PhoneNumberNormalizer.maskPhoneNumber("+14155550199"), "+1•••5550199")
    }
}

// MARK: - 2. Email Code Format & Real Server Contract Tests

final class BlueboxAPIClientTests: XCTestCase {
    func testEmailSignInCodeMatchesServerSecretsFormat() {
        // Real server format (`apps/cloud/src/access/secrets.ts`): 4+4 from A-Z & 2-9
        XCTAssertEqual(EmailSignInCodeFormatter.normalize("ABCD-2345"), "ABCD-2345")
        XCTAssertEqual(EmailSignInCodeFormatter.normalize("abcd2345"), "ABCD-2345")
        XCTAssertEqual(EmailSignInCodeFormatter.normalize("  wxyz - 6789 "), "WXYZ-6789")
        XCTAssertEqual(EmailSignInCodeFormatter.formatDraft("abcd2345"), "ABCD-2345")
        // 6-digit codes MUST be rejected (server `readSignInCode` rejects them!)
        XCTAssertNil(EmailSignInCodeFormatter.normalize("123456"))
        XCTAssertNil(EmailSignInCodeFormatter.normalize("ABCD-1234")) // '1' is invalid
        XCTAssertNil(EmailSignInCodeFormatter.normalize("ABCD-0234")) // '0' is invalid
        // Terms agreement version MUST match `CLOUD_WORDS_VERSION = 2` (`packages/core/src/cloud.vibe`)
        XCTAssertEqual(BlueboxCloudContract.cloudWordsVersion, 2)
    }

    func testRealServerEmailSignInWithMustAgreeRetryAndDeleteAccount() async throws {
        let transport = MockHTTPTransport { req in
            let path = req.url?.path ?? ""
            let method = req.httpMethod ?? "GET"
            switch (method, path) {
            case ("GET", "/v1/health"):
                return (200, jsonData([
                    "ok": true,
                    "service": "bluebox-cloud",
                    "api_version": "v1",
                    "capabilities": [
                        "voice": true, "ears": true, "brain": true, "find": true,
                        "cloud_calls": true, "phone_sms_auth": false, "remote_mcp": true,
                    ],
                ]))
            case ("GET", "/api/cloud/offer"):
                return (200, jsonData([
                    "signupsOpen": true,
                    "mailGoesTo": "Everybody",
                    "stopped": false,
                    "robotCheck": NSNull(),
                ]))
            case ("POST", "/api/cloud/codes"):
                return (200, jsonData(["codeId": "code_real_1", "mailGoesTo": "Everybody"]))
            case ("POST", "/api/cloud/sessions"):
                let body = (try? JSONSerialization.jsonObject(with: req.httpBody ?? Data()) as? [String: Any]) ?? [:]
                XCTAssertEqual(body["code"] as? String, "ABCD-2345")
                if (body["agreed"] as? Int) != 2 {
                    return (403, jsonData([
                        "error": "MUST_AGREE",
                        "message": "One yes is missing: that you are 18 or older and agree to the terms and the privacy page.",
                    ]))
                }
                return (200, jsonData(["id": "acc_email_42", "email": "nubs@example.com", "owner": true]))
            case ("DELETE", "/api/cloud/account"):
                // Real backend returns `200 null` (`apps/cloud/src/access/calls.vibe:136`)
                return (200, Data("null".utf8))
            default:
                return (404, jsonData(["error": "NOT_FOUND", "message": "There is nothing here."]))
            }
        }

        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com", transport: transport)
        let offer = try await client.fetchOffer()
        XCTAssertTrue(offer.signupsOpen)
        XCTAssertEqual(offer.mailGoesTo, .everybody)

        let codeStart = try await client.startEmailSignIn(email: "nubs@example.com")
        XCTAssertEqual(codeStart.codeId, "code_real_1")

        // 1. First attempt without `agreed` returns MUST_AGREE
        do {
            _ = try await client.verifyEmailSignIn(codeId: "code_real_1", code: "ABCD-2345", agreedVersion: nil)
            XCTFail("Expected MUST_AGREE")
        } catch let error as BlueboxAPIError {
            XCTAssertEqual(error.refusalCode, "MUST_AGREE")
        }

        // 2. Retry with SAME codeId and `agreed: 2` succeeds
        let account = try await client.verifyEmailSignIn(codeId: "code_real_1", code: "ABCD-2345", agreedVersion: BlueboxCloudContract.cloudWordsVersion)
        XCTAssertEqual(account.id, "acc_email_42")

        // 3. Delete account accepts `200 null` cleanly
        try await client.deleteAccount()
    }

    func testBearerAPIKeyRoutesThroughV1AndAssignsUniquePositionalTurnIds() async throws {
        let testKey = "bbx_key_aaaaaaaaaaaaaaaa"
        let transport = MockHTTPTransport { req in
            XCTAssertEqual(req.value(forHTTPHeaderField: "Authorization"), "Bearer \(testKey)")
            XCTAssertEqual(req.url?.path, "/v1/calls")
            return (200, jsonData([
                "open": true,
                "summary": [
                    "reservedMicros": 0, "spentMicros": 45000,
                    "activeInbound": 0, "activeOutbound": 0, "availableMicros": 9000000,
                ],
                "calls": [[
                    "id": "call_v1_1",
                    "direction": "outbound",
                    "from": "+14155550120",
                    "to": "+14155550188",
                    "caller_name": "Jordan",
                    "task": "Ask about hours",
                    "voice": "cartesia:db6b0ed5-d5d3-463d-ae85-518a07d3c2b4",
                    "status": "done",
                    "seconds": 30,
                    "created_at": 1_767_200_000,
                    "turns": [
                        ["who": "them", "words": "Yes."],
                        ["who": "bluebox", "words": "Are you open past 8?"],
                        ["who": "them", "words": "Yes."],
                    ],
                ]],
            ]))
        }

        let client = try BlueboxAPIClient(baseURLString: "https://app.blueboxphone.com", bearerToken: testKey, transport: transport)
        let list = try await client.listCalls()
        XCTAssertEqual(list.calls.count, 1)
        let turns = list.calls[0].turns
        XCTAssertEqual(turns.count, 3)
        // Identical "Yes." turns MUST have distinct IDs so SwiftUI ForEach renders both reliably
        XCTAssertNotEqual(turns[0].id, turns[2].id)
        XCTAssertEqual(turns[0].id, "turn_0_them")
        XCTAssertEqual(turns[2].id, "turn_2_them")
    }

    func testPurgedOlderCallDisplaysGracefulTitleAndExplanation() throws {
        let data = jsonData([
            "id": "call_old_7d",
            "direction": "outbound",
            "fromNumber": "",
            "toNumber": "",
            "callerName": "",
            "task": "",
            "voice": "ready_skylar",
            "status": "done",
            "seconds": 45,
            "result": "",
            "createdAt": 1_766_800_000,
            "turns": [],
        ])
        let call = try JSONDecoder().decode(CloudCallRecord.self, from: data)
        XCTAssertTrue(call.isPurgedOlderCall)
        XCTAssertTrue(call.displayTitle.hasPrefix("Older call"))
        XCTAssertTrue(call.formattedTranscriptForSharing(voices: VoiceOption.readyCatalog).contains("7 days"))
    }

    func testDecodesReleasingAndUnknownPhoneNumberStatusesSafely() throws {
        let data = jsonData([
            "numbers": [
                [
                    "id": "num_1", "accountId": "acc_1", "e164": "+14155550120",
                    "kind": "dedicated_bluebox", "carrier": "telnyx", "monthlyCents": 100,
                    "status": "releasing", "inboundEnabled": true, "outboundEnabled": true,
                    "isDefault": true, "createdAt": 1_767_200_000,
                ],
                [
                    "id": "num_2", "accountId": "acc_1", "e164": "+14155550121",
                    "kind": "dedicated_bluebox", "carrier": "twilio", "monthlyCents": 115,
                    "status": "future_carrier_state", "inboundEnabled": false, "outboundEnabled": false,
                    "isDefault": false, "createdAt": 1_767_200_001,
                ],
            ],
        ])
        let decoded = try JSONDecoder().decode(ListNumbersResponse.self, from: data)
        XCTAssertEqual(decoded.numbers[0].status, .releasing)
        XCTAssertEqual(decoded.numbers[1].status, .unknown("future_carrier_state"))
    }

    func testWalletRecommendedMaxCallSecondsSupportsLowBalancesUnder10Minutes() {
        // $0.80 left (`800_000` micros) -> 533 seconds (~8 min), MUST NOT demand 600s (`900_000` micros)!
        let lowBalance = WalletView(left: 800_000, plan: WalletPlanView(open: true), keepGoing: KeepGoingView(isOn: false))
        XCTAssertEqual(lowBalance.estimatedMinutesLeft, 8)
        XCTAssertEqual(lowBalance.recommendedMaxCallSeconds, 533)

        // $0.05 left (`50_000` micros) -> 33 seconds (< 60s minimum) -> nil (blocked cleanly)
        let exhausted = WalletView(left: 50_000, plan: WalletPlanView(open: true), keepGoing: KeepGoingView(isOn: false))
        XCTAssertNil(exhausted.recommendedMaxCallSeconds)

        // Separate factual Guideline 3.1.3(f) error strings (zero prices or external checkout links)
        let noPlan = BlueboxAPIError.serverRefusal(statusCode: 402, code: "NO_PLAN", message: "raw").localizedDescription
        let noMoney = BlueboxAPIError.serverRefusal(statusCode: 402, code: "NO_MONEY", message: "raw").localizedDescription
        let notOpen = BlueboxAPIError.serverRefusal(statusCode: 503, code: "NOT_OPEN", message: "CLOUD_CALLS_ENABLED").localizedDescription
        XCTAssertNotEqual(noPlan, noMoney)
        XCTAssertFalse(noPlan.contains("$"))
        XCTAssertFalse(noMoney.contains("$"))
        XCTAssertFalse(notOpen.contains("CLOUD_CALLS_ENABLED"))
    }
}

// MARK: - 3. Store Lifecycle, Security, Apple Compliance & Error Recovery Tests

@MainActor
final class BlueboxStoreReviewFixesTests: XCTestCase {
    private func freshDefaults() -> UserDefaults {
        let suite = "bluebox.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        return defaults
    }

    func testDefaultLiveCallerNameIsEmptyAndLivePresetsDoNotFillFakeNumbers() {
        let store = BlueboxStore(
            transport: MockHTTPTransport { _ in (200, jsonData(["ok": true])) },
            tokenStore: InMemoryTokenStore(),
            defaults: freshDefaults()
        )
        XCTAssertEqual(store.state.callerName, "", "Live caller name must NOT default to Alex")

        let liveApplied = store.applyPreset(CallPreset.defaults[0])
        XCTAssertEqual(liveApplied.phone, "", "Live presets must NEVER fill invented 555 numbers")
        XCTAssertEqual(liveApplied.label, "")
        XCTAssertFalse(liveApplied.task.isEmpty)

        // Offline preview still gets sample demo numbers
        store.enterDemoMode()
        let demoApplied = store.applyPreset(CallPreset.defaults[0])
        XCTAssertEqual(demoApplied.phone, "+1 (415) 555-0188")
        XCTAssertEqual(demoApplied.label, "Tartine Bistro")
    }

    func testDeepLinkRejectsAuthKeyTakeoverAndHandlesDuplicateQueryKeysWithoutCrashing() async {
        let tokens = InMemoryTokenStore()
        let store = BlueboxStore(
            transport: MockHTTPTransport { _ in (200, jsonData(["ok": true])) },
            tokenStore: tokens,
            defaults: freshDefaults()
        )

        // Malicious deep link attempting silent API key account takeover MUST be ignored!
        await store.handleDeepLink(URL(string: "blueboxphone://auth?key=bbx_key_cccccccccccccccc")!)
        XCTAssertFalse(store.state.session.isSignedIn)
        XCTAssertNil(tokens.loadAPIKey())

        // Duplicate query keys MUST NOT crash (keeps first value cleanly)
        await store.handleDeepLink(URL(string: "blueboxphone://call?to=4155550188&to=4155550199&task=First&TASK=Second")!)
        XCTAssertEqual(store.prefillPhone, "4155550188")
        XCTAssertEqual(store.prefillTask, "First")
    }

    func testEmailSignInHandlesMustAgreeAndMailGoesToNobodyAndDeleteAccount() async {
        let defaults = freshDefaults()
        let transport = MockHTTPTransport { req in
            let path = req.url?.path ?? ""
            let method = req.httpMethod ?? "GET"
            switch (method, path) {
            case ("GET", "/v1/health"):
                return (200, jsonData([
                    "ok": true,
                    "capabilities": ["cloud_calls": true, "phone_sms_auth": false],
                ]))
            case ("GET", "/api/cloud/offer"):
                return (200, jsonData([
                    "signupsOpen": true, "mailGoesTo": "Everybody", "stopped": false,
                ]))
            case ("POST", "/api/cloud/codes"):
                let body = (try? JSONSerialization.jsonObject(with: req.httpBody ?? Data()) as? [String: Any]) ?? [:]
                if (body["email"] as? String) == "paused@example.com" {
                    return (200, jsonData(["codeId": "code_paused", "mailGoesTo": "Nobody"]))
                }
                return (200, jsonData(["codeId": "code_ok_1", "mailGoesTo": "Everybody"]))
            case ("POST", "/api/cloud/sessions"):
                let body = (try? JSONSerialization.jsonObject(with: req.httpBody ?? Data()) as? [String: Any]) ?? [:]
                if (body["agreed"] as? Int) != 2 {
                    return (403, jsonData(["error": "MUST_AGREE", "message": "One yes is missing."]))
                }
                return (200, jsonData(["id": "acc_new_1", "email": "new@example.com", "owner": false]))
            case ("GET", "/api/cloud/calls"):
                return (200, jsonData([
                    "open": true,
                    "summary": ["reservedMicros": 0, "spentMicros": 0, "activeInbound": 0, "activeOutbound": 0, "availableMicros": 800_000],
                    "calls": [],
                ]))
            case ("GET", "/api/cloud/numbers"):
                return (200, jsonData(["numbers": []]))
            case ("GET", "/api/cloud/wallet"):
                return (200, jsonData([
                    "left": 800_000, "held": 0, "usedToday": 0, "dayLimit": 50_000_000, "dayLimitToday": 50_000_000,
                    "stopped": false, "frozen": false, "disputed": false,
                    "plan": ["item": "Bluebox", "paidUntil": 1_800_000_000, "ending": false, "open": true, "cardSaidNo": false],
                    "keepGoing": ["isOn": false, "limit": 30_000_000, "addedThisMonth": 0],
                ]))
            case ("GET", "/api/cloud/voices"):
                return (200, jsonData([
                    "voices": [], "ready": [["id": "ready_skylar", "name": "Skylar", "line": "Warm US woman"]],
                    "speaksUnasked": "ready_skylar", "allowed": 1, "mayAdd": false, "maySpeak": true,
                ]))
            case ("DELETE", "/api/cloud/account"):
                return (200, Data("null".utf8))
            default:
                return (200, jsonData(["ok": true]))
            }
        }

        let store = BlueboxStore(transport: transport, tokenStore: InMemoryTokenStore(), defaults: defaults)

        // When mailGoesTo == Nobody, store must NOT advance to code screen or pretend mail was sent
        await store.requestEmailCode(rawEmail: "paused@example.com")
        XCTAssertNil(store.pendingEmailCodeId)
        XCTAssertTrue(store.bannerError?.contains("paused") == true)

        // Normal flow -> MUST_AGREE keeps codeId -> confirmTermsAgreementAndSignIn sends agreed: 2
        await store.requestEmailCode(rawEmail: "new@example.com")
        XCTAssertEqual(store.pendingEmailCodeId, "code_ok_1")
        XCTAssertEqual(store.bannerSuccess, "If this address can sign in, a code is on its way.")

        await store.verifyEmailCode("ABCD-2345", agreed: false)
        XCTAssertTrue(store.needsTermsAgreement)
        XCTAssertEqual(store.pendingEmailCodeId, "code_ok_1")
        XCTAssertFalse(store.state.session.isSignedIn)

        await store.confirmTermsAgreementAndSignIn()
        XCTAssertTrue(store.state.session.isSignedIn)
        XCTAssertFalse(store.needsTermsAgreement)

        // Guideline 5.1.2(i): first live call blocked until explicit AI consent is granted
        let blockedBeforeConsent = await store.placeCall(rawPhone: "(415) 555-0188", label: "", task: "Ask about dinner")
        XCTAssertFalse(blockedBeforeConsent)
        XCTAssertTrue(store.needsThirdPartyAIConsentPrompt)

        // Guideline 5.1.1(v): in-app Delete Account calls DELETE /api/cloud/account and signs out cleanly
        let deleted = await store.deleteAccount()
        XCTAssertTrue(deleted)
        XCTAssertFalse(store.state.session.isSignedIn)
        XCTAssertTrue(transport.requests.contains(where: { $0.httpMethod == "DELETE" && $0.url?.path == "/api/cloud/account" }))
    }

    func testAPIKeyValidationWhileCloudCallsClosedRejectsFakeKeyAndAcceptsCopiedKey() async {
        let validCopiedKey = "bbx_key_bbbbbbbbbbbbbbbb"
        let fakeKey = "bbx_key_ffffffffffffffff"
        let transport = MockHTTPTransport { req in
            let path = req.url?.path ?? ""
            if path == "/v1/health" {
                return (200, jsonData(["ok": true, "capabilities": ["cloud_calls": false, "phone_sms_auth": false]]))
            }
            if path == "/api/cloud/offer" {
                return (200, jsonData(["signupsOpen": false, "mailGoesTo": "PeopleWithAnAccount", "stopped": false]))
            }
            if path == "/api/cloud/voices" {
                if req.value(forHTTPHeaderField: "Authorization") == "Bearer \(validCopiedKey)" {
                    // Real server response from `apps/cloud/src/voices/keeper.vibe` for valid copied website key
                    return (403, jsonData(["error": "NOT_ALLOWED", "message": "This key can speak with your voices, but not make or change them."]))
                }
                return (401, jsonData(["error": "SIGN_IN", "message": "Sign in first."]))
            }
            if path == "/v1/calls" {
                return (503, jsonData(["error": "NOT_OPEN", "why": "Cloud Phone calls are disabled behind CLOUD_CALLS_ENABLED."]))
            }
            return (200, jsonData(["ok": true]))
        }

        let tokens = InMemoryTokenStore()
        let store = BlueboxStore(transport: transport, tokenStore: tokens, defaults: freshDefaults())

        // Fake key MUST be rejected even while `cloud_calls == false`!
        await store.signInWithAPIKey(fakeKey)
        XCTAssertFalse(store.state.session.isSignedIn)
        XCTAssertNil(tokens.loadAPIKey())

        // Valid copied key receives 403 NOT_ALLOWED on /api/cloud/voices -> accepted cleanly!
        await store.signInWithAPIKey(validCopiedKey)
        XCTAssertTrue(store.state.session.isSignedIn)
        XCTAssertEqual(tokens.loadAPIKey(), validCopiedKey)

        await store.signOut()
        XCTAssertFalse(store.state.session.isSignedIn)
        XCTAssertNil(tokens.loadAPIKey())
    }

    private final class MutableFlags: @unchecked Sendable {
        private let lock = NSLock()
        private var _expireSession = false
        private var _failHangUp = true

        var expireSession: Bool {
            get { lock.withLock { _expireSession } }
            set { lock.withLock { _expireSession = newValue } }
        }

        var failHangUp: Bool {
            get { lock.withLock { _failHangUp } }
            set { lock.withLock { _failHangUp = newValue } }
        }
    }

    func testSessionExpirySignInErrorSignsOutAutomaticallyAndHangUpFailureIsRetryable() async {
        let validKey = "bbx_key_dddddddddddddddd"
        let defaults = freshDefaults()
        defaults.set(true, forKey: "bluebox.thirdPartyAIConsentV1")

        let flags = MutableFlags()

        let transport = MockHTTPTransport { req in
            let path = req.url?.path ?? ""
            if flags.expireSession {
                return (401, jsonData(["error": "SIGN_IN", "message": "Sign in first."]))
            }
            if path == "/v1/calls/call_live_1/end" {
                if flags.failHangUp {
                    return (502, jsonData(["error": "PROVIDER_FAILED", "message": "Carrier rejected hang up."]))
                }
                return (200, jsonData(["ok": true]))
            }
            if path == "/v1/calls" {
                return (200, jsonData([
                    "open": true,
                    "summary": ["reservedMicros": 900_000, "spentMicros": 0, "activeInbound": 0, "activeOutbound": 1, "availableMicros": 8_000_000],
                    "calls": [[
                        "id": "call_live_1", "direction": "outbound", "from": "+14155550120", "to": "+14155550188",
                        "caller_name": "", "task": "Check hours", "voice": "ready_skylar", "status": "talking",
                        "seconds": 0, "created_at": 1_767_200_000, "turns": [],
                    ]],
                ]))
            }
            return (200, jsonData(["ok": true]))
        }

        let tokens = InMemoryTokenStore(initialKey: validKey)
        let store = BlueboxStore(
            initialState: MultiCallState(session: .live(accountId: "api_key", label: "API key ••••dddd", method: .apiKey, verifiedCallerIdReady: true)),
            transport: transport,
            tokenStore: tokens,
            defaults: defaults
        )

        await store.refreshCalls()
        guard let liveCall = store.state.activeCalls.first else {
            return XCTFail("Expected active live call")
        }

        // Failed hangup reverts local `ending` and stays retryable!
        await store.hangUp(callId: liveCall.id)
        let afterFail = store.state.activeCalls.first!
        XCTAssertFalse(afterFail.ending)
        XCTAssertTrue(store.canRetryHangUp(for: afterFail))

        // Retrying hangup succeeds cleanly once carrier answers
        flags.failHangUp = false
        await store.hangUp(callId: liveCall.id)

        // 401 SIGN_IN signs out cleanly and wipes token with one clear message
        flags.expireSession = true
        await store.refreshCalls()
        XCTAssertFalse(store.state.session.isSignedIn)
        XCTAssertNil(tokens.loadAPIKey())
        XCTAssertEqual(store.bannerError, "Please sign in again.")
    }

    func testLowBalancePlaceCallSendsCappedMaxSecondsAndNaturalOpeningNeverMentionsAI() async {
        let defaults = freshDefaults()
        defaults.set(true, forKey: "bluebox.thirdPartyAIConsentV1")
        let transport = MockHTTPTransport { req in
            if req.httpMethod == "POST" && req.url?.path == "/api/cloud/calls" {
                let body = (try? JSONSerialization.jsonObject(with: req.httpBody ?? Data()) as? [String: Any]) ?? [:]
                // $0.80 left (`800_000` micros) -> `800_000 / 1_500 = 533` seconds!
                XCTAssertEqual(body["maxSeconds"] as? Int, 533)
                return (201, jsonData([
                    "callId": "call_low_1", "carrier": "telnyx", "carrierCallId": "tnx_low_1",
                    "fromNumber": "+14155550120", "toNumber": "+14155550188",
                ]))
            }
            if req.url?.path == "/api/cloud/calls" {
                return (200, jsonData([
                    "open": true,
                    "summary": ["reservedMicros": 799_500, "spentMicros": 0, "activeInbound": 0, "activeOutbound": 1, "availableMicros": 500],
                    "calls": [],
                ]))
            }
            return (200, jsonData(["ok": true]))
        }

        let initial = MultiCallState(
            session: .live(accountId: "acc_1", label: "user@example.com", method: .email, verifiedCallerIdReady: true),
            wallet: WalletView(left: 800_000, plan: WalletPlanView(open: true), keepGoing: KeepGoingView(isOn: false)),
            walletLoaded: true
        )
        let store = BlueboxStore(initialState: initial, transport: transport, tokenStore: InMemoryTokenStore(), defaults: defaults)

        let placed = await store.placeCall(rawPhone: "(415) 555-0188", label: "", task: "Ask about closing time")
        XCTAssertTrue(placed)

        let opening = BlueboxCallPolicy.openingLine(direction: .outbound, callerName: "")
        XCTAssertFalse(opening.lowercased().contains("ai"))
        XCTAssertFalse(opening.lowercased().contains("bot"))
    }
}

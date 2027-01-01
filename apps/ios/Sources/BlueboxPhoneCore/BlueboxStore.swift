import Foundation
import Observation

public enum AppTab: Hashable, Sendable {
    case dial
    case live
    case numbers
}

@MainActor
@Observable
public final class BlueboxStore {
    public var state: MultiCallState
    public var selectedTab: AppTab = .dial
    public var isBusy: Bool = false
    public var bannerError: String?
    public var bannerSuccess: String?

    // Phone SMS sign-in transient challenge state
    public var pendingChallengeId: String?
    public var pendingMaskedPhone: String?
    public var pendingNormalizedPhone: String?

    // Dedicated number / caller ID verification transient state
    public var pendingNumberVerificationId: String?
    public var pendingNumberVerificationE164: String?

    // Checkout URL sheet / safari trigger
    public var pendingCheckoutURL: URL?

    private let transport: any HTTPTransport
    private var pollTask: Task<Void, Never>?
    private var demoTickTask: Task<Void, Never>?
    private var demoScripts: [String: [(CallTurnSpeaker, String)]] = [:]
    private var demoCounter: Int = 10

    private static let baseURLDefaultsKey = "bluebox.apiBaseURL"
    private static let callerNameDefaultsKey = "bluebox.callerName"

    public init(
        initialState: MultiCallState? = nil,
        transport: any HTTPTransport = URLSessionHTTPTransport()
    ) {
        self.transport = transport
        if let initialState {
            self.state = initialState
        } else {
            let savedURL = UserDefaults.standard.string(forKey: Self.baseURLDefaultsKey) ?? BlueboxAPIClient.defaultBaseURL
            let savedCaller = UserDefaults.standard.string(forKey: Self.callerNameDefaultsKey) ?? "Alex"
            self.state = MultiCallState(apiBaseURL: savedURL, callerName: savedCaller)
        }
    }

    private func makeClient() throws -> BlueboxAPIClient {
        try BlueboxAPIClient(baseURLString: state.apiBaseURL, transport: transport)
    }

    // MARK: - Sign In & Demo Mode

    public func updateAPIBaseURL(_ raw: String) {
        MultiCallReducer.reduce(&state, action: .setAPIBaseURL(raw))
        UserDefaults.standard.set(state.apiBaseURL, forKey: Self.baseURLDefaultsKey)
    }

    public func updateCallerName(_ raw: String) {
        MultiCallReducer.reduce(&state, action: .setCallerName(raw))
        UserDefaults.standard.set(state.callerName, forKey: Self.callerNameDefaultsKey)
    }

    public func selectVoice(_ voiceId: String) {
        MultiCallReducer.reduce(&state, action: .selectVoice(voiceId))
    }

    public func enterDemoMode() {
        clearBanners()
        let now = Int(Date().timeIntervalSince1970)
        MultiCallReducer.reduce(&state, action: .enterDemoMode(now: now))
        selectedTab = .dial
        bannerSuccess = "Offline Demo Mode active · Verified Caller ID unlocked"
        startDemoHeartbeat()
    }

    public func signOut() {
        stopBackgroundTasks()
        clearBanners()
        pendingChallengeId = nil
        pendingMaskedPhone = nil
        pendingNormalizedPhone = nil
        demoScripts.removeAll()
        MultiCallReducer.reduce(&state, action: .signOut)
    }

    public func requestPhoneCode(rawPhone: String) async {
        clearBanners()
        guard let normalized = PhoneNumberNormalizer.normalizeUSCanada(rawPhone) else {
            bannerError = PhoneNumberNormalizer.validationMessage(for: rawPhone) ?? "Enter a valid US or Canada phone number."
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient()
            let response = try await client.startPhoneSignIn(phone: normalized)
            pendingChallengeId = response.challengeId
            pendingMaskedPhone = response.phoneMasked
            pendingNormalizedPhone = normalized
            bannerSuccess = "6-digit SMS code sent to \(response.phoneMasked)"
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func verifyPhoneCode(_ rawCode: String) async {
        clearBanners()
        let digits = rawCode.filter(\.isNumber)
        guard digits.count == 6 else {
            bannerError = "Enter the 6-digit SMS code."
            return
        }
        guard let challengeId = pendingChallengeId else {
            bannerError = "Request a verification code first."
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient()
            let verified = try await client.verifyPhoneSignIn(challengeId: challengeId, code: digits)
            MultiCallReducer.reduce(&state, action: .signedInLive(verified, verifiedE164: pendingNormalizedPhone))
            pendingChallengeId = nil
            pendingMaskedPhone = nil
            pendingNormalizedPhone = nil
            selectedTab = .dial
            bannerSuccess = verified.verifiedCallerIdReady
                ? "Signed in · Verified Caller ID (\(verified.verifiedCallerId)) unlocked"
                : "Signed in to Bluebox Cloud Phone"
            await refreshAll()
            startLivePolling()
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func resetPhoneChallenge() {
        pendingChallengeId = nil
        pendingMaskedPhone = nil
        pendingNormalizedPhone = nil
        clearBanners()
    }

    // MARK: - Composer Queue & Parallel Dialing

    @discardableResult
    public func addTarget(rawPhone: String, label: String) -> Bool {
        clearBanners()
        guard let e164 = PhoneNumberNormalizer.normalizeUSCanada(rawPhone) else {
            bannerError = PhoneNumberNormalizer.validationMessage(for: rawPhone) ?? "Invalid US/Canada number."
            return false
        }
        if state.queuedTargets.contains(where: { $0.e164 == e164 }) {
            bannerError = "\(PhoneNumberNormalizer.formatDisplay(e164)) is already in your batch."
            return false
        }
        let target = QueuedCallTarget(label: label.trimmingCharacters(in: .whitespacesAndNewlines), e164: e164)
        MultiCallReducer.reduce(&state, action: .enqueueTarget(target))
        return true
    }

    public func removeTarget(id: String) {
        MultiCallReducer.reduce(&state, action: .removeQueuedTarget(id: id))
    }

    public func applyPreset(_ preset: CallPreset) -> String {
        clearBanners()
        MultiCallReducer.reduce(&state, action: .replaceQueuedTargets(preset.targets))
        MultiCallReducer.reduce(&state, action: .selectVoice(preset.recommendedVoiceId))
        return preset.task
    }

    /// Launches 1 or many parallel outbound calls simultaneously (`POST /api/cloud/calls` in parallel).
    public func launchParallelCalls(
        directRawPhone: String,
        directLabel: String,
        task: String
    ) async -> Bool {
        clearBanners()
        let trimmedTask = task.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedTask.isEmpty else {
            bannerError = "Tell Bluebox what to say or ask."
            return false
        }

        var targets = state.queuedTargets
        let trimmedDirect = directRawPhone.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedDirect.isEmpty {
            guard let e164 = PhoneNumberNormalizer.normalizeUSCanada(trimmedDirect) else {
                bannerError = PhoneNumberNormalizer.validationMessage(for: trimmedDirect) ?? "Invalid phone number."
                return false
            }
            if !targets.contains(where: { $0.e164 == e164 }) {
                targets.append(QueuedCallTarget(label: directLabel.trimmingCharacters(in: .whitespacesAndNewlines), e164: e164))
            }
        }

        guard !targets.isEmpty else {
            bannerError = "Add at least one US/Canada phone number to call."
            return false
        }

        isBusy = true
        defer { isBusy = false }

        if state.session.isDemo {
            let now = Int(Date().timeIntervalSince1970)
            let fromNumber = state.activeOutboundCallerId ?? "+14155550199"
            let caller = state.callerName.isEmpty ? "Alex" : state.callerName
            let opening = BlueboxCallPolicy.openingLine(direction: .outbound, callerName: caller)

            for (offset, target) in targets.enumerated() {
                demoCounter += 1
                let callId = "call_demo_batch_\(demoCounter)"
                let record = CloudCallRecord(
                    id: callId,
                    accountId: "acc_demo_bluebox",
                    direction: .outbound,
                    carrier: .telnyx,
                    fromNumber: fromNumber,
                    toNumber: target.e164,
                    callerName: caller,
                    task: trimmedTask,
                    voice: state.selectedVoiceId,
                    status: offset == 0 ? .talking : .ringing,
                    carrierCallId: "tnx_demo_\(demoCounter)",
                    reservedMicros: 900_000,
                    chargedMicros: 0,
                    seconds: offset == 0 ? 4 : 0,
                    maxSeconds: 600,
                    day: now / 86_400,
                    broke: false,
                    ending: false,
                    result: "",
                    createdAt: now + offset,
                    endedAt: nil,
                    turns: offset == 0 ? [
                        CallTurn(who: .them, words: "\(target.displayName), how can I help?"),
                        CallTurn(who: .bluebox, words: "\(opening) \(trimmedTask)"),
                    ] : [],
                    targetLabel: target.displayName
                )
                MultiCallReducer.reduce(&state, action: .upsertCall(record))
                demoScripts[callId] = buildDemoScript(for: target, opening: opening, task: trimmedTask, alreadyOpened: offset == 0)
            }

            MultiCallReducer.reduce(&state, action: .clearQueuedTargets)
            selectedTab = .live
            bannerSuccess = targets.count == 1
                ? "Dialing \(targets[0].displayName)…"
                : "Launched \(targets.count) parallel Cloud Phone calls!"
            startDemoHeartbeat()
            return true
        }

        // Live mode: dispatch all calls concurrently
        do {
            let client = try makeClient()
            let caller = state.callerName.trimmingCharacters(in: .whitespacesAndNewlines)
            let fromNumber = state.activeOutboundCallerId
            let voice = state.selectedVoiceId
            let now = Int(Date().timeIntervalSince1970)

            var launchedCount = 0
            var failures: [String] = []

            await withTaskGroup(of: (QueuedCallTarget, Result<StartOutboundCallResponse, Error>).self) { group in
                for target in targets {
                    group.addTask {
                        let req = StartOutboundCallRequest(
                            to: target.e164,
                            task: trimmedTask,
                            callerName: caller,
                            from: fromNumber,
                            voice: voice
                        )
                        do {
                            let res = try await client.startOutboundCall(req)
                            return (target, .success(res))
                        } catch {
                            return (target, .failure(error))
                        }
                    }
                }

                for await (target, result) in group {
                    switch result {
                    case .success(let res):
                        launchedCount += 1
                        let record = CloudCallRecord(
                            id: res.callId,
                            accountId: "",
                            direction: .outbound,
                            carrier: res.carrier,
                            fromNumber: res.fromNumber,
                            toNumber: res.toNumber,
                            callerName: caller,
                            task: trimmedTask,
                            voice: voice,
                            status: .ringing,
                            carrierCallId: res.carrierCallId,
                            reservedMicros: 900_000,
                            createdAt: now,
                            targetLabel: target.displayName
                        )
                        MultiCallReducer.reduce(&state, action: .upsertCall(record))
                    case .failure(let error):
                        failures.append("\(target.displayName): \(error.localizedDescription)")
                    }
                }
            }

            if launchedCount > 0 {
                MultiCallReducer.reduce(&state, action: .clearQueuedTargets)
                selectedTab = .live
                bannerSuccess = launchedCount == 1
                    ? "Call placed via Bluebox Cloud Phone."
                    : "Placed \(launchedCount) parallel calls."
            }
            if !failures.isEmpty {
                bannerError = failures.joined(separator: " · ")
            }
            await refreshCalls()
            return launchedCount > 0
        } catch {
            bannerError = error.localizedDescription
            return false
        }
    }

    // MARK: - Live Call Actions (Hang Up, DTMF, Simulated Inbound)

    public func hangUp(callId: String) async {
        clearBanners()
        if state.session.isDemo {
            let now = Int(Date().timeIntervalSince1970)
            let secs = state.calls.first(where: { $0.id == callId })?.seconds ?? 0
            demoScripts.removeValue(forKey: callId)
            MultiCallReducer.reduce(
                &state,
                action: .settleCallEnded(
                    callId: callId,
                    seconds: secs,
                    result: "You ended the call.",
                    failed: false,
                    endedAt: now
                )
            )
            return
        }

        MultiCallReducer.reduce(&state, action: .markCallEnding(callId: callId))
        do {
            let client = try makeClient()
            _ = try await client.endCall(callId: callId)
            await refreshCalls()
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func hangUpAll() async {
        clearBanners()
        let activeIds = state.activeCalls.map(\.id)
        guard !activeIds.isEmpty else { return }

        if state.session.isDemo {
            demoScripts.removeAll()
            MultiCallReducer.reduce(&state, action: .hangUpAllActive(endedAt: Int(Date().timeIntervalSince1970)))
            bannerSuccess = "Ended \(activeIds.count) active calls."
            return
        }

        do {
            let client = try makeClient()
            await withTaskGroup(of: Void.self) { group in
                for id in activeIds {
                    group.addTask {
                        _ = try? await client.endCall(callId: id)
                    }
                }
            }
            await refreshCalls()
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func sendDTMF(callId: String, digits: String) async {
        clearBanners()
        if state.session.isDemo {
            MultiCallReducer.reduce(&state, action: .sendDTMF(callId: callId, digits: digits))
            return
        }
        do {
            let client = try makeClient()
            _ = try await client.sendDTMF(callId: callId, digits: digits)
            MultiCallReducer.reduce(&state, action: .sendDTMF(callId: callId, digits: digits))
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func simulateInboundDemoCall() {
        guard state.session.isDemo else { return }
        clearBanners()
        let dedicated = state.dedicatedBlueboxNumber?.e164 ?? "+14155550120"
        let caller = state.callerName.isEmpty ? "Alex" : state.callerName
        let now = Int(Date().timeIntervalSince1970)
        demoCounter += 1
        let callId = "call_demo_in_\(demoCounter)"
        let opening = BlueboxCallPolicy.openingLine(direction: .inbound, callerName: caller)
        let incomingCallers: [(String, String, String)] = [
            ("Dr. Patel's Office", "+14155550134", "Calling to confirm your 2 PM appointment tomorrow."),
            ("SF Auto Repair", "+14155550192", "Your car is ready for pickup whenever you're free today."),
            ("Alex Rivera", "+16505550171", "Hey! Checking if we're still on for coffee at 4."),
        ]
        let pick = incomingCallers[demoCounter % incomingCallers.count]

        let inbound = CloudCallRecord(
            id: callId,
            accountId: "acc_demo_bluebox",
            direction: .inbound,
            carrier: .telnyx,
            fromNumber: pick.1,
            toNumber: dedicated,
            callerName: caller,
            task: "Answer this missed call, find out who is calling and why, and offer a callback.",
            voice: state.selectedVoiceId,
            status: .talking,
            carrierCallId: "tnx_in_\(demoCounter)",
            reservedMicros: 270_000,
            seconds: 2,
            maxSeconds: 180,
            day: now / 86_400,
            createdAt: now,
            turns: [
                CallTurn(who: .bluebox, words: opening),
            ],
            targetLabel: "\(pick.0) (Inbound)"
        )
        MultiCallReducer.reduce(&state, action: .upsertCall(inbound))
        demoScripts[callId] = [
            (.them, pick.2),
            (.bluebox, "Got it, I'll pass that along to \(caller) right away. Should they call you back at this number?"),
            (.them, "Yes please, this number works great. Thanks!"),
        ]
        selectedTab = .live
        startDemoHeartbeat()
    }

    // MARK: - Numbers & Dedicated $1/mo Toggle

    public func toggleDedicatedNumber(enabled: Bool, areaCode: String? = nil) async {
        clearBanners()
        isBusy = true
        defer { isBusy = false }

        if state.session.isDemo {
            let now = Int(Date().timeIntervalSince1970)
            if enabled {
                if state.dedicatedBlueboxNumber != nil { return }
                let area = (areaCode?.count == 3 && areaCode?.allSatisfy(\.isNumber) == true) ? areaCode! : "415"
                let dedicated = AccountPhoneNumber(
                    id: "num_demo_dedicated_\(now)",
                    accountId: "acc_demo_bluebox",
                    e164: "+1\(area)5550120",
                    kind: .dedicatedBluebox,
                    carrier: .telnyx,
                    carrierNumberId: "tnx_demo_\(area)",
                    monthlyCents: 100,
                    status: .active,
                    inboundEnabled: true,
                    outboundEnabled: true,
                    isDefault: true,
                    verifiedAt: now,
                    createdAt: now
                )
                MultiCallReducer.reduce(&state, action: .addNumber(dedicated))
                bannerSuccess = "Dedicated Bluebox line \(PhoneNumberNormalizer.formatDisplay(dedicated.e164)) active ($1/mo)"
            } else if let existing = state.dedicatedBlueboxNumber {
                MultiCallReducer.reduce(&state, action: .removeNumber(id: existing.id))
                bannerSuccess = "Dedicated Bluebox number released."
            }
            return
        }

        do {
            let client = try makeClient()
            if enabled {
                let cleanArea = areaCode?.trimmingCharacters(in: .whitespacesAndNewlines)
                let validArea = (cleanArea?.count == 3 && cleanArea?.allSatisfy(\.isNumber) == true) ? cleanArea : nil
                let res = try await client.provisionDedicatedNumber(areaCode: validArea)
                MultiCallReducer.reduce(&state, action: .addNumber(res.number))
                bannerSuccess = "Dedicated line \(PhoneNumberNormalizer.formatDisplay(res.number.e164)) active ($1/mo)"
            } else if let existing = state.dedicatedBlueboxNumber {
                _ = try await client.releaseNumber(numberId: existing.id)
                MultiCallReducer.reduce(&state, action: .removeNumber(id: existing.id))
                bannerSuccess = "Dedicated Bluebox line released."
            }
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func startAdditionalCallerIdVerification(rawNumber: String, channel: String = "sms") async {
        clearBanners()
        guard let e164 = PhoneNumberNormalizer.normalizeUSCanada(rawNumber) else {
            bannerError = PhoneNumberNormalizer.validationMessage(for: rawNumber) ?? "Invalid US/Canada number."
            return
        }
        if state.session.isDemo {
            pendingNumberVerificationId = "ver_demo_1"
            pendingNumberVerificationE164 = e164
            bannerSuccess = "Demo verification code sent to \(PhoneNumberNormalizer.formatDisplay(e164)) (enter any 6 digits)"
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient()
            let res = try await client.startCallerIdVerification(number: e164, channel: channel)
            pendingNumberVerificationId = res.verificationId
            pendingNumberVerificationE164 = res.e164
            bannerSuccess = "Verification code sent to \(PhoneNumberNormalizer.formatDisplay(res.e164))"
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func confirmAdditionalCallerId(code: String) async {
        clearBanners()
        let digits = code.filter(\.isNumber)
        guard digits.count == 6, let verificationId = pendingNumberVerificationId else {
            bannerError = "Enter the 6-digit verification code."
            return
        }
        if state.session.isDemo {
            let now = Int(Date().timeIntervalSince1970)
            let e164 = pendingNumberVerificationE164 ?? "+14155550199"
            let num = AccountPhoneNumber(
                id: "num_demo_extra_\(now)",
                accountId: "acc_demo_bluebox",
                e164: e164,
                kind: .verifiedCallerId,
                carrier: .telnyx,
                monthlyCents: 0,
                status: .active,
                inboundEnabled: false,
                outboundEnabled: true,
                isDefault: false,
                verifiedAt: now,
                createdAt: now
            )
            MultiCallReducer.reduce(&state, action: .addNumber(num))
            pendingNumberVerificationId = nil
            pendingNumberVerificationE164 = nil
            bannerSuccess = "Verified Caller ID added: \(PhoneNumberNormalizer.formatDisplay(e164))"
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient()
            let res = try await client.confirmCallerIdVerification(verificationId: verificationId, code: digits)
            MultiCallReducer.reduce(&state, action: .addNumber(res.number))
            pendingNumberVerificationId = nil
            pendingNumberVerificationE164 = nil
            bannerSuccess = "Verified Caller ID added: \(PhoneNumberNormalizer.formatDisplay(res.number.e164))"
        } catch {
            bannerError = error.localizedDescription
        }
    }

    // MARK: - Plan, Top-Ups & Auto-Refill

    public func buyCheckoutItem(_ item: CloudCheckoutItem) async {
        clearBanners()
        if state.session.isDemo {
            MultiCallReducer.reduce(&state, action: .applyDemoTopUp(item))
            bannerSuccess = "Demo credited \(item.title) (+\(BlueboxCallPolicy.formatCurrency(micros: item.creditMicros)))"
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient()
            let res = try await client.startCheckout(item: item)
            if let url = URL(string: res.url) {
                pendingCheckoutURL = url
            }
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func setAutoRefill(isOn: Bool, limitMicros: Int) async {
        clearBanners()
        if state.session.isDemo {
            MultiCallReducer.reduce(&state, action: .setAutoRefill(isOn: isOn, limitMicros: limitMicros))
            bannerSuccess = isOn
                ? "Auto-Refill ON (+$10 when low, cap \(BlueboxCallPolicy.formatCurrency(micros: limitMicros))/mo)"
                : "Auto-Refill turned OFF"
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let client = try makeClient()
            let wallet = try await client.setAutoRefill(on: isOn, limitMicros: limitMicros)
            MultiCallReducer.reduce(&state, action: .syncWallet(wallet))
            bannerSuccess = wallet.keepGoing.isOn ? "Auto-Refill updated." : "Auto-Refill turned OFF."
        } catch {
            bannerError = error.localizedDescription
        }
    }

    // MARK: - Refresh & Polling

    public func refreshAll() async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        await refreshCalls()
        await refreshNumbersAndWallet()
    }

    public func refreshCalls() async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        do {
            let client = try makeClient()
            let res = try await client.listCalls()
            MultiCallReducer.reduce(&state, action: .syncCalls(open: res.open, summary: res.summary, calls: res.calls))
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func refreshNumbersAndWallet() async {
        guard !state.session.isDemo, state.session.isSignedIn else { return }
        do {
            let client = try makeClient()
            async let numbersTask = client.listNumbers()
            async let walletTask = client.fetchWallet()
            let (nums, wallet) = try await (numbersTask, walletTask)
            MultiCallReducer.reduce(&state, action: .syncNumbers(nums.numbers))
            MultiCallReducer.reduce(&state, action: .syncWallet(wallet))
        } catch {
            bannerError = error.localizedDescription
        }
    }

    public func clearBanners() {
        bannerError = nil
        bannerSuccess = nil
    }

    // MARK: - Background Heartbeats

    private func startLivePolling() {
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(2.5))
                guard let self, !Task.isCancelled else { break }
                if self.state.session.isSignedIn && !self.state.session.isDemo {
                    await self.refreshCalls()
                }
            }
        }
    }

    private func startDemoHeartbeat() {
        demoTickTask?.cancel()
        demoTickTask = Task { [weak self] in
            var tick = 0
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                guard let self, !Task.isCancelled, self.state.session.isDemo else { break }
                tick += 1
                self.advanceDemoCalls(tick: tick)
            }
        }
    }

    private func advanceDemoCalls(tick: Int) {
        let activeCalls = state.activeCalls
        guard !activeCalls.isEmpty else { return }

        for call in activeCalls {
            let nextSeconds = call.seconds + 1
            let nextStatus: CloudCallStatus = (call.status == .ringing && nextSeconds >= 2) ? .talking : call.status
            MultiCallReducer.reduce(
                &state,
                action: .updateCallStatus(callId: call.id, status: nextStatus, seconds: nextSeconds, result: nil)
            )
            if tick % 3 == 0, nextStatus == .talking, var script = demoScripts[call.id], !script.isEmpty {
                let nextTurn = script.removeFirst()
                demoScripts[call.id] = script
                MultiCallReducer.reduce(
                    &state,
                    action: .appendTurn(callId: call.id, turn: CallTurn(who: nextTurn.0, words: nextTurn.1))
                )
            }
        }
    }

    private func buildDemoScript(
        for target: QueuedCallTarget,
        opening: String,
        task: String,
        alreadyOpened: Bool
    ) -> [(CallTurnSpeaker, String)] {
        var turns: [(CallTurnSpeaker, String)] = []
        if !alreadyOpened {
            turns.append((.them, "\(target.displayName), this is Jordan speaking."))
            turns.append((.bluebox, "\(opening) \(task)"))
        }
        turns.append((.them, "Sure thing — give me one second to check our schedule for today."))
        turns.append((.them, "We have an opening at 2:30 PM today, dispatch fee is $79 and waived with service."))
        turns.append((.bluebox, "That's super helpful, thank you! I'll check with \(state.callerName.isEmpty ? "them" : state.callerName) and call right back if they want the 2:30 slot."))
        return turns
    }

    private func stopBackgroundTasks() {
        pollTask?.cancel()
        pollTask = nil
        demoTickTask?.cancel()
        demoTickTask = nil
    }
}

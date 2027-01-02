package com.blueboxphone.app.core

enum class LiveAuthMethod {
    EMAIL,
    PHONE,
    API_KEY,
}

sealed interface AuthSessionMode {
    data object SignedOut : AuthSessionMode

    data class Live(
        val accountId: String,
        val label: String,
        val method: LiveAuthMethod,
        val verifiedCallerIdReady: Boolean,
    ) : AuthSessionMode

    data class Demo(
        val accountId: String,
        val phoneMasked: String,
        val verifiedCallerIdReady: Boolean,
    ) : AuthSessionMode

    val isSignedIn: Boolean
        get() = this !is SignedOut

    val isDemo: Boolean
        get() = this is Demo

    val usesApiKey: Boolean
        get() = this is Live && method == LiveAuthMethod.API_KEY

    val verifiedCallerIdReadyFlag: Boolean
        get() = when (this) {
            is SignedOut -> false
            is Live -> verifiedCallerIdReady
            is Demo -> verifiedCallerIdReady
        }

    val accountLabel: String?
        get() = when (this) {
            is SignedOut -> null
            is Live -> label
            is Demo -> phoneMasked
        }
}

data class MultiCallState(
    val session: AuthSessionMode = AuthSessionMode.SignedOut,
    val apiBaseUrl: String = BlueboxApiClient.DEFAULT_BASE_URL,
    val capabilities: CloudCapabilities = CloudCapabilities.DefaultOptimistic,
    val offer: CloudOfferStatus = CloudOfferStatus(),
    val healthChecked: Boolean = false,
    val callsOpen: Boolean = true,
    val calls: List<CloudCallRecord> = emptyList(),
    val talkingSinceEpochSec: Map<String, Long> = emptyMap(),
    val summary: CloudCallAccountSummary = CloudCallAccountSummary(),
    val numbers: List<AccountPhoneNumber> = emptyList(),
    val wallet: WalletView = WalletView(),
    val walletLoaded: Boolean = false,
    val availableVoices: List<VoiceOption> = VoiceOption.readyCatalog,
    val selectedVoiceId: String = "ready_skylar",
    val hasManuallyPickedVoice: Boolean = false,
    /** Empty by default for real users — never silently claim `"Alex"` on real calls. */
    val callerName: String = "",
) {
    val activeCalls: List<CloudCallRecord>
        get() = calls.filter { it.isActive }

    val recentCalls: List<CloudCallRecord>
        get() = calls.filter { !it.isActive }

    val activeInboundCalls: List<CloudCallRecord>
        get() = calls.filter { it.isActive && it.direction == CallDirection.INBOUND }

    val activeOutboundCalls: List<CloudCallRecord>
        get() = calls.filter { it.isActive && it.direction == CallDirection.OUTBOUND }

    val verifiedCallerIdNumber: AccountPhoneNumber?
        get() = numbers.firstOrNull {
            it.kind == PhoneNumberKind.VERIFIED_CALLER_ID && it.status == PhoneNumberStatus.Active
        }

    val dedicatedBlueboxNumbers: List<AccountPhoneNumber>
        get() = numbers.filter {
            it.kind == PhoneNumberKind.DEDICATED_BLUEBOX && it.status == PhoneNumberStatus.Active
        }

    val dedicatedBlueboxNumber: AccountPhoneNumber?
        get() = dedicatedBlueboxNumbers.firstOrNull()

    val releasingBlueboxNumbers: List<AccountPhoneNumber>
        get() = numbers.filter {
            it.kind == PhoneNumberKind.DEDICATED_BLUEBOX && it.status == PhoneNumberStatus.Releasing
        }

    val releasingBlueboxNumber: AccountPhoneNumber?
        get() = releasingBlueboxNumbers.firstOrNull()

    val activeOutboundCallerId: String?
        get() = dedicatedBlueboxNumber?.e164 ?: verifiedCallerIdNumber?.e164

    /** True if existing numbers indicate Twilio is the active carrier (Twilio requires a dedicated Bluebox line). */
    val isTwilioOnlyCarrier: Boolean
        get() = numbers.any {
            it.carrier == CarrierKind.TWILIO &&
                (it.status == PhoneNumberStatus.Active || it.status == PhoneNumberStatus.Releasing)
        }

    val isCloudCallsAvailable: Boolean
        get() = if (session.isDemo) true else capabilities.cloudCalls && callsOpen

    /** Live elapsed seconds for an active call (counts locally once status becomes `TALKING`). */
    fun liveDisplaySeconds(call: CloudCallRecord, nowEpochSeconds: Long): Int {
        if (!call.isActive || session.isDemo) return call.seconds
        val started = talkingSinceEpochSec[call.id] ?: return call.seconds
        val elapsed = maxOf(0L, nowEpochSeconds - started).toInt()
        return maxOf(call.seconds, elapsed)
    }
}

sealed interface MultiCallAction {
    data class SyncHealth(val health: CloudHealthResponse) : MultiCallAction
    data class SyncOffer(val offer: CloudOfferStatus) : MultiCallAction
    data class SignedInEmail(val account: AccountView) : MultiCallAction
    data class SignedInApiKey(val label: String) : MultiCallAction
    data class SignedInLive(
        val verify: PhoneAuthVerifyResponse,
        val verifiedE164: String?,
        val nowEpochSeconds: Long = System.currentTimeMillis() / 1000L,
    ) : MultiCallAction

    data class EnterDemoMode(val nowEpochSeconds: Long) : MultiCallAction
    data object SignOut : MultiCallAction
    data class SetApiBaseUrl(val raw: String) : MultiCallAction
    data class SetCallerName(val name: String) : MultiCallAction
    data class SyncVoices(val voices: List<VoiceOption>, val defaultVoiceId: String?) : MultiCallAction
    data class SelectVoice(val voiceId: String) : MultiCallAction

    // Call lifecycle
    data class SyncCalls(
        val open: Boolean,
        val summary: CloudCallAccountSummary,
        val calls: List<CloudCallRecord>,
        val nowEpochSeconds: Long = System.currentTimeMillis() / 1000L,
    ) : MultiCallAction

    data class UpsertCall(
        val call: CloudCallRecord,
        val nowEpochSeconds: Long = System.currentTimeMillis() / 1000L,
    ) : MultiCallAction

    data class UpdateCallStatus(
        val callId: String,
        val status: CloudCallStatus,
        val seconds: Int? = null,
        val result: String? = null,
    ) : MultiCallAction

    data class AppendTurn(val callId: String, val turn: CallTurn) : MultiCallAction
    data class SendDtmf(val callId: String, val digits: String) : MultiCallAction
    data class MarkCallEnding(val callId: String, val ending: Boolean = true) : MultiCallAction
    data class SettleCallEnded(
        val callId: String,
        val seconds: Int,
        val result: String,
        val failed: Boolean,
        val endedAt: Long,
    ) : MultiCallAction

    data class HangUpAllActive(val endedAt: Long) : MultiCallAction

    // Numbers & Read-Only Wallet
    data class SyncNumbers(val numbers: List<AccountPhoneNumber>) : MultiCallAction
    data class AddNumber(val number: AccountPhoneNumber) : MultiCallAction
    data class RemoveNumber(val id: String) : MultiCallAction
    data class SyncWallet(val wallet: WalletView) : MultiCallAction
}

/**
 * Pure deterministic state reducer for auth, capabilities, voices, calls,
 * numbers, read-only account status, and offline preview.
 */
object MultiCallReducer {
    private val validDtmfChars: Set<Char> = "0123456789*#ABCDwW".toSet()

    fun reduce(state: MultiCallState, action: MultiCallAction): MultiCallState = when (action) {
        is MultiCallAction.SyncHealth -> state.copy(
            capabilities = action.health.capabilities,
            healthChecked = true,
            callsOpen = if (state.session.isDemo) state.callsOpen else action.health.capabilities.cloudCalls,
        )

        is MultiCallAction.SyncOffer -> state.copy(offer = action.offer)

        is MultiCallAction.SignedInEmail -> {
            val hasCallerId = state.verifiedCallerIdNumber != null || state.dedicatedBlueboxNumber != null
            state.copy(
                session = AuthSessionMode.Live(
                    accountId = action.account.id,
                    label = action.account.email.ifEmpty { action.account.id },
                    method = LiveAuthMethod.EMAIL,
                    verifiedCallerIdReady = hasCallerId,
                ),
            )
        }

        is MultiCallAction.SignedInApiKey -> {
            val hasCallerId = state.verifiedCallerIdNumber != null || state.dedicatedBlueboxNumber != null
            state.copy(
                session = AuthSessionMode.Live(
                    accountId = "api_key",
                    label = action.label,
                    method = LiveAuthMethod.API_KEY,
                    verifiedCallerIdReady = hasCallerId,
                ),
            )
        }

        is MultiCallAction.SignedInLive -> {
            val updatedNumbers = if (
                action.verifiedE164 != null &&
                state.numbers.none {
                    it.e164 == action.verifiedE164 && it.kind == PhoneNumberKind.VERIFIED_CALLER_ID
                }
            ) {
                listOf(
                    AccountPhoneNumber(
                        id = "num_verified_${action.verify.accountId}",
                        accountId = action.verify.accountId,
                        e164 = action.verifiedE164,
                        kind = PhoneNumberKind.VERIFIED_CALLER_ID,
                        carrier = CarrierKind.TELNYX,
                        carrierNumberId = null,
                        monthlyCents = 0,
                        status = PhoneNumberStatus.Active,
                        inboundEnabled = false,
                        outboundEnabled = true,
                        isDefault = false,
                        verifiedAt = action.nowEpochSeconds,
                        createdAt = action.nowEpochSeconds,
                    ),
                ) + state.numbers
            } else {
                state.numbers
            }
            state.copy(
                session = AuthSessionMode.Live(
                    accountId = action.verify.accountId,
                    label = action.verify.phoneMasked,
                    method = LiveAuthMethod.PHONE,
                    verifiedCallerIdReady = action.verify.verifiedCallerIdReady,
                ),
                numbers = updatedNumbers,
            )
        }

        is MultiCallAction.EnterDemoMode -> {
            val now = action.nowEpochSeconds
            val demoAccount = "acc_demo_bluebox"
            // Only offline preview falls back to "Alex" when callerName is blank
            val caller = state.callerName.trim().ifEmpty { "Alex" }
            val outboundOpening = BlueboxCallPolicy.openingLine(CallDirection.OUTBOUND, caller)
            val demoState = state.copy(
                callerName = caller,
                session = AuthSessionMode.Demo(
                    accountId = demoAccount,
                    phoneMasked = PhoneNumberNormalizer.maskPhoneNumber("+14155550199"),
                    verifiedCallerIdReady = true,
                ),
                callsOpen = true,
                availableVoices = VoiceOption.readyCatalog,
                numbers = listOf(
                    AccountPhoneNumber(
                        id = "num_demo_dedicated",
                        accountId = demoAccount,
                        e164 = "+14155550120",
                        kind = PhoneNumberKind.DEDICATED_BLUEBOX,
                        carrier = CarrierKind.TELNYX,
                        carrierNumberId = "tnx_demo_415",
                        monthlyCents = 100,
                        status = PhoneNumberStatus.Active,
                        inboundEnabled = true,
                        outboundEnabled = true,
                        isDefault = true,
                        verifiedAt = now - 1800,
                        createdAt = now - 1800,
                    ),
                ),
                wallet = WalletView(
                    left = 9_990_000L,
                    held = 0L,
                    usedToday = 240_000L,
                    dayLimit = 50_000_000L,
                    dayLimitToday = 50_000_000L,
                    stopped = false,
                    frozen = false,
                    disputed = false,
                    plan = WalletPlanView(
                        item = "Bluebox",
                        paidUntil = now + 2_592_000L,
                        ending = false,
                        open = true,
                        cardSaidNo = false,
                    ),
                    keepGoing = KeepGoingView(isOn = false, limit = 30_000_000L, addedThisMonth = 0L, problem = null),
                ),
                walletLoaded = true,
                calls = listOf(
                    CloudCallRecord(
                        id = "call_demo_out_1",
                        accountId = demoAccount,
                        direction = CallDirection.OUTBOUND,
                        carrier = CarrierKind.TELNYX,
                        fromNumber = "+14155550120",
                        toNumber = "+14155550188",
                        callerName = caller,
                        task = "Ask if they have a table for 2 tonight around 7:30 PM under $caller.",
                        voice = "ready_skylar",
                        status = CloudCallStatus.TALKING,
                        carrierCallId = "tnx_out_1",
                        reservedMicros = 900_000L,
                        chargedMicros = 0L,
                        seconds = 26,
                        maxSeconds = 600,
                        day = (now / 86_400L).toInt(),
                        broke = false,
                        ending = false,
                        result = "",
                        createdAt = now - 26,
                        endedAt = null,
                        turns = listOf(
                            CallTurn(who = CallTurnSpeaker.THEM, words = "Tartine Bistro, how can I help you?", id = "t1"),
                            CallTurn(who = CallTurnSpeaker.BLUEBOX, words = "$outboundOpening Do you have a table for two tonight around 7:30?", id = "t2"),
                            CallTurn(who = CallTurnSpeaker.THEM, words = "Let me check — yes, we have a 7:30 patio table open.", id = "t3"),
                        ),
                        targetLabel = "Tartine Bistro",
                    ),
                    CloudCallRecord(
                        id = "call_demo_past_1",
                        accountId = demoAccount,
                        direction = CallDirection.OUTBOUND,
                        carrier = CarrierKind.TELNYX,
                        fromNumber = "+14155550120",
                        toNumber = "+14155550164",
                        callerName = caller,
                        task = "Confirm prescription pickup hours.",
                        voice = "ready_daniel",
                        status = CloudCallStatus.DONE,
                        carrierCallId = "tnx_past_1",
                        reservedMicros = 900_000L,
                        chargedMicros = 63_000L,
                        seconds = 42,
                        maxSeconds = 600,
                        day = (now / 86_400L).toInt(),
                        broke = false,
                        ending = true,
                        result = "Ready for pickup; counter closes at 8:00 PM.",
                        createdAt = now - 4200,
                        endedAt = now - 4158,
                        turns = listOf(
                            CallTurn(who = CallTurnSpeaker.THEM, words = "Valencia Pharmacy, press 2 for prescriptions.", id = "tp1"),
                            CallTurn(who = CallTurnSpeaker.DTMF, words = "2", id = "tp2"),
                            CallTurn(who = CallTurnSpeaker.BLUEBOX, words = "$outboundOpening Checking if today's pickup is ready and when the counter closes.", id = "tp3"),
                            CallTurn(who = CallTurnSpeaker.THEM, words = "Yes, it's ready right now and we're open until 8 PM.", id = "tp4"),
                        ),
                        targetLabel = "Valencia Pharmacy",
                    ),
                ),
            )
            recomputeSummary(demoState)
        }

        is MultiCallAction.SignOut -> MultiCallState(
            session = AuthSessionMode.SignedOut,
            apiBaseUrl = state.apiBaseUrl,
            capabilities = state.capabilities,
            offer = state.offer,
            healthChecked = state.healthChecked,
            callsOpen = state.capabilities.cloudCalls,
            callerName = if (state.session.isDemo) "" else state.callerName,
        )

        is MultiCallAction.SetApiBaseUrl -> state.copy(
            apiBaseUrl = BlueboxApiClient.sanitizeBaseUrl(action.raw),
        )

        is MultiCallAction.SetCallerName -> state.copy(
            callerName = action.name.take(MAX_CALLER_NAME_LETTERS),
        )

        is MultiCallAction.SyncVoices -> {
            val resolved = action.voices.ifEmpty { VoiceOption.readyCatalog }
            val nextVoiceId = if (
                !state.hasManuallyPickedVoice || resolved.none { it.id == state.selectedVoiceId }
            ) {
                val preferred = action.defaultVoiceId
                when {
                    preferred != null && resolved.any { it.id == preferred } -> preferred
                    else -> resolved.first().id
                }
            } else {
                state.selectedVoiceId
            }
            state.copy(availableVoices = resolved, selectedVoiceId = nextVoiceId)
        }

        is MultiCallAction.SelectVoice -> state.copy(
            selectedVoiceId = action.voiceId,
            hasManuallyPickedVoice = true,
        )

        is MultiCallAction.SyncCalls -> {
            val existingLabels = state.calls.mapNotNull { c -> c.targetLabel?.let { c.id to it } }.toMap()
            val merged = action.calls.map { call ->
                if (call.targetLabel == null) call.copy(targetLabel = existingLabels[call.id]) else call
            }
            val nextTalking = state.talkingSinceEpochSec.toMutableMap()
            val activeIds = merged.filter { it.isActive }.map { it.id }.toSet()
            nextTalking.keys.retainAll(activeIds)
            for (call in merged) {
                if (call.status == CloudCallStatus.TALKING && !nextTalking.containsKey(call.id)) {
                    nextTalking[call.id] = action.nowEpochSeconds - call.seconds
                }
            }
            state.copy(
                callsOpen = action.open,
                summary = action.summary,
                calls = sortCalls(merged),
                talkingSinceEpochSec = nextTalking,
            )
        }

        is MultiCallAction.UpsertCall -> {
            val existingIndex = state.calls.indexOfFirst { it.id == action.call.id }
            val updated = if (existingIndex >= 0) {
                state.calls.toMutableList().apply {
                    val prev = this[existingIndex]
                    this[existingIndex] = if (action.call.targetLabel == null) {
                        action.call.copy(targetLabel = prev.targetLabel)
                    } else {
                        action.call
                    }
                }
            } else {
                listOf(action.call) + state.calls
            }
            val nextTalking = state.talkingSinceEpochSec.toMutableMap()
            if (action.call.status == CloudCallStatus.TALKING && !nextTalking.containsKey(action.call.id)) {
                nextTalking[action.call.id] = action.nowEpochSeconds - action.call.seconds
            } else if (!action.call.isActive) {
                nextTalking.remove(action.call.id)
            }
            recomputeSummary(state.copy(calls = sortCalls(updated), talkingSinceEpochSec = nextTalking))
        }

        is MultiCallAction.UpdateCallStatus -> {
            val updated = state.calls.map { call ->
                if (call.id != action.callId) {
                    call
                } else {
                    call.copy(
                        status = action.status,
                        seconds = action.seconds?.let { maxOf(call.seconds, it) } ?: call.seconds,
                        result = action.result ?: call.result,
                    )
                }
            }
            recomputeSummary(state.copy(calls = updated))
        }

        is MultiCallAction.AppendTurn -> state.copy(
            calls = state.calls.map { call ->
                if (call.id == action.callId) call.copy(turns = call.turns + action.turn) else call
            },
        )

        is MultiCallAction.SendDtmf -> {
            val clean = action.digits.filter { it in validDtmfChars }
            if (clean.isEmpty()) {
                state
            } else {
                state.copy(
                    calls = state.calls.map { call ->
                        if (call.id == action.callId) {
                            call.copy(turns = call.turns + CallTurn(who = CallTurnSpeaker.DTMF, words = clean))
                        } else {
                            call
                        }
                    },
                )
            }
        }

        is MultiCallAction.MarkCallEnding -> state.copy(
            calls = state.calls.map { call ->
                if (call.id == action.callId) call.copy(ending = action.ending) else call
            },
        )

        is MultiCallAction.SettleCallEnded -> {
            var totalCharged = 0L
            val updated = state.calls.map { call ->
                if (call.id != action.callId) {
                    call
                } else {
                    val bounded = action.seconds.coerceIn(0, call.maxSeconds)
                    val charged = if (action.failed) 0L else minOf(call.reservedMicros, bounded * 1_500L)
                    totalCharged += charged
                    call.copy(
                        status = if (action.failed) CloudCallStatus.FAILED else CloudCallStatus.DONE,
                        ending = true,
                        seconds = if (action.failed) 0 else bounded,
                        chargedMicros = charged,
                        result = action.result.ifEmpty { "You ended the call." },
                        endedAt = action.endedAt,
                    )
                }
            }
            val nextWallet = if (state.session.isDemo && totalCharged > 0L) {
                state.wallet.copy(
                    left = maxOf(0L, state.wallet.left - totalCharged),
                    usedToday = state.wallet.usedToday + totalCharged,
                )
            } else {
                state.wallet
            }
            recomputeSummary(
                state.copy(
                    calls = sortCalls(updated),
                    wallet = nextWallet,
                    talkingSinceEpochSec = state.talkingSinceEpochSec - action.callId,
                ),
            )
        }

        is MultiCallAction.HangUpAllActive -> {
            var totalCharged = 0L
            val updated = state.calls.map { call ->
                if (!call.isActive) {
                    call
                } else {
                    val bounded = call.seconds.coerceIn(0, call.maxSeconds)
                    val charged = minOf(call.reservedMicros, bounded * 1_500L)
                    totalCharged += charged
                    call.copy(
                        status = CloudCallStatus.DONE,
                        ending = true,
                        chargedMicros = charged,
                        result = "You ended the call.",
                        endedAt = action.endedAt,
                    )
                }
            }
            val nextWallet = if (state.session.isDemo && totalCharged > 0L) {
                state.wallet.copy(
                    left = maxOf(0L, state.wallet.left - totalCharged),
                    usedToday = state.wallet.usedToday + totalCharged,
                )
            } else {
                state.wallet
            }
            recomputeSummary(
                state.copy(
                    calls = sortCalls(updated),
                    wallet = nextWallet,
                    talkingSinceEpochSec = emptyMap(),
                ),
            )
        }

        is MultiCallAction.SyncNumbers -> refreshCallerIdReadiness(state.copy(numbers = action.numbers))

        is MultiCallAction.AddNumber -> {
            val next = state.numbers.filterNot { it.id == action.number.id } + action.number
            refreshCallerIdReadiness(state.copy(numbers = next))
        }

        is MultiCallAction.RemoveNumber -> {
            val next = state.numbers.filterNot { it.id == action.id }
            refreshCallerIdReadiness(state.copy(numbers = next))
        }

        is MultiCallAction.SyncWallet -> recomputeSummary(
            state.copy(wallet = action.wallet, walletLoaded = true),
        )
    }

    private fun refreshCallerIdReadiness(state: MultiCallState): MultiCallState {
        val ready = state.verifiedCallerIdNumber != null || state.dedicatedBlueboxNumber != null
        val session = state.session
        return if (session is AuthSessionMode.Live) {
            state.copy(session = session.copy(verifiedCallerIdReady = ready))
        } else {
            state
        }
    }

    private fun sortCalls(calls: List<CloudCallRecord>): List<CloudCallRecord> =
        calls.sortedWith(
            compareByDescending<CloudCallRecord> { it.isActive }
                .thenByDescending { it.createdAt }
                .thenByDescending { it.id },
        )

    private fun recomputeSummary(state: MultiCallState): MultiCallState {
        val active = state.calls.filter { it.isActive }
        val activeIn = active.count { it.direction == CallDirection.INBOUND }
        val activeOut = active.count { it.direction == CallDirection.OUTBOUND }
        val reserved = active.sumOf { it.reservedMicros }
        val spent = state.calls.sumOf { it.chargedMicros }
        val available = maxOf(0L, state.wallet.left - reserved)
        return state.copy(
            summary = CloudCallAccountSummary(
                reservedMicros = reserved,
                spentMicros = spent,
                activeInbound = activeIn,
                activeOutbound = activeOut,
                availableMicros = available,
            ),
        )
    }
}

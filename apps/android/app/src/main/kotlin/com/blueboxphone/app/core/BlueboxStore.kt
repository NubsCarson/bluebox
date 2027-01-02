package com.blueboxphone.app.core

import java.net.URI
import java.net.URLDecoder
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

enum class AppTab {
    DIAL,
    LIVE,
    NUMBERS,
}

enum class CallRecoveryAction {
    MANAGE_PLAN_ONLINE,
    GET_DEDICATED_NUMBER,
}

data class PendingCallDraft(
    val rawPhone: String,
    val label: String,
    val task: String,
)

data class BlueboxUiState(
    val domain: MultiCallState = MultiCallState(),
    val selectedTab: AppTab = AppTab.DIAL,
    val isBusy: Boolean = false,
    val isBootstrapping: Boolean = false,
    val bannerError: String? = null,
    val bannerSuccess: String? = null,
    val quietConnectionWarning: String? = null,
    val offlineSavedSessionRetryAvailable: Boolean = false,
    val recoveryAction: CallRecoveryAction? = null,
    // Email 8-character code (`ABCD-2345`) sign-in transient state
    val pendingEmailCodeId: String? = null,
    val pendingEmailAddress: String? = null,
    val emailAgreementRequired: Boolean = false,
    // Phone SMS sign-in transient challenge state (only when `phone_sms_auth == true`)
    val pendingChallengeId: String? = null,
    val pendingMaskedPhone: String? = null,
    val pendingNormalizedPhone: String? = null,
    // Verified Caller ID transient state
    val pendingNumberVerificationId: String? = null,
    val pendingNumberVerificationE164: String? = null,
    // Deep-link prefill & safe confirmation for API key import
    val prefillPhone: String? = null,
    val prefillTask: String? = null,
    val pendingDeepLinkApiKey: String? = null,
    // Third-party AI disclosure + explicit opt-in consent before first live call
    val thirdPartyAiConsented: Boolean = false,
    val pendingCallAwaitingAiConsent: PendingCallDraft? = null,
    // Monotonic epoch seconds tick for real-time call duration clock
    val clockTickEpochSeconds: Long = System.currentTimeMillis() / 1000L,
)

class BlueboxStore(
    private val scope: CoroutineScope,
    private val transport: HttpTransport,
    private val tokenStore: SecureTokenStore,
    private val cookieStore: SessionCookieStore,
    private val preferencesStore: PreferencesStore,
    initialDomainState: MultiCallState? = null,
    private val enableBackgroundPolling: Boolean = true,
    private val clockEpochSeconds: () -> Long = { System.currentTimeMillis() / 1000L },
) {
    private val _uiState = MutableStateFlow(
        BlueboxUiState(
            domain = initialDomainState ?: MultiCallState(
                apiBaseUrl = preferencesStore.loadApiBaseUrl() ?: BlueboxApiClient.DEFAULT_BASE_URL,
                callerName = preferencesStore.loadCallerName() ?: "",
            ),
            thirdPartyAiConsented = preferencesStore.loadThirdPartyAiConsent(),
            clockTickEpochSeconds = clockEpochSeconds(),
        ),
    )
    val uiState: StateFlow<BlueboxUiState> = _uiState.asStateFlow()

    val state: MultiCallState
        get() = _uiState.value.domain

    private var pollJob: Job? = null
    private var liveClockJob: Job? = null
    private var demoTickJob: Job? = null
    private val demoScripts: MutableMap<String, ArrayDeque<Pair<CallTurnSpeaker, String>>> = mutableMapOf()
    private var demoCounter: Int = 10
    private var hasBootstrapped: Boolean = false
    private var sessionGeneration: Long = 0L

    private fun reduceDomain(action: MultiCallAction) {
        _uiState.update { current ->
            current.copy(domain = MultiCallReducer.reduce(current.domain, action))
        }
    }

    private fun makeClient(useStoredApiKey: Boolean = true): BlueboxApiClient {
        val token = if (useStoredApiKey) tokenStore.loadApiKey() else null
        return BlueboxApiClient(
            baseUrlString = state.apiBaseUrl,
            bearerToken = token,
            transport = transport,
            cookieStore = cookieStore,
        )
    }

    // MARK: - Launch Bootstrap & Lifecycle ON_RESUME Refresh

    suspend fun bootstrapIfNeeded() {
        if (hasBootstrapped) return
        hasBootstrapped = true
        bootstrap()
    }

    suspend fun bootstrap() {
        if (state.session.isDemo) return
        val gen = sessionGeneration
        _uiState.update { it.copy(isBootstrapping = true, offlineSavedSessionRetryAvailable = false) }
        try {
            refreshHealth()
            refreshOfferStatus()
            if (gen != sessionGeneration) return

            // 1. Try restoring a persisted Keystore API key (`bbx_key_...`)
            val savedKey = tokenStore.loadApiKey()
            if (!savedKey.isNullOrEmpty()) {
                try {
                    val client = BlueboxApiClient(
                        baseUrlString = state.apiBaseUrl,
                        bearerToken = savedKey,
                        transport = transport,
                        cookieStore = cookieStore,
                    )
                    val suffix = savedKey.takeLast(4)
                    if (state.capabilities.cloudCalls) {
                        val callsRes = client.listCalls()
                        if (gen != sessionGeneration) return
                        reduceDomain(MultiCallAction.SignedInApiKey("API key \u2022\u2022\u2022\u2022$suffix"))
                        reduceDomain(
                            MultiCallAction.SyncCalls(
                                open = callsRes.open,
                                summary = callsRes.summary,
                                calls = callsRes.calls,
                                nowEpochSeconds = clockEpochSeconds(),
                            ),
                        )
                        refreshNumbersAndWallet()
                        refreshVoices()
                        startLivePolling()
                        return
                    } else {
                        client.validateBearerKeyWhenCallsClosed()
                        if (gen != sessionGeneration) return
                        reduceDomain(MultiCallAction.SignedInApiKey("API key \u2022\u2022\u2022\u2022$suffix"))
                        startLivePolling()
                        return
                    }
                } catch (c: CancellationException) {
                    throw c
                } catch (e: BlueboxApiError) {
                    if (e.refusalCode == "SIGN_IN") {
                        tokenStore.deleteApiKey()
                    } else if (e is BlueboxApiError.TransportError) {
                        _uiState.update { it.copy(offlineSavedSessionRetryAvailable = true) }
                        return
                    }
                } catch (_: Throwable) {
                    _uiState.update { it.copy(offlineSavedSessionRetryAvailable = true) }
                    return
                }
            }

            // 2. Try restoring an existing `__Host-bluebox` cookie session via `GET /api/cloud/account`
            try {
                val client = makeClient(useStoredApiKey = false)
                val hadCookie = client.hasSessionCookies()
                val account = client.fetchAccount()
                if (gen != sessionGeneration) return
                reduceDomain(MultiCallAction.SignedInEmail(account))
                refreshAll()
                startLivePolling()
                if (hadCookie) {
                    _uiState.update { it.copy(offlineSavedSessionRetryAvailable = false) }
                }
            } catch (c: CancellationException) {
                throw c
            } catch (e: BlueboxApiError.TransportError) {
                val client = runCatching { makeClient(useStoredApiKey = false) }.getOrNull()
                if (client?.hasSessionCookies() == true) {
                    _uiState.update { it.copy(offlineSavedSessionRetryAvailable = true) }
                }
            } catch (e: BlueboxApiError.ServerRefusal) {
                if (e.code == "SIGN_IN") {
                    runCatching { makeClient(useStoredApiKey = false).clearSessionCookies() }
                }
            } catch (_: Throwable) {
                // Signed out — stay cleanly on Sign-In screen with zero error banner
            }
        } finally {
            _uiState.update { it.copy(isBootstrapping = false) }
        }
    }

    /** Called on Activity `Lifecycle.Event.ON_RESUME`. */
    suspend fun handleResumed() {
        refreshHealth()
        if (state.session.isSignedIn && !state.session.isDemo) {
            refreshAll()
        } else if (!state.session.isSignedIn && !state.session.isDemo) {
            if (_uiState.value.offlineSavedSessionRetryAvailable ||
                tokenStore.loadApiKey() != null ||
                runCatching { makeClient(useStoredApiKey = false).hasSessionCookies() }.getOrDefault(false)
            ) {
                bootstrap()
            } else {
                refreshOfferStatus()
            }
        }
    }

    /**
     * Handles `blueboxphone://` deep links (`auth`, `account`, `numbers`, `call`).
     * Duplicate query keys keep the FIRST value cleanly (never crashes).
     * `blueboxphone://auth?key=...` NEVER silently switches accounts — it prompts user confirmation!
     */
    suspend fun handleDeepLink(rawUri: String) {
        val uri = runCatching { URI(rawUri) }.getOrNull() ?: return
        if (!uri.scheme.equals("blueboxphone", ignoreCase = true)) return
        val host = (uri.host ?: "").lowercase()
        val query = parseQueryParamsKeepFirst(uri.rawQuery)

        when (host) {
            "auth" -> {
                val key = query["key"]?.trim()
                if (!key.isNullOrBlank()) {
                    _uiState.update { it.copy(pendingDeepLinkApiKey = key) }
                } else {
                    bootstrap()
                }
            }
            "account", "numbers" -> {
                selectTab(AppTab.NUMBERS)
                if (state.session.isSignedIn && !state.session.isDemo) {
                    refreshAll()
                }
            }
            "call" -> {
                _uiState.update {
                    it.copy(
                        prefillPhone = query["to"] ?: it.prefillPhone,
                        prefillTask = query["task"] ?: it.prefillTask,
                        selectedTab = AppTab.DIAL,
                    )
                }
            }
            else -> handleResumed()
        }
    }

    fun dismissPendingDeepLinkApiKey() {
        _uiState.update { it.copy(pendingDeepLinkApiKey = null) }
    }

    suspend fun confirmPendingDeepLinkApiKey() {
        val key = _uiState.value.pendingDeepLinkApiKey ?: return
        _uiState.update { it.copy(pendingDeepLinkApiKey = null) }
        signInWithApiKey(key)
    }

    fun consumePrefill(): Pair<String?, String?> {
        val current = _uiState.value
        val result = current.prefillPhone to current.prefillTask
        if (current.prefillPhone != null || current.prefillTask != null) {
            _uiState.update { it.copy(prefillPhone = null, prefillTask = null) }
        }
        return result
    }

    fun selectTab(tab: AppTab) {
        _uiState.update { it.copy(selectedTab = tab) }
    }

    suspend fun refreshHealth() {
        try {
            val client = makeClient(useStoredApiKey = false)
            val health = client.fetchHealth()
            reduceDomain(MultiCallAction.SyncHealth(health))
        } catch (c: CancellationException) {
            throw c
        } catch (_: Throwable) {
            // Preserve prior capabilities on transient failure
        }
    }

    suspend fun refreshOfferStatus() {
        try {
            val client = makeClient(useStoredApiKey = false)
            val offer = client.fetchOfferStatus()
            reduceDomain(MultiCallAction.SyncOffer(offer))
        } catch (c: CancellationException) {
            throw c
        } catch (_: Throwable) {
            // Keep default offer view on transient failure
        }
    }

    // MARK: - Settings, Voice & AI Consent

    suspend fun updateApiBaseUrl(raw: String): Boolean {
        if (!BlueboxApiClient.isValidBaseUrl(raw)) {
            _uiState.update { it.copy(bannerError = "Enter a valid https:// or http:// Bluebox server URL.") }
            return false
        }
        val sanitized = BlueboxApiClient.sanitizeBaseUrl(raw)
        val changed = !sanitized.equals(state.apiBaseUrl, ignoreCase = true)
        if (changed && state.session.isSignedIn && !state.session.isDemo) {
            // Never forward credentials/API key to a newly entered server
            signOut()
        }
        reduceDomain(MultiCallAction.SetApiBaseUrl(sanitized))
        preferencesStore.saveApiBaseUrl(sanitized)
        refreshHealth()
        refreshOfferStatus()
        return true
    }

    fun updateCallerName(raw: String) {
        reduceDomain(MultiCallAction.SetCallerName(raw))
        if (!state.session.isDemo) {
            preferencesStore.saveCallerName(state.callerName)
        }
    }

    fun selectVoice(voiceId: String) {
        reduceDomain(MultiCallAction.SelectVoice(voiceId))
    }

    fun showSuccess(message: String) {
        _uiState.update { it.copy(bannerSuccess = message, bannerError = null, recoveryAction = null) }
    }

    fun clearBanners() {
        _uiState.update { it.copy(bannerError = null, bannerSuccess = null, recoveryAction = null) }
    }

    fun dismissAiConsentDialog() {
        _uiState.update { it.copy(pendingCallAwaitingAiConsent = null) }
    }

    suspend fun acceptAiConsentAndPlacePendingCall(): Boolean {
        preferencesStore.saveThirdPartyAiConsent(true)
        val draft = _uiState.value.pendingCallAwaitingAiConsent
        _uiState.update {
            it.copy(
                thirdPartyAiConsented = true,
                pendingCallAwaitingAiConsent = null,
            )
        }
        return if (draft != null) {
            placeCall(rawPhone = draft.rawPhone, label = draft.label, task = draft.task)
        } else {
            false
        }
    }

    // MARK: - Sign In (Email 8-Char Code FIRST, Keystore API Key, Optional Phone SMS, Offline Preview)

    fun enterDemoMode() {
        clearBanners()
        sessionGeneration += 1
        reduceDomain(MultiCallAction.EnterDemoMode(clockEpochSeconds()))
        _uiState.update {
            it.copy(
                selectedTab = AppTab.DIAL,
                bannerSuccess = "Offline preview active",
                quietConnectionWarning = null,
                offlineSavedSessionRetryAvailable = false,
            )
        }
        startDemoHeartbeat()
    }

    /**
     * Full Sign Out: cancels background polling, calls `DELETE /api/cloud/sessions` whenever
     * cookies exist (even if currently authenticated with an API key), clears cookies & Keystore key.
     */
    suspend fun signOut(hangUpActiveFirst: Boolean = false): Boolean {
        if (hangUpActiveFirst && state.activeCalls.isNotEmpty() && !state.session.isDemo) {
            val client = runCatching { makeClient() }.getOrNull()
            if (client != null) {
                for (call in state.activeCalls) {
                    try {
                        client.endCall(call.id)
                    } catch (c: CancellationException) {
                        throw c
                    } catch (t: Throwable) {
                        _uiState.update {
                            it.copy(bannerError = "Could not end active call before signing out: ${t.message ?: "try again"}")
                        }
                        return false
                    }
                }
            }
        }

        sessionGeneration += 1
        stopBackgroundTasks()
        clearBanners()
        val wasDemo = state.session.isDemo
        if (!wasDemo) {
            val client = runCatching { makeClient(useStoredApiKey = false) }.getOrNull()
            if (client != null && (!state.session.usesApiKey || client.hasSessionCookies())) {
                runCatching { client.signOutSession() }
                client.clearSessionCookies()
            }
            cookieStore.clearAll()
            tokenStore.deleteApiKey()
        }
        demoScripts.clear()
        reduceDomain(MultiCallAction.SignOut)
        _uiState.update {
            it.copy(
                selectedTab = AppTab.DIAL,
                quietConnectionWarning = null,
                offlineSavedSessionRetryAvailable = false,
                pendingEmailCodeId = null,
                pendingEmailAddress = null,
                emailAgreementRequired = false,
                pendingChallengeId = null,
                pendingMaskedPhone = null,
                pendingNormalizedPhone = null,
                pendingNumberVerificationId = null,
                pendingNumberVerificationE164 = null,
                pendingCallAwaitingAiConsent = null,
            )
        }
        return true
    }

    /**
     * Permanently deletes the signed-in account (`DELETE /api/cloud/account`),
     * clearing all local session cookies, Keystore API keys, and state on success.
     */
    suspend fun deleteAccount(): Boolean {
        clearBanners()
        if (state.session.isDemo) {
            signOut()
            return true
        }
        if (state.session.usesApiKey) {
            _uiState.update {
                it.copy(bannerError = "Sign in with your email address to permanently delete your Bluebox account in the app.")
            }
            return false
        }
        _uiState.update { it.copy(isBusy = true) }
        try {
            val client = makeClient(useStoredApiKey = false)
            client.deleteAccount()
            sessionGeneration += 1
            stopBackgroundTasks()
            client.clearSessionCookies()
            cookieStore.clearAll()
            tokenStore.deleteApiKey()
            preferencesStore.saveCallerName("")
            preferencesStore.saveThirdPartyAiConsent(false)
            reduceDomain(MultiCallAction.SignOut)
            _uiState.update {
                it.copy(
                    selectedTab = AppTab.DIAL,
                    thirdPartyAiConsented = false,
                    quietConnectionWarning = null,
                    offlineSavedSessionRetryAvailable = false,
                    bannerSuccess = "Your Bluebox account has been permanently deleted.",
                )
            }
            return true
        } catch (c: CancellationException) {
            throw c
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "Could not delete account. Try again in a minute.") }
            return false
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    suspend fun requestEmailCode(rawEmail: String) {
        clearBanners()
        val email = rawEmail.trim().lowercase()
        if (!email.contains("@") || !email.contains(".") || email.length < 5) {
            _uiState.update { it.copy(bannerError = "Enter a valid email address.") }
            return
        }
        _uiState.update { it.copy(isBusy = true) }
        try {
            refreshOfferStatus()
            val client = makeClient(useStoredApiKey = false)
            val res = client.startEmailSignIn(email = email)
            val notice = when {
                res.mailGoesTo == "Nobody" ->
                    "Sign-in emails are currently unavailable on this server. Try again later or use an API key."
                res.mailGoesTo == "PeopleWithAnAccount" || !state.offer.signupsOpen ->
                    "New sign-ups are closed. If $email already has an account, an 8-character code is on its way."
                else ->
                    "If $email can sign in, an 8-character code (like ABCD-2345) is on its way."
            }
            _uiState.update {
                it.copy(
                    pendingEmailCodeId = if (res.mailGoesTo == "Nobody") null else res.codeId,
                    pendingEmailAddress = if (res.mailGoesTo == "Nobody") null else email,
                    emailAgreementRequired = false,
                    bannerSuccess = if (res.mailGoesTo == "Nobody") null else notice,
                    bannerError = if (res.mailGoesTo == "Nobody") notice else null,
                )
            }
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (e.refusalCode == "ROBOT_CHECK") {
                _uiState.update {
                    it.copy(
                        bannerError = "This server currently requires a browser verification check for email sign-in. You can connect with an API key on the API Key tab.",
                    )
                }
            } else {
                _uiState.update { it.copy(bannerError = e.message) }
            }
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "Unable to request sign-in code.") }
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    suspend fun verifyEmailCode(rawCode: String, agreed: Boolean) {
        clearBanners()
        val normalizedCode = SignInCodeFormatter.normalizeOrNull(rawCode)
        if (normalizedCode == null) {
            _uiState.update { it.copy(bannerError = "Enter the 8-character code from your email (for example ABCD-2345).") }
            return
        }
        val codeId = _uiState.value.pendingEmailCodeId
        if (codeId == null) {
            _uiState.update { it.copy(bannerError = "Request a sign-in code first.") }
            return
        }
        _uiState.update { it.copy(isBusy = true) }
        try {
            val client = makeClient(useStoredApiKey = false)
            val account = client.verifyEmailSignIn(
                codeId = codeId,
                code = normalizedCode,
                agreedVersion = if (agreed) CLOUD_WORDS_VERSION else null,
            )
            sessionGeneration += 1
            tokenStore.deleteApiKey()
            reduceDomain(MultiCallAction.SignedInEmail(account))
            _uiState.update {
                it.copy(
                    pendingEmailCodeId = null,
                    pendingEmailAddress = null,
                    emailAgreementRequired = false,
                    offlineSavedSessionRetryAvailable = false,
                    selectedTab = AppTab.DIAL,
                    bannerSuccess = "Signed in as ${account.email.ifEmpty { account.id }}",
                )
            }
            refreshHealth()
            refreshAll()
            startLivePolling()
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (e.refusalCode == "MUST_AGREE") {
                _uiState.update {
                    it.copy(
                        emailAgreementRequired = true,
                        bannerError = "Confirm that you are 18 or older and agree to the Terms and Privacy Policy below, then tap Verify & Sign In again.",
                    )
                }
            } else {
                _uiState.update { it.copy(bannerError = e.message) }
            }
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "Could not verify sign-in code.") }
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    fun resetEmailChallenge() {
        _uiState.update {
            it.copy(
                pendingEmailCodeId = null,
                pendingEmailAddress = null,
                emailAgreementRequired = false,
                bannerError = null,
                bannerSuccess = null,
                recoveryAction = null,
            )
        }
    }

    suspend fun signInWithApiKey(rawKey: String) {
        clearBanners()
        val trimmed = rawKey.trim()
        if (!trimmed.startsWith("bbx_key_") || trimmed.length < 16) {
            _uiState.update { it.copy(bannerError = "Paste a full Bluebox API key starting with bbx_key_.") }
            return
        }
        _uiState.update { it.copy(isBusy = true) }
        try {
            val client = BlueboxApiClient(
                baseUrlString = state.apiBaseUrl,
                bearerToken = trimmed,
                transport = transport,
                cookieStore = cookieStore,
            )
            refreshHealth()
            val suffix = trimmed.takeLast(4)
            val listedCalls = if (state.capabilities.cloudCalls) {
                client.listCalls()
            } else {
                // Verify the key against the server even while cloud calls are closed
                client.validateBearerKeyWhenCallsClosed()
                null
            }

            // Close any older cookie session when replacing with an API key
            val cookieClient = runCatching { makeClient(useStoredApiKey = false) }.getOrNull()
            if (cookieClient?.hasSessionCookies() == true) {
                runCatching { cookieClient.signOutSession() }
                cookieClient.clearSessionCookies()
            }
            cookieStore.clearAll()

            sessionGeneration += 1
            tokenStore.saveApiKey(trimmed)
            reduceDomain(MultiCallAction.SignedInApiKey("API key \u2022\u2022\u2022\u2022$suffix"))
            if (listedCalls != null) {
                reduceDomain(
                    MultiCallAction.SyncCalls(
                        open = listedCalls.open,
                        summary = listedCalls.summary,
                        calls = listedCalls.calls,
                        nowEpochSeconds = clockEpochSeconds(),
                    ),
                )
            }
            _uiState.update {
                it.copy(
                    selectedTab = AppTab.DIAL,
                    offlineSavedSessionRetryAvailable = false,
                    bannerSuccess = "Connected with API key (\u2022\u2022\u2022\u2022$suffix)",
                )
            }
            if (listedCalls != null) {
                refreshNumbersAndWallet()
                refreshVoices()
            }
            startLivePolling()
        } catch (c: CancellationException) {
            throw c
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "API key authentication failed.") }
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    suspend fun requestPhoneCode(rawPhone: String) {
        clearBanners()
        val normalized = PhoneNumberNormalizer.normalizeUS(rawPhone)
        if (normalized == null) {
            _uiState.update {
                it.copy(bannerError = PhoneNumberNormalizer.validationMessage(rawPhone) ?: "Enter a valid US phone number.")
            }
            return
        }
        _uiState.update { it.copy(isBusy = true) }
        try {
            val client = makeClient(useStoredApiKey = false)
            val response = client.startPhoneSignIn(phone = normalized)
            _uiState.update {
                it.copy(
                    pendingChallengeId = response.challengeId,
                    pendingMaskedPhone = response.phoneMasked,
                    pendingNormalizedPhone = normalized,
                    bannerSuccess = "6-digit SMS code sent to ${response.phoneMasked}",
                )
            }
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            _uiState.update { it.copy(bannerError = e.message) }
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "Unable to send SMS code.") }
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    suspend fun verifyPhoneCode(rawCode: String) {
        clearBanners()
        val digits = rawCode.filter { it.isDigit() }
        if (digits.length != 6) {
            _uiState.update { it.copy(bannerError = "Enter the 6-digit SMS code.") }
            return
        }
        val challengeId = _uiState.value.pendingChallengeId
        if (challengeId == null) {
            _uiState.update { it.copy(bannerError = "Request a verification code first.") }
            return
        }
        _uiState.update { it.copy(isBusy = true) }
        try {
            val client = makeClient(useStoredApiKey = false)
            val verified = client.verifyPhoneSignIn(challengeId = challengeId, code = digits)
            sessionGeneration += 1
            tokenStore.deleteApiKey()
            reduceDomain(
                MultiCallAction.SignedInLive(
                    verify = verified,
                    verifiedE164 = _uiState.value.pendingNormalizedPhone,
                    nowEpochSeconds = clockEpochSeconds(),
                ),
            )
            _uiState.update {
                it.copy(
                    pendingChallengeId = null,
                    pendingMaskedPhone = null,
                    pendingNormalizedPhone = null,
                    offlineSavedSessionRetryAvailable = false,
                    selectedTab = AppTab.DIAL,
                    bannerSuccess = if (verified.verifiedCallerIdReady) {
                        "Signed in · Verified Caller ID (${verified.verifiedCallerId}) ready"
                    } else {
                        "Signed in to Bluebox Cloud Phone"
                    },
                )
            }
            refreshHealth()
            refreshAll()
            startLivePolling()
        } catch (c: CancellationException) {
            throw c
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "Could not verify SMS code.") }
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    fun resetPhoneChallenge() {
        _uiState.update {
            it.copy(
                pendingChallengeId = null,
                pendingMaskedPhone = null,
                pendingNormalizedPhone = null,
                bannerError = null,
                bannerSuccess = null,
                recoveryAction = null,
            )
        }
    }

    // MARK: - Composer & Dialing (Truthful: 1 active call at a time, US only, AI consent gated)

    /**
     * In live mode, presets fill ONLY the task (leaving phone & place empty so users never
     * accidentally dial invented 555-01xx numbers!). In offline preview, presets fill all three.
     */
    fun applyPreset(preset: CallPreset): Triple<String?, String?, String> {
        clearBanners()
        if (state.availableVoices.any { it.id == preset.recommendedVoiceId }) {
            reduceDomain(MultiCallAction.SelectVoice(preset.recommendedVoiceId))
        }
        return if (state.session.isDemo) {
            Triple(
                PhoneNumberNormalizer.formatDisplay(preset.previewE164),
                preset.previewPlaceName,
                preset.task,
            )
        } else {
            Triple(null, null, preset.task)
        }
    }

    suspend fun placeCall(rawPhone: String, label: String, task: String): Boolean {
        clearBanners()
        val trimmedTask = task.trim()
        if (trimmedTask.isEmpty()) {
            _uiState.update { it.copy(bannerError = "Tell Bluebox what to say or ask.") }
            return false
        }
        if (trimmedTask.length > MAX_TASK_LETTERS) {
            _uiState.update { it.copy(bannerError = "Keep call instructions under $MAX_TASK_LETTERS characters.") }
            return false
        }

        val trimmedPhone = rawPhone.trim()
        if (trimmedPhone.isEmpty()) {
            _uiState.update { it.copy(bannerError = "Enter a valid 10-digit US phone number to call.") }
            return false
        }
        val e164 = PhoneNumberNormalizer.normalizeUS(trimmedPhone)
        if (e164 == null) {
            _uiState.update {
                it.copy(
                    bannerError = PhoneNumberNormalizer.validationMessage(trimmedPhone)
                        ?: "Invalid US phone number.",
                )
            }
            return false
        }
        val target = QueuedCallTarget(label = label.trim(), e164 = e164)

        if (state.activeCalls.isNotEmpty()) {
            _uiState.update {
                it.copy(
                    bannerError = "Bluebox places 1 call at a time. Hang up or wait for your active call to finish.",
                    selectedTab = AppTab.LIVE,
                )
            }
            return false
        }

        // Third-party AI disclosure + explicit opt-in before placing any live call (Play & Apple 5.1.2(i))
        if (!state.session.isDemo && !_uiState.value.thirdPartyAiConsented) {
            _uiState.update {
                it.copy(pendingCallAwaitingAiConsent = PendingCallDraft(trimmedPhone, label.trim(), trimmedTask))
            }
            return false
        }

        // Compute maxSeconds fitting remaining balance so users with 1..9 min left can still call!
        var computedMaxSeconds: Int? = null
        if (!state.session.isDemo && state.walletLoaded && !state.wallet.keepGoing.isOn) {
            val affordableSeconds = (state.wallet.left / 1_500L).toInt()
            if (affordableSeconds < 60 && state.wallet.plan.open) {
                _uiState.update {
                    it.copy(
                        bannerError = "Your remaining balance is below the 1-minute minimum for a call. Manage your Bluebox plan and balance on your account online.",
                        recoveryAction = CallRecoveryAction.MANAGE_PLAN_ONLINE,
                    )
                }
                return false
            }
            if (affordableSeconds in 60..599) {
                computedMaxSeconds = affordableSeconds
            }
        }

        _uiState.update { it.copy(isBusy = true) }
        try {
            if (state.session.isDemo) {
                val now = clockEpochSeconds()
                val fromNumber = state.activeOutboundCallerId ?: "+14155550120"
                val caller = state.callerName.trim().ifEmpty { "Alex" }
                val opening = BlueboxCallPolicy.openingLine(CallDirection.OUTBOUND, caller)
                demoCounter += 1
                val callId = "call_demo_$demoCounter"
                val record = CloudCallRecord(
                    id = callId,
                    accountId = "acc_demo_bluebox",
                    direction = CallDirection.OUTBOUND,
                    carrier = CarrierKind.TELNYX,
                    fromNumber = fromNumber,
                    toNumber = target.e164,
                    callerName = caller,
                    task = trimmedTask,
                    voice = state.selectedVoiceId,
                    status = CloudCallStatus.RINGING,
                    carrierCallId = "tnx_demo_$demoCounter",
                    reservedMicros = 900_000L,
                    chargedMicros = 0L,
                    seconds = 0,
                    maxSeconds = 600,
                    day = (now / 86_400L).toInt(),
                    broke = false,
                    ending = false,
                    result = "",
                    createdAt = now,
                    endedAt = null,
                    turns = emptyList(),
                    targetLabel = target.displayName,
                )
                reduceDomain(MultiCallAction.UpsertCall(record, now))
                demoScripts[callId] = ArrayDeque(buildDemoScript(target, opening, trimmedTask))
                _uiState.update {
                    it.copy(
                        selectedTab = AppTab.LIVE,
                        bannerSuccess = "Preview dialing ${target.displayName}…",
                    )
                }
                startDemoHeartbeat()
                return true
            }

            val client = makeClient()
            val caller = state.callerName.trim()
            val fromNumber = state.activeOutboundCallerId
            val voice = if (state.availableVoices.any { it.id == state.selectedVoiceId }) {
                state.selectedVoiceId
            } else {
                state.availableVoices.firstOrNull()?.id ?: "ready_skylar"
            }
            val now = clockEpochSeconds()
            val res = client.startOutboundCall(
                StartOutboundCallRequest(
                    to = target.e164,
                    task = trimmedTask,
                    callerName = caller,
                    from = fromNumber,
                    voice = voice,
                    maxSeconds = computedMaxSeconds,
                ),
            )
            val record = CloudCallRecord(
                id = res.callId,
                accountId = "",
                direction = CallDirection.OUTBOUND,
                carrier = res.carrier,
                fromNumber = res.fromNumber,
                toNumber = res.toNumber,
                callerName = caller,
                task = trimmedTask,
                voice = voice,
                status = CloudCallStatus.RINGING,
                carrierCallId = res.carrierCallId,
                reservedMicros = (computedMaxSeconds ?: 600) * 1_500L,
                maxSeconds = computedMaxSeconds ?: 600,
                createdAt = now,
                targetLabel = target.displayName,
            )
            reduceDomain(MultiCallAction.UpsertCall(record, now))
            val capNotice = if (computedMaxSeconds != null) {
                " (up to ${computedMaxSeconds / 60} min based on remaining balance)"
            } else {
                ""
            }
            _uiState.update {
                it.copy(
                    selectedTab = AppTab.LIVE,
                    bannerSuccess = "Call placed via Bluebox Cloud Phone$capNotice.",
                )
            }
            refreshCalls()
            return true
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (e.refusalCode == "SIGN_IN") {
                handleAuthExpired()
                return false
            }
            if (e is BlueboxApiError.TransportError) {
                // Reload calls first so user sees if the server started the call before retrying
                refreshCalls(silent = true)
            }
            val recovery = when (e.refusalCode) {
                "NO_PLAN", "NO_MONEY" -> CallRecoveryAction.MANAGE_PLAN_ONLINE
                "CALLER_ID_REQUIRED" -> CallRecoveryAction.GET_DEDICATED_NUMBER
                else -> null
            }
            _uiState.update { it.copy(bannerError = e.message, recoveryAction = recovery) }
            return false
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "Unable to place call.") }
            return false
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    // MARK: - Live Call Actions (Retryable Hang Up, DTMF, Demo Inbound)

    suspend fun hangUp(callId: String) {
        clearBanners()
        if (state.session.isDemo) {
            val secs = state.calls.firstOrNull { it.id == callId }?.seconds ?: 0
            demoScripts.remove(callId)
            reduceDomain(
                MultiCallAction.SettleCallEnded(
                    callId = callId,
                    seconds = secs,
                    result = "You ended the call.",
                    failed = false,
                    endedAt = clockEpochSeconds(),
                ),
            )
            return
        }

        reduceDomain(MultiCallAction.MarkCallEnding(callId, ending = true))
        try {
            val client = makeClient()
            client.endCall(callId)
            refreshCalls()
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            // Re-enable Hang Up immediately if the request failed!
            reduceDomain(MultiCallAction.MarkCallEnding(callId, ending = false))
            if (e.refusalCode == "SIGN_IN") {
                handleAuthExpired()
            } else {
                _uiState.update { it.copy(bannerError = e.message ?: "Failed to hang up. Tap Hang Up to retry.") }
            }
        } catch (t: Throwable) {
            reduceDomain(MultiCallAction.MarkCallEnding(callId, ending = false))
            _uiState.update { it.copy(bannerError = t.message ?: "Failed to hang up. Tap Hang Up to retry.") }
        }
    }

    suspend fun hangUpAll() {
        clearBanners()
        val activeIds = state.activeCalls.map { it.id }
        if (activeIds.isEmpty()) return

        if (state.session.isDemo) {
            demoScripts.clear()
            reduceDomain(MultiCallAction.HangUpAllActive(clockEpochSeconds()))
            showSuccess("Ended active call.")
            return
        }

        try {
            val client = makeClient()
            for (id in activeIds) {
                runCatching { client.endCall(id) }
            }
            refreshCalls()
        } catch (c: CancellationException) {
            throw c
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "Failed to hang up.") }
        }
    }

    suspend fun sendDtmf(callId: String, digits: String) {
        clearBanners()
        if (state.session.isDemo) {
            reduceDomain(MultiCallAction.SendDtmf(callId, digits))
            return
        }
        try {
            val client = makeClient()
            client.sendDtmf(callId, digits)
            reduceDomain(MultiCallAction.SendDtmf(callId, digits))
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (e.refusalCode == "SIGN_IN") handleAuthExpired()
            else _uiState.update { it.copy(bannerError = e.message) }
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "Failed to send keypad tones.") }
        }
    }

    fun simulateInboundDemoCall() {
        if (!state.session.isDemo) return
        clearBanners()
        if (state.activeCalls.isNotEmpty()) {
            reduceDomain(MultiCallAction.HangUpAllActive(clockEpochSeconds()))
        }
        val dedicated = state.dedicatedBlueboxNumber?.e164 ?: "+14155550120"
        val caller = state.callerName.trim().ifEmpty { "Alex" }
        val now = clockEpochSeconds()
        demoCounter += 1
        val callId = "call_demo_in_$demoCounter"
        val opening = BlueboxCallPolicy.openingLine(CallDirection.INBOUND, caller)
        val incomingCallers = listOf(
            Triple("Dr. Patel's Office", "+14155550134", "Calling to confirm your 2 PM appointment tomorrow."),
            Triple("SF Auto Repair", "+14155550192", "Your car is ready for pickup whenever you're free today."),
            Triple("Mission Delivery", "+16505550171", "I'm five minutes out with your package."),
        )
        val pick = incomingCallers[demoCounter % incomingCallers.size]
        val inbound = CloudCallRecord(
            id = callId,
            accountId = "acc_demo_bluebox",
            direction = CallDirection.INBOUND,
            carrier = CarrierKind.TELNYX,
            fromNumber = pick.second,
            toNumber = dedicated,
            callerName = caller,
            task = "Answer this missed call, find out who is calling and why, and offer a callback.",
            voice = state.selectedVoiceId,
            status = CloudCallStatus.TALKING,
            carrierCallId = "tnx_in_$demoCounter",
            reservedMicros = 270_000L,
            seconds = 2,
            maxSeconds = 180,
            day = (now / 86_400L).toInt(),
            createdAt = now,
            turns = listOf(CallTurn(who = CallTurnSpeaker.BLUEBOX, words = opening)),
            targetLabel = "${pick.first} (Inbound)",
        )
        reduceDomain(MultiCallAction.UpsertCall(inbound, now))
        demoScripts[callId] = ArrayDeque(
            listOf(
                CallTurnSpeaker.THEM to pick.third,
                CallTurnSpeaker.BLUEBOX to "Got it, I'll pass that along to $caller right away. Should they call you back at this number?",
                CallTurnSpeaker.THEM to "Yes please, this number works great. Thanks!",
            ),
        )
        selectTab(AppTab.LIVE)
        startDemoHeartbeat()
    }

    // MARK: - Numbers & Dedicated Line Activation/Release (Confirmation-Gated in UI)

    suspend fun provisionDedicatedNumber(areaCode: String? = null) {
        clearBanners()
        _uiState.update { it.copy(isBusy = true) }
        try {
            if (state.session.isDemo) {
                val now = clockEpochSeconds()
                val cleanArea = areaCode?.trim()
                val area = if (cleanArea != null && cleanArea.length == 3 && cleanArea.all { it.isDigit() }) {
                    cleanArea
                } else {
                    "415"
                }
                val dedicated = AccountPhoneNumber(
                    id = "num_demo_dedicated_$now",
                    accountId = "acc_demo_bluebox",
                    e164 = "+1${area}5550120",
                    kind = PhoneNumberKind.DEDICATED_BLUEBOX,
                    carrier = CarrierKind.TELNYX,
                    carrierNumberId = "tnx_demo_$area",
                    monthlyCents = 100,
                    status = PhoneNumberStatus.Active,
                    inboundEnabled = true,
                    outboundEnabled = true,
                    isDefault = state.dedicatedBlueboxNumbers.isEmpty(),
                    verifiedAt = now,
                    createdAt = now,
                )
                reduceDomain(MultiCallAction.AddNumber(dedicated))
                showSuccess("Dedicated Bluebox line ${PhoneNumberNormalizer.formatDisplay(dedicated.e164)} active.")
                return
            }

            val client = makeClient()
            val cleanArea = areaCode?.trim()
            val validArea = if (cleanArea != null && cleanArea.length == 3 && cleanArea.all { it.isDigit() }) {
                cleanArea
            } else {
                null
            }
            val res = client.provisionDedicatedNumber(areaCode = validArea)
            reduceDomain(MultiCallAction.AddNumber(res.number))
            showSuccess("Dedicated line ${PhoneNumberNormalizer.formatDisplay(res.number.e164)} active.")
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (e.refusalCode == "SIGN_IN") {
                handleAuthExpired()
                return
            }
            // Always reload numbers after an error/timeout so a slow purchase is never bought twice!
            refreshNumbersAndWallet(silent = true)
            val recovery = if (e.refusalCode == "NO_PLAN" || e.refusalCode == "NO_MONEY") {
                CallRecoveryAction.MANAGE_PLAN_ONLINE
            } else {
                null
            }
            _uiState.update { it.copy(bannerError = e.message, recoveryAction = recovery) }
        } catch (t: Throwable) {
            refreshNumbersAndWallet(silent = true)
            _uiState.update { it.copy(bannerError = t.message ?: "Number activation failed.") }
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    suspend fun releaseDedicatedNumber(numberId: String) {
        clearBanners()
        _uiState.update { it.copy(isBusy = true) }
        try {
            if (state.session.isDemo) {
                reduceDomain(MultiCallAction.RemoveNumber(numberId))
                showSuccess("Dedicated Bluebox number released.")
                return
            }
            val client = makeClient()
            client.releaseNumber(numberId)
            reduceDomain(MultiCallAction.RemoveNumber(numberId))
            showSuccess("Dedicated Bluebox line released.")
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (e.refusalCode == "SIGN_IN") {
                handleAuthExpired()
                return
            }
            refreshNumbersAndWallet(silent = true)
            _uiState.update { it.copy(bannerError = e.message) }
        } catch (t: Throwable) {
            refreshNumbersAndWallet(silent = true)
            _uiState.update { it.copy(bannerError = t.message ?: "Number release failed.") }
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    suspend fun startAdditionalCallerIdVerification(rawNumber: String, channel: String = "sms") {
        clearBanners()
        if (!state.isCloudCallsAvailable) {
            _uiState.update { it.copy(bannerError = "Cloud Phone calls are currently unavailable on this server.") }
            return
        }
        val e164 = PhoneNumberNormalizer.normalizeUS(rawNumber)
        if (e164 == null) {
            _uiState.update {
                it.copy(bannerError = PhoneNumberNormalizer.validationMessage(rawNumber) ?: "Invalid US phone number.")
            }
            return
        }
        if (state.session.isDemo) {
            _uiState.update {
                it.copy(
                    pendingNumberVerificationId = "ver_demo_1",
                    pendingNumberVerificationE164 = e164,
                    bannerSuccess = "Preview verification code sent to ${PhoneNumberNormalizer.formatDisplay(e164)} (enter any 6 digits)",
                )
            }
            return
        }
        _uiState.update { it.copy(isBusy = true) }
        try {
            val client = makeClient()
            val res = client.startCallerIdVerification(number = e164, channel = channel)
            _uiState.update {
                it.copy(
                    pendingNumberVerificationId = res.verificationId,
                    pendingNumberVerificationE164 = res.e164,
                    bannerSuccess = "Verification code sent to ${PhoneNumberNormalizer.formatDisplay(res.e164)}",
                )
            }
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (e.refusalCode == "SIGN_IN") handleAuthExpired()
            else _uiState.update { it.copy(bannerError = e.message) }
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "Could not start Caller ID verification.") }
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    suspend fun confirmAdditionalCallerId(code: String) {
        clearBanners()
        val digits = code.filter { it.isDigit() }
        val verificationId = _uiState.value.pendingNumberVerificationId
        if (digits.length != 6 || verificationId == null) {
            _uiState.update { it.copy(bannerError = "Enter the 6-digit verification code.") }
            return
        }
        if (state.session.isDemo) {
            val now = clockEpochSeconds()
            val e164 = _uiState.value.pendingNumberVerificationE164 ?: "+14155550199"
            val num = AccountPhoneNumber(
                id = "num_demo_extra_$now",
                accountId = "acc_demo_bluebox",
                e164 = e164,
                kind = PhoneNumberKind.VERIFIED_CALLER_ID,
                carrier = CarrierKind.TELNYX,
                monthlyCents = 0,
                status = PhoneNumberStatus.Active,
                inboundEnabled = false,
                outboundEnabled = true,
                isDefault = false,
                verifiedAt = now,
                createdAt = now,
            )
            reduceDomain(MultiCallAction.AddNumber(num))
            _uiState.update {
                it.copy(
                    pendingNumberVerificationId = null,
                    pendingNumberVerificationE164 = null,
                    bannerSuccess = "Verified Caller ID added: ${PhoneNumberNormalizer.formatDisplay(e164)}",
                )
            }
            return
        }
        _uiState.update { it.copy(isBusy = true) }
        try {
            val client = makeClient()
            val res = client.confirmCallerIdVerification(verificationId = verificationId, code = digits)
            reduceDomain(MultiCallAction.AddNumber(res.number))
            _uiState.update {
                it.copy(
                    pendingNumberVerificationId = null,
                    pendingNumberVerificationE164 = null,
                    bannerSuccess = "Verified Caller ID added: ${PhoneNumberNormalizer.formatDisplay(res.number.e164)}",
                )
            }
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (e.refusalCode == "SIGN_IN") handleAuthExpired()
            else _uiState.update { it.copy(bannerError = e.message) }
        } catch (t: Throwable) {
            _uiState.update { it.copy(bannerError = t.message ?: "Could not confirm Caller ID.") }
        } finally {
            _uiState.update { it.copy(isBusy = false) }
        }
    }

    // MARK: - Refresh & Live Polling (2.5s) + 1s Live Call Clock

    suspend fun refreshAll() {
        if (state.session.isDemo || !state.session.isSignedIn) return
        refreshCalls(silent = true)
        if (!state.session.isSignedIn) return
        refreshNumbersAndWallet(silent = true)
        if (!state.session.isSignedIn) return
        refreshVoices()
    }

    suspend fun refreshCalls(silent: Boolean = false) {
        if (state.session.isDemo || !state.session.isSignedIn) return
        val gen = sessionGeneration
        try {
            val client = makeClient()
            val res = client.listCalls()
            if (gen != sessionGeneration || !state.session.isSignedIn) return
            reduceDomain(
                MultiCallAction.SyncCalls(
                    open = res.open,
                    summary = res.summary,
                    calls = res.calls,
                    nowEpochSeconds = clockEpochSeconds(),
                ),
            )
            _uiState.update { it.copy(quietConnectionWarning = null) }
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (gen != sessionGeneration) return
            when (e.refusalCode) {
                "SIGN_IN" -> handleAuthExpired()
                "NOT_OPEN" -> reduceDomain(MultiCallAction.SyncCalls(false, state.summary, state.calls, clockEpochSeconds()))
                else -> if (silent && e is BlueboxApiError.TransportError) {
                    _uiState.update { it.copy(quietConnectionWarning = "Connection interrupted — retrying…") }
                } else if (!silent) {
                    _uiState.update { it.copy(bannerError = e.message) }
                }
            }
        } catch (t: Throwable) {
            if (gen != sessionGeneration) return
            if (silent) {
                _uiState.update { it.copy(quietConnectionWarning = "Connection interrupted — retrying…") }
            } else {
                _uiState.update { it.copy(bannerError = t.message ?: "Failed to refresh calls.") }
            }
        }
    }

    suspend fun refreshNumbersAndWallet(silent: Boolean = false) {
        if (state.session.isDemo || !state.session.isSignedIn) return
        val gen = sessionGeneration
        try {
            val client = makeClient()
            if (state.capabilities.cloudCalls) {
                try {
                    val nums = client.listNumbers()
                    if (gen != sessionGeneration || !state.session.isSignedIn) return
                    reduceDomain(MultiCallAction.SyncNumbers(nums.numbers))
                } catch (e: BlueboxApiError) {
                    if (e.refusalCode == "SIGN_IN") {
                        handleAuthExpired()
                        return
                    }
                    if (e.refusalCode != "NOT_OPEN") throw e
                }
            }
            if (!state.session.usesApiKey) {
                val wallet = client.fetchWallet()
                if (gen != sessionGeneration || !state.session.isSignedIn) return
                reduceDomain(MultiCallAction.SyncWallet(wallet))
            }
            _uiState.update { it.copy(quietConnectionWarning = null) }
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (gen != sessionGeneration) return
            if (e.refusalCode == "SIGN_IN") {
                handleAuthExpired()
            } else if (!silent) {
                _uiState.update { it.copy(bannerError = e.message) }
            }
        } catch (t: Throwable) {
            if (gen != sessionGeneration) return
            if (!silent) {
                _uiState.update { it.copy(bannerError = t.message ?: "Failed to refresh account status.") }
            }
        }
    }

    suspend fun refreshVoices() {
        if (state.session.isDemo || !state.session.isSignedIn) return
        val gen = sessionGeneration
        try {
            val client = makeClient()
            val voicesView = client.fetchVoices()
            if (gen != sessionGeneration || !state.session.isSignedIn) return
            reduceDomain(MultiCallAction.SyncVoices(voicesView.toVoiceOptions(), voicesView.speaksUnasked))
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            if (gen == sessionGeneration && e.refusalCode == "SIGN_IN") {
                handleAuthExpired()
            }
            // Otherwise keep official ready voices catalog silently (e.g., 403 NOT_ALLOWED on copied web keys)
        } catch (_: Throwable) {
            // Keep official ready voices catalog silently
        }
    }

    private fun handleAuthExpired() {
        sessionGeneration += 1
        stopBackgroundTasks()
        tokenStore.deleteApiKey()
        cookieStore.clearAll()
        reduceDomain(MultiCallAction.SignOut)
        _uiState.update {
            it.copy(
                selectedTab = AppTab.DIAL,
                quietConnectionWarning = null,
                offlineSavedSessionRetryAvailable = false,
                bannerError = "Please sign in again.",
                bannerSuccess = null,
                recoveryAction = null,
            )
        }
    }

    fun stopBackgroundTasks() {
        pollJob?.cancel()
        pollJob = null
        liveClockJob?.cancel()
        liveClockJob = null
        demoTickJob?.cancel()
        demoTickJob = null
    }

    private fun startLivePolling() {
        if (!enableBackgroundPolling) return
        pollJob?.cancel()
        pollJob = scope.launch {
            while (isActive) {
                delay(2_500L)
                if (state.session.isSignedIn && !state.session.isDemo && state.isCloudCallsAvailable) {
                    refreshCalls(silent = true)
                }
            }
        }
        liveClockJob?.cancel()
        liveClockJob = scope.launch {
            while (isActive) {
                delay(1_000L)
                if (state.session.isSignedIn && !state.session.isDemo && state.activeCalls.isNotEmpty()) {
                    _uiState.update { it.copy(clockTickEpochSeconds = clockEpochSeconds()) }
                }
            }
        }
    }

    private fun startDemoHeartbeat() {
        if (!enableBackgroundPolling) return
        demoTickJob?.cancel()
        demoTickJob = scope.launch {
            var tick = 0
            while (isActive && state.session.isDemo) {
                delay(1_000L)
                if (!state.session.isDemo) break
                tick += 1
                advanceDemoCalls(tick)
            }
        }
    }

    private fun advanceDemoCalls(tick: Int) {
        val activeCalls = state.activeCalls
        if (activeCalls.isEmpty()) return

        for (call in activeCalls) {
            val nextSeconds = call.seconds + 1
            val nextStatus = if (call.status == CloudCallStatus.RINGING && nextSeconds >= 2) {
                CloudCallStatus.TALKING
            } else {
                call.status
            }
            reduceDomain(MultiCallAction.UpdateCallStatus(call.id, nextStatus, nextSeconds, null))
            if (tick % 3 == 0 && nextStatus == CloudCallStatus.TALKING) {
                val script = demoScripts[call.id]
                if (!script.isNullOrEmpty()) {
                    val (who, words) = script.removeFirst()
                    reduceDomain(MultiCallAction.AppendTurn(call.id, CallTurn(who = who, words = words)))
                }
            }
        }
    }

    private fun buildDemoScript(
        target: QueuedCallTarget,
        opening: String,
        task: String,
    ): List<Pair<CallTurnSpeaker, String>> {
        val caller = state.callerName.trim().ifEmpty { "them" }
        return listOf(
            CallTurnSpeaker.THEM to "${target.displayName}, this is Jordan speaking.",
            CallTurnSpeaker.BLUEBOX to "$opening $task",
            CallTurnSpeaker.THEM to "Sure thing — give me one second to check our schedule for today.",
            CallTurnSpeaker.THEM to "We have an opening at 2:30 PM today.",
            CallTurnSpeaker.BLUEBOX to "That's super helpful, thank you! I'll check with $caller and call right back if they want that slot.",
        )
    }

    private fun parseQueryParamsKeepFirst(rawQuery: String?): Map<String, String> {
        if (rawQuery.isNullOrBlank()) return emptyMap()
        val result = linkedMapOf<String, String>()
        for (pair in rawQuery.split("&")) {
            val idx = pair.indexOf('=')
            if (idx <= 0) continue
            val k = URLDecoder.decode(pair.substring(0, idx), Charsets.UTF_8.name()).lowercase()
            if (k in result) continue
            val v = URLDecoder.decode(pair.substring(idx + 1), Charsets.UTF_8.name())
            result[k] = v
        }
        return result
    }
}

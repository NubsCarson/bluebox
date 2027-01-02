package com.blueboxphone.app.core

import java.net.URI
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BlueboxStoreTest {

    @Test
    fun offlinePreviewFullLifecycleAndSingleActiveCallRule() = runTest {
        val store = BlueboxStore(
            scope = backgroundScope,
            transport = MockHttpTransport { HttpResponse(200, "{}") },
            tokenStore = InMemoryTokenStore(),
            cookieStore = InMemoryCookieStore(),
            preferencesStore = InMemoryPreferencesStore(),
            initialDomainState = MultiCallState(),
            enableBackgroundPolling = false,
            clockEpochSeconds = { 1_800_000_000L },
        )

        assertFalse(store.state.session.isSignedIn)

        store.enterDemoMode()
        assertTrue(store.state.session.isSignedIn)
        assertTrue(store.state.session.isDemo)
        assertEquals(1, store.state.activeCalls.size)

        // Cannot start a 2nd call while 1 call is already active (1-at-a-time parity)
        val blocked = store.placeCall(rawPhone = "(415) 555-0188", label = "Shop", task = "Check hours")
        assertFalse(blocked)
        assertEquals(AppTab.LIVE, store.uiState.value.selectedTab)

        // Hang up active call -> now placing 1 new call succeeds
        store.hangUpAll()
        assertEquals(0, store.state.activeCalls.size)

        // Canadian & territory area codes are rejected before placing
        assertFalse(store.placeCall(rawPhone = "+14165550188", label = "Toronto", task = "Check hours"))
        assertFalse(store.placeCall(rawPhone = "+17875550188", label = "San Juan", task = "Check hours"))

        val preset = CallPreset.defaults.first()
        val (phone, label, task) = store.applyPreset(preset)
        assertNotNull(phone)
        val placed = store.placeCall(rawPhone = phone!!, label = label!!, task = task)
        assertTrue(placed)
        assertEquals(AppTab.LIVE, store.uiState.value.selectedTab)
        assertEquals(1, store.state.activeCalls.size)

        // Release dedicated number then activate new one with custom US area code
        val existingId = store.state.dedicatedBlueboxNumber!!.id
        store.releaseDedicatedNumber(existingId)
        assertNull(store.state.dedicatedBlueboxNumber)
        store.provisionDedicatedNumber(areaCode = "650")
        assertEquals("+16505550120", store.state.dedicatedBlueboxNumber?.e164)

        // Simulate inbound demo call
        store.simulateInboundDemoCall()
        assertEquals(1, store.state.activeInboundCalls.size)

        store.signOut()
        assertFalse(store.state.session.isSignedIn)
        assertTrue(store.state.calls.isEmpty())
    }

    @Test
    fun emailEightCharSignInMustAgreeRecoveryVoicesAndDeleteAccount() = runTest {
        val cookieStore = InMemoryCookieStore(mutableSetOf("app.blueboxphone.com"))
        var callsFetchCount = 0
        val transport = MockHttpTransport { req ->
            when (req.method to URI(req.url).path) {
                "GET" to "/v1/health" -> HttpResponse(
                    200,
                    """{"ok":true,"capabilities":{"cloud_calls":true,"phone_sms_auth":false}}""",
                )
                "GET" to "/api/cloud/offer" -> HttpResponse(
                    200,
                    """{"signupsOpen":true,"mailGoesTo":"Everybody","stopped":false}""",
                )
                "POST" to "/api/cloud/codes" -> HttpResponse(
                    200,
                    """{"codeId":"code_live1","mailGoesTo":"Everybody"}""",
                )
                "POST" to "/api/cloud/sessions" -> {
                    val body = Json.parseToJsonElement(req.body!!).jsonObject
                    val agreed = body["agreed"]?.jsonPrimitive?.intOrNull
                    if (agreed != CLOUD_WORDS_VERSION) {
                        HttpResponse(403, """{"error":"MUST_AGREE","message":"One yes is missing."}""")
                    } else {
                        HttpResponse(200, """{"id":"acc_live1","email":"maria@example.com","owner":false}""")
                    }
                }
                "GET" to "/api/cloud/calls" -> {
                    callsFetchCount += 1
                    HttpResponse(
                        200,
                        """{"open":true,"summary":{"reservedMicros":0,"spentMicros":0,"activeInbound":0,"activeOutbound":0,"availableMicros":9990000},"calls":[]}""",
                    )
                }
                "GET" to "/api/cloud/numbers" -> HttpResponse(200, """{"numbers":[]}""")
                "GET" to "/api/cloud/wallet" -> HttpResponse(
                    200,
                    """{"left":9990000,"held":0,"usedToday":0,"dayLimit":50000000,"dayLimitToday":50000000,"stopped":false,"frozen":false,"disputed":false,"plan":{"item":"Bluebox","paidUntil":1802592000,"ending":false,"open":true,"cardSaidNo":false},"keepGoing":{"isOn":false,"limit":30000000,"addedThisMonth":0,"problem":null}}""",
                )
                "GET" to "/api/cloud/voices" -> HttpResponse(
                    200,
                    """{"voices":[{"id":"voice_cloned_7","name":"My Voice","createdAt":1800000000}],"ready":[{"id":"ready_skylar","name":"Skylar","line":"Warm and friendly"}],"speaksUnasked":"voice_cloned_7","allowed":1,"mayAdd":false,"maySpeak":true}""",
                )
                "DELETE" to "/api/cloud/account" -> HttpResponse(200, "null")
                else -> HttpResponse(200, """{"ok":true}""")
            }
        }

        val store = BlueboxStore(
            scope = backgroundScope,
            transport = transport,
            tokenStore = InMemoryTokenStore(),
            cookieStore = cookieStore,
            preferencesStore = InMemoryPreferencesStore(),
            initialDomainState = MultiCallState(),
            enableBackgroundPolling = false,
        )

        store.requestEmailCode("maria@example.com")
        assertEquals("code_live1", store.uiState.value.pendingEmailCodeId)

        // First try without agreement -> MUST_AGREE keeps codeId alive and flags agreement required!
        store.verifyEmailCode("WXYZ-6789", agreed = false)
        assertFalse(store.state.session.isSignedIn)
        assertTrue(store.uiState.value.emailAgreementRequired)
        assertEquals("code_live1", store.uiState.value.pendingEmailCodeId)

        // Confirming agreement sends agreed: 2 with same 8-char code -> succeeds!
        store.verifyEmailCode("WXYZ-6789", agreed = true)
        assertTrue(store.state.session.isSignedIn)
        assertEquals("voice_cloned_7", store.state.availableVoices.first().id)
        assertEquals("voice_cloned_7", store.state.selectedVoiceId)

        // Live presets fill task ONLY (never fake phone numbers!)
        val (livePhone, liveLabel, liveTask) = store.applyPreset(CallPreset.defaults.first())
        assertNull(livePhone)
        assertNull(liveLabel)
        assertTrue(liveTask.isNotBlank())

        // ON_RESUME refreshes live calls
        val beforeResume = callsFetchCount
        store.handleResumed()
        assertEquals(beforeResume + 1, callsFetchCount)

        // Deep link with duplicate `to` param keeps FIRST value safely (never crashes!)
        store.handleDeepLink("blueboxphone://call?to=4155550188&to=4155550199&task=Check%20hours")
        assertEquals(AppTab.DIAL, store.uiState.value.selectedTab)
        assertEquals("4155550188", store.uiState.value.prefillPhone)
        assertEquals("Check hours", store.uiState.value.prefillTask)

        // In-app account deletion calls DELETE /api/cloud/account and clears session
        assertTrue(store.deleteAccount())
        assertTrue(transport.recorded.any { it.method == "DELETE" && URI(it.url).path == "/api/cloud/account" })
        assertFalse(store.state.session.isSignedIn)
    }

    @Test
    fun deepLinkApiKeyRequiresExplicitUserConfirmationBeforeSwitchingAccounts() = runTest {
        val tokenStore = InMemoryTokenStore(initialKey = "bbx_key_existing000001")
        val transport = MockHttpTransport { req ->
            when (req.method to URI(req.url).path) {
                "GET" to "/v1/health" -> HttpResponse(200, """{"ok":true,"capabilities":{"cloud_calls":true,"phone_sms_auth":false}}""")
                "GET" to "/api/cloud/offer" -> HttpResponse(200, """{"signupsOpen":true,"mailGoesTo":"Everybody"}""")
                "GET" to "/v1/calls" -> HttpResponse(200, """{"open":true,"summary":{},"calls":[]}""")
                "GET" to "/v1/numbers" -> HttpResponse(200, """{"numbers":[]}""")
                "GET" to "/api/cloud/voices" -> HttpResponse(403, """{"error":"NOT_ALLOWED","why":"Use web"}""")
                else -> HttpResponse(200, """{"ok":true}""")
            }
        }

        val store = BlueboxStore(
            scope = backgroundScope,
            transport = transport,
            tokenStore = tokenStore,
            cookieStore = InMemoryCookieStore(),
            preferencesStore = InMemoryPreferencesStore(),
            initialDomainState = MultiCallState(),
            enableBackgroundPolling = false,
        )

        store.bootstrapIfNeeded()
        assertEquals("bbx_key_existing000001", tokenStore.loadApiKey())

        // Untrusted link MUST NOT silently overwrite the key!
        store.handleDeepLink("blueboxphone://auth?key=bbx_key_stranger999999")
        assertEquals("bbx_key_stranger999999", store.uiState.value.pendingDeepLinkApiKey)
        assertEquals("bbx_key_existing000001", tokenStore.loadApiKey())

        // Dismissing keeps original key untouched
        store.dismissPendingDeepLinkApiKey()
        assertNull(store.uiState.value.pendingDeepLinkApiKey)
        assertEquals("bbx_key_existing000001", tokenStore.loadApiKey())
    }

    @Test
    fun aiConsentGateLowBalanceMaxSecondsRetryableHangUpAndSessionExpiry() = runTest {
        var hangupAttempts = 0
        var lastPostedMaxSeconds: Int? = null
        var expireSession = false
        val transport = MockHttpTransport { req ->
            if (expireSession) {
                return@MockHttpTransport HttpResponse(401, """{"error":"SIGN_IN","message":"Sign in first."}""")
            }
            when (req.method to URI(req.url).path) {
                "GET" to "/v1/health" -> HttpResponse(200, """{"ok":true,"capabilities":{"cloud_calls":true,"phone_sms_auth":false}}""")
                "GET" to "/api/cloud/offer" -> HttpResponse(200, """{"signupsOpen":true,"mailGoesTo":"Everybody"}""")
                "GET" to "/api/cloud/account" -> HttpResponse(200, """{"id":"acc_1","email":"maria@example.com","owner":false}""")
                "GET" to "/api/cloud/calls" -> HttpResponse(200, """{"open":true,"summary":{},"calls":[]}""")
                "GET" to "/api/cloud/numbers" -> HttpResponse(200, """{"numbers":[]}""")
                // 600,000 micros = 400 seconds (~6.6 min) — less than default 600s!
                "GET" to "/api/cloud/wallet" -> HttpResponse(200, """{"left":600000,"plan":{"open":true},"keepGoing":{"isOn":false}}""")
                "GET" to "/api/cloud/voices" -> HttpResponse(200, """{"voices":[],"ready":[]}""")
                "POST" to "/api/cloud/calls" -> {
                    val body = Json.parseToJsonElement(req.body!!).jsonObject
                    lastPostedMaxSeconds = body["maxSeconds"]?.jsonPrimitive?.intOrNull
                    HttpResponse(
                        201,
                        """{"callId":"call_low_bal","carrier":"telnyx","carrierCallId":"tnx_1","fromNumber":"+14155550120","toNumber":"+14155550188"}""",
                    )
                }
                "POST" to "/api/cloud/calls/call_low_bal/end" -> {
                    hangupAttempts += 1
                    if (hangupAttempts == 1) {
                        HttpResponse(502, """{"error":"PROVIDER_FAILED","message":"Carrier did not answer."}""")
                    } else {
                        HttpResponse(200, """{"ok":true}""")
                    }
                }
                else -> HttpResponse(200, """{"ok":true}""")
            }
        }

        val prefs = InMemoryPreferencesStore(aiConsent = false)
        val store = BlueboxStore(
            scope = backgroundScope,
            transport = transport,
            tokenStore = InMemoryTokenStore(),
            cookieStore = InMemoryCookieStore(mutableSetOf("app.blueboxphone.com")),
            preferencesStore = prefs,
            initialDomainState = MultiCallState(),
            enableBackgroundPolling = false,
        )

        store.bootstrapIfNeeded()
        assertTrue(store.state.session.isSignedIn)

        // First live call MUST gate on Third-Party AI Consent!
        val blockedForConsent = store.placeCall("(415) 555-0188", "Bistro", "Check table")
        assertFalse(blockedForConsent)
        assertNotNull(store.uiState.value.pendingCallAwaitingAiConsent)

        // Accepting AI consent persists flag and places call with smart maxSeconds = 400!
        val placed = store.acceptAiConsentAndPlacePendingCall()
        assertTrue(placed)
        assertTrue(prefs.loadThirdPartyAiConsent())
        assertEquals(400, lastPostedMaxSeconds)

        // First Hang Up fails -> local ending resets to false so user can immediately retry!
        store.hangUp("call_low_bal")
        assertEquals(1, hangupAttempts)
        assertNotNull(store.uiState.value.bannerError)

        // Second Hang Up succeeds
        store.hangUp("call_low_bal")
        assertEquals(2, hangupAttempts)

        // 401 SIGN_IN signs user out cleanly once without looping error banners
        expireSession = true
        store.refreshCalls(silent = true)
        assertFalse(store.state.session.isSignedIn)
        assertEquals("Please sign in again.", store.uiState.value.bannerError)
    }

    @Test
    fun rejectsBogusApiKeyEvenWhenCloudCallsAreClosed() = runTest {
        val tokenStore = InMemoryTokenStore()
        val transport = MockHttpTransport { req ->
            when (req.method to URI(req.url).path) {
                "GET" to "/v1/health" -> HttpResponse(200, """{"ok":true,"capabilities":{"cloud_calls":false,"phone_sms_auth":false}}""")
                "GET" to "/api/cloud/voices" -> {
                    val auth = req.headers["Authorization"]
                    if (auth == "Bearer bbx_key_validcopiedkey01") {
                        HttpResponse(403, """{"error":"NOT_ALLOWED","why":"Copied key cannot read voices"}""")
                    } else {
                        HttpResponse(401, """{"error":"SIGN_IN","message":"Invalid API key"}""")
                    }
                }
                else -> HttpResponse(404, "")
            }
        }

        val store = BlueboxStore(
            scope = backgroundScope,
            transport = transport,
            tokenStore = tokenStore,
            cookieStore = InMemoryCookieStore(),
            preferencesStore = InMemoryPreferencesStore(),
            initialDomainState = MultiCallState(),
            enableBackgroundPolling = false,
        )

        // Fake key fails validation even while cloud_calls == false
        store.signInWithApiKey("bbx_key_invalid000000000")
        assertFalse(store.state.session.isSignedIn)
        assertNull(tokenStore.loadApiKey())

        // Valid copied key (403 NOT_ALLOWED on /voices) succeeds
        store.signInWithApiKey("bbx_key_validcopiedkey01")
        assertTrue(store.state.session.isSignedIn)
        assertEquals("bbx_key_validcopiedkey01", tokenStore.loadApiKey())
    }
}

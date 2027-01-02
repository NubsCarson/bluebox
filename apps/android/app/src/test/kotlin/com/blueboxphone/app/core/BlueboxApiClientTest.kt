package com.blueboxphone.app.core

import java.net.URI
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class MockHttpTransport(
    private val handler: (HttpRequest) -> HttpResponse,
) : HttpTransport {
    val recorded: MutableList<HttpRequest> = mutableListOf()

    override suspend fun send(request: HttpRequest): HttpResponse {
        synchronized(recorded) {
            recorded.add(request)
        }
        return handler(request)
    }
}

class BlueboxApiClientTest {

    @Test
    fun cloudWordsVersionMatchesServerConstant() {
        // Matches `CLOUD_WORDS_VERSION = 2` in `packages/core/src/cloud.vibe`
        assertEquals(2, CLOUD_WORDS_VERSION)
    }

    @Test
    fun healthCapabilitiesEmailEightCharSignInAndAccountDeletionFlow() = runTest {
        val transport = MockHttpTransport { req ->
            when (req.method to URI(req.url).path) {
                "GET" to "/v1/health" -> HttpResponse(
                    200,
                    """{"ok":true,"service":"bluebox-cloud","api_version":"v1","capabilities":{"voice":true,"ears":true,"brain":true,"find":true,"cloud_calls":true,"phone_sms_auth":false,"remote_mcp":true}}""",
                )
                "GET" to "/api/cloud/offer" -> HttpResponse(
                    200,
                    """{"signupsOpen":true,"mailGoesTo":"Everybody","stopped":false,"dayLimit":50000000,"freeCalls":true,"supportEmail":null,"items":[],"prices":[]}""",
                )
                "POST" to "/api/cloud/codes" -> HttpResponse(
                    200,
                    """{"codeId":"code_abc","mailGoesTo":"Everybody"}""",
                )
                "POST" to "/api/cloud/sessions" -> HttpResponse(
                    200,
                    """{"id":"acc_email_1","email":"maria@example.com","owner":false,"mayAddKeys":true,"hasOwnMac":false,"agreed":{"version":2,"at":1800000000},"passkeys":[],"projects":[]}""",
                )
                "DELETE" to "/api/cloud/sessions" -> HttpResponse(200, "null")
                "DELETE" to "/api/cloud/account" -> HttpResponse(200, "null")
                else -> HttpResponse(404, "")
            }
        }

        val client = BlueboxApiClient(baseUrlString = "https://app.blueboxphone.com/", transport = transport)
        val health = client.fetchHealth()
        assertTrue(health.ok)
        assertTrue(health.capabilities.cloudCalls)
        assertFalse(health.capabilities.phoneSmsAuth)

        val offer = client.fetchOfferStatus()
        assertTrue(offer.signupsOpen)
        assertEquals("Everybody", offer.mailGoesTo)

        val started = client.startEmailSignIn(email = "maria@example.com")
        assertEquals("code_abc", started.codeId)

        val account = client.verifyEmailSignIn(
            codeId = started.codeId,
            code = "ABCD-2345",
            agreedVersion = CLOUD_WORDS_VERSION,
        )
        assertEquals("acc_email_1", account.id)
        assertEquals("maria@example.com", account.email)

        client.signOutSession()
        client.deleteAccount()

        val codeReq = transport.recorded[2]
        assertEquals("1", codeReq.headers["x-bluebox"])
        assertEquals("https://app.blueboxphone.com", codeReq.headers["Origin"])
        val codeBody = Json.parseToJsonElement(codeReq.body!!).jsonObject
        assertEquals("maria@example.com", codeBody["email"]?.jsonPrimitive?.content)

        val sessionBody = Json.parseToJsonElement(transport.recorded[3].body!!).jsonObject
        assertEquals("code_abc", sessionBody["codeId"]?.jsonPrimitive?.content)
        assertEquals("ABCD-2345", sessionBody["code"]?.jsonPrimitive?.content)
        assertEquals(2, sessionBody["agreed"]?.jsonPrimitive?.intOrNull)

        assertEquals("DELETE", transport.recorded[4].method)
        assertEquals("/api/cloud/sessions", URI(transport.recorded[4].url).path)
        assertEquals("DELETE", transport.recorded[5].method)
        assertEquals("/api/cloud/account", URI(transport.recorded[5].url).path)
    }

    @Test
    fun bearerApiKeyRoutesThroughV1AndDecodesSnakeCaseCalls() = runTest {
        val transport = MockHttpTransport { req ->
            when (req.method to URI(req.url).path) {
                "GET" to "/v1/calls" -> HttpResponse(
                    200,
                    """
                    {
                      "open": true,
                      "summary": {"reservedMicros": 900000, "spentMicros": 0, "activeInbound": 0, "activeOutbound": 1, "availableMicros": 9090000},
                      "calls": [{
                        "id": "call_v1_1",
                        "direction": "outbound",
                        "carrier": "twilio",
                        "from": "+14155550120",
                        "to": "+14155550188",
                        "caller_name": "Maria",
                        "task": "Book dinner",
                        "voice": "cartesia:db6b0ed5-d5d3-463d-ae85-518a07d3c2b4",
                        "status": "talking",
                        "carrier_call_id": "CA12345",
                        "seconds": 0,
                        "max_seconds": 600,
                        "reserved_micros": 900000,
                        "charged_micros": 0,
                        "broke": false,
                        "ending": false,
                        "result": "",
                        "created_at": 1800000000,
                        "ended_at": null,
                        "turns": [
                          {"who": "them", "words": "Yes."},
                          {"who": "them", "words": "Yes."}
                        ]
                      }]
                    }
                    """.trimIndent(),
                )
                "POST" to "/v1/calls" -> HttpResponse(
                    201,
                    """{"id":"call_v1_2","callId":"call_v1_2","carrier":"twilio","carrierCallId":"CA99","from":"+14155550120","to":"+14155550188"}""",
                )
                else -> HttpResponse(404, "")
            }
        }

        val client = BlueboxApiClient(
            baseUrlString = "https://app.blueboxphone.com",
            bearerToken = "bbx_key_aaaaaaaaaaaa",
            transport = transport,
        )
        val listed = client.listCalls()
        assertEquals(1, listed.calls.size)
        val call = listed.calls.first()
        assertEquals("+14155550120", call.fromNumber)
        assertEquals("+14155550188", call.toNumber)
        assertEquals("Maria", call.callerName)
        assertEquals("Skylar", VoiceOption.displayName(call.voice))
        // Repeated identical turns must have distinct positional IDs
        assertEquals(2, call.turns.size)
        assertFalse(call.turns[0].id == call.turns[1].id)

        val placed = client.startOutboundCall(
            StartOutboundCallRequest(to = "+14155550188", task = "Book dinner", callerName = "Maria", voice = "ready_skylar"),
        )
        assertEquals("call_v1_2", placed.callId)
        assertEquals("Bearer bbx_key_aaaaaaaaaaaa", transport.recorded[0].headers["Authorization"])
        assertEquals("/v1/calls", URI(transport.recorded[1].url).path)
    }

    @Test
    fun decodesReleasingAndUnknownPhoneNumberStatusesSafely() = runTest {
        val transport = MockHttpTransport {
            HttpResponse(
                200,
                """
                {"numbers":[
                  {"id":"num_1","accountId":"acc_1","e164":"+14155550120","kind":"dedicated_bluebox","carrier":"twilio","carrierNumberId":"PN123","monthlyCents":115,"status":"releasing","inboundEnabled":true,"outboundEnabled":true,"isDefault":true,"verifiedAt":1800000000,"createdAt":1800000000},
                  {"id":"num_2","accountId":"acc_1","e164":"+14155550121","kind":"dedicated_bluebox","carrier":"telnyx","carrierNumberId":"TN123","monthlyCents":100,"status":"migrating_future","inboundEnabled":false,"outboundEnabled":false,"isDefault":false,"verifiedAt":null,"createdAt":1800000000}
                ]}
                """.trimIndent(),
            )
        }

        val client = BlueboxApiClient(baseUrlString = "https://app.blueboxphone.com", transport = transport)
        val res = client.listNumbers()
        assertEquals(2, res.numbers.size)
        assertEquals(PhoneNumberStatus.Releasing, res.numbers[0].status)
        assertEquals(PhoneNumberStatus.Unknown("migrating_future"), res.numbers[1].status)
    }

    @Test
    fun fetchesRealAccountVoicesAndMapsProviderIds() = runTest {
        val transport = MockHttpTransport {
            HttpResponse(
                200,
                """
                {
                  "voices": [{"id": "voice_own_1", "name": "Maria Clone", "createdAt": 1800000000}],
                  "ready": [
                    {"id": "ready_skylar", "name": "Skylar", "line": "Warm and friendly"},
                    {"id": "ready_daniel", "name": "Daniel", "line": "Calm and steady"}
                  ],
                  "speaksUnasked": "voice_own_1",
                  "allowed": 1,
                  "mayAdd": false,
                  "maySpeak": true
                }
                """.trimIndent(),
            )
        }

        val client = BlueboxApiClient(baseUrlString = "https://app.blueboxphone.com", transport = transport)
        val view = client.fetchVoices()
        val options = view.toVoiceOptions()
        assertEquals(3, options.size)
        assertEquals("voice_own_1", options[0].id)
        assertTrue(options[0].isOwnVoice)
        assertFalse(options.any { it.id == "own_voice" })
        assertEquals("Jacqueline", VoiceOption.displayName("cartesia:9626c31c-bec5-4cca-baa8-f8ba9e84c8bc", options))
        assertEquals("Maria Clone", VoiceOption.displayName("cartesia:custom-cloned-id", options))
    }

    @Test
    fun serverRefusalsForNoPlanAndNoMoneyAreDistinctAndPriceFree() = runTest {
        val transport = MockHttpTransport { req ->
            if (req.body!!.contains("no_plan_case")) {
                HttpResponse(402, """{"error":"NO_PLAN","message":"This needs a plan. Pick one on the prices page."}""")
            } else {
                HttpResponse(402, """{"error":"NO_MONEY","message":"There is not enough money left."}""")
            }
        }
        val client = BlueboxApiClient(baseUrlString = "https://app.blueboxphone.com", transport = transport)

        try {
            client.startOutboundCall(StartOutboundCallRequest(to = "+14155550188", task = "no_plan_case", callerName = ""))
            fail("Expected NO_PLAN refusal")
        } catch (e: BlueboxApiError) {
            assertEquals("NO_PLAN", e.refusalCode)
            val msg = e.message.orEmpty()
            assertFalse(msg.contains("$"))
            assertTrue(msg.contains("Manage your Bluebox plan and balance on your account online."))
            assertTrue(msg.contains("active Bluebox plan"))
        }

        try {
            client.startOutboundCall(StartOutboundCallRequest(to = "+14155550188", task = "no_money_case", callerName = ""))
            fail("Expected NO_MONEY refusal")
        } catch (e: BlueboxApiError) {
            assertEquals("NO_MONEY", e.refusalCode)
            val msg = e.message.orEmpty()
            assertFalse(msg.contains("$"))
            assertTrue(msg.contains("remaining minutes"))
        }
    }

    @Test
    fun dtmfEndCallAndDedicatedNumberEndpointsMatchContract() = runTest {
        val transport = MockHttpTransport { req ->
            when (req.method to URI(req.url).path) {
                "POST" to "/api/cloud/calls/call_42/dtmf" -> HttpResponse(200, """{"ok":true,"digits":"2#"}""")
                "POST" to "/api/cloud/calls/call_42/end" -> HttpResponse(200, """{"ok":true}""")
                "POST" to "/api/cloud/numbers/dedicated" -> HttpResponse(
                    201,
                    """{"number":{"id":"num_9","accountId":"acc_1","e164":"+16505550120","kind":"dedicated_bluebox","carrier":"telnyx","monthlyCents":100,"status":"active","inboundEnabled":true,"outboundEnabled":true,"isDefault":true,"createdAt":1800000000}}""",
                )
                "DELETE" to "/api/cloud/numbers/num_9" -> HttpResponse(200, """{"ok":true}""")
                else -> HttpResponse(404, "")
            }
        }

        val client = BlueboxApiClient(baseUrlString = "https://app.blueboxphone.com", transport = transport)
        val dtmf = client.sendDtmf("call_42", "2#")
        assertTrue(dtmf.ok)
        assertEquals("2#", dtmf.digits)

        assertTrue(client.endCall("call_42").ok)

        val numRes = client.provisionDedicatedNumber(areaCode = "650")
        assertEquals("+16505550120", numRes.number.e164)
        assertTrue(client.releaseNumber("num_9").ok)
    }
}

package com.blueboxphone.app.core

import java.net.URI
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.encodeToString
import kotlinx.serialization.serializer
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

data class HttpRequest(
    val method: String,
    val url: String,
    val headers: Map<String, String> = emptyMap(),
    val body: String? = null,
)

data class HttpResponse(
    val statusCode: Int,
    val body: String,
)

interface HttpTransport {
    suspend fun send(request: HttpRequest): HttpResponse
}

class OkHttpTransport(
    private val client: OkHttpClient,
) : HttpTransport {
    override suspend fun send(request: HttpRequest): HttpResponse = withContext(Dispatchers.IO) {
        val builder = Request.Builder().url(request.url)
        for ((name, value) in request.headers) {
            builder.header(name, value)
        }
        val mediaType = "application/json; charset=utf-8".toMediaType()
        when (request.method.uppercase()) {
            "GET" -> builder.get()
            "DELETE" -> {
                if (request.body != null) {
                    builder.delete(request.body.toRequestBody(mediaType))
                } else {
                    builder.delete()
                }
            }
            "POST" -> builder.post((request.body ?: "").toRequestBody(mediaType))
            "PUT" -> builder.put((request.body ?: "").toRequestBody(mediaType))
            "PATCH" -> builder.patch((request.body ?: "").toRequestBody(mediaType))
            else -> builder.method(request.method, request.body?.toRequestBody(mediaType))
        }
        client.newCall(builder.build()).execute().use { response ->
            HttpResponse(
                statusCode = response.code,
                body = response.body?.string().orEmpty(),
            )
        }
    }

    companion object {
        /** 60s read/write timeout so slow carrier number provisioning or call setup never times out prematurely. */
        fun createDefault(cookieJar: okhttp3.CookieJar): OkHttpClient =
            OkHttpClient.Builder()
                .cookieJar(cookieJar)
                .connectTimeout(20, TimeUnit.SECONDS)
                .readTimeout(60, TimeUnit.SECONDS)
                .writeTimeout(60, TimeUnit.SECONDS)
                .build()
    }
}

sealed class BlueboxApiError(message: String) : Exception(message) {
    val refusalCode: String?
        get() = (this as? ServerRefusal)?.code

    class InvalidBaseUrl(url: String) : BlueboxApiError("Invalid Bluebox server URL: $url")

    class InvalidResponse : BlueboxApiError("Unexpected response from Bluebox server.")

    class ServerRefusal(
        val statusCode: Int,
        val code: String,
        val serverMessage: String,
    ) : BlueboxApiError(
        when (code) {
            "NO_PLAN" ->
                "This account does not have an active Bluebox plan. Manage your Bluebox plan and balance on your account online."
            "NO_MONEY" ->
                "Not enough remaining minutes for this call. Manage your Bluebox plan and balance on your account online."
            "NOT_OPEN" ->
                "Cloud Phone calls are currently unavailable on this server."
            "SIGN_IN" ->
                "Your session ended. Please sign in again."
            "MUST_AGREE" ->
                "Please confirm that you are 18 or older and agree to the Terms and Privacy Policy."
            else -> serverMessage
        },
    )

    class DecodingFailed(detail: String) : BlueboxApiError("Could not parse server response: $detail")

    class TransportError(detail: String) : BlueboxApiError(detail)
}

/**
 * Strictly matches Bluebox Cloud Phone server endpoints (Google Play Billing compliant — no in-app purchase flows or prices):
 * - `GET /v1/health`, `GET /api/cloud/offer`
 * - `POST /api/cloud/codes`, `POST /api/cloud/sessions` (8-char `ABCD-2345` code, `agreed: 2`), `GET /api/cloud/account`
 * - `DELETE /api/cloud/sessions`, `DELETE /api/cloud/account` (in-app account deletion)
 * - `POST /api/cloud/auth/phone/start`, `POST /api/cloud/auth/phone/verify` (only when `phone_sms_auth == true`)
 * - `GET /api/cloud/voices`
 * - Calls & Numbers: `/api/cloud/calls` & `/api/cloud/numbers` (cookie) OR `/v1/calls` & `/v1/numbers` (Bearer API key)
 * - Read-only account balance status: `GET /api/cloud/wallet`
 */
class BlueboxApiClient(
    baseUrlString: String = DEFAULT_BASE_URL,
    bearerToken: String? = null,
    private val transport: HttpTransport,
    private val cookieStore: SessionCookieStore? = null,
) {
    val baseUri: URI
    val bearerToken: String?

    init {
        val cleaned = sanitizeBaseUrl(baseUrlString)
        val parsed = runCatching { URI(cleaned) }.getOrNull()
        val scheme = parsed?.scheme?.lowercase()
        if (parsed == null || (scheme != "https" && scheme != "http") || parsed.host.isNullOrBlank()) {
            throw BlueboxApiError.InvalidBaseUrl(baseUrlString)
        }
        this.baseUri = parsed
        this.bearerToken = bearerToken?.trim()?.takeIf { it.isNotEmpty() }
    }

    val usesBearerAuth: Boolean
        get() = bearerToken != null

    val originHeaderValue: String
        get() = buildString {
            append(baseUri.scheme ?: "https")
            append("://")
            append(baseUri.host ?: "app.blueboxphone.com")
            if (baseUri.port != -1) {
                append(":")
                append(baseUri.port)
            }
        }

    private val callsBasePath: String
        get() = if (usesBearerAuth) "/v1/calls" else "/api/cloud/calls"

    private val numbersBasePath: String
        get() = if (usesBearerAuth) "/v1/numbers" else "/api/cloud/numbers"

    fun makeRequest(
        method: String,
        path: String,
        bodyJson: String? = null,
        attachBearer: Boolean = true,
    ): HttpRequest {
        val normalizedPath = if (path.startsWith("/")) path else "/$path"
        val baseClean = baseUri.toString().trimEnd('/')
        val fullUrl = "$baseClean$normalizedPath"
        val headers = linkedMapOf(
            "Accept" to "application/json",
            // Matches `cameFromOurPages(asked)` in `apps/cloud/src/session.vibe`
            "x-bluebox" to "1",
            "Origin" to originHeaderValue,
        )
        if (attachBearer && bearerToken != null) {
            headers["Authorization"] = "Bearer $bearerToken"
        }
        if (bodyJson != null) {
            headers["Content-Type"] = "application/json"
        }
        return HttpRequest(
            method = method,
            url = fullUrl,
            headers = headers,
            body = bodyJson,
        )
    }

    fun hasSessionCookies(): Boolean {
        val host = baseUri.host ?: return false
        return cookieStore?.hasCookiesForHost(host) == true
    }

    fun clearSessionCookies() {
        val host = baseUri.host ?: return
        cookieStore?.clearHostCookies(host)
    }

    // MARK: - Health, Capabilities & Offer Status

    suspend fun fetchHealth(): CloudHealthResponse {
        val request = makeRequest(method = "GET", path = "/v1/health", attachBearer = false)
        return perform(request, serializer())
    }

    suspend fun fetchOfferStatus(): CloudOfferStatus {
        val request = makeRequest(method = "GET", path = "/api/cloud/offer", attachBearer = false)
        return perform(request, serializer())
    }

    // MARK: - Email Auth, Session & Account Deletion

    suspend fun startEmailSignIn(email: String, robotCheck: String? = null): EmailCodeStartResponse {
        val body = BlueboxJson.encodeToString(
            EmailCodeStartRequest(email = email.trim(), robotCheck = robotCheck),
        )
        val request = makeRequest(method = "POST", path = "/api/cloud/codes", bodyJson = body, attachBearer = false)
        return perform(request, serializer())
    }

    suspend fun verifyEmailSignIn(codeId: String, code: String, agreedVersion: Int? = null): AccountView {
        val body = BlueboxJson.encodeToString(
            EmailSessionCreateRequest(codeId = codeId, code = code, agreed = agreedVersion),
        )
        val request = makeRequest(method = "POST", path = "/api/cloud/sessions", bodyJson = body, attachBearer = false)
        return perform(request, serializer())
    }

    suspend fun fetchAccount(): AccountView {
        val request = makeRequest(method = "GET", path = "/api/cloud/account", attachBearer = false)
        return perform(request, serializer())
    }

    suspend fun signOutSession() {
        val request = makeRequest(method = "DELETE", path = "/api/cloud/sessions", attachBearer = false)
        performVoid(request)
    }

    /** Permanently deletes the signed-in account (`DELETE /api/cloud/account`, cookie session required). */
    suspend fun deleteAccount() {
        val request = makeRequest(method = "DELETE", path = "/api/cloud/account", attachBearer = false)
        performVoid(request)
    }

    /**
     * Validates a Bearer API key even while `cloud_calls == false`:
     * `GET /api/cloud/voices` returns 200 (Mac key) or 403 `NOT_ALLOWED` (copied web key) for valid keys,
     * and 401 `SIGN_IN` for invalid/revoked keys.
     */
    suspend fun validateBearerKeyWhenCallsClosed() {
        val request = makeRequest(method = "GET", path = "/api/cloud/voices", attachBearer = true)
        try {
            performRaw(request)
        } catch (e: BlueboxApiError.ServerRefusal) {
            if (e.statusCode == 403 && e.code == "NOT_ALLOWED") {
                return
            }
            throw e
        }
    }

    // MARK: - Phone Auth (gated behind `capabilities.phoneSmsAuth`)

    suspend fun startPhoneSignIn(
        phone: String,
        agentPairCode: String? = null,
        robotCheck: String? = null,
    ): PhoneAuthStartResponse {
        val body = BlueboxJson.encodeToString(
            PhoneAuthStartRequest(phone = phone, agentPairCode = agentPairCode, robotCheck = robotCheck),
        )
        val request = makeRequest(
            method = "POST",
            path = "/api/cloud/auth/phone/start",
            bodyJson = body,
            attachBearer = false,
        )
        return perform(request, serializer())
    }

    suspend fun verifyPhoneSignIn(challengeId: String, code: String): PhoneAuthVerifyResponse {
        val body = BlueboxJson.encodeToString(
            PhoneAuthVerifyRequest(challengeId = challengeId, code = code),
        )
        val request = makeRequest(
            method = "POST",
            path = "/api/cloud/auth/phone/verify",
            bodyJson = body,
            attachBearer = false,
        )
        return perform(request, serializer())
    }

    // MARK: - Voices

    suspend fun fetchVoices(): VoicesView {
        val request = makeRequest(method = "GET", path = "/api/cloud/voices")
        return perform(request, serializer())
    }

    // MARK: - Call Endpoints (Session `/api/cloud/calls` or Bearer `/v1/calls`)

    suspend fun listCalls(): ListCallsResponse {
        val request = makeRequest(method = "GET", path = callsBasePath)
        return perform(request, serializer())
    }

    suspend fun startOutboundCall(payload: StartOutboundCallRequest): StartOutboundCallResponse {
        val body = BlueboxJson.encodeToString(payload)
        val request = makeRequest(method = "POST", path = callsBasePath, bodyJson = body)
        return perform(request, serializer())
    }

    suspend fun endCall(callId: String): OkResponse {
        val encoded = encodePathSegment(callId)
        val request = makeRequest(method = "POST", path = "$callsBasePath/$encoded/end", bodyJson = "{}")
        return perform(request, serializer())
    }

    suspend fun sendDtmf(callId: String, digits: String): SendDtmfResponse {
        val encoded = encodePathSegment(callId)
        val body = BlueboxJson.encodeToString(SendDtmfRequest(digits = digits))
        val request = makeRequest(method = "POST", path = "$callsBasePath/$encoded/dtmf", bodyJson = body)
        return perform(request, serializer())
    }

    // MARK: - Number Endpoints

    suspend fun listNumbers(): ListNumbersResponse {
        val request = makeRequest(method = "GET", path = numbersBasePath)
        return perform(request, serializer())
    }

    suspend fun startCallerIdVerification(number: String, channel: String = "sms"): VerifyNumberStartResponse {
        val body = BlueboxJson.encodeToString(VerifyNumberStartRequest(number = number, channel = channel))
        val request = makeRequest(method = "POST", path = "/api/cloud/numbers/verify/start", bodyJson = body)
        return perform(request, serializer())
    }

    suspend fun confirmCallerIdVerification(verificationId: String, code: String): NumberResponse {
        val body = BlueboxJson.encodeToString(
            VerifyNumberConfirmRequest(verificationId = verificationId, code = code),
        )
        val request = makeRequest(method = "POST", path = "/api/cloud/numbers/verify/confirm", bodyJson = body)
        return perform(request, serializer())
    }

    suspend fun provisionDedicatedNumber(areaCode: String? = null, carrier: CarrierKind? = null): NumberResponse {
        val body = BlueboxJson.encodeToString(
            ProvisionDedicatedNumberRequest(carrier = carrier, areaCode = areaCode),
        )
        val request = makeRequest(method = "POST", path = "$numbersBasePath/dedicated", bodyJson = body)
        return perform(request, serializer())
    }

    suspend fun releaseNumber(numberId: String): OkResponse {
        val encoded = encodePathSegment(numberId)
        val request = makeRequest(method = "DELETE", path = "$numbersBasePath/$encoded")
        return perform(request, serializer())
    }

    // MARK: - Read-Only Wallet & Plan Status (`GET /api/cloud/wallet`)

    suspend fun fetchWallet(): WalletView {
        val request = makeRequest(method = "GET", path = "/api/cloud/wallet")
        return perform(request, serializer())
    }

    private suspend fun <T> perform(request: HttpRequest, deserializer: KSerializer<T>): T {
        val response = performRaw(request)
        return try {
            BlueboxJson.decodeFromString(deserializer, response.body)
        } catch (t: Throwable) {
            throw BlueboxApiError.DecodingFailed(t.message ?: "invalid JSON")
        }
    }

    private suspend fun performVoid(request: HttpRequest) {
        performRaw(request)
    }

    private suspend fun performRaw(request: HttpRequest): HttpResponse {
        val response = try {
            transport.send(request)
        } catch (c: CancellationException) {
            throw c
        } catch (e: BlueboxApiError) {
            throw e
        } catch (t: Throwable) {
            throw BlueboxApiError.TransportError(t.message ?: "Network error")
        }

        if (response.statusCode !in 200..299) {
            val refusal = runCatching {
                BlueboxJson.decodeFromString<CloudRefusalBody>(response.body)
            }.getOrNull()
            if (refusal != null) {
                throw BlueboxApiError.ServerRefusal(
                    statusCode = response.statusCode,
                    code = refusal.error,
                    serverMessage = refusal.userMessage,
                )
            }
            val text = response.body.ifBlank { "HTTP ${response.statusCode}" }
            throw BlueboxApiError.ServerRefusal(
                statusCode = response.statusCode,
                code = "HTTP_${response.statusCode}",
                serverMessage = text,
            )
        }
        return response
    }

    companion object {
        const val DEFAULT_BASE_URL: String = "https://app.blueboxphone.com"

        fun sanitizeBaseUrl(raw: String): String {
            val trimmed = raw.trim().trimEnd('/')
            return trimmed.ifEmpty { DEFAULT_BASE_URL }
        }

        fun isValidBaseUrl(raw: String): Boolean {
            val cleaned = sanitizeBaseUrl(raw)
            val parsed = runCatching { URI(cleaned) }.getOrNull() ?: return false
            val scheme = parsed.scheme?.lowercase()
            return (scheme == "https" || scheme == "http") && !parsed.host.isNullOrBlank()
        }

        private fun encodePathSegment(segment: String): String =
            URLEncoder.encode(segment, Charsets.UTF_8.name()).replace("+", "%20")
    }
}

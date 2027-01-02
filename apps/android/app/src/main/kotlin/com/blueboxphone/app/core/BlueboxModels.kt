package com.blueboxphone.app.core

import java.util.Locale
import java.util.UUID
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonEncoder
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/** Matches `CLOUD_WORDS_VERSION` in `packages/core/src/cloud.vibe`. */
const val CLOUD_WORDS_VERSION: Int = 2

/** Matches `MAX_TASK_LETTERS` in `apps/cloud/src/calls/calls.vibe`. */
const val MAX_TASK_LETTERS: Int = 500

/** Matches `MAX_CALLER_NAME_LETTERS` in `apps/cloud/src/calls/calls.vibe`. */
const val MAX_CALLER_NAME_LETTERS: Int = 60

const val BLUEBOX_TERMS_URL: String = "https://blueboxphone.com/terms"
const val BLUEBOX_PRIVACY_URL: String = "https://app.blueboxphone.com/privacy"

/**
 * Mirrors `readSignInCode` in `apps/cloud/src/access/secrets.ts`:
 * Email sign-in codes are 4 + 4 characters from `A-Z` and `2-9` (e.g. `ABCD-2345`).
 */
object SignInCodeFormatter {
    private val allowedChars: Set<Char> = (('A'..'Z') + ('2'..'9')).toSet()
    private val validCodeRegex = Regex("^([A-Z2-9]{4})-?([A-Z2-9]{4})$")

    /** Filters typed text into uppercase `A-Z` / `2-9` (up to 8 characters) with auto-dash (`XXXX-XXXX`). */
    fun formatInput(raw: String): String {
        val cleaned = raw.uppercase(Locale.US).filter { it in allowedChars }.take(8)
        return if (cleaned.length > 4) {
            "${cleaned.substring(0, 4)}-${cleaned.substring(4)}"
        } else {
            cleaned
        }
    }

    /** Returns normalized `XXXX-XXXX` if valid per `readSignInCode`, or `null` otherwise. */
    fun normalizeOrNull(raw: String): String? {
        val compact = raw.replace(Regex("\\s"), "").uppercase(Locale.US)
        val match = validCodeRegex.matchEntire(compact) ?: return null
        return "${match.groupValues[1]}-${match.groupValues[2]}"
    }
}

internal val BlueboxJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    encodeDefaults = true
    isLenient = true
    coerceInputValues = true
}

// MARK: - Server Health & Capabilities (`GET /v1/health`) & Offer (`GET /api/cloud/offer`)

@Serializable
data class CloudCapabilities(
    val voice: Boolean = false,
    val ears: Boolean = false,
    val brain: Boolean = false,
    val find: Boolean = false,
    @SerialName("cloud_calls") val cloudCalls: Boolean = false,
    @SerialName("phone_sms_auth") val phoneSmsAuth: Boolean = false,
    @SerialName("remote_mcp") val remoteMcp: Boolean = false,
) {
    companion object {
        val DefaultOptimistic = CloudCapabilities(
            voice = true,
            ears = true,
            brain = true,
            find = true,
            cloudCalls = true,
            phoneSmsAuth = false,
            remoteMcp = true,
        )
    }
}

@Serializable
data class CloudHealthResponse(
    val ok: Boolean,
    val service: String? = "bluebox-cloud",
    @SerialName("api_version") val apiVersion: String? = "v1",
    val capabilities: CloudCapabilities = CloudCapabilities(),
)

/** Subset of `GET /api/cloud/offer` needed for truthful sign-in status (ignoring prices). */
@Serializable
data class CloudOfferStatus(
    val signupsOpen: Boolean = true,
    val mailGoesTo: String = "Everybody",
    val stopped: Boolean = false,
    val robotCheck: String? = null,
)

// MARK: - Email Sign-In & Account (`apps/cloud/src/access/calls.vibe` & `sign-in.vibe`)

@Serializable
data class EmailCodeStartRequest(
    val email: String,
    val robotCheck: String? = null,
)

@Serializable
data class EmailCodeStartResponse(
    val codeId: String,
    val mailGoesTo: String = "Everybody",
)

@Serializable
data class EmailSessionCreateRequest(
    val codeId: String,
    val code: String,
    val agreed: Int? = null,
)

@Serializable
data class AccountView(
    val id: String,
    val email: String = "",
    val owner: Boolean = false,
)

// MARK: - Phone Auth (`apps/cloud/src/access/phone-auth.vibe`, gated by `phone_sms_auth`)

@Serializable
data class PhoneAuthStartRequest(
    val phone: String,
    val agentPairCode: String? = null,
    val robotCheck: String? = null,
)

@Serializable
data class PhoneAuthStartResponse(
    val challengeId: String,
    val phoneMasked: String,
    val expiresAt: Long,
)

@Serializable
data class PhoneAuthVerifyRequest(
    val challengeId: String,
    val code: String,
)

@Serializable
data class PhoneAuthVerifyResponse(
    val accountId: String,
    val isNewAccount: Boolean = false,
    val phoneMasked: String = "",
    val verifiedCallerId: String = "",
    val freeCallEligible: Boolean = false,
    val agentPaired: Boolean = false,
) {
    val verifiedCallerIdReady: Boolean
        get() = verifiedCallerId.trim().isNotEmpty()
}

// MARK: - Cloud Calls (`apps/cloud/src/calls/calls.vibe` & `/v1/calls`)

@Serializable
enum class CallDirection {
    @SerialName("inbound") INBOUND,
    @SerialName("outbound") OUTBOUND,
    ;

    val displayName: String
        get() = when (this) {
            INBOUND -> "Inbound"
            OUTBOUND -> "Outbound"
        }
}

@Serializable
enum class CarrierKind {
    @SerialName("telnyx") TELNYX,
    @SerialName("twilio") TWILIO,
}

@Serializable
enum class CloudCallStatus {
    @SerialName("starting") STARTING,
    @SerialName("ringing") RINGING,
    @SerialName("talking") TALKING,
    @SerialName("done") DONE,
    @SerialName("failed") FAILED,
    ;

    val isActive: Boolean
        get() = when (this) {
            STARTING, RINGING, TALKING -> true
            DONE, FAILED -> false
        }

    val displayLabel: String
        get() = when (this) {
            STARTING -> "Connecting"
            RINGING -> "Ringing"
            TALKING -> "Live"
            DONE -> "Ended"
            FAILED -> "Failed"
        }
}

@Serializable
enum class CallTurnSpeaker {
    @SerialName("bluebox") BLUEBOX,
    @SerialName("them") THEM,
    @SerialName("dtmf") DTMF,
}

@Serializable
data class CallTurn(
    val who: CallTurnSpeaker,
    val words: String,
    @kotlinx.serialization.Transient val id: String = UUID.randomUUID().toString(),
)

@Serializable(with = CloudCallRecordSerializer::class)
data class CloudCallRecord(
    val id: String,
    val accountId: String = "",
    val direction: CallDirection,
    val carrier: CarrierKind = CarrierKind.TELNYX,
    val fromNumber: String,
    val toNumber: String,
    val callerName: String,
    val task: String,
    val voice: String,
    val status: CloudCallStatus,
    val carrierCallId: String? = null,
    val reservedMicros: Long = 900_000L,
    val chargedMicros: Long = 0L,
    val seconds: Int = 0,
    val maxSeconds: Int = 600,
    val day: Int = 0,
    val broke: Boolean = false,
    val ending: Boolean = false,
    val result: String = "",
    val createdAt: Long,
    val endedAt: Long? = null,
    val turns: List<CallTurn> = emptyList(),
    val targetLabel: String? = null,
) {
    val isActive: Boolean
        get() = status.isActive

    val counterpartyNumber: String
        get() = if (direction == CallDirection.OUTBOUND) toNumber else fromNumber

    /** True when backend `tidyCloudCalls` purged PII/details after 7 days. */
    val isPurgedOlderCall: Boolean
        get() = !isActive && counterpartyNumber.isBlank() && targetLabel.isNullOrBlank() && turns.isEmpty()

    val displayTitle: String
        get() {
            val trimmed = targetLabel?.trim()
            if (!trimmed.isNullOrEmpty()) return trimmed
            if (counterpartyNumber.isNotBlank()) return PhoneNumberNormalizer.formatDisplay(counterpartyNumber)
            return "Older call"
        }

    /** Plain-text summary & transcript suitable for Copy / Share sheet. */
    fun formattedTranscriptForSharing(voices: List<VoiceOption>): String {
        val numberPart = if (counterpartyNumber.isNotBlank()) {
            " (${PhoneNumberNormalizer.formatDisplay(counterpartyNumber)})"
        } else {
            ""
        }
        val lines = mutableListOf(
            "Bluebox Call · $displayTitle$numberPart",
            "Direction: ${direction.displayName} · Duration: ${BlueboxCallPolicy.formatDuration(seconds)} · Voice: ${VoiceOption.displayName(voice, voices)}",
        )
        if (result.isNotEmpty()) {
            lines += "Result: $result"
        }
        if (turns.isNotEmpty()) {
            lines += ""
            for (turn in turns) {
                when (turn.who) {
                    CallTurnSpeaker.BLUEBOX -> lines += "Bluebox: ${turn.words}"
                    CallTurnSpeaker.THEM -> lines += "${if (direction == CallDirection.INBOUND) "Caller" else "Them"}: ${turn.words}"
                    CallTurnSpeaker.DTMF -> lines += "[Pressed ${turn.words}]"
                }
            }
        }
        return lines.joinToString("\n")
    }
}

/**
 * Decodes both camelCase (`/api/cloud/calls`) and snake_case (`/v1/calls`) payloads cleanly.
 */
object CloudCallRecordSerializer : KSerializer<CloudCallRecord> {
    override val descriptor: SerialDescriptor = JsonObject.serializer().descriptor

    override fun deserialize(decoder: Decoder): CloudCallRecord {
        val jsonDecoder = decoder as JsonDecoder
        val obj = jsonDecoder.decodeJsonElement().jsonObject

        fun str(vararg keys: String): String? =
            keys.firstNotNullOfOrNull { k -> obj[k]?.takeUnless { it is JsonNull }?.jsonPrimitive?.contentOrNull }

        fun intVal(vararg keys: String): Int? =
            keys.firstNotNullOfOrNull { k -> obj[k]?.takeUnless { it is JsonNull }?.jsonPrimitive?.intOrNull }

        fun longVal(vararg keys: String): Long? =
            keys.firstNotNullOfOrNull { k -> obj[k]?.takeUnless { it is JsonNull }?.jsonPrimitive?.longOrNull }

        fun boolVal(vararg keys: String): Boolean? =
            keys.firstNotNullOfOrNull { k -> obj[k]?.takeUnless { it is JsonNull }?.jsonPrimitive?.booleanOrNull }

        val id = str("id") ?: error("Missing call id")
        val directionRaw = str("direction") ?: "outbound"
        val direction = when (directionRaw.lowercase(Locale.US)) {
            "inbound" -> CallDirection.INBOUND
            else -> CallDirection.OUTBOUND
        }
        val carrierRaw = str("carrier") ?: "telnyx"
        val carrier = when (carrierRaw.lowercase(Locale.US)) {
            "twilio" -> CarrierKind.TWILIO
            else -> CarrierKind.TELNYX
        }
        val statusRaw = str("status") ?: "starting"
        val status = when (statusRaw.lowercase(Locale.US)) {
            "starting" -> CloudCallStatus.STARTING
            "ringing" -> CloudCallStatus.RINGING
            "talking" -> CloudCallStatus.TALKING
            "done" -> CloudCallStatus.DONE
            "failed" -> CloudCallStatus.FAILED
            else -> CloudCallStatus.DONE
        }
        val turns = obj["turns"]?.takeUnless { it is JsonNull }?.jsonArray?.mapIndexed { idx, el ->
            val tObj = el.jsonObject
            val whoRaw = tObj["who"]?.jsonPrimitive?.contentOrNull ?: "them"
            val who = when (whoRaw.lowercase(Locale.US)) {
                "bluebox" -> CallTurnSpeaker.BLUEBOX
                "dtmf" -> CallTurnSpeaker.DTMF
                else -> CallTurnSpeaker.THEM
            }
            val words = tObj["words"]?.jsonPrimitive?.contentOrNull ?: ""
            // Position-based unique ID so identical repeated sentences never collide
            CallTurn(who = who, words = words, id = "$id:$idx:$whoRaw")
        } ?: emptyList()

        return CloudCallRecord(
            id = id,
            accountId = str("accountId", "account_id") ?: "",
            direction = direction,
            carrier = carrier,
            fromNumber = str("fromNumber", "from") ?: "",
            toNumber = str("toNumber", "to") ?: "",
            callerName = str("callerName", "caller_name") ?: "",
            task = str("task") ?: "",
            voice = str("voice") ?: "ready_skylar",
            status = status,
            carrierCallId = str("carrierCallId", "carrier_call_id"),
            reservedMicros = longVal("reservedMicros", "reserved_micros") ?: 0L,
            chargedMicros = longVal("chargedMicros", "charged_micros") ?: 0L,
            seconds = intVal("seconds") ?: 0,
            maxSeconds = intVal("maxSeconds", "max_seconds") ?: 600,
            day = intVal("day") ?: 0,
            broke = boolVal("broke") ?: false,
            ending = boolVal("ending") ?: false,
            result = str("result") ?: "",
            createdAt = longVal("createdAt", "created_at") ?: 0L,
            endedAt = longVal("endedAt", "ended_at"),
            turns = turns,
            targetLabel = null,
        )
    }

    override fun serialize(encoder: Encoder, value: CloudCallRecord) {
        val jsonEncoder = encoder as JsonEncoder
        val json = jsonEncoder.json
        val obj = buildJsonObject {
            put("id", value.id)
            put("accountId", value.accountId)
            put("direction", json.encodeToJsonElement(value.direction))
            put("carrier", json.encodeToJsonElement(value.carrier))
            put("fromNumber", value.fromNumber)
            put("toNumber", value.toNumber)
            put("callerName", value.callerName)
            put("task", value.task)
            put("voice", value.voice)
            put("status", json.encodeToJsonElement(value.status))
            value.carrierCallId?.let { put("carrierCallId", it) }
            put("reservedMicros", value.reservedMicros)
            put("chargedMicros", value.chargedMicros)
            put("seconds", value.seconds)
            put("maxSeconds", value.maxSeconds)
            put("day", value.day)
            put("broke", value.broke)
            put("ending", value.ending)
            put("result", value.result)
            put("createdAt", value.createdAt)
            value.endedAt?.let { put("endedAt", it) }
            put("turns", json.encodeToJsonElement(value.turns))
        }
        jsonEncoder.encodeJsonElement(obj)
    }
}

@Serializable
data class CloudCallAccountSummary(
    val reservedMicros: Long = 0L,
    val spentMicros: Long = 0L,
    val activeInbound: Int = 0,
    val activeOutbound: Int = 0,
    val availableMicros: Long = 0L,
)

@Serializable
data class ListCallsResponse(
    val open: Boolean = true,
    val summary: CloudCallAccountSummary = CloudCallAccountSummary(),
    val calls: List<CloudCallRecord> = emptyList(),
)

@Serializable
data class StartOutboundCallRequest(
    val to: String,
    val task: String,
    val callerName: String,
    val from: String? = null,
    val voice: String? = null,
    val maxSeconds: Int? = null,
    val carrier: CarrierKind? = null,
)

@Serializable(with = StartOutboundCallResponseSerializer::class)
data class StartOutboundCallResponse(
    val callId: String,
    val carrier: CarrierKind = CarrierKind.TELNYX,
    val carrierCallId: String = "",
    val fromNumber: String = "",
    val toNumber: String = "",
)

object StartOutboundCallResponseSerializer : KSerializer<StartOutboundCallResponse> {
    override val descriptor: SerialDescriptor = JsonObject.serializer().descriptor

    override fun deserialize(decoder: Decoder): StartOutboundCallResponse {
        val jsonDecoder = decoder as JsonDecoder
        val obj = jsonDecoder.decodeJsonElement().jsonObject
        fun str(vararg keys: String): String? =
            keys.firstNotNullOfOrNull { k -> obj[k]?.takeUnless { it is JsonNull }?.jsonPrimitive?.contentOrNull }

        val callId = str("callId", "id") ?: error("Missing callId/id")
        val carrier = when (str("carrier")?.lowercase(Locale.US)) {
            "twilio" -> CarrierKind.TWILIO
            else -> CarrierKind.TELNYX
        }
        return StartOutboundCallResponse(
            callId = callId,
            carrier = carrier,
            carrierCallId = str("carrierCallId", "carrier_call_id") ?: "",
            fromNumber = str("fromNumber", "from") ?: "",
            toNumber = str("toNumber", "to") ?: "",
        )
    }

    override fun serialize(encoder: Encoder, value: StartOutboundCallResponse) {
        val jsonEncoder = encoder as JsonEncoder
        val obj = buildJsonObject {
            put("callId", value.callId)
            put("carrier", jsonEncoder.json.encodeToJsonElement(value.carrier))
            put("carrierCallId", value.carrierCallId)
            put("fromNumber", value.fromNumber)
            put("toNumber", value.toNumber)
        }
        jsonEncoder.encodeJsonElement(obj)
    }
}

@Serializable
data class SendDtmfRequest(
    val digits: String,
)

@Serializable
data class SendDtmfResponse(
    val ok: Boolean = true,
    val digits: String = "",
)

@Serializable
data class OkResponse(
    val ok: Boolean = true,
)

// MARK: - Numbers (`apps/cloud/src/calls/number.vibe` — synced with PR #20 `releasing` status)

@Serializable
enum class PhoneNumberKind {
    @SerialName("verified_caller_id") VERIFIED_CALLER_ID,
    @SerialName("dedicated_bluebox") DEDICATED_BLUEBOX,
}

@Serializable(with = PhoneNumberStatusSerializer::class)
sealed interface PhoneNumberStatus {
    val rawValue: String

    data object Pending : PhoneNumberStatus {
        override val rawValue: String = "pending"
    }

    data object Active : PhoneNumberStatus {
        override val rawValue: String = "active"
    }

    data object Releasing : PhoneNumberStatus {
        override val rawValue: String = "releasing"
    }

    data object Released : PhoneNumberStatus {
        override val rawValue: String = "released"
    }

    data class Unknown(override val rawValue: String) : PhoneNumberStatus

    companion object {
        fun fromRaw(raw: String): PhoneNumberStatus = when (raw) {
            "pending" -> Pending
            "active" -> Active
            "releasing" -> Releasing
            "released" -> Released
            else -> Unknown(raw)
        }
    }
}

object PhoneNumberStatusSerializer : KSerializer<PhoneNumberStatus> {
    override val descriptor: SerialDescriptor =
        PrimitiveSerialDescriptor("PhoneNumberStatus", PrimitiveKind.STRING)

    override fun deserialize(decoder: Decoder): PhoneNumberStatus =
        PhoneNumberStatus.fromRaw(decoder.decodeString())

    override fun serialize(encoder: Encoder, value: PhoneNumberStatus) {
        encoder.encodeString(value.rawValue)
    }
}

@Serializable
data class AccountPhoneNumber(
    val id: String,
    val accountId: String = "",
    val e164: String,
    val kind: PhoneNumberKind,
    val carrier: CarrierKind = CarrierKind.TELNYX,
    val carrierNumberId: String? = null,
    val monthlyCents: Int = 0,
    val status: PhoneNumberStatus = PhoneNumberStatus.Active,
    val inboundEnabled: Boolean = false,
    val outboundEnabled: Boolean = true,
    val isDefault: Boolean = false,
    val verifiedAt: Long? = null,
    val createdAt: Long = 0L,
)

@Serializable
data class ListNumbersResponse(
    val numbers: List<AccountPhoneNumber> = emptyList(),
)

@Serializable
data class VerifyNumberStartRequest(
    val number: String,
    val channel: String = "sms",
)

@Serializable
data class VerifyNumberStartResponse(
    val verificationId: String,
    val e164: String,
    val expiresAt: Long,
)

@Serializable
data class VerifyNumberConfirmRequest(
    val verificationId: String,
    val code: String,
)

@Serializable
data class NumberResponse(
    val number: AccountPhoneNumber,
)

@Serializable
data class ProvisionDedicatedNumberRequest(
    val carrier: CarrierKind? = null,
    val areaCode: String? = null,
)

// MARK: - Read-Only Account Balance & Plan Status (Play Billing / Rule 3.1.3(f) Compliant)

@Serializable
data class KeepGoingView(
    val isOn: Boolean = false,
    val limit: Long = 30_000_000L,
    val addedThisMonth: Long = 0L,
    val problem: String? = null,
)

@Serializable
data class WalletPlanView(
    val item: String? = null,
    val paidUntil: Long = 0L,
    val ending: Boolean = false,
    val open: Boolean = false,
    val cardSaidNo: Boolean = false,
)

@Serializable
data class WalletView(
    val left: Long = 0L,
    val held: Long = 0L,
    val usedToday: Long = 0L,
    val dayLimit: Long = 50_000_000L,
    val dayLimitToday: Long = 50_000_000L,
    val stopped: Boolean = false,
    val frozen: Boolean = false,
    val disputed: Boolean = false,
    val plan: WalletPlanView = WalletPlanView(),
    val keepGoing: KeepGoingView = KeepGoingView(),
) {
    /** Approximate minutes remaining at standard call rate (`90_000` micros/min -> `1_500` micros/sec). */
    val estimatedMinutesLeft: Int
        get() = maxOf(0L, left / 90_000L).toInt()
}

// MARK: - Voices (`GET /api/cloud/voices` + `apps/cloud/src/voices/ready.ts`)

@Serializable
data class OwnVoiceView(
    val id: String,
    val name: String,
    val createdAt: Long = 0L,
)

@Serializable
data class ReadyVoiceView(
    val id: String,
    val name: String,
    val line: String = "",
)

@Serializable
data class VoicesView(
    val voices: List<OwnVoiceView> = emptyList(),
    val ready: List<ReadyVoiceView> = emptyList(),
    val speaksUnasked: String? = null,
    val allowed: Int = 1,
    val mayAdd: Boolean = false,
    val maySpeak: Boolean = true,
) {
    fun toVoiceOptions(): List<VoiceOption> {
        val own = voices.map {
            VoiceOption(id = it.id, name = it.name, subtitle = "Your cloned voice", isOwnVoice = true)
        }
        val builtIn = ready.map {
            VoiceOption(id = it.id, name = it.name, subtitle = it.line, isOwnVoice = false)
        }
        return own + builtIn
    }
}

@Serializable
data class VoiceOption(
    val id: String,
    val name: String,
    val subtitle: String,
    val isOwnVoice: Boolean = false,
) {
    companion object {
        /** Official ready voices matching `apps/cloud/src/voices/ready.ts` (NO fake `"own_voice"` ID). */
        val readyCatalog: List<VoiceOption> = listOf(
            VoiceOption(id = "ready_skylar", name = "Skylar", subtitle = "Warm and friendly · US woman"),
            VoiceOption(id = "ready_daniel", name = "Daniel", subtitle = "Calm and steady · US man"),
            VoiceOption(id = "ready_jacqueline", name = "Jacqueline", subtitle = "Pleasant and clear · US woman"),
            VoiceOption(id = "ready_gemma", name = "Gemma", subtitle = "Pleasant and calm · UK woman"),
            VoiceOption(id = "ready_archie", name = "Archie", subtitle = "Calm and steady · UK man"),
        )

        /** Maps backend Cartesia `providerId` values (`book.vibe:563`) back to human-friendly voice names. */
        private val knownProviderNames: Map<String, String> = mapOf(
            "cartesia:db6b0ed5-d5d3-463d-ae85-518a07d3c2b4" to "Skylar",
            "cartesia:47c38ca4-5f35-497b-b1a3-415245fb35e1" to "Daniel",
            "cartesia:9626c31c-bec5-4cca-baa8-f8ba9e84c8bc" to "Jacqueline",
            "cartesia:62ae83ad-4f6a-430b-af41-a9bede9286ca" to "Gemma",
            "cartesia:ef191366-f52f-447a-a398-ed8c0f2943a1" to "Archie",
        )

        fun displayName(id: String, catalog: List<VoiceOption> = readyCatalog): String {
            catalog.firstOrNull { it.id == id }?.let { return it.name }
            readyCatalog.firstOrNull { it.id == id }?.let { return it.name }
            knownProviderNames[id]?.let { return it }
            if (id == "ready" || id.isEmpty()) return "Skylar"
            if (id.startsWith("cartesia:") || id.startsWith("own:")) {
                catalog.firstOrNull { it.isOwnVoice }?.let { return it.name }
                return "Your Voice"
            }
            return id
        }
    }
}

// MARK: - Call Policy Helpers (`apps/cloud/src/calls/policy.ts`)

object BlueboxCallPolicy {
    /** Natural opening line — NEVER announces "AI" upfront; answers truthfully only if asked directly. */
    fun openingLine(direction: CallDirection, callerName: String): String {
        val cleaned = callerName.trim()
        return when (direction) {
            CallDirection.INBOUND ->
                if (cleaned.isEmpty()) {
                    "Hi, they can't get to the phone right now. Who's calling and how can I help?"
                } else {
                    "Hi, $cleaned can't get to the phone right now. Who's calling and how can I help?"
                }
            CallDirection.OUTBOUND ->
                if (cleaned.isEmpty()) {
                    "Hi, I'm calling to help with a quick request."
                } else {
                    "Hi, I'm calling for $cleaned."
                }
        }
    }

    fun formatDuration(seconds: Int): String {
        val clamped = maxOf(0, seconds)
        val mins = clamped / 60
        val secs = clamped % 60
        return String.format(Locale.US, "%d:%02d", mins, secs)
    }
}

// MARK: - Error Refusal Body (`packages/core/src/cloud.vibe`)

@Serializable
data class CloudRefusalBody(
    val error: String = "SERVER_ERROR",
    val message: String? = null,
    val why: String? = null,
) {
    val userMessage: String
        get() = when {
            !why.isNullOrBlank() -> why
            !message.isNullOrBlank() -> message
            else -> error
        }
}

// MARK: - Targets & Single-Call Presets (Task-only in live mode — NEVER prefill fake numbers for real calls!)

data class QueuedCallTarget(
    val id: String = UUID.randomUUID().toString(),
    val label: String,
    val e164: String,
) {
    val displayName: String
        get() = label.trim().ifEmpty { PhoneNumberNormalizer.formatDisplay(e164) }
}

data class CallPreset(
    val id: String,
    val title: String,
    val badge: String,
    val previewPlaceName: String,
    val previewE164: String,
    val task: String,
    val recommendedVoiceId: String,
) {
    companion object {
        val defaults: List<CallPreset> = listOf(
            CallPreset(
                id = "dinner_table",
                title = "Book dinner for 2",
                badge = "Restaurant",
                previewPlaceName = "Tartine Bistro",
                previewE164 = "+14155550188",
                task = "Ask if they have a table for two tonight around 7:30 PM, and hold it under my name if open.",
                recommendedVoiceId = "ready_jacqueline",
            ),
            CallPreset(
                id = "plumber_slot",
                title = "Check plumber slot",
                badge = "Home",
                previewPlaceName = "Mission Plumbing",
                previewE164 = "+14155550141",
                task = "Ask if they have a technician available today for a leaking kitchen sink and what their dispatch fee is.",
                recommendedVoiceId = "ready_skylar",
            ),
            CallPreset(
                id = "pharmacy_rx",
                title = "Check pharmacy pickup",
                badge = "Errand",
                previewPlaceName = "Valencia Pharmacy",
                previewE164 = "+14155550164",
                task = "Check if the prescription pickup is ready and ask what time the pharmacy counter closes tonight.",
                recommendedVoiceId = "ready_daniel",
            ),
            CallPreset(
                id = "dentist_move",
                title = "Reschedule dentist",
                badge = "Appointment",
                previewPlaceName = "Pacific Dental Studio",
                previewE164 = "+14155550175",
                task = "Ask for their earliest afternoon opening next week to move a routine cleaning appointment.",
                recommendedVoiceId = "ready_gemma",
            ),
        )
    }
}

package com.blueboxphone.app.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MultiCallReducerTest {

    @Test
    fun defaultCallerNameIsEmptyInLiveMode() {
        val state = MultiCallState()
        assertEquals("", state.callerName)
    }

    @Test
    fun tracksCallLifecycleLiveClockTranscriptsAndSevenDayPurgedCalls() {
        var state = MultiCallState()
        val out1 = CloudCallRecord(
            id = "call_out_1",
            accountId = "acc_1",
            direction = CallDirection.OUTBOUND,
            fromNumber = "+14155550120",
            toNumber = "+14155550141",
            callerName = "Maria",
            task = "Check plumber slot",
            voice = "ready_skylar",
            status = CloudCallStatus.TALKING,
            reservedMicros = 900_000L,
            seconds = 0,
            createdAt = 1_800_000_100L,
        )

        state = MultiCallReducer.reduce(
            state,
            MultiCallAction.SyncCalls(
                open = true,
                summary = CloudCallAccountSummary(),
                calls = listOf(out1),
                nowEpochSeconds = 1_800_000_110L,
            ),
        )
        assertEquals(1, state.activeCalls.size)
        assertEquals(1, state.activeOutboundCalls.size)
        // Live call clock counts up smoothly even when server reports seconds = 0 mid-call!
        assertEquals(15, state.liveDisplaySeconds(state.calls.first(), nowEpochSeconds = 1_800_000_125L))

        state = MultiCallReducer.reduce(
            state,
            MultiCallAction.AppendTurn("call_out_1", CallTurn(who = CallTurnSpeaker.THEM, words = "Mission Plumbing speaking.")),
        )
        state = MultiCallReducer.reduce(state, MultiCallAction.SendDtmf("call_out_1", "2#"))
        assertEquals(2, state.calls.first().turns.size)
        assertEquals(CallTurnSpeaker.DTMF, state.calls.first().turns.last().who)

        state = MultiCallReducer.reduce(
            state,
            MultiCallAction.SettleCallEnded(
                callId = "call_out_1",
                seconds = 20,
                result = "Booked 2 PM.",
                failed = false,
                endedAt = 1_800_000_130L,
            ),
        )
        assertEquals(0, state.activeCalls.size)
        assertEquals(1, state.recentCalls.size)
        val shared = state.recentCalls[0].formattedTranscriptForSharing(state.availableVoices)
        assertTrue(shared.contains("Booked 2 PM."))
        assertTrue(shared.contains("[Pressed 2#]"))
        assertTrue(shared.contains("Skylar"))

        // 7-day purged call renders cleanly instead of empty title
        val purged = CloudCallRecord(
            id = "call_old_7d",
            direction = CallDirection.OUTBOUND,
            fromNumber = "",
            toNumber = "",
            callerName = "",
            task = "",
            voice = "ready_skylar",
            status = CloudCallStatus.DONE,
            seconds = 38,
            createdAt = 1_799_000_000L,
        )
        assertTrue(purged.isPurgedOlderCall)
        assertEquals("Older call", purged.displayTitle)
    }

    @Test
    fun naturalOpeningNeverAnnouncesAiOrRecordingUpfront() {
        val outbound = BlueboxCallPolicy.openingLine(CallDirection.OUTBOUND, "Maria")
        val inbound = BlueboxCallPolicy.openingLine(CallDirection.INBOUND, "Maria")
        val anonymous = BlueboxCallPolicy.openingLine(CallDirection.OUTBOUND, "")

        assertEquals("Hi, I'm calling for Maria.", outbound)
        assertEquals("Hi, Maria can't get to the phone right now. Who's calling and how can I help?", inbound)
        assertEquals("Hi, I'm calling to help with a quick request.", anonymous)
        assertFalse(outbound.lowercase().contains("ai"))
        assertFalse(inbound.lowercase().contains("ai"))
        assertFalse(outbound.lowercase().contains("record"))
        assertFalse(inbound.lowercase().contains("record"))
    }

    @Test
    fun cloudCallsClosedCapabilityIsRespectedInLiveModeOnly() {
        var state = MultiCallState()
        state = MultiCallReducer.reduce(
            state,
            MultiCallAction.SyncHealth(
                CloudHealthResponse(
                    ok = true,
                    capabilities = CloudCapabilities(cloudCalls = false, phoneSmsAuth = false),
                ),
            ),
        )
        assertFalse(state.isCloudCallsAvailable)
        assertFalse(state.capabilities.phoneSmsAuth)

        state = MultiCallReducer.reduce(state, MultiCallAction.EnterDemoMode(1_800_000_000L))
        assertTrue(state.isCloudCallsAvailable)
    }
}

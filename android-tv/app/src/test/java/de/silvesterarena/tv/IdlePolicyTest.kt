package de.silvesterarena.tv

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class IdlePolicyTest {
    private val h = 60L * 60 * 1000

    @Test
    fun staysWhileVisible() {
        assertFalse(IdlePolicy.shouldStop(backgroundSince = 0L, now = 100 * h, players = 0))
    }

    @Test
    fun staysWhilePhonesConnected() {
        assertFalse(IdlePolicy.shouldStop(backgroundSince = 1L, now = 10 * h, players = 1))
    }

    @Test
    fun staysForSixHours() {
        assertFalse(IdlePolicy.shouldStop(backgroundSince = h, now = 6 * h, players = 0))
    }

    @Test
    fun stopsAfterSixHoursWithoutPhones() {
        assertTrue(IdlePolicy.shouldStop(backgroundSince = h, now = 7 * h, players = 0))
    }
}

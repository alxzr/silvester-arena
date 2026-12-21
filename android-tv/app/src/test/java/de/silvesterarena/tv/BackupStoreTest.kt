package de.silvesterarena.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class BackupStoreTest {
    @get:Rule
    val tmp = TemporaryFolder()

    private fun store(max: Int = BackupStore.MAX_CHARS) = BackupStore(File(tmp.root, "sub/backup.json"), max)

    @Test
    fun emptyWhenMissing() {
        assertEquals("", store().read())
    }

    @Test
    fun writesAndReadsAtomically() {
        val s = store()
        assertTrue(s.write("""{"v":1,"rev":1,"keys":{"silvester-arena.room":"Ä"}}"""))
        assertEquals("""{"v":1,"rev":1,"keys":{"silvester-arena.room":"Ä"}}""", s.read())
        assertTrue(s.write("""{"v":1,"rev":2}"""))
        assertEquals("""{"v":1,"rev":2}""", s.read())
        assertFalse(File(tmp.root, "sub/backup.json.tmp").exists())
    }

    @Test
    fun rejectsTooLargeOrNonObject() {
        val s = store(max = 20)
        assertTrue(s.write("""{"v":1}"""))
        assertFalse(s.write("{\"x\":\"" + "a".repeat(30) + "\"}"))
        assertFalse(s.write("[1,2]"))
        assertFalse(s.write("kaputt"))
        assertEquals("""{"v":1}""", s.read()) // alte Sicherung bleibt
    }

    @Test
    fun bridgeOnlyForAllowedPage() {
        var ok = false
        val b = BackupBridge(store()) { ok }
        assertFalse(b.save("""{"v":1}"""))
        assertEquals("", b.load())
        ok = true
        assertTrue(b.save("""{"v":1}"""))
        assertFalse(b.save(null))
        assertEquals("""{"v":1}""", b.load())
        ok = false
        assertEquals("", b.load())
    }
}

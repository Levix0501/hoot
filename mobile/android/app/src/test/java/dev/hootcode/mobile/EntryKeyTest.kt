package dev.hootcode.mobile

import dev.hootcode.mobile.chat.entryKey
import dev.hootcode.mobile.uniffi.CalloutKind
import dev.hootcode.mobile.uniffi.MdBlock
import dev.hootcode.mobile.uniffi.UiEntry
import dev.hootcode.mobile.uniffi.UiNotice
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class EntryKeyTest {
    @Test
    fun keysAreDistinctPerKindAndId() {
        val message = UiEntry.Message("1", "hi", emptyList(), false)
        val prose = UiEntry.Prose("1", emptyList())
        val note = UiEntry.Note("1", "note")
        assertEquals("m:1", entryKey(message))
        assertEquals("p:1", entryKey(prose))
        assertEquals("n:1", entryKey(note))
        assertNotEquals(entryKey(message), entryKey(prose))
    }

    @Test
    fun keysCarryNestedIds() {
        assertEquals("nt:a", entryKey(UiEntry.Notice("a", "warning", "x", "")))
        assertEquals("e:turn", entryKey(UiEntry.Ended("turn", "Took 4s")))
        assertEquals("st:turn", entryKey(UiEntry.Stopped("turn", "Interrupted")))
        assertEquals("c:row", entryKey(UiEntry.Compacted("row", listOf(MdBlock.Paragraph(emptyList())))))
        assertEquals("md:7", entryKey(UiEntry.Markdown("7", emptyList())))
        assertEquals("a:3", entryKey(UiEntry.Approval(dev.hootcode.mobile.uniffi.UiApprovalCard(3, emptyList(), null))))
        assertEquals("b:x", entryKey(UiEntry.Background("x", "done", "t", "a", false, false, false)))
    }
}

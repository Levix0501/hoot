package dev.hootcode.mobile

import dev.hootcode.mobile.chat.Progress
import dev.hootcode.mobile.chat.answerText
import dev.hootcode.mobile.chat.answersOf
import dev.hootcode.mobile.chat.begin
import dev.hootcode.mobile.chat.nextOf
import dev.hootcode.mobile.chat.picked
import dev.hootcode.mobile.chat.pickedIn
import dev.hootcode.mobile.chat.written
import dev.hootcode.mobile.uniffi.UiAskedQuestion
import dev.hootcode.mobile.uniffi.UiQuestionOption
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private fun option(label: String) = UiQuestionOption(
    label = label,
    shownLabel = label,
    isRecommended = false,
    description = "",
    preview = null,
)

private fun question(
    text: String,
    several: Boolean = false,
    current: String? = null,
    options: List<String> = listOf("Alpha", "Beta", "Gamma"),
) = UiAskedQuestion(
    question = text,
    header = "",
    title = text,
    blocks = emptyList(),
    showHeader = false,
    options = options.map(::option),
    several = several,
    current = current,
)

class QuestionLogicTest {
    @Test
    fun beginsWithCurrentPicked() {
        val progress = begin(7, listOf(question("Pick one", current = "Beta")))
        assertEquals(listOf("Beta"), progress.given[0].labels)
        assertEquals("", progress.given[0].own)
        assertEquals(0, progress.at)
    }

    @Test
    fun answerTextOrdersOptionsAndAppendsOwn() {
        val q = question("Pick", several = true)
        val answer = answerText(q, dev.hootcode.mobile.chat.Picked(listOf("Gamma", "Alpha"), "custom"))
        assertEquals("Alpha, Gamma, custom", answer)
    }

    @Test
    fun singlePickReplacesAndClearsOwnWords() {
        val questions = listOf(question("Pick"))
        var progress = begin(1, questions)
        progress = written(questions, progress, "mine")
        progress = picked(questions, progress, "Beta")
        assertEquals(listOf("Beta"), progress.given[0].labels)
        assertEquals("", progress.given[0].own)
        progress = picked(questions, progress, "Gamma")
        assertEquals(listOf("Gamma"), progress.given[0].labels)
    }

    @Test
    fun multiPickTogglesAndKeepsOwnWords() {
        val questions = listOf(question("Pick", several = true))
        var progress = begin(1, questions)
        progress = picked(questions, progress, "Alpha")
        progress = picked(questions, progress, "Gamma")
        progress = written(questions, progress, "mine")
        assertEquals(listOf("Alpha", "Gamma"), progress.given[0].labels)
        assertEquals("mine", progress.given[0].own)
        progress = picked(questions, progress, "Alpha")
        assertEquals(listOf("Gamma"), progress.given[0].labels)
        assertEquals("mine", progress.given[0].own)
    }

    @Test
    fun writtenKeepsLabelsOnlyWhenSeveralOrEmpty() {
        val single = listOf(question("Pick"))
        var progress = picked(single, begin(1, single), "Alpha")
        progress = written(single, progress, "mine")
        assertEquals(emptyList<String>(), progress.given[0].labels)
        progress = written(single, progress, "   ")
        assertEquals(listOf("Alpha"), pickedIn(single[0], "Alpha").labels)
    }

    @Test
    fun nextOfFindsNextUnansweredOrReview() {
        val questions = listOf(question("One"), question("Two"), question("Three"))
        var progress = begin(1, questions)
        progress = picked(questions, progress, "Alpha")
        assertEquals(1, nextOf(questions, progress))
        progress = progress.copy(at = 1)
        progress = picked(questions, progress, "Beta")
        assertEquals(2, nextOf(questions, progress))
        progress = progress.copy(at = 2)
        progress = picked(questions, progress, "Gamma")
        assertEquals(3, nextOf(questions, progress))
    }

    @Test
    fun answersOfCollectsEachAnswer() {
        val questions = listOf(question("One"), question("Two"))
        var progress = begin(1, questions)
        progress = picked(questions, progress, "Beta")
        assertEquals(listOf("Beta", ""), answersOf(questions, progress))
    }

    @Test
    fun pickedInParsesSeveralAndOwnWords() {
        val single = question("Pick")
        val parsedSingle = pickedIn(single, "Beta")
        assertEquals(listOf("Beta"), parsedSingle.labels)
        assertEquals("", parsedSingle.own)

        val several = question("Pick", several = true)
        val parsed = pickedIn(several, "Alpha, Gamma, something else")
        assertEquals(listOf("Alpha", "Gamma"), parsed.labels)
        assertEquals("something else", parsed.own)

        val onlyOwn = pickedIn(several, "no option here")
        assertTrue(onlyOwn.labels.isEmpty())
        assertEquals("no option here", onlyOwn.own)
        assertFalse(onlyOwn.labels.contains("Alpha"))
    }
}

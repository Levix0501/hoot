package dev.hootcode.mobile.chat

import dev.hootcode.mobile.uniffi.UiAskedQuestion

internal data class Picked(val labels: List<String>, val own: String)

internal data class Progress(val ask: Long, val given: List<Picked>, val at: Int)

internal val NOTHING = Picked(emptyList(), "")

internal fun begin(ask: Long, questions: List<UiAskedQuestion>): Progress = Progress(
    ask = ask,
    given = questions.map { question ->
        question.current?.let { Picked(listOf(it), "") } ?: NOTHING
    },
    at = 0,
)

internal fun answerText(question: UiAskedQuestion, picked: Picked): String {
    val pickedLabels = question.options.map { it.label }.filter { it in picked.labels }
    val own = picked.own.trim()
    val said = if (own.isEmpty()) pickedLabels else pickedLabels + own
    return said.joinToString(", ")
}

internal fun answersOf(questions: List<UiAskedQuestion>, progress: Progress): List<String> =
    questions.mapIndexed { index, question ->
        answerText(question, progress.given.getOrElse(index) { NOTHING })
    }

internal fun nextOf(questions: List<UiAskedQuestion>, progress: Progress): Int {
    val answers = answersOf(questions, progress)
    for (index in answers.indices) {
        if (index > progress.at && answers[index] == "") return index
    }
    return questions.size
}

internal fun picked(questions: List<UiAskedQuestion>, progress: Progress, label: String): Progress {
    val several = questions.getOrNull(progress.at)?.several ?: false
    val given = progress.given.mapIndexed { index, current ->
        if (index != progress.at) {
            current
        } else {
            Picked(
                labels = when {
                    !several -> listOf(label)
                    label in current.labels -> current.labels.filter { it != label }
                    else -> current.labels + label
                },
                own = if (several) current.own else "",
            )
        }
    }
    return progress.copy(given = given)
}

internal fun written(questions: List<UiAskedQuestion>, progress: Progress, own: String): Progress {
    val several = questions.getOrNull(progress.at)?.several ?: false
    val given = progress.given.mapIndexed { index, current ->
        if (index != progress.at) {
            current
        } else {
            Picked(
                labels = if (several || own.trim().isEmpty()) current.labels else emptyList(),
                own = own,
            )
        }
    }
    return progress.copy(given = given)
}

internal fun pickedIn(question: UiAskedQuestion, answer: String): Picked {
    val labels = mutableListOf<String>()
    var own = answer
    for (option in question.options) {
        val label = option.label
        if (own == label) {
            labels.add(label)
            own = ""
        } else if (question.several) {
            val prefix = "$label, "
            if (own.startsWith(prefix)) {
                labels.add(label)
                own = own.removePrefix(prefix)
            }
        }
    }
    return Picked(labels, own)
}

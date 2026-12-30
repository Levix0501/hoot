import type { AskedQuestion } from '../../shared/chat-view'
import { answerText, type PickedAnswer } from '../../shared/conversation-parts'
import { unmarked } from './plain-markdown'

/** What stands behind the answer an agent would pick, in the languages of Hoot. */
const RECOMMENDED =
  /\s*[([（【](?:recommended|empfohlen|recomendad[ao]|recommandée?|consigliat[ao]|おすすめ|推奨|추천|권장|рекомендуется|önerilen|推荐|推薦|建议)[)\]）】]\s*$/i

/** An answer that an agent offers, as it shows: without that the agent would pick it, which it says behind some. */
export function offered(label: string): { text: string; isRecommended: boolean } {
  const text = label.replace(RECOMMENDED, '')
  return { text: unmarked(text), isRecommended: text !== label }
}

/** How far the user got with the questions an agent asks. */
export interface Progress {
  /** What was asked, by its id. */
  ask: number
  /** What they gave to each question so far. */
  given: readonly PickedAnswer[]
  /** The question that is open; past the last of several, where they give all their answers. */
  at: number
}

const NOTHING: PickedAnswer = { labels: [], own: '' }

/** Where the user starts, with what is picked already. */
export function begin(ask: number, questions: readonly AskedQuestion[]): Progress {
  const given = questions.map(({ current }) =>
    current === undefined ? NOTHING : { ...NOTHING, labels: [current] },
  )
  return { ask, given, at: 0 }
}

/** What the user answered to each question, empty where they did not. */
export function answersOf(questions: readonly AskedQuestion[], { given }: Progress): string[] {
  return questions.map((question, index) => answerText(question, given[index]!))
}

/** What comes after the question that is open: the next one without an answer, or else the place where all answers are given. */
export function nextOf(questions: readonly AskedQuestion[], progress: Progress): number {
  const answers = answersOf(questions, progress)
  const next = answers.findIndex((answer, index) => index > progress.at && answer === '')
  return next === -1 ? questions.length : next
}

/** Where the keys start as a question opens: at the answer the user picked, by its place, or at the first, or `null` for their own words. */
export function startOf({ options }: AskedQuestion, { labels, own }: PickedAnswer): number | null {
  const first = options.findIndex(({ label }) => labels.includes(label))
  return first === -1 && own.trim() !== '' ? null : Math.max(0, first)
}

/** Gives something to the question that is open. */
function give(
  { given, ...progress }: Progress,
  change: (before: PickedAnswer) => PickedAnswer,
): Progress {
  return {
    ...progress,
    given: given.map((each, index) => (index === progress.at ? change(each) : each)),
  }
}

/** Picks an answer of those the open question offers, or no longer, where several can be. */
export function picked(
  questions: readonly AskedQuestion[],
  progress: Progress,
  label: string,
): Progress {
  const { several } = questions[progress.at]!
  return give(progress, ({ labels, own }) => ({
    labels: !several
      ? [label]
      : labels.includes(label)
        ? labels.filter((each) => each !== label)
        : [...labels, label],
    // It takes a single answer, or any number of them.
    own: several ? own : '',
  }))
}

/** Takes in what the user writes as their own answer to the open question. */
export function written(
  questions: readonly AskedQuestion[],
  progress: Progress,
  own: string,
): Progress {
  const { several } = questions[progress.at]!
  return give(progress, ({ labels }) => ({
    labels: several || own.trim() === '' ? labels : [],
    own,
  }))
}

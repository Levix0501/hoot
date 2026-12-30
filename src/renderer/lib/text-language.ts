import type { Language } from '../../shared/i18n/languages'

/** The languages Hoot comes in, either Chinese as one: who reads the one reads the other. */
type TextLanguage = Exclude<Language, 'zh-CN' | 'zh-TW' | 'pt-BR'> | 'zh' | 'pt'

/** Words of each language in Latin letters that come up in nearly any text of it. */
const COMMON_WORDS: Readonly<Partial<Record<TextLanguage, string>>> = {
  en: 'a an and are as be but can do for from have i if in is it let me my need no not of on or should so that the then there they this to user was we what when will with you',
  de: 'aber als auch auf aus das dass dem den der die dies ein eine einen er es für hat ich im in ist kann mit muss nicht noch oder sie sind so und von war was wenn werden wie wir wird zu zum zur',
  es: 'al como con de debo del el en es esta este está hay la las lo los más me no o para pero por que qué se si sin su un una usuario voy y ya',
  fr: 'à au aux avec ce cette dans de des du elle en est et il je la le les mais ne nous on ou où par pas plus pour que qui sans se si son sur un une vous',
  it: 'al alla anche che chi come con da dal del della devo di e ed è gli ha ho i il in la le lo ma mi nel non o per più prima se si sono un una uno utente',
  pt: 'a ao as com como da das de do dos e é ela ele em está eu foi isso já mais mas na não no o os ou para pela pelo por preciso que se ser seu sua um uma usuário vou',
  tr: 'ama ben bir bu çok da daha de değil diye en gerekiyor gibi hem her için ile ise kadar ki kullanıcı mı mi ne o olan olarak önce şimdi sonra şu var ve veya ya yok',
}

const LATIN = Object.entries(COMMON_WORDS).map(
  ([language, words]) => [language as TextLanguage, new Set(words.split(' '))] as const,
)

/** What of an agent's text is in no language: code, addresses, paths, and the names of things in code. */
const CODE =
  /^(`{3,}|~{3,})[\s\S]*?(?:^\1|$(?![\s\S]))|`[^`]*`|\b\w+:\/\/\S+|[\w@~-]*[._/\\][\w./\\@~-]*\w|\b[a-z]+[A-Z]\w*/gm

/** How much of a text a letter of Chinese, or of Japanese's own, is of, beside a word of the others. */
const HAN = 1 / 1.5
const KANA = 1 / 3

/** How many of the letters of Chinese and Japanese are the latter's own at least in a text of that. */
const JAPANESE = 0.1

const count = (text: string, letters: RegExp): number => text.match(letters)?.length ?? 0

/** The language most of a text is in, by the letters it is written in and its words; `null` for one without any. */
export function textLanguage(text: string): TextLanguage | null {
  const said = text.replace(CODE, ' ').normalize('NFC')
  const words = said.toLowerCase().match(/\p{Script=Latin}+/gu) ?? []
  const [han, kana] = [count(said, /\p{Script=Han}/gu), count(said, /[\u3041-\u30ff]/g)]
  const isJapanese = kana > (han + kana) * JAPANESE
  const [most] = [
    [isJapanese ? 'ja' : 'zh', han * HAN + kana * KANA],
    ['ko', count(said, /\p{Script=Hangul}+/gu)],
    ['ru', count(said, /\p{Script=Cyrillic}+/gu)],
    ['en', words.length],
  ].toSorted(([, one], [, other]) => Number(other) - Number(one)) as [[TextLanguage, number]]
  if (most[1] === 0) return null
  if (most[0] !== 'en') return most[0]
  // Too short to tell, it is most often that.
  return LATIN.map(([language, common]) => ({
    language,
    known: words.filter((word) => common.has(word)).length,
  })).reduce((best, next) => (next.known > best.known ? next : best)).language
}

/** Whether a text is in another language than the interface. */
export function isForeign(text: string, language: Language): boolean {
  const written = textLanguage(text)
  return written !== null && written !== language.split('-')[0]
}

import { describe, expect, it } from 'vitest'
import { isForeign, textLanguage } from './text-language'

describe('textLanguage', () => {
  it('tells the languages Hoot comes in apart', () => {
    const texts = {
      en: 'Let me check how the button gets its color before I change it.',
      de: 'Ich schaue zuerst, wie die Farbe des Knopfs gesetzt wird, und ändere sie dann.',
      es: 'Voy a mirar cómo se define el color del botón antes de cambiarlo.',
      fr: 'Je regarde d’abord comment la couleur du bouton est définie avant de la changer.',
      it: 'Prima guardo come viene impostato il colore del pulsante, poi lo cambio.',
      pt: 'Vou ver como a cor do botão é definida antes de mudar isso.',
      tr: 'Değiştirmeden önce düğmenin renginin nasıl ayarlandığına bakıyorum, sonra bir test için çalıştırırım.',
      ru: 'Сначала посмотрю, как задаётся цвет кнопки, а потом поменяю его.',
      zh: '先看看按钮的颜色是怎么定的，再改。',
      ja: 'まずボタンの色がどう決まっているかを確認してから変更する。',
      ko: '먼저 버튼 색이 어떻게 정해지는지 보고 나서 바꾼다.',
    }
    expect(Object.values(texts).map(textLanguage)).toEqual(Object.keys(texts))
  })

  it('goes by what a text is written in, not by the code it names', () => {
    expect(
      textLanguage(
        '先看 src/components/button.tsx 里的 `const { variant } = props`，再看 buttonVariants 和 https://ui.example.com/docs/button：\n\n```ts\nexport const the = is(it, to, be)\n```',
      ),
    ).toBe('zh')
    expect(textLanguage('用户要 primary 和 secondary 两种，先改 primary。')).toBe('zh')
    expect(
      textLanguage('The user wrote "把按钮的颜色改一下", so I should find where the color is set.'),
    ).toBe('en')
    // A block of code that is not at its end yet.
    expect(textLanguage('先改这里：\n\n```ts\nthis is the end of it and so on')).toBe('zh')
  })

  it('takes a few words it does not know for English, and nothing for none', () => {
    expect(textLanguage('**Planning file edits**')).toBe('en')
    expect(textLanguage('`npm test` → 42 …')).toBeNull()
  })
})

describe('isForeign', () => {
  it('is what the user picked no interface for', () => {
    expect(isForeign('Let me look at the file first.', 'zh-CN')).toBe(true)
    expect(isForeign('Let me look at the file first.', 'en')).toBe(false)
    expect(isForeign('先看看这个文件。', 'en')).toBe(true)
    // Who reads the one Chinese reads the other.
    expect(isForeign('先看看这个文件。', 'zh-TW')).toBe(false)
    expect(isForeign('Vou ver o arquivo primeiro, para não errar.', 'pt-BR')).toBe(false)
    expect(isForeign('`npm test`', 'zh-CN')).toBe(false)
  })
})

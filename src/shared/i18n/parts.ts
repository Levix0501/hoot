/**
 * The parts of a message that holds more than text, such as a name in bold
 * or a command in a code font: a template whose values stay as they are
 * between the texts around them, for whoever shows the message to draw.
 */
export function parts<Values extends unknown[]>(
  texts: TemplateStringsArray,
  ...values: Values
): (string | Values[number])[] {
  return texts
    .flatMap((text, index): (string | Values[number])[] =>
      index < values.length ? [text, values[index]] : [text],
    )
    .filter((part) => part !== '')
}

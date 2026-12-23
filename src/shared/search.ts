/**
 * A text as searches compare it: in lowercase, with the i and the ı of
 * Turkish as one letter. Their capitals are İ and I, which lowercase alone
 * turns into an i with a dot of its own and into the other of the two, so
 * that `inceleme` would not find `İnceleme`, nor `ışık` find `Işık`.
 */
export function searchable(text: string): string {
  return text.toLowerCase().replace(/i\u0307|ı/g, 'i')
}

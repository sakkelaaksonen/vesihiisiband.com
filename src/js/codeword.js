/*
  Typed code words (the doomed cube's "iddqd"). Feed it every key; it
  remembers the last few letters typed.
*/

/**
 * Returns feed(key): true when the keys fed so far end with `word` (case
 * doesn't matter), then starts over. Only single characters count; other
 * keys (Shift, arrows...) are skipped without breaking the word.
 */
export function codeWord(word) {
  const target = word.toLowerCase();
  let typed = '';
  return (key) => {
    if (key.length !== 1) return false;
    typed = (typed + key.toLowerCase()).slice(-target.length);
    if (typed !== target) return false;
    typed = '';
    return true;
  };
}

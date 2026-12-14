/**
 * The key of a text in the French catalog as a bundle carries it.
 *
 * The catalog files are keyed by the English text, and so was the catalog in
 * the bundle: every English text was shipped twice, where t() is called and
 * as a catalog key (30 KB of content.js). A bundle now keys its catalog by
 * this short hash of the English text, and french() in i18n.ts looks a text
 * up by the same hash.
 *
 * FNV-1a over the UTF-16 units, 32 bits, written in base 36 (7 characters at
 * most, never a property of Object.prototype). scripts/i18n-catalog.ts
 * refuses a catalog in which two texts get the same key. A text without an
 * entry that shares a key with another text would read as that other text's
 * French: about one chance in four million per text, and t() is only given
 * texts of the catalog (tests/i18n-catalog.test.ts).
 */
export function catalogKey(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

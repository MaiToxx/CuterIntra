/**
 * The one way the project page helpers create a node: a tag, a class and,
 * when given, a text. Page-derived strings only ever go through textContent.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

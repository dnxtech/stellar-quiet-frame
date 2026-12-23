/** Small DOM helpers. Text is always set as text, never parsed as HTML. */

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
  element.append(...children);
  return element;
}

export const link = (href: string, text: string) =>
  el("a", { href, target: "_blank", rel: "noreferrer" }, text);

export const when = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

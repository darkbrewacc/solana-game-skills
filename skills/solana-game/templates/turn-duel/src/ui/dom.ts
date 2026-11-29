// Small DOM helpers. Text always goes in as textContent (never innerHTML), and nothing sets a
// style attribute in markup, so the page works under a strict content security policy.

type Child = Node | string | number | null | undefined | false;

export interface Props {
  readonly className?: string;
  readonly id?: string;
  readonly text?: string;
  /** Plain attributes. "style" and "on*" are refused. */
  readonly attrs?: Readonly<Record<string, string | number | boolean | null | undefined>>;
  readonly on?: { readonly [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void };
}

function setAttrs(el: Element, attrs: Props['attrs']): void {
  if (!attrs) return;
  for (const [name, value] of Object.entries(attrs)) {
    if (name === 'style' || name.startsWith('on')) throw new Error(`Refusing to set the ${name} attribute from code.`);
    if (value === null || value === undefined || value === false) el.removeAttribute(name);
    else el.setAttribute(name, value === true ? '' : String(value));
  }
}

function append(el: Element, children: readonly Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'string' || typeof child === 'number' ? String(child) : child);
  }
}

/** Creates an HTML element. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.className) el.className = props.className;
  if (props.id) el.id = props.id;
  if (props.text !== undefined) el.textContent = props.text;
  setAttrs(el, props.attrs);
  if (props.on) {
    for (const [type, handler] of Object.entries(props.on)) {
      if (handler) el.addEventListener(type, handler as EventListener);
    }
  }
  append(el, children);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Creates an SVG element. */
export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Props['attrs'] = {}, ...children: Child[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  setAttrs(el, attrs);
  append(el, children);
  return el;
}

/** Sets text only when it changed (keeps screen readers from re-reading unchanged text). */
export function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

export function show(el: HTMLElement, visible: boolean): void {
  el.hidden = !visible;
}

/** A button spec for syncButtons. */
export interface ButtonSpec {
  readonly key: string;
  readonly label: string;
  readonly kind?: 'primary' | 'secondary' | 'danger' | 'text';
  readonly disabled?: boolean;
  /** Extra words for screen readers when the label alone is not enough. */
  readonly describedBy?: string;
  readonly onClick: () => void;
}

/**
 * Makes `container` hold exactly these buttons, reusing existing ones by key so keyboard focus
 * stays on a button that is still there after a re-render.
 */
export function syncButtons(container: HTMLElement, specs: readonly ButtonSpec[]): void {
  const existing = new Map<string, HTMLButtonElement>();
  for (const child of Array.from(container.children)) {
    if (child instanceof HTMLButtonElement && child.dataset.key) existing.set(child.dataset.key, child);
  }
  const wanted: HTMLButtonElement[] = [];
  for (const spec of specs) {
    let button = existing.get(spec.key);
    if (!button) {
      button = h('button', { attrs: { type: 'button', 'data-key': spec.key } });
      button.addEventListener('click', () => {
        const handler = (button as HTMLButtonElement & { handler?: () => void }).handler;
        handler?.();
      });
    }
    (button as HTMLButtonElement & { handler?: () => void }).handler = spec.onClick;
    setText(button, spec.label);
    button.className = `button button--${spec.kind ?? 'secondary'}`;
    button.disabled = spec.disabled ?? false;
    if (spec.describedBy) button.setAttribute('aria-describedby', spec.describedBy);
    else button.removeAttribute('aria-describedby');
    wanted.push(button);
  }
  // Re-order without detaching the focused button when it can be avoided.
  wanted.forEach((button, index) => {
    if (container.children[index] !== button) container.insertBefore(button, container.children[index] ?? null);
  });
  while (container.children.length > wanted.length) container.lastElementChild?.remove();
}

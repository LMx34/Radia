// A small pretend browser page, enough for the real React to draw into and
// for a test to tap, type and press keys on (there's no DOM library here).
// Importing this file puts it in place (window, document, HTMLElement…), so
// import it before react-dom/client. It has:
// - elements with attributes, styles, text, selectors (tags, #id, .class,
//   [attribute="value"], and those inside each other), focus and scrolling;
// - events that travel down and back up the page, as in a browser;
// - text boxes, forms that can be reset, and audio that "plays" at once;
// - layout only where a test sets it (`box`): everything else is a phone's
//   screen, 390 by 800.
// Anything it doesn't know how to do throws, rather than guessing.
import type { Node as Outline } from "../admin/outline";

type Listener = { type: string; run: (event: PageEvent) => void; capture: boolean };
type ListenerObject = ((event: PageEvent) => void) | { handleEvent: (event: PageEvent) => void } | null;

export class PageEvent {
  readonly timeStamp = Date.now();
  target: PageTarget | null = null;
  currentTarget: PageTarget | null = null;
  defaultPrevented = false;
  stopped = false;
  bubbles: boolean;
  cancelable = true;
  [field: string]: unknown;
  constructor(
    readonly type: string,
    { bubbles = true, ...fields }: { bubbles?: boolean } & Record<string, unknown> = {},
  ) {
    this.bubbles = bubbles;
    Object.assign(this, fields);
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {
    this.stopped = true;
  }
  stopImmediatePropagation() {
    this.stopped = true;
  }
}

class PageTarget {
  private listeners: Listener[] = [];
  addEventListener(type: string, listener: ListenerObject, options?: boolean | { capture?: boolean }) {
    if (!listener) return;
    const capture = typeof options === "boolean" ? options : (options?.capture ?? false);
    const run = typeof listener === "function" ? listener : listener.handleEvent;
    if (this.listeners.some((one) => one.type === type && one.run === run && one.capture === capture)) return;
    this.listeners.push({ type, run, capture });
  }
  removeEventListener(type: string, listener: ListenerObject, options?: boolean | { capture?: boolean }) {
    const capture = typeof options === "boolean" ? options : (options?.capture ?? false);
    const run = typeof listener === "function" ? listener : listener?.handleEvent;
    this.listeners = this.listeners.filter((one) => !(one.type === type && one.run === run && one.capture === capture));
  }
  hear(event: PageEvent, capture: boolean) {
    for (const listener of [...this.listeners]) {
      if (listener.type !== event.type || listener.capture !== capture) continue;
      event.currentTarget = this;
      listener.run.call(this, event);
    }
  }
  // Down from the window to the target, then back up. Returns false if
  // something prevented what the browser would do next.
  dispatchEvent(event: PageEvent): boolean {
    event.target = this;
    const path: PageTarget[] = [];
    for (let at: PageNode | null = this instanceof PageNode ? this : null; at; at = at.parentNode) path.push(at);
    if (path.length === 0) path.push(this);
    if (path.at(-1) === page) path.push(view);
    const scope = globalThis as { event?: unknown };
    const outer = scope.event;
    scope.event = event;
    try {
      for (const target of path.toReversed()) {
        if (event.stopped) break;
        target.hear(event, true);
      }
      for (const target of event.bubbles ? path : path.slice(0, 1)) {
        if (event.stopped) break;
        target.hear(event, false);
      }
    } finally {
      scope.event = outer;
    }
    return !event.defaultPrevented;
  }
}

class PageNode extends PageTarget {
  childNodes: PageNode[] = [];
  parentNode: PageNode | null = null;
  constructor(
    readonly nodeType: number,
    readonly nodeName: string,
  ) {
    super();
  }
  get ownerDocument(): PageDocument | null {
    return this === (page as PageNode) ? null : page;
  }
  get parentElement(): PageElement | null {
    return this.parentNode instanceof PageElement ? this.parentNode : null;
  }
  get firstChild(): PageNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): PageNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  get nextSibling(): PageNode | null {
    const around = this.parentNode?.childNodes ?? [];
    return around[around.indexOf(this) + 1] ?? null;
  }
  get previousSibling(): PageNode | null {
    const around = this.parentNode?.childNodes ?? [];
    return around[around.indexOf(this) - 1] ?? null;
  }
  get isConnected() {
    return page.contains(this);
  }
  contains(other: PageNode | null): boolean {
    for (let at = other; at; at = at.parentNode) if (at === this) return true;
    return false;
  }
  insertBefore(child: PageNode, before: PageNode | null) {
    child.parentNode?.removeChild(child);
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    if (at < 0) throw new Error("Test set-up: insertBefore() next to something that isn't there.");
    this.childNodes.splice(at, 0, child);
    child.parentNode = this;
    return child;
  }
  appendChild(child: PageNode) {
    return this.insertBefore(child, null);
  }
  removeChild(child: PageNode) {
    const at = this.childNodes.indexOf(child);
    if (at < 0) throw new Error("Test set-up: removeChild() of something that isn't there.");
    // Whatever had the focus loses it when it's taken off the page.
    if (page.active && child.contains(page.active)) page.active = null;
    this.childNodes.splice(at, 1);
    child.parentNode = null;
    return child;
  }
  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join("");
  }
  set textContent(text: string) {
    for (const child of [...this.childNodes]) this.removeChild(child);
    if (text) this.appendChild(new PageText(text));
  }
  querySelectorAll(selector: string): PageElement[] {
    const found: PageElement[] = [];
    const look = (node: PageNode) => {
      for (const child of node.childNodes) {
        if (child instanceof PageElement && child.matches(selector)) found.push(child);
        look(child);
      }
    };
    look(this);
    return found;
  }
  querySelector(selector: string): PageElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class PageText extends PageNode {
  constructor(public nodeValue: string) {
    super(3, "#text");
  }
  get data() {
    return this.nodeValue;
  }
  get textContent() {
    return this.nodeValue;
  }
  set textContent(text: string) {
    this.nodeValue = text;
  }
}

// One step of a selector (`h2[tabindex]`) as tests an element has to pass.
function testsOf(step: string): ((element: PageElement) => boolean)[] {
  const pattern = /^(?:([a-zA-Z][\w-]*|\*)|#([\w-]+)|\.([\w-]+)|\[([\w:-]+)(?:=["']?([^"'\]]*)["']?)?\])/;
  const tests: ((element: PageElement) => boolean)[] = [];
  for (let rest = step; rest; ) {
    const match = pattern.exec(rest);
    if (!match) throw new Error(`Test set-up: the pretend page can't read the selector "${step}".`);
    const [whole, tag, id, className, attribute, value] = match;
    if (tag && tag !== "*") tests.push((element) => element.localName === tag.toLowerCase());
    if (id) tests.push((element) => element.id === id);
    if (className) tests.push((element) => element.classes.includes(className));
    if (attribute) tests.push((element) => element.hasAttribute(attribute) && (value === undefined || element.getAttribute(attribute) === value));
    rest = rest.slice(whole.length);
  }
  return tests;
}

const HTML = "http://www.w3.org/1999/xhtml";

export class PageElement extends PageNode {
  private attributes = new Map<string, string>();
  readonly style: Record<string, unknown>;
  scrollTop = 0;
  scrollLeft = 0;
  scrollHeight = 800;
  // Where it is on the screen, if a test says.
  box = { left: 0, top: 0, width: 390, height: 800 };
  // Every scrollTo() it was given.
  readonly scrolls: { top?: number; behavior?: string }[] = [];
  constructor(
    readonly localName: string,
    readonly namespaceURI: string = HTML,
  ) {
    super(1, namespaceURI === HTML ? localName.toUpperCase() : localName);
    const style = {};
    Object.defineProperty(style, "setProperty", {
      enumerable: false,
      value: (name: string, value: string) => void ((style as Record<string, unknown>)[name] = value),
    });
    this.style = style;
  }
  get tagName() {
    return this.nodeName;
  }
  private named(name: string) {
    return this.namespaceURI === HTML ? name.toLowerCase() : name;
  }
  getAttribute(name: string) {
    return this.attributes.get(this.named(name)) ?? null;
  }
  hasAttribute(name: string) {
    return this.attributes.has(this.named(name));
  }
  setAttribute(name: string, value: unknown) {
    this.attributes.set(this.named(name), String(value));
  }
  setAttributeNS(_namespace: string, name: string, value: unknown) {
    this.setAttribute(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(this.named(name));
  }
  get id() {
    return this.getAttribute("id") ?? "";
  }
  get classes() {
    return (this.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
  }
  matches(selector: string): boolean {
    return selector.split(",").some((one) => {
      const steps = one.trim().split(/\s+/).map(testsOf);
      const passes = (element: PageElement, step: number) => steps[step].every((test) => test(element));
      if (!passes(this, steps.length - 1)) return false;
      let step = steps.length - 2;
      for (let at = this.parentElement; at && step >= 0; at = at.parentElement) if (passes(at, step)) step -= 1;
      return step < 0;
    });
  }
  closest(selector: string): PageElement | null {
    return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
  }
  getBoundingClientRect() {
    const { left, top, width, height } = this.box;
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
  }
  scrollTo(to: { top?: number; behavior?: string } | number, top?: number) {
    const asked = typeof to === "number" ? { top } : to;
    this.scrolls.push(asked);
    this.scrollTop = asked.top ?? this.scrollTop;
  }
  // The element and everything in it, for comparing with an outline (see
  // ../admin/outline.ts).
  outline(): Outline {
    const attributes = Object.fromEntries(this.attributes);
    const classes = [...new Set(this.classes)].sort().join(" ");
    delete attributes.class;
    if (classes) attributes.class = classes;
    // What React writes on a form whose action is a function.
    if (attributes.action?.startsWith("javascript:throw")) attributes.action = "(a function)";
    const style = Object.entries(this.style)
      .filter(([, value]) => value !== "" && value !== null)
      .map(([name, value]) => `${name}: ${value}`)
      .sort()
      .join("; ");
    if (style) attributes.style = style;
    const children: Outline["children"] = [];
    const texts = this instanceof PageTextArea ? [new PageText(this.value)] : this.childNodes;
    for (const child of texts) {
      if (child instanceof PageElement) children.push(child.outline());
      else if (typeof children.at(-1) === "string") children[children.length - 1] += child.textContent;
      else if (child.textContent) children.push(child.textContent);
    }
    const sorted = Object.entries(attributes).sort(([one], [other]) => (one < other ? -1 : 1));
    return { tag: this.localName, attributes: Object.fromEntries(sorted), children };
  }
}

class PageHTMLElement extends PageElement {
  // The keyboard's focus, telling both elements as a browser does.
  focus() {
    if (page.active === this || !this.isConnected || this.hasAttribute("disabled")) return;
    page.active?.blur();
    page.active = this;
    this.dispatchEvent(new PageEvent("focus", { bubbles: false }));
    this.dispatchEvent(new PageEvent("focusin"));
  }
  blur() {
    if (page.active !== this) return;
    page.active = null;
    this.dispatchEvent(new PageEvent("blur", { bubbles: false }));
    this.dispatchEvent(new PageEvent("focusout"));
  }
}

class PageInput extends PageHTMLElement {
  private typed: string | null = null;
  selectionStart = 0;
  selectionEnd = 0;
  checked = false;
  defaultChecked = false;
  get type() {
    return this.getAttribute("type") ?? "text";
  }
  set type(type: string) {
    this.setAttribute("type", type);
  }
  get name() {
    return this.getAttribute("name") ?? "";
  }
  set name(name: string) {
    this.setAttribute("name", name);
  }
  get defaultValue() {
    return this.getAttribute("value") ?? "";
  }
  set defaultValue(value: string) {
    this.setAttribute("value", value);
  }
  get value() {
    return this.typed ?? this.defaultValue;
  }
  set value(value: string) {
    this.typed = value;
  }
  reset() {
    this.typed = null;
  }
}

class PageTextArea extends PageHTMLElement {
  private typed: string | null = null;
  selectionStart = 0;
  selectionEnd = 0;
  get name() {
    return this.getAttribute("name") ?? "";
  }
  get defaultValue() {
    return this.textContent;
  }
  set defaultValue(value: string) {
    this.textContent = value;
  }
  get value() {
    return this.typed ?? this.defaultValue;
  }
  set value(value: string) {
    this.typed = value;
  }
  reset() {
    this.typed = null;
  }
}

class PageForm extends PageHTMLElement {
  fields(): (PageInput | PageTextArea)[] {
    return this.querySelectorAll("input, textarea").filter((one) => one instanceof PageInput || one instanceof PageTextArea);
  }
  reset() {
    for (const field of this.fields()) field.reset();
  }
}

// Every audio element made so far, for asking what's playing.
export const sounds: PageMedia[] = [];

class PageMedia extends PageHTMLElement {
  static readonly HAVE_FUTURE_DATA = 3;
  paused = true;
  ended = false;
  muted = false;
  readyState = 0;
  currentTime = 0;
  duration = 30;
  preload = "none";
  constructor(name = "audio") {
    super(name);
    sounds.push(this);
  }
  get src() {
    return this.getAttribute("src") ?? "";
  }
  set src(src: string) {
    this.setAttribute("src", src);
  }
  async play() {
    this.paused = false;
    this.dispatchEvent(new PageEvent("playing", { bubbles: false }));
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.dispatchEvent(new PageEvent("pause", { bubbles: false }));
  }
  load() {}
}

class PageImage extends PageHTMLElement {
  constructor() {
    super("img");
  }
  get src() {
    return this.getAttribute("src") ?? "";
  }
  set src(src: string) {
    this.setAttribute("src", src);
  }
}

class PageFrame extends PageHTMLElement {}

class PageDocument extends PageNode {
  active: PageHTMLElement | null = null;
  readonly documentElement = new PageHTMLElement("html");
  readonly body = new PageHTMLElement("body");
  readonly visibilityState = "visible";
  readonly oninput = null; // React asks whether "input" events work here
  constructor() {
    super(9, "#document");
  }
  get defaultView() {
    return globalThis;
  }
  get activeElement() {
    return this.active ?? this.body;
  }
  getElementById(id: string) {
    return this.querySelectorAll(`[id="${id}"]`)[0] ?? null;
  }
  createTextNode(text: string) {
    return new PageText(text);
  }
  createElement(name: string): PageElement {
    if (name === "input") return new PageInput(name);
    if (name === "textarea") return new PageTextArea(name);
    if (name === "form") return new PageForm(name);
    if (name === "img") return new PageImage();
    if (name === "audio") return new PageMedia(name);
    return new PageHTMLElement(name);
  }
  createElementNS(namespace: string, name: string) {
    return new PageElement(name, namespace);
  }
}

// What a form would send: its named boxes, in order.
class PageFormData extends FormData {
  constructor(form?: PageForm) {
    super();
    for (const field of form?.fields() ?? []) if (field.name) this.append(field.name, field.value);
  }
}

// The size of an element changing, which a test announces with resized().
const observers = new Set<PageResizeObserver>();
class PageResizeObserver {
  readonly watched = new Set<PageElement>();
  constructor(readonly tell: () => void) {
    observers.add(this);
  }
  observe(element: PageElement) {
    this.watched.add(element);
  }
  unobserve(element: PageElement) {
    this.watched.delete(element);
  }
  disconnect() {
    observers.delete(this);
  }
}
export function resized(element: PageElement) {
  for (const observer of [...observers]) if (observer.watched.has(element)) observer.tell();
}

// What the phone or computer says about itself.
export const device = { touch: false, reducedMotion: false };

const kept = new Map<string, string>();
export const storage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, String(value)),
  removeItem: (key: string) => void kept.delete(key),
  clear: () => kept.clear(),
};

export const view = new PageTarget();
export const page: PageDocument = new PageDocument();
page.appendChild(page.documentElement);
page.documentElement.appendChild(page.body);

Object.assign(globalThis, {
  window: globalThis,
  document: page,
  localStorage: storage,
  addEventListener: view.addEventListener.bind(view),
  removeEventListener: view.removeEventListener.bind(view),
  Element: PageElement,
  HTMLElement: PageHTMLElement,
  HTMLInputElement: PageInput,
  HTMLTextAreaElement: PageTextArea,
  HTMLFormElement: PageForm,
  HTMLMediaElement: PageMedia,
  HTMLIFrameElement: PageFrame,
  Image: PageImage,
  Audio: PageMedia,
  FormData: PageFormData,
  ResizeObserver: PageResizeObserver,
  matchMedia: (query: string) => ({
    matches: query === "(pointer: coarse)" ? device.touch : query === "(prefers-reduced-motion: reduce)" ? device.reducedMotion : false,
    addEventListener() {},
    removeEventListener() {},
  }),
  requestAnimationFrame: (callback: (time: number) => void) => setTimeout(() => callback(Date.now()), 16),
  cancelAnimationFrame: (frame: ReturnType<typeof setTimeout>) => clearTimeout(frame),
});

// Typing in a box: what's in it becomes `value`, as one change.
export function write(field: PageElement, value: string) {
  if (!(field instanceof PageInput) && !(field instanceof PageTextArea)) throw new Error("Test set-up: that isn't a text box.");
  // React watches a box's own value, so this goes underneath, as typing does.
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
  field.dispatchEvent(new PageEvent("input"));
}

export const valueOf = (field: PageElement) => (field as PageInput | PageTextArea).value;

// A finger or mouse pressing an element and letting go. The press moves the
// focus to it (or, from anything that can't have it, away), unless
// `keepsFocus`, as some phones leave the keyboard up until the page puts it
// away. A disabled button hears nothing.
export function pressOn(element: PageElement, { x = 300, keepsFocus = false }: { x?: number; keepsFocus?: boolean } = {}) {
  const at = { clientX: x, clientY: 400, button: 0, pointerType: "touch", isPrimary: true };
  element.dispatchEvent(new PageEvent("pointerdown", at));
  if (!keepsFocus) {
    const focusable = element.closest("button, a, input, textarea, [tabindex]");
    if (focusable instanceof PageHTMLElement) focusable.focus();
    else page.active?.blur();
  }
  element.dispatchEvent(new PageEvent("pointerup", at));
  const button = element.closest("button");
  if (button?.hasAttribute("disabled")) return;
  const goAhead = element.dispatchEvent(new PageEvent("click", at));
  if (goAhead && button?.getAttribute("type") === "submit") button.closest("form")?.dispatchEvent(new PageEvent("submit"));
}

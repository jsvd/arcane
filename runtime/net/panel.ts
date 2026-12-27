import { linkTo, secretIn } from "./key.ts";
import type { Online, OnlineEnd } from "./online.ts";

/** What the panel says. */
export type PanelTexts = Readonly<{
  invite: string; askForCode: string; sendLink: string; copy: string; copied: string; share: string; tellCode: string;
  waiting: string; joining: string; enterCode: string; go: string; triesLeft: (tries: number) => string; cancel: string; again: string;
  ended: Readonly<Record<OnlineEnd, string>>;
}>;

export const ENGLISH: PanelTexts = {
  invite: "Play with a friend", askForCode: "Ask for a code too", sendLink: "Send this link to your friend", copy: "Copy link", copied: "Copied",
  share: "Share", tellCode: "Tell them this code", waiting: "The game begins when they open it", joining: "Looking for the game. Your friend has to have the page open",
  enterCode: "Your friend has a code for you", go: "Join", triesLeft: (tries) => `That was not it. ${tries} left`, cancel: "Cancel", again: "Back",
  ended: {
    code: "Too many wrong codes. This link is closed now", full: "Somebody else is playing there already", silent: "Nobody is there. Ask for a new link",
    gone: "The other player has left", failed: "This page cannot reach other players",
  },
};

export const PORTUGUESE: PanelTexts = {
  invite: "Jogar com um amigo", askForCode: "Pedir também um código", sendLink: "Envia esta ligação ao teu amigo", copy: "Copiar ligação", copied: "Copiado",
  share: "Partilhar", tellCode: "Diz-lhe este código", waiting: "O jogo começa quando ele a abrir", joining: "À procura do jogo. O teu amigo tem de ter a página aberta",
  enterCode: "O teu amigo tem um código para ti", go: "Entrar", triesLeft: (tries) => `Não é esse. Restam ${tries}`, cancel: "Cancelar", again: "Voltar",
  ended: {
    code: "Demasiados códigos errados. Esta ligação já não serve", full: "Já está outra pessoa a jogar", silent: "Não está ninguém. Pede uma ligação nova",
    gone: "O outro jogador saiu", failed: "Esta página não consegue chegar a outros jogadores",
  },
};

type Element = {
  id: string; textContent: string; value: string; hidden: boolean; className: string; checked: boolean; disabled: boolean;
  append(...children: (Element | string)[]): void; replaceChildren(...children: (Element | string)[]): void; remove(): void;
  setAttribute(name: string, value: string): void; addEventListener(name: string, run: (event: { preventDefault(): void }) => void): void; focus(): void; select(): void;
};
type Browser = {
  document: { createElement(name: string): Element; querySelector(what: string): Element | null; body: Element };
  location: { href: string; hash: string };
  navigator: { clipboard?: { writeText(text: string): Promise<void> }; share?: (what: { url: string }) => Promise<void>; canShare?: (what: { url: string }) => boolean };
};

const STYLE = `
.arcane-lobby { position: absolute; inset: auto 0 12px 0; margin: auto; width: min(420px, 100% - 24px); max-height: calc(100% - 24px); overflow: auto; box-sizing: border-box; z-index: 10;
  padding: 18px; border-radius: 16px; background: var(--lobby-ground, #14161fee); color: var(--lobby-ink, #f4f1ea); font: 17px/1.4 system-ui, sans-serif; display: grid; gap: 12px; touch-action: manipulation; }
.arcane-lobby[hidden] { display: none; }
.arcane-lobby p { margin: 0; text-align: center; }
.arcane-lobby b { display: block; font-size: 40px; letter-spacing: .2em; text-indent: .2em; line-height: 1.2; }
.arcane-lobby input:not([type=checkbox]) { font: inherit; width: 100%; box-sizing: border-box; min-height: 44px; padding: 8px 12px; border-radius: 10px; border: 1px solid #7a7f94; background: #0006; color: inherit; text-align: center; user-select: text; -webkit-user-select: text; }
.arcane-lobby button { font: inherit; font-weight: 600; min-height: 48px; flex: 1; border: 0; border-radius: 10px; padding: 8px 14px; background: var(--lobby-button, #f2b53c); color: var(--lobby-button-ink, #201500); cursor: pointer; }
.arcane-lobby button.quiet { background: #ffffff22; color: inherit; font-weight: 500; }
.arcane-lobby :focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
.arcane-lobby div { display: flex; gap: 10px; }
.arcane-lobby label { display: flex; gap: 10px; align-items: center; justify-content: center; min-height: 44px; cursor: pointer; }
.arcane-lobby label input { width: 22px; height: 22px; }
/* While somebody plays alone, it leaves as much of the picture as it can */
.arcane-lobby.off { inset: 12px 0 auto 0; width: fit-content; padding: 8px; display: flex; flex-wrap: wrap; justify-content: center; font-size: 16px; }
.arcane-lobby.off label { padding-inline: 8px; }
@media (max-height: 440px) {
  .arcane-lobby { padding: 12px; gap: 8px; font-size: 16px; }
  .arcane-lobby b { font-size: 28px; }
  .arcane-lobby input:not([type=checkbox]), .arcane-lobby button { min-height: 44px; padding-block: 4px; }
}`;

/**
 * A panel over the game for everything before and after it: opening a lobby, sending the link, the code, and what went wrong.
 * It is made of real buttons and fields, because only those can copy a link or bring up the keyboard of a phone. If the page was
 * opened with the link of a lobby, it goes there at once.
 *
 * @param options.setup - Asked when somebody opens a lobby: what the game begins with, such as a level and a seed.
 * @param options.address - The address that friends open. Default: that of this page. A page inside of another one, as on claude.ai,
 *   does not know its own.
 * @returns `update`, to call in every frame, and `remove`.
 */
export function lobbyPanel<S, I, Setup>(online: Online<S, I, Setup>, options: Readonly<{
  setup: () => Setup; address?: string; texts?: PanelTexts;
}>): { update(): void; remove(): void } {
  const { document, location, navigator } = globalThis as unknown as Browser;
  const { setup, texts = ENGLISH, address = location.href } = options;
  const make = (name: string, more: Partial<Element> = {}, ...children: (Element | string)[]) => {
    const element = Object.assign(document.createElement(name), more);
    element.append(...children);
    return element;
  };
  const button = (text: string, run: () => void, quiet = false) => {
    const element = make("button", { textContent: text, className: quiet ? "quiet" : "" });
    element.addEventListener("click", run);
    return element;
  };
  const panel = make("section", { className: "arcane-lobby" });
  panel.setAttribute("aria-live", "polite");
  const style = make("style", { textContent: STYLE });
  // Beside the buttons of a phone, and not over them
  (document.querySelector("main") ?? document.body).append(style, panel);

  let shown = "";
  let withCode = false;
  const visited = secretIn(location.hash);
  if (visited) online.enter(visited);

  const views: Record<Exclude<Online<S, I, Setup>["phase"], "playing">, () => (Element | string)[]> = {
    off: () => {
      const check = make("input", { checked: withCode });
      check.setAttribute("type", "checkbox");
      check.checked = withCode;
      check.addEventListener("change", () => { withCode = check.checked; });
      return [make("div", {}, button(texts.invite, () => online.open(setup(), { code: withCode }))), make("label", {}, check, texts.askForCode)];
    },
    waiting: () => {
      const link = linkTo(address, online.secret!);
      const field = make("input", { value: link });
      field.setAttribute("readonly", "");
      field.setAttribute("aria-label", texts.sendLink);
      field.addEventListener("focus", () => field.select());
      const copy = button(texts.copy, () => {
        const done = () => { copy.textContent = texts.copied; };
        // Without the right to copy, the text is selected, and the phone offers to
        (navigator.clipboard?.writeText(link) ?? Promise.reject()).then(done, () => field.focus());
      });
      const buttons = navigator.canShare?.({ url: link }) ? [copy, button(texts.share, () => { navigator.share!({ url: link }).catch(() => {}); })] : [copy];
      return [
        make("p", { textContent: texts.sendLink }), field, make("div", {}, ...buttons),
        ...(online.code ? [make("p", {}, texts.tellCode, make("b", { textContent: online.code }))] : []),
        make("p", { textContent: texts.waiting }), make("div", {}, button(texts.cancel, () => online.leave(), true)),
      ];
    },
    joining: () => [make("p", { textContent: texts.joining }), make("div", {}, button(texts.cancel, () => online.leave(), true))],
    code: () => {
      const field = make("input");
      for (const [name, value] of [["inputmode", "numeric"], ["autocomplete", "off"], ["maxlength", "4"], ["aria-label", texts.enterCode]]) field.setAttribute(name, value);
      const form = make("form", {}, field);
      const enter = () => { if (field.value.trim()) online.tell(field.value.trim()); };
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        enter();
      });
      return [
        make("p", { textContent: texts.enterCode }), ...(online.tries < 5 ? [make("p", { textContent: texts.triesLeft(online.tries) })] : []), form,
        make("div", {}, button(texts.cancel, () => online.leave(), true), button(texts.go, enter)),
      ];
    },
    ended: () => [
      make("p", { textContent: texts.ended[online.why!] }), ...(online.error ? [make("p", { textContent: online.error })] : []),
      make("div", {}, button(texts.again, () => online.leave())),
    ],
  };

  return {
    update() {
      const { phase, tries, secret, code, why } = online;
      const now = [phase, tries, secret, code, why].join();
      if (now === shown) return;
      shown = now;
      panel.hidden = phase === "playing";
      panel.className = `arcane-lobby ${phase}`;
      panel.replaceChildren(...(phase === "playing" ? [] : views[phase]()));
    },
    remove() {
      panel.remove();
      style.remove();
    },
  };
}

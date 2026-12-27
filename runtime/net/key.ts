/** What a link of a lobby holds, and how messages are closed so that only those with the link and the code can read them. */

/** The part of the browser that this uses. It is there on https and on localhost. */
type Subtle = {
  digest(name: "SHA-256", data: Uint8Array): Promise<ArrayBuffer>;
  importKey(format: "raw", data: Uint8Array, name: "PBKDF2", extractable: false, uses: ["deriveKey"]): Promise<unknown>;
  deriveKey(how: object, from: unknown, to: object, extractable: false, uses: string[]): Promise<unknown>;
  encrypt(how: { name: "AES-GCM"; iv: Uint8Array }, key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
  decrypt(how: { name: "AES-GCM"; iv: Uint8Array }, key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
};
type Page = {
  crypto?: { subtle?: Subtle; getRandomValues(into: Uint8Array): Uint8Array };
  TextEncoder: new () => { encode(text: string): Uint8Array };
  TextDecoder: new () => { decode(data: ArrayBuffer): string };
  btoa(text: string): string;
  atob(text: string): string;
};
const page = globalThis as unknown as Page;

/** Letters that nobody confuses when they are read aloud. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const PREFIX = "join-";

/** A name for a lobby that nobody can guess: 26 letters out of 31, more than 128 bits. */
export function makeSecret(): string {
  return randomLetters(26, LETTERS);
}

/** Four digits, to tell a friend in another way than the link. */
export function makeCode(): string {
  return randomLetters(4, "0123456789");
}

function randomLetters(count: number, letters: string): string {
  let text = "";
  while (text.length < count) {
    // Leave out the values that would make the first letters more likely
    for (const value of page.crypto!.getRandomValues(new Uint8Array(count))) {
      if (value < 256 - (256 % letters.length) && text.length < count) text += letters[value % letters.length];
    }
  }
  return text;
}

/** The address that opens a lobby. A browser does not send what is after `#` to the server of the page. */
export function linkTo(address: string, secret: string): string {
  return `${address.split("#")[0]}#${PREFIX}${secret}`;
}

/** The secret in an address or after its `#`. Null if there is none. */
export function secretIn(address: string): string | null {
  const [, secret] = /#?join-([a-z2-9]{26})$/.exec(address) ?? [];
  return secret ?? null;
}

/** Closes and opens messages. */
export type Seal = Readonly<{
  close(value: unknown): Promise<string>;
  /** Null if somebody else closed it, or if it was changed. */
  open(text: string): Promise<unknown>;
}>;

/** What a meeting point is told, from which nobody can find the secret. */
export async function roomOf(secret: string): Promise<string> {
  const bytes = new Uint8Array(await subtle().digest("SHA-256", encode(`arcane room ${secret}`)));
  return [...bytes.subarray(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createSeal(secret: string, code = ""): Promise<Seal> {
  const from = await subtle().importKey("raw", encode(`${secret} ${code}`), "PBKDF2", false, ["deriveKey"]);
  const key = await subtle().deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: encode("arcane lobby 1"), iterations: 100_000 }, from,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return {
    async close(value) {
      const iv = page.crypto!.getRandomValues(new Uint8Array(12));
      const closed = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, key, encode(JSON.stringify(value))));
      let text = "";
      for (const byte of iv) text += String.fromCharCode(byte);
      for (const byte of closed) text += String.fromCharCode(byte);
      return page.btoa(text);
    },
    async open(text) {
      try {
        const bytes = Uint8Array.from(page.atob(text), (letter) => letter.charCodeAt(0));
        const data = await subtle().decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
        return JSON.parse(new page.TextDecoder().decode(data));
      } catch {
        return null;
      }
    },
  };
}

function subtle(): Subtle {
  const own = page.crypto?.subtle;
  if (!own) throw new Error("A lobby needs a page with https, or localhost");
  return own;
}

const encode = (text: string) => new page.TextEncoder().encode(text);

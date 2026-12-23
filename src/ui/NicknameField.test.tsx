import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { ApiReply } from "../globalStats/apiClient";
import { NicknameField } from "./NicknameField";

const dom = new JSDOM('<!doctype html><html lang="sv"><body></body></html>', {
  url: "https://akle.example/",
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
// Imported only now: react-dom checks for a DOM once, when it loads, to pick its event handling.
const { createRoot } = await import("react-dom/client");
afterAll(() => {
  for (const name of ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]) {
    Reflect.deleteProperty(globalThis, name);
  }
});

let mounted: Root | undefined;
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = undefined;
  document.body.innerHTML = "";
});

/** Suggestions handed out in turn, so a test knows each one. */
function suggestionsOf(...names: string[]) {
  let next = 0;
  return () => names[next++ % names.length];
}

type Calls = { saved: string[]; cleared: number; changed: number };

async function mountField({
  nickname = null,
  save = async (name: string): Promise<ApiReply<string>> => ({ kind: "ok", value: name }),
  clear = async (): Promise<ApiReply<void>> => ({ kind: "ok", value: undefined }),
  suggest = suggestionsOf("NyfikenFjällräv42", "SnabbÄlg7"),
}: {
  nickname?: string | null;
  save?: (name: string) => Promise<ApiReply<string>>;
  clear?: () => Promise<ApiReply<void>>;
  suggest?: () => string;
} = {}) {
  const calls: Calls = { saved: [], cleared: 0, changed: 0 };
  const container = document.createElement("div");
  document.body.append(container);
  mounted = createRoot(container);
  await act(async () =>
    mounted?.render(
      <NicknameField
        nickname={nickname}
        onSave={(name) => {
          calls.saved.push(name);
          return save(name);
        }}
        onClear={() => {
          calls.cleared += 1;
          return clear();
        }}
        onChanged={() => {
          calls.changed += 1;
        }}
        suggest={suggest}
      />,
    ),
  );
  return { container, calls };
}

function buttonNamed(container: HTMLElement, name: string): HTMLButtonElement {
  const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name,
  );
  if (!button) throw new Error(`No button named ${name}`);
  return button;
}

const hasButton = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll("button")].some(
    (button) => (button.getAttribute("aria-label") ?? button.textContent?.trim()) === name,
  );

async function click(element: HTMLElement) {
  await act(async () => element.click());
}

const nicknameInput = (container: HTMLElement) =>
  container.querySelector<HTMLInputElement>("input[name=nickname]")!;

async function type(container: HTMLElement, text: string) {
  const input = nicknameInput(container);
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value");
  await act(async () => {
    setValue?.set?.call(input, text);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}

const alertText = (container: HTMLElement) =>
  container.querySelector('[role="alert"]')?.textContent ?? null;

describe("the Smeknamn line", () => {
  test("says the player shows as Anonym, offering Välj smeknamn", async () => {
    const { container } = await mountField();

    expect(container.textContent).toBe("Du syns som Anonym. Välj smeknamn för att synas med namn.");
    expect(container.querySelector("strong")?.textContent).toBe("Anonym");
  });

  test("says the saved name, offering Ändra smeknamn", async () => {
    const { container } = await mountField({ nickname: "Snabb Älg" });

    expect(container.textContent).toBe("Du syns som Snabb Älg. Ändra smeknamn");
    expect(container.querySelector("strong")?.textContent).toBe("Snabb Älg");
  });
});

describe("the Smeknamn form", () => {
  test("opens pre-filled with a suggestion, focused, without Rensa, and Slumpa re-rolls it", async () => {
    const { container, calls } = await mountField();

    await click(buttonNamed(container, "Välj smeknamn"));

    const input = nicknameInput(container);
    expect(input.value).toBe("NyfikenFjällräv42");
    expect(document.activeElement).toBe(input);
    expect(container.querySelector("label")?.textContent).toBe("Smeknamn");
    expect(container.textContent).toContain(
      "Smeknamnet syns vid alla dina resultat på topplistorna, för alla som har gått med.",
    );
    expect(hasButton(container, "Rensa")).toBe(false);

    await click(buttonNamed(container, "Slumpa"));

    expect(nicknameInput(container).value).toBe("SnabbÄlg7");
    expect(calls).toEqual({ saved: [], cleared: 0, changed: 0 });
  });

  test("opens with the saved name, and offers Rensa", async () => {
    const { container } = await mountField({ nickname: "Snabb Älg" });

    await click(buttonNamed(container, "Ändra smeknamn"));

    expect(nicknameInput(container).value).toBe("Snabb Älg");
    expect(hasButton(container, "Rensa")).toBe(true);
  });

  test("Avbryt closes it without sending, focus back on the line's button", async () => {
    const { container, calls } = await mountField();
    await click(buttonNamed(container, "Välj smeknamn"));

    await click(buttonNamed(container, "Avbryt"));

    expect(nicknameInput(container)).toBeNull();
    expect(document.activeElement).toBe(buttonNamed(container, "Välj smeknamn"));
    expect(calls).toEqual({ saved: [], cleared: 0, changed: 0 });
  });

  test.each([
    ["a", "Smeknamnet behöver minst 2 tecken."],
    ["x".repeat(25), "Smeknamnet får vara högst 24 tecken."],
    ["Älg<3", "Smeknamnet får inte innehålla ”<”."],
  ])("refuses %p before sending, saying why", async (typed, message) => {
    const { container, calls } = await mountField();
    await click(buttonNamed(container, "Välj smeknamn"));
    await type(container, typed);

    await click(buttonNamed(container, "Spara"));

    expect(alertText(container)).toBe(message);
    expect(nicknameInput(container).getAttribute("aria-invalid")).toBe("true");
    expect(calls.saved).toEqual([]);
  });

  test("Spara sends the cleaned name, with every button off until answered, then reports the change", async () => {
    let answer: (reply: ApiReply<string>) => void = () => {};
    const { container, calls } = await mountField({
      save: () => new Promise((resolve) => (answer = resolve)),
    });
    await click(buttonNamed(container, "Välj smeknamn"));
    await type(container, "  Snabb   Älg ");

    await click(buttonNamed(container, "Spara"));

    expect(calls.saved).toEqual(["Snabb Älg"]);
    for (const name of ["Slumpa", "Spara", "Avbryt"]) {
      expect(buttonNamed(container, name).disabled).toBe(true);
    }
    await act(async () => answer({ kind: "ok", value: "Snabb Älg" }));
    expect(calls.changed).toBe(1);
  });

  test("a name taken as a username is refused as the name's own fault, back in the field", async () => {
    const { container, calls } = await mountField({
      save: async () => ({ kind: "refused", status: 409 }),
    });
    await click(buttonNamed(container, "Välj smeknamn"));

    await click(buttonNamed(container, "Spara"));

    expect(alertText(container)).toBe("Namnet är upptaget. Välj ett annat.");
    expect(nicknameInput(container).getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(nicknameInput(container));
    expect(calls.changed).toBe(0);
  });

  test.each([
    [
      { kind: "refused", status: 422 } as const,
      "Det smeknamnet går inte att använda. Välj ett annat.",
    ],
    [{ kind: "network-error" } as const, "Smeknamnet kunde inte sparas just nu. Försök igen."],
    [
      { kind: "retry-later", status: 503 } as const,
      "Smeknamnet kunde inte sparas just nu. Försök igen.",
    ],
  ])("a refused or failed save keeps the form open, saying so", async (reply, message) => {
    const { container, calls } = await mountField({ save: async () => reply });
    await click(buttonNamed(container, "Välj smeknamn"));

    await click(buttonNamed(container, "Spara"));

    expect(alertText(container)).toBe(message);
    expect(nicknameInput(container).value).toBe("NyfikenFjällräv42");
    expect(buttonNamed(container, "Spara").disabled).toBe(false);
    expect(calls.changed).toBe(0);
  });

  test("Rensa clears the name and reports the change; a failure says so", async () => {
    const cleared = await mountField({ nickname: "Snabb Älg" });
    await click(buttonNamed(cleared.container, "Ändra smeknamn"));
    await click(buttonNamed(cleared.container, "Rensa"));
    expect(cleared.calls).toEqual({ saved: [], cleared: 1, changed: 1 });
    act(() => mounted?.unmount());

    const failed = await mountField({
      nickname: "Snabb Älg",
      clear: async () => ({ kind: "network-error" }),
    });
    await click(buttonNamed(failed.container, "Ändra smeknamn"));
    await click(buttonNamed(failed.container, "Rensa"));
    expect(alertText(failed.container)).toBe("Smeknamnet kunde inte rensas just nu. Försök igen.");
    expect(failed.calls.changed).toBe(0);
  });
});

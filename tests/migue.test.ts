// Pruebas de lo que comparten los chats de Migue (server/lib/migue.ts).
// Correr con: bun test
import { describe, expect, test } from "bun:test";
import { MIGUE_DEFAULT_MODEL, MIGUE_NO_REPLY, migueOptions, migueReply } from "../server/lib/migue";

const data = (content: unknown) => ({ choices: [{ message: { content } }] });

describe("lo que se manda según el modelo", () => {
  test("Claude: sin razonamiento y sin temperature (no la acepta)", () => {
    for (const m of [MIGUE_DEFAULT_MODEL, "~anthropic/claude-haiku-latest"]) {
      expect(migueOptions(m, 0.3)).toEqual({ reasoning: { effort: "none" } });
    }
  });
  test("otros modelos: como antes, con temperature", () => {
    expect(migueOptions("openai/gpt-4o-mini", 0.3)).toEqual({ temperature: 0.3 });
  });
});

describe("la respuesta de Migue", () => {
  test("el texto, sin espacios de más", () => {
    expect(migueReply(data(" ¡Hola! \n"))).toBe("¡Hola!");
  });
  test("vacía, nula o sin la forma esperada: el aviso, nunca un globo en blanco", () => {
    for (const d of [
      data(""),
      data("  \n"),
      data(null),
      data(undefined),
      { choices: [] },
      {},
      null,
    ]) {
      expect(migueReply(d)).toBe(MIGUE_NO_REPLY);
    }
  });
});

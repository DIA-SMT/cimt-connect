// Migue — lo que comparten el chat del sitio y del portal (server/api/chat.ts)
// y el del equipo (server/api/staff-chat.ts). Los ejercicios con IA van aparte:
// tienen su propio modelo (draftModel, src/lib/aiDraftRules.ts).

// Si OPENROUTER_MODEL está cargada, vale esa
export const MIGUE_DEFAULT_MODEL = "anthropic/claude-haiku-5.5";

// Lo que cambia según el modelo. Claude no acepta temperature, y razona de
// fábrica: eso gasta del mismo max_tokens que la respuesta, que podría llegar
// cortada o vacía. El resto (por si se vuelve a gpt-4o-mini) sigue igual.
export function migueOptions(model: string, temperature: number) {
  return /^~?anthropic\//.test(model) ? { reasoning: { effort: "none" } } : { temperature };
}

export const MIGUE_NO_REPLY = "Lo siento, no pude procesar tu consulta. Intentá de nuevo.";

// El texto de la respuesta. Vacío (se cortó o el modelo se negó) también es "sin respuesta"
export function migueReply(data: unknown): string {
  const content = (data as { choices?: { message?: { content?: unknown } }[] } | null)?.choices?.[0]
    ?.message?.content;
  return (typeof content === "string" && content.trim()) || MIGUE_NO_REPLY;
}

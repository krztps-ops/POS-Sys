const api = (env, method) => `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`;

async function tg(env, method, body, retry = true) {
  const res = await fetch(api(env, method), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!j.ok) {
    if (j.error_code === 429 && retry) {
      const wait = (j.parameters?.retry_after || 1) * 1000;
      await new Promise((r) => setTimeout(r, Math.min(wait, 5000)));
      return tg(env, method, body, false);
    }
    console.error("telegram", method, j.error_code, j.description);
  }
  return j;
}

// Divide en bloques <= limit (4096 es el máximo de Telegram), cortando en párrafo/línea/espacio.
export function splitMessage(text, limit = 4000) {
  const out = [];
  let rest = String(text);
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n\n", limit);
    if (cut < limit * 0.5) cut = rest.lastIndexOf("\n", limit);
    if (cut < limit * 0.5) cut = rest.lastIndexOf(" ", limit);
    if (cut < limit * 0.5) cut = limit;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

// Texto plano (sin parse_mode) para evitar errores de Markdown/HTML en respuestas de modelos.
export async function sendLong(env, chatId, text) {
  const parts = splitMessage(text || "(vacío)");
  for (let i = 0; i < parts.length; i++) {
    const tag = parts.length > 1 ? `(${i + 1}/${parts.length})\n` : "";
    await tg(env, "sendMessage", {
      chat_id: chatId,
      text: tag + parts[i],
      disable_web_page_preview: true,
    });
  }
}

export const sendTyping = (env, chatId) =>
  tg(env, "sendChatAction", { chat_id: chatId, action: "typing" });

export const deleteMessage = (env, chatId, messageId) =>
  tg(env, "deleteMessage", { chat_id: chatId, message_id: messageId });

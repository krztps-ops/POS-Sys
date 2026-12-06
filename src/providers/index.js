// Adaptadores: openai (compatible), gemini, anthropic. Cada entrada = 1 modelo.
export class ProviderError extends Error {
  constructor(message, { status = 0, retryAfter = 0, timeout = false } = {}) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    this.retryAfter = retryAfter;
    this.timeout = timeout;
  }
}

async function post(url, headers, body, timeoutMs) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    if (e.name === "AbortError") throw new ProviderError("timeout", { timeout: true });
    throw new ProviderError("red: " + e.message, { status: 0 });
  } finally {
    clearTimeout(t);
  }
  if (!res.ok) {
    const txt = (await res.text().catch(() => "")).slice(0, 200);
    const ra = Number(res.headers.get("retry-after")) || 0;
    throw new ProviderError(`HTTP ${res.status} ${txt}`, { status: res.status, retryAfter: ra });
  }
  try {
    return await res.json();
  } catch {
    throw new ProviderError("JSON inválido", { status: 502 });
  }
}

const trim = (u) => String(u).replace(/\/+$/, "");

const adapters = {
  async openai(e, { system, user, maxTokens, timeoutMs }) {
    const base = trim(e.url);
    const url = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
    const d = await post(
      url,
      { authorization: `Bearer ${e.apiKey}` },
      {
        model: e.model,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      },
      timeoutMs
    );
    return d?.choices?.[0]?.message?.content ?? "";
  },

  async gemini(e, { system, user, maxTokens, timeoutMs }) {
    const url = `${trim(e.url)}/models/${encodeURIComponent(e.model)}:generateContent`;
    const d = await post(
      url,
      { "x-goog-api-key": e.apiKey },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: maxTokens },
      },
      timeoutMs
    );
    const parts = d?.candidates?.[0]?.content?.parts ?? [];
    return parts.map((p) => p.text || "").join("");
  },

  async anthropic(e, { system, user, maxTokens, timeoutMs }) {
    const base = trim(e.url);
    const url = base.endsWith("/v1/messages") ? base : `${base}/v1/messages`;
    const d = await post(
      url,
      { "x-api-key": e.apiKey, "anthropic-version": "2023-06-01" },
      {
        model: e.model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
      },
      timeoutMs
    );
    return (d?.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("");
  },
};

export const PROVIDERS = Object.keys(adapters);

export async function callProvider(entry, { system, user, maxTokens = 1024, timeoutMs = 15000 }) {
  const fn = adapters[entry.provider];
  if (!fn) throw new ProviderError(`proveedor desconocido: ${entry.provider}`, { status: 400 });
  const text = String(await fn(entry, { system, user, maxTokens, timeoutMs })).trim();
  if (!text) throw new ProviderError("respuesta vacía", { status: 502 });
  return text;
}

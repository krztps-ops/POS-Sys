import { callProvider } from "../providers/index.js";
import { listPool, patchEntry, getLastId, setLastId } from "../state/poolStore.js";

const SYSTEM =
  "Eres un asistente técnico conciso y preciso. Responde en el idioma del usuario. " +
  "Si no sabes algo, dilo.";

const retryable = (e) => e.timeout || e.status === 0 || e.status === 429 || e.status >= 500;

async function registerFailure(env, entry, err) {
  const now = Date.now();
  await patchEntry(env, entry.id, (x) => {
    const failures = (x.failures || 0) + 1;
    const base = {
      ...x,
      failures,
      lastError: String(err.message).slice(0, 160),
      lastErrorAt: now,
    };
    if (err.status === 401 || err.status === 403) {
      return { ...base, enabled: false, cooldownUntil: 0 }; // clave inválida: pausa automática
    }
    if (retryable(err)) {
      const backoff = Math.min(60 * 2 ** Math.min(failures - 1, 4), 900) * 1000;
      return { ...base, cooldownUntil: now + Math.max(backoff, (err.retryAfter || 0) * 1000) };
    }
    return { ...base, cooldownUntil: now + 5 * 60 * 1000 }; // 400/404: probable config mala
  });
}

export async function runStandard(env, userText, { budgetMs = 26000 } = {}) {
  const start = Date.now();
  const pool = await listPool(env);
  if (!pool.length) throw new Error("El pool está vacío. Agrega una API con /addapi.");

  const last = await getLastId(env);
  const startIdx = pool.findIndex((e) => e.id === last) + 1; // sin cursor -> 0
  const errors = [];

  for (let i = 0; i < pool.length; i++) {
    const e = pool[(startIdx + i) % pool.length];
    if (!e.enabled || (e.cooldownUntil || 0) > Date.now()) continue;
    const remaining = budgetMs - (Date.now() - start);
    if (remaining < 3000) {
      errors.push("presupuesto de tiempo agotado");
      break;
    }
    try {
      const text = await callProvider(e, {
        system: SYSTEM,
        user: userText,
        maxTokens: 1200,
        timeoutMs: Math.min(remaining, 15000),
      });
      await Promise.all([
        setLastId(env, e.id),
        patchEntry(env, e.id, (x) => ({ ...x, failures: 0, lastError: null, lastUsed: Date.now() })),
      ]);
      return { text, entryId: e.id, model: e.model };
    } catch (err) {
      errors.push(`${e.id}: ${err.message}`);
      await registerFailure(env, e, err);
    }
  }
  throw new Error(
    "Ninguna API disponible (todas pausadas, enfriando o fallaron)." +
      (errors.length ? "\n" + errors.slice(0, 5).join("\n") : "")
  );
}

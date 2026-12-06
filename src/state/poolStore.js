// Estado en KV: una clave por entrada del pool (reduce pisadas entre escrituras).
const ENTRY = "pool:entry:";
const CURSOR = "pool:cursor";
const modeKey = (chatId) => `chat:${chatId}:mode`;

export const maskKey = (k = "") => (k.length <= 8 ? "****" : `${k.slice(0, 4)}…${k.slice(-4)}`);

export async function listPool(env) {
  const names = [];
  let cursor;
  do {
    const r = await env.POOL_KV.list({ prefix: ENTRY, cursor });
    names.push(...r.keys.map((k) => k.name));
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  const out = [];
  for (let i = 0; i < names.length; i += 100) {
    // get() por lotes (máx. 100 claves) cuenta como una sola operación
    const map = await env.POOL_KV.get(names.slice(i, i + 100), "json");
    for (const v of map.values()) if (v) out.push(v);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export const getEntry = (env, id) => env.POOL_KV.get(ENTRY + id, "json");

export async function putEntry(env, entry) {
  await env.POOL_KV.put(ENTRY + entry.id, JSON.stringify(entry));
}

export async function deleteEntry(env, id) {
  await env.POOL_KV.delete(ENTRY + id);
}

// Lee-modifica-escribe. Si la entrada fue borrada, no la resucita.
export async function patchEntry(env, id, fn) {
  const cur = await getEntry(env, id);
  if (!cur) return null;
  const next = fn(cur);
  await putEntry(env, next);
  return next;
}

export const getLastId = (env) => env.POOL_KV.get(CURSOR);
export const setLastId = (env, id) => env.POOL_KV.put(CURSOR, id);

export async function getMode(env, chatId) {
  return (await env.POOL_KV.get(modeKey(chatId))) || "estandar";
}
export const setMode = (env, chatId, mode) => env.POOL_KV.put(modeKey(chatId), mode);

// Deduplicación de updates (Telegram reintenta si tardamos en responder)
export async function seenUpdate(env, updateId) {
  const k = `upd:${updateId}`;
  if (await env.POOL_KV.get(k)) return true;
  await env.POOL_KV.put(k, "1", { expirationTtl: 300 });
  return false;
}

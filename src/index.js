import { sendLong, sendTyping, deleteMessage } from "./services/telegram.js";
import { runStandard } from "./services/router.js";
import { runAudit } from "./services/auditor.js";
import { PROVIDERS } from "./providers/index.js";
import {
  listPool, getEntry, putEntry, deleteEntry, patchEntry,
  getMode, setMode, seenUpdate, maskKey,
} from "./state/poolStore.js";

function safeEqual(a, b) {
  const x = new TextEncoder().encode(a || "");
  const y = new TextEncoder().encode(b || "");
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/") return new Response("ok");
    if (request.method !== "POST" || url.pathname !== "/webhook") {
      return new Response("not found", { status: 404 });
    }
    // 1) Secret token del webhook
    if (
      !env.TELEGRAM_WEBHOOK_SECRET ||
      !safeEqual(request.headers.get("X-Telegram-Bot-Api-Secret-Token"), env.TELEGRAM_WEBHOOK_SECRET)
    ) {
      return new Response("forbidden", { status: 403 });
    }
    let update;
    try { update = await request.json(); } catch { return new Response("bad request", { status: 400 }); }

    const msg = update.message;
    if (!msg || typeof msg.text !== "string") return new Response("ok");
    // 2) Solo el usuario autorizado, en chat privado. Nada llega a los modelos si no coincide.
    if (
      !env.ALLOWED_USER_ID ||
      String(msg.from?.id) !== String(env.ALLOWED_USER_ID) ||
      msg.chat?.type !== "private"
    ) return new Response("ok");

    // 3) Responder ya; procesar en segundo plano
    ctx.waitUntil(processUpdate(env, update.update_id, msg));
    return new Response("ok");
  },
};

const HELP = `Gestor privado de APIs de IA
/modo estandar | /modo auditoria
/audit <código o instrucción>  (auditoría puntual)
/apis
/addapi <id> <proveedor> <url> <model> <apiKey>
   proveedores: ${PROVIDERS.join(", ")}
/toggleapi <id>
/delapi <id>
Texto libre: usa el modo activo.`;

const norm = (s = "") => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

async function processUpdate(env, updateId, msg) {
  const chatId = msg.chat.id;
  try {
    if (updateId != null && (await seenUpdate(env, updateId))) return;
    await handle(env, chatId, msg);
  } catch (e) {
    console.error("handle error", e);
    await sendLong(env, chatId, "⚠️ " + (e?.message || "Error inesperado"));
  }
}

async function handle(env, chatId, msg) {
  const text = msg.text.trim();
  const m = text.match(/^\/([a-zA-Z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/);

  if (!m) return answerByMode(env, chatId, text);
  const cmd = m[1].toLowerCase();
  const args = (m[2] || "").trim();

  switch (cmd) {
    case "start":
    case "help":
      return sendLong(env, chatId, HELP);

    case "modo": {
      const a = norm(args);
      if (a.startsWith("audit")) { await setMode(env, chatId, "auditoria"); return sendLong(env, chatId, "Modo AUDITORÍA activo (manual). Usa /modo estandar para volver."); }
      if (a.startsWith("estandar") || a.startsWith("standard")) { await setMode(env, chatId, "estandar"); return sendLong(env, chatId, "Modo ESTÁNDAR activo (pool rotativo)."); }
      return sendLong(env, chatId, `Modo actual: ${await getMode(env, chatId)}\nUso: /modo estandar | /modo auditoria`);
    }

    case "audit": {
      if (!args) return sendLong(env, chatId, "Uso: /audit <código o instrucción>");
      await sendTyping(env, chatId);
      const r = await runAudit(env, args);
      return sendLong(env, chatId, `${r.text}\n\n— auditoría · ${r.model}`);
    }

    case "apis": {
      const pool = await listPool(env);
      const now = Date.now();
      const lines = pool.map((e) => {
        const estado = !e.enabled ? "pausada" : (e.cooldownUntil || 0) > now ? `enfriando (${Math.ceil((e.cooldownUntil - now) / 1000)}s)` : "activa";
        return `• ${e.id} | ${e.provider} | ${e.model} | ${estado} | ${maskKey(e.apiKey)}` + (e.lastError ? `\n   último error: ${e.lastError}` : "");
      });
      const aud = `Auditoría (fuera del pool): ${env.AUDIT_PROVIDER || "anthropic"} | ${env.AUDIT_MODEL || "(sin AUDIT_MODEL)"}`;
      return sendLong(env, chatId, (lines.length ? lines.join("\n") : "Pool vacío.") + "\n\n" + aud);
    }

    case "addapi": {
      const p = args.split(/\s+/);
      // Borra el mensaje con la clave, pase lo que pase con la validación
      if (p.length >= 5) await deleteMessage(env, chatId, msg.message_id);
      if (p.length !== 5) return sendLong(env, chatId, "Uso: /addapi <id> <proveedor> <url> <model> <apiKey>");
      const [id, provider, url, model, apiKey] = p;
      if (!/^[a-z0-9_-]{1,32}$/i.test(id)) return sendLong(env, chatId, "id inválido (a-z, 0-9, _ y -, máx. 32).");
      if (!PROVIDERS.includes(provider)) return sendLong(env, chatId, `Proveedor inválido. Usa: ${PROVIDERS.join(", ")}`);
      if (!/^https:\/\//.test(url)) return sendLong(env, chatId, "La URL debe empezar con https://");
      if (await getEntry(env, id)) return sendLong(env, chatId, `Ya existe '${id}'. Usa /delapi ${id} primero.`);
      await putEntry(env, { id, provider, url, model, apiKey, enabled: true, cooldownUntil: 0, failures: 0, lastError: null, createdAt: Date.now() });
      return sendLong(env, chatId, `✅ '${id}' agregada (${provider} · ${model} · ${maskKey(apiKey)}). Tu mensaje con la clave fue borrado.`);
    }

    case "toggleapi": {
      if (!args) return sendLong(env, chatId, "Uso: /toggleapi <id>");
      const e = await patchEntry(env, args, (x) => ({ ...x, enabled: !x.enabled, cooldownUntil: 0, failures: 0, lastError: x.enabled ? x.lastError : null }));
      return sendLong(env, chatId, e ? `'${e.id}' ahora está ${e.enabled ? "activa" : "pausada"}.` : `No existe '${args}'.`);
    }

    case "delapi": {
      if (!args) return sendLong(env, chatId, "Uso: /delapi <id>");
      if (!(await getEntry(env, args))) return sendLong(env, chatId, `No existe '${args}'.`);
      await deleteEntry(env, args);
      return sendLong(env, chatId, `🗑️ '${args}' eliminada.`);
    }

    default:
      return sendLong(env, chatId, "Comando desconocido.\n\n" + HELP);
  }
}

async function answerByMode(env, chatId, text) {
  await sendTyping(env, chatId);
  if ((await getMode(env, chatId)) === "auditoria") {
    const r = await runAudit(env, text);
    return sendLong(env, chatId, `${r.text}\n\n— auditoría · ${r.model}`);
  }
  const r = await runStandard(env, text);
  return sendLong(env, chatId, `${r.text}\n\n— ${r.entryId} · ${r.model}`);
}

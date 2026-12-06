import { callProvider } from "../providers/index.js";

export const AUDIT_PROMPT = `Eres un auditor senior de código (seguridad, correctitud, concurrencia, rendimiento y mantenibilidad).
Audita SOLO lo que se te entrega; no inventes archivos ni comportamiento no visible. Si falta contexto, dilo y limita la conclusión.
Formato de respuesta (en español):
1) Resumen (2-3 líneas) y veredicto: APROBADO / APROBADO CON CAMBIOS / RECHAZADO.
2) Hallazgos ordenados por severidad (CRÍTICO, ALTO, MEDIO, BAJO). Para cada uno:
   - Título
   - Evidencia: línea, fragmento o patrón concreto
   - Impacto: qué falla o qué riesgo real implica
   - Corrección: cambio concreto (código corregido breve)
3) Lo que está bien hecho (máx. 3 puntos, solo si es relevante).
4) Pruebas recomendadas para verificar las correcciones.
No suavices hallazgos reales ni rellenes con observaciones triviales. Si no hay problemas en una severidad, omítela.`;

export async function runAudit(env, userText) {
  if (!env.AUDIT_API_KEY) throw new Error("Falta el secreto AUDIT_API_KEY.");
  const entry = {
    id: "auditor",
    provider: env.AUDIT_PROVIDER || "anthropic",
    url: env.AUDIT_URL || "https://api.anthropic.com",
    model: env.AUDIT_MODEL,
    apiKey: env.AUDIT_API_KEY,
  };
  const text = await callProvider(entry, {
    system: AUDIT_PROMPT,
    user: userText,
    maxTokens: Number(env.AUDIT_MAX_TOKENS) || 1800,
    timeoutMs: 28000, // waitUntil admite ~30 s tras responder el webhook
  });
  return { text, model: entry.model };
}

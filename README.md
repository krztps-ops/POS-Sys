# Zidane

Gestor privado de APIs de IA en Cloudflare Workers, controlado por un bot de Telegram.
Worker: `pos-sys` -> https://pos-sys.krztps.workers.dev

Configuración editable: `wrangler.toml`. Reglas para asistentes: `CLAUDE.md`.

- Modo estándar: pool rotativo en KV (un modelo por entrada), cooldown y fallback.
- Modo auditoría: modelo fijo de alta precisión, solo bajo demanda.

## Comandos
/modo estandar | /modo auditoria · /audit <texto> · /apis ·
/addapi <id> <proveedor> <url> <model> <apiKey> · /toggleapi <id> · /delapi <id>

## Despliegue automático (GitHub Actions)
Cada push a `main` despliega y registra el webhook. Crea estos *secrets* en
GitHub: Settings -> Secrets and variables -> Actions:

| Secret | Qué es |
|---|---|
| CLOUDFLARE_API_TOKEN | Token de API con plantilla "Edit Cloudflare Workers" |
| CLOUDFLARE_ACCOUNT_ID | ID de tu cuenta (panel de Cloudflare) |
| TELEGRAM_BOT_TOKEN | Token de @BotFather |
| TELEGRAM_WEBHOOK_SECRET | Texto inventado: A-Z a-z 0-9 _ - |
| ALLOWED_USER_ID | Tu ID numérico (@userinfobot) |
| AUDIT_API_KEY | Clave de Anthropic para /audit |

El KV `POOL_KV` ya está creado y su id está en `wrangler.toml`.
No definas `routes` ni `custom_domain`: el Worker no debe tocar otros dominios ni Workers.

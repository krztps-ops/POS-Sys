# Guía para Claude

Bot de Telegram en un Cloudflare Worker. Cada push a `main` despliega solo
(`.github/workflows/deploy.yml`) en https://pos-sys.krztps.workers.dev

## Dónde cambiar cada cosa
- Nombre, URL, KV, proveedor y modelo de auditoría: `wrangler.toml`
- Comandos del bot: `src/index.js`
- Rotación y fallback: `src/services/router.js`
- Prompt de auditoría: `src/services/auditor.js`
- Proveedores de IA: `src/providers/index.js`

## Reglas
- El repo es público: nunca escribas claves ni tokens en archivos, commits o logs.
  Van en GitHub → Settings → Secrets and variables → Actions.
- No toques el Worker `kriztaps`, el dominio `kriztaps.com`, DNS ni rutas.
- No agregues `routes` ni `custom_domain`.
- Trabaja en una rama y pide confirmación antes de llevar cambios a `main`.
- Si cambias `name`, cambia también `WORKER_URL` y esta guía.

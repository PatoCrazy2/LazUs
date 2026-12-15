# Checklist de Primer Despliegue a Producción (LazUs)

Runbook operativo para el primer despliegue en Cloudflare Workers + Neon PostgreSQL + Cloudflare R2 (`$0/mes` free tier).

---

## 1. Base de datos Neon PostgreSQL — Migraciones hasta `0009` (4B.3)

Sigue el runbook `/db-migrate` apuntando a la conexión directa (non-pooled) de Neon:

1. **Verificar migraciones `0008_productive_namora.sql` y `0009_icy_starjammers.sql`:** `0008` crea la tabla `mural_photos` e índices de `(couple_id, month_key)` y `(couple_id, logical_date)`, y `0009` crea `couple_media_usage`, `maintenance_jobs_state` y añade `resource_id` a `idempotency_keys`, sin sentencias destructivas (`DROP TABLE`/`DROP COLUMN`).
2. **Aplicar todas las migraciones (`0000` → `0009`) contra Neon:**
   ```powershell
   $env:DATABASE_URL="postgresql://<user>:<pass>@<neon-direct-host>/neondb?sslmode=require"
   pnpm run db:migrate
   Remove-Item Env:DATABASE_URL
   ```
3. **Cargar catálogo inicial de prompts:**
   ```powershell
   $env:DATABASE_URL="postgresql://<user>:<pass>@<neon-direct-host>/neondb?sslmode=require"
   pnpm run db:seed
   Remove-Item Env:DATABASE_URL
   ```
4. **Verificar tabla de migraciones en Neon:** confirmar que existen 10 filas (`0000`–`0009`) en `drizzle.__drizzle_migrations` y que `mural_photos`, `monthly_collages`, `couple_media_usage` y `maintenance_jobs_state` existen.
5. **Configurar Cloudflare Hyperdrive:** crear el binding `HYPERDRIVE` apuntando a la conexión directa de Neon **con el caché de consultas desactivado (`--caching-disabled true`)** y agregarlo en `wrangler.jsonc` antes de desplegar. El modelo transaccional de LazUs (emparejamiento, Blind Reveal, sesiones y actividad diaria) exige consistencia *read-after-write*; mantener el query cache activo sirve lecturas vacías obsoletas tras un `INSERT`/`UPDATE`.
   ```powershell
   pnpm exec wrangler hyperdrive update <HYPERDRIVE_ID> --caching-disabled true
   ```

---

## 2. Cloudflare R2 privado (4A.1, 4A.3, 4B.2)

Sigue [`docs/r2-production-setup.md`](./r2-production-setup.md):
1. Crear bucket privado `lazus-media` (sin acceso público).
2. Editar `docs/r2-cors.json` con tu dominio final de producción y aplicar:
   ```powershell
   pnpm exec wrangler r2 bucket cors set lazus-media --file docs/r2-cors.json
   ```
3. Sincronizar los pesos del modelo de recorte (`isnet_quint8` + WASM) al bucket privado:
   ```powershell
   pnpm run segmentation:sync -- --remote
   ```

---

## 3. Secretos y variables de Cloudflare Workers (4B.4)

### Secretos obligatorios (`pnpm exec wrangler secret put <NOMBRE>`)

| Secreto | Propósito |
| :--- | :--- |
| `DATABASE_URL` | Fallback de conexión PostgreSQL (si no se usa `HYPERDRIVE` en cron) |
| `AUTH_SECRET` | Firma de cookies de sesión y tokens (mín. 32 bytes aleatorios) |
| `R2_ACCOUNT_ID` | Account ID de Cloudflare para AWS SigV4 |
| `R2_ACCESS_KEY_ID` | Access Key ID del token R2 (solo permisos sobre `lazus-media`) |
| `R2_SECRET_ACCESS_KEY` | Secret Access Key del token R2 |
| `VAPID_PUBLIC_KEY` | Clave pública Web Push VAPID (generada con `pnpm run vapid:generate`) |
| `VAPID_PRIVATE_KEY` | Clave privada Web Push VAPID |
| `GOOGLE_CLIENT_ID` | OAuth 2.0 Google |
| `GOOGLE_CLIENT_SECRET` | OAuth 2.0 Google |
| `RESEND_API_KEY` | Envío de correos de verificación / recuperación |
| `RESEND_FROM_EMAIL` | Remitente verificado (ej. `LazUs <hola@tu-dominio.com>`) |
| `TURNSTILE_SECRET_KEY` | *(Recomendado)* Clave secreta de Cloudflare Turnstile (fail-closed en `/api/auth/register` y `/api/auth/forgot-password` cuando está configurada) |

Comandos:
```powershell
pnpm exec wrangler secret put DATABASE_URL
pnpm exec wrangler secret put AUTH_SECRET
pnpm exec wrangler secret put R2_ACCOUNT_ID
pnpm exec wrangler secret put R2_ACCESS_KEY_ID
pnpm exec wrangler secret put R2_SECRET_ACCESS_KEY
pnpm exec wrangler secret put VAPID_PUBLIC_KEY
pnpm exec wrangler secret put VAPID_PRIVATE_KEY
pnpm exec wrangler secret put GOOGLE_CLIENT_ID
pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET
pnpm exec wrangler secret put RESEND_API_KEY
pnpm exec wrangler secret put RESEND_FROM_EMAIL
pnpm exec wrangler secret put TURNSTILE_SECRET_KEY
```

### Variables de build del frontend (Cloudflare Workers Builds / CI)

- `VITE_TURNSTILE_SITE_KEY`: Site Key público de Cloudflare Turnstile (modo Managed / `interaction-only`). Se inyecta en tiempo de build de Vite (`pnpm run build`). Si no está definida (p. ej. en desarrollo local), el widget no se renderiza.

### Variables no secretas (`wrangler.jsonc` → `vars` para producción)

- `ENVIRONMENT`: `"production"` (desactiva `/api/media/dev-object` con `404` y fuerza fail-closed si faltan credenciales R2)
- `APP_BASE_URL`: `"https://<tu-dominio-produccion>"`
- `R2_BUCKET_NAME`: `"lazus-media"`
- `VAPID_SUBJECT`: `"mailto:hola@lazus.app"`

*(También recuerda actualizar `/og-image.jpg` en `index.html` a la URL HTTPS absoluta de producción cuando el dominio esté activo.)*

---

## 4. Auditoría de logs y privacidad (4B.6)

- Los logs se emiten en **JSON estructurado** mediante `server/lib/logger.ts` (`ts`, `level`, `event` + allowlist estricta en `sanitizeLogMeta` y `extractErrorMeta`), descartando físicamente `error.message`, stack traces, query strings, cookies, tokens, captions y `media_key`.
- El middleware HTTP en `server/index.ts` registra `event: "http_request"` usando `routePath` parametrizado (sin IDs ni query strings) y `status_code` / `latency_ms`.
- `wrangler.jsonc` tiene `"observability": { "enabled": true, "head_sampling_rate": 1, "redact_query_string": true }`.
- Los logs de `scheduledHandler` emiten únicamente metadatos y conteos técnicos (`cron`, `evaluated_count`, `sent_count`, `compiled_count`, `scanned_count`, `deleted_count`, etc.).

---

## 5. Pre-flight y despliegue (4B.5)

```powershell
pnpm run lint
pnpm exec tsc -b --noEmit
pnpm test
pnpm run build
pnpm run deploy
```

- **Validación post-deploy:** comprobar `GET /api/health` (verifica PostgreSQL/Hyperdrive con `SELECT 1`) y `GET /api/health/live` (liveness sin DB para monitoreo continuo compatible con Neon *scale-to-zero*).

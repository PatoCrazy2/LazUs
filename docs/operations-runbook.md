# Runbook de Operación en Producción y Alertas $0/mes (LazUs)

Guía operativa de respuesta rápida (< 5 minutos) para diagnosticar incidentes en producción (**Cloudflare Workers + Durable Objects + R2 + Hyperdrive + Neon PostgreSQL**) manteniendo el costo estrictamente en **$0/mes** y **Zero-PII** en logs.

---

## 1. Arquitectura de Salud y Contrato de Logs JSON

### 1.1 Endpoints de Salud y Regla Neon *Scale-to-Zero*

| Endpoint | Toca PostgreSQL | Uso previsto | Frecuencia segura |
| :--- | :--- | :--- | :--- |
| `GET /api/health/live` | **No** (omite `createRequestDb`) | Monitores externos 24/7 (UptimeRobot / Better Stack) | Cada **5–10 min** (**0 compute-hours** en Neon) |
| `GET /api/health` | **Sí** (`SELECT 1 as connected`) | Validación post-deploy y diagnóstico manual de DB/Hyperdrive | Solo manual o post-deploy |

> **Regla crítica de costo $0:** Neon Free depende de *auto-suspend* tras ~5 minutos sin consultas para no agotar sus horas mensuales gratuitas de cómputo. **Jamás** apuntes un monitor automático de 5 minutos a `/api/health`; usa siempre `/api/health/live`.

### 1.2 Esquema de Logs Estructurados (`server/lib/logger.ts`)

Cada línea emitida a Cloudflare Workers Logs es un objeto JSON plano sanitizado por `sanitizeLogMeta` y `extractErrorMeta` (nunca contiene `error.message`, stack traces, query strings, emails, tokens, captions ni `media_key`):

- **Campos base:** `ts` (ISO-8601), `level` (`"info"` | `"warn"` | `"error"`), `event` (identificador estable).
- **Dimensiones permitidas (`AllowedLogMeta`):** `couple_id`, `activity_id`, `method`, `route`, `error_name`, `error_code`, `error_codes`, `error_names`, `status_codes`, `event_type`, `cron`, `reason`.
- **Métricas numéricas permitidas:** `status_code`, `latency_ms`, `sent_count`, `pruned_count`, `failed_count`, `evaluated_count`, `matched_count`, `notified_count`, `skipped_count`, `deleted_count`, `compiled_count`, `scanned_count`, `candidates_count`, `referenced_count`, `deleted_attempts`, `deleted_tokens`, `deleted_sessions`.

---

## 2. Consultas Listas para Cloudflare Workers Observability

Ruta en el panel: **Cloudflare Dashboard → Workers & Pages → `lazus` → Observability → Query Builder (o Logs / Invocations)**.

> En el Query Builder de Cloudflare Workers Logs, los campos del JSON emitido por `console.info/warn/error` se indexan automáticamente. Filtra directamente por el nombre del campo (`event`, `level`, `status_code`, `latency_ms`, `route`) o bajo el prefijo de payload JSON según la vista activa.

### 2.1 Errores 5xx HTTP y Excepciones No Controladas
Detecta caídas de API, fallos de pool PostgreSQL o errores internos en Hono:

```text
Filter 1: level = "error"
-- o específicamente para peticiones HTTP 5xx --
Filter 1: event IN ("http_unhandled_error", "health_check_failed", "pg_request_pool_error", "pg_pool_error")
-- o por código de respuesta en el middleware HTTP --
Filter 1: event = "http_request"
Filter 2: status_code >= 500
Group by: route, error_name, error_code
```

### 2.2 Latencia Alta en API / Hyperdrive / Cold Start de Neon
Identifica rutas lentas o despertares (*cold wake-up*) de Neon tras *scale-to-zero*:

```text
Filter 1: event = "http_request"
Filter 2: latency_ms > 800
Calculate: COUNT, P95(latency_ms), MAX(latency_ms)
Group by: route, status_code
```

- **Interpretación:** Un pico aislado de `800–1800 ms` tras un periodo sin tráfico corresponde al despertar normal del compute de Neon Free. Si `P95(latency_ms) > 800` se mantiene de forma continua con tráfico activo, revisa la salud de Neon/Hyperdrive en la región configurada.

### 2.3 Fallos de Cron Nocturno (`0 4 * * *`) y Horario (`0 * * * *`)
Verifica errores en compilación de collages semanales, limpieza de huérfanos R2 o recordatorios diarios Web Push:

```text
-- Errores en tareas programadas --
Filter 1: event IN ("cron_media_tasks_failed", "notifications_daily_send_failed")

-- Auditoría de ejecuciones exitosas --
Filter 1: event IN ("cron_daily_activity_notified", "cron_auth_cleanup_completed", "cron_weekly_collages_compiled", "cron_r2_orphans_cleaned")
```

### 2.4 Fallos de Integraciones Externas (Resend, Turnstile, Google OAuth, iTunes)
Aísla degradaciones de proveedores externos sin exponer credenciales ni datos de usuario:

```text
Filter 1: event IN (
  "email_send_failed",
  "email_send_exception",
  "email_smtp_skipped",
  "turnstile_network_error",
  "turnstile_http_error",
  "turnstile_verification_rejected",
  "google_oauth_token_exchange_failed",
  "music_search_failed"
)
Group by: event, status_code, error_code
```

### 2.5 Fallos de Realtime (Durable Objects) y Entrega Web Push
```text
-- Señalización efímera CoupleDurableObject --
Filter 1: event IN ("realtime_durable_object_error", "realtime_broadcast_failed", "realtime_event_rejected", "background_task_failed")

-- Envíos Web Push con entregas fallidas o suscripciones caducadas --
Filter 1: event = "notifications_push_dispatched"
Filter 2: failed_count > 0
```

### 2.6 Verificación de Límite de CPU del Plan Free (10 ms / código `1102`)
Cuando un Worker supera los **10 ms de CPU** del plan Free, el runtime corta la ejecución antes de que Hono pueda emitir un JSON (`HTTP 1102 Worker exceeded resource limits`):

1. Ve a **Workers & Pages → `lazus` → Metrics** (y **Observability → Invocations**).
2. Filtra por **Outcome**: `$workers.outcome = "exceededCpu"` (o revisa la gráfica **CPU Time per execution — P99**).
3. Inspecciona si las invocaciones afectadas corresponden a `POST /api/auth/login` o `POST /api/auth/register` (rutas intensivas en hashing criptográfico).

---

## 3. Playbooks de Diagnóstico por Síntoma

### 3.1 Nadie puede iniciar sesión o registrarse

| Qué mirar | Causa probable | Acción inmediata |
| :--- | :--- | :--- |
| Logs con `turnstile_http_error`, `turnstile_network_error` o ráfaga de `turnstile_verification_rejected` (`error_codes` como `invalid-input-secret`) | Caída de Cloudflare Turnstile o desincronización entre `VITE_TURNSTILE_SITE_KEY` (build) y el secreto `TURNSTILE_SECRET_KEY` (Worker) | Verificar dominio `lazus.app` en Turnstile Widget; actualizar `pnpm exec wrangler secret put TURNSTILE_SECRET_KEY` o redesplegar con `VITE_TURNSTILE_SITE_KEY` correcto. |
| Invocaciones con `$workers.outcome = "exceededCpu"` (error `1102` en cliente) en `/api/auth/login` o `/api/auth/register` | El factor de costo de hashing supera el presupuesto de 10 ms CPU del plan Workers Free | Verificar que no se haya incrementado el costo de PBKDF2/Scrypt en el último commit; si ocurrió tras un deploy reciente, ejecutar rollback del Worker. |
| `GET https://lazus.app/api/health` responde `500` (`health_check_failed` / `pg_request_pool_error`) | Credenciales rotadas en Neon, cuota mensual de Neon agotada o binding `HYPERDRIVE` desactualizado | Revisar estado del proyecto en **Neon Console**; si cambió la URL, actualizar `pnpm exec wrangler hyperdrive update 77f1f1217e0e4e2a9aab8ea16865b524 --connection-string "<URL>" --caching-disabled true` y `pnpm exec wrangler secret put DATABASE_URL`. |
| Login funciona pero tras registrarse/emparejarse devuelve estado vacío intermitente | Query cache de Hyperdrive activado accidentalmente (rompe consistencia *read-after-write*) | Ejecutar `pnpm exec wrangler hyperdrive update 77f1f1217e0e4e2a9aab8ea16865b524 --caching-disabled true`. |
| `email_send_failed`, `email_send_exception` o `email_smtp_skipped` (`reason = "missing_api_key"`) | `RESEND_API_KEY` ausente/inválida o dominio remitente `RESEND_FROM_EMAIL` sin verificación DKIM/SPF | Revisar **Resend → Logs / Domains** y renovar `pnpm exec wrangler secret put RESEND_API_KEY`. |
| `google_oauth_token_exchange_failed` (`error_code = "invalid_client"` o `"redirect_uri_mismatch"`) | Secreto OAuth caducado o `APP_BASE_URL` no coincide con el Redirect URI en Google Cloud Console | Verificar `APP_BASE_URL` en `wrangler.jsonc` (`https://lazus.app`) y actualizar `GOOGLE_CLIENT_SECRET`. |

### 3.2 El Blind Reveal o las muestras de afecto no se actualizan en vivo

1. **Diferenciar fallo de Durable Object vs. fallo SQL (fuente de verdad):**
   - Pide recargar la pantalla o volver al primer plano (`visibilitychange` dispara reconciliación contra la API y reconexión del socket).
   - Si al recargar **sí** aparece la actividad revelada (`status === "revealed"`), PostgreSQL procesó el desbloqueo correctamente y el problema está aislado en la señalización efímera WebSocket (`CoupleDurableObject`).
   - Si al recargar **sigue sin revelarse** pese a que ambos enviaron su respuesta, revisa la cola local **Outbox / DLQ** en el dispositivo emisor o errores `5xx` en `POST /api/activities/:id/submit`.
2. **Revisar logs de Realtime en Observability:**
   - `realtime_durable_object_error` o `realtime_broadcast_failed`: fallo al invocar el stub `COUPLE_ROOM` o cuota diaria de Durable Objects Free (100,000 req/día o 13,000 GB-s/día) agotada. Comprobar en **Workers & Pages → Metrics → Durable Objects** que la hibernación esté activa.
   - `realtime_event_rejected` con `reason = "zero_leak_validation"`: el backend bloqueó proactivamente un payload WebSocket porque violaba el contrato **Zero-Leak Blind Reveal** (intentó incluir contenido sensible antes de tiempo). Requiere corrección de código, nunca desactivar la validación.

### 3.3 Las fotos del mural o el recorte de silueta no suben o no cargan

| Qué mirar | Causa probable | Acción inmediata |
| :--- | :--- | :--- |
| El navegador falla en el `PUT` o `GET` directo hacia `*.r2.cloudflarestorage.com` con error CORS en consola (sin error 500 en el Worker) | Política CORS no aplicada o desajustada en el bucket `lazus-media` | Verificar con `pnpm exec wrangler r2 bucket cors list lazus-media`. Si falta `https://lazus.app`, reaplicar con `pnpm exec wrangler r2 bucket cors set lazus-media --file docs/r2-cors.json`. |
| R2 responde `403 Forbidden` (`SignatureDoesNotMatch` o `RequestTimeTooSkewed`) al subir o abrir imagen firmada | Secretos SigV4 (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) incorrectos, URL prefirmada expirada (`PUT <= 10 min`, `GET <= 15 min`), o reloj del móvil adelantado/atrasado > 15 min | Confirmar hora automática en el dispositivo del usuario; si afecta a todos los usuarios, regenerar token R2 con alcance exclusivo a `lazus-media` y actualizar los 3 secretos en Wrangler. |
| El recorte de sujeto (stickers/siluetas) falla con `404` en `GET /api/assets/segmentation/:file` | El bucket `lazus-media` fue recreado o aún no tiene sincronizados los pesos ONNX (`isnet_quint8` + WASM) bajo `assets/segmentation/` | Ejecutar `pnpm run segmentation:sync -- --remote` desde una máquina con credenciales Wrangler activas. |

### 3.4 Notificaciones Web Push no llegan

1. Filtra `event = "notifications_push_dispatched"` en Observability:
   - `status_codes` con `404` o `410` (`pruned_count > 0`): la suscripción del navegador caducó y el servicio la limpió automáticamente; el usuario solo debe reabrir la PWA para renovar la suscripción.
   - `status_codes` con `401` o `403`: desajuste en `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` o `VAPID_SUBJECT` inválido en `wrangler.jsonc`.
2. **Caso iOS (Safari):** Web Push en iOS **solo funciona** cuando el usuario instaló la PWA en la Pantalla de Inicio (`display-mode: standalone`) y otorgó permisos desde el icono instalado.

### 3.5 Cuota diaria de Workers Logs alcanzada (200,000 eventos/día Free)

El plan gratuito de Cloudflare Workers Observability incluye **200,000 eventos de log por día**. Si el tráfico crece y recibes aviso de cuota de logs:

1. Edita `wrangler.jsonc` reduciendo `head_sampling_rate` de `1` (100%) a `0.25` (25%) o `0.1` (10%), manteniendo intacta la redacción de query strings:
   ```jsonc
   "observability": {
     "enabled": true,
     "head_sampling_rate": 0.25,
     "redact_query_string": true
   },
   ```
2. Despliega el cambio con `pnpm run deploy`.
3. Para una sesión puntual de depuración en vivo al 100% sin consumir cuota almacenada de Observability, usa `pnpm exec wrangler tail --format pretty` durante unos minutos (recuerda que el stream ya viene sanitizado por `server/lib/logger.ts`).

---

## 4. Guía Paso a Paso de Alertas $0/mes (Configuración en 10 minutos)

### 4.1 Alertas nativas gratuitas por correo en Cloudflare Dashboard

En una cuenta Cloudflare Free puedes activar notificaciones oficiales por email sin costo adicional:

1. Entra a **Cloudflare Dashboard → Notifications** (menú lateral de la cuenta, fuera del dominio individual) → **Add**.
2. Configura las siguientes alertas gratuitas hacia tu correo operativo:
   - **Billing / Usage Based Billing & Free Tier Alerts** *(categoría Billing)*: alerta temprana si Workers, Durable Objects o R2 se acercan a los topes del plan gratuito.
   - **SSL / TLS & Custom Domain Alerts** *(categoría SSL/TLS)*: aviso ante cualquier problema de renovación de certificado en `lazus.app`.
   - **Cloudflare Status / Maintenance Notifications** *(opcional)*: incidentes de plataforma en Workers, R2 o Durable Objects.

### 4.2 Monitor externo gratuito 24/7 (UptimeRobot Free o Better Stack Free)

Para detectar en menos de 5 minutos si el Worker o el dominio `lazus.app` dejan de responder **sin despertar la base de datos Neon**:

1. Crea una cuenta gratuita en **Better Stack (Uptime Free)** o **UptimeRobot (Free Plan)**.
2. Crea un nuevo monitor con estos parámetros exactos:
   - **Monitor Type:** `HTTP(s)` / `Keyword`
   - **URL:** `https://lazus.app/api/health/live`
   - **Method:** `GET`
   - **Check Interval:** `5 minutes` (o `10 minutes`)
   - **Expected Status Code:** `200`
   - **Keyword Check (Body contains):** `"status":"alive"`
   - **Request Timeout:** `10 seconds`
   - **Alert Channel:** Email (incluido gratis) o Push en la app móvil del monitor.
3. **Verificación de seguridad para Neon Free:**
   - Confirma que la URL termina en **`/api/health/live`** y **NO** en `/api/health`.
   - Tras 15 minutos con el monitor activo y sin usuarios navegando en la app, entra a **Neon Console → Branches → `main`** y comprueba que el estado del compute pasa a **`Idle` / `Suspended`** normalmente.

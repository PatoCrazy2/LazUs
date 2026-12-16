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

---

## 5. Recuperación ante Desastres (Rollback de Worker, Expand-and-Contract y Neon PITR)

Procedimientos verificados para revertir un despliegue defectuoso en **< 2 minutos** y recuperar datos en Neon PostgreSQL Free sin pérdida ni sobrecostos.

### 5.1 Rollback Rápido en Cloudflare Workers (`lazus`)

Usa este procedimiento si un despliegue nuevo introduce errores `5xx`, `Outcome: Exceeded CPU` (`1102`), rotura en la SPA o fallos en API/autenticación.

1. **Inspeccionar el historial de despliegues (solo lectura):**
   ```powershell
   pnpm exec wrangler deployments list
   ```
   - Muestra los últimos 10 despliegues con su `Version ID`, fecha y mensaje.
   - **Importante:** cambios de variables/bindings también generan una versión intermedia en el historial. Verifica siempre el `Version ID` exacto de la última versión estable de código antes de revertir.

2. **Ejecutar el rollback:**
   - Para volver a la versión inmediatamente anterior:
     ```powershell
     pnpm exec wrangler rollback --message "Rollback por incidente <motivo>"
     ```
   - Para volver a una versión estable específica del listado (recomendado si hubo cambios de variables intermedios o más de un despliegue defectuoso):
     ```powershell
     pnpm exec wrangler rollback <version-id> --message "Rollback por incidente <motivo>"
     ```

3. **Verificación post-rollback (en < 1 minuto):**
   - Confirmar `200 { "status": "alive" }` en `GET https://lazus.app/api/health/live`.
   - Confirmar `200` y conectividad SQL en `GET https://lazus.app/api/health`.
   - Revisar en **Cloudflare Observability** que cesan los eventos `level = "error"` / `status_code >= 500`.

#### Matriz de Alcance Real del Rollback en Cloudflare Workers

| Capa / Recurso | ¿Lo revierte `wrangler rollback`? | Detalle operativo y acción complementaria |
| :--- | :--- | :--- |
| **Código del Worker (Hono API)** | ✅ **Sí (instantáneo)** | Restaura el bundle ejecutado en el edge al `Version ID` seleccionado. |
| **Assets estáticos de la SPA (`dist` / `ASSETS`)** | ✅ **Sí (instantáneo)** | Sirve el build anterior del frontend. **Nota PWA:** dispositivos con la PWA ya abierta actualizarán el Service Worker en su siguiente navegación o recarga. |
| **Variables no secretas (`wrangler.jsonc` → `vars`)** | ✅ **Sí** | Vuelve a los valores de `vars` capturados en esa versión del Worker. |
| **Migraciones SQL en Neon PostgreSQL** | ❌ **No** | Las DDL ya aplicadas (`ALTER TABLE`, `DROP`, etc.) permanecen en Neon. Por eso es obligatoria la regla **Expand-and-Contract** (§ 5.2). |
| **Estado SQLite de `CoupleDurableObject`** | ❌ **No** | El almacenamiento SQLite persistente de cada Durable Object (`COUPLE_ROOM`) y sus migraciones de clase no se deshacen al revertir código. |
| **Objetos en Cloudflare R2 (`lazus-media`)** | ❌ **No** | Fotos subidas, collages compilados o borrados ejecutados por el cron de huérfanos no se revierten. |
| **Secretos (`wrangler secret put`) y credenciales externas** | ❌ **No** | Un secreto sobreescrito o rotado en Neon, Resend, R2, Turnstile o Google OAuth debe restaurarse manualmente con `pnpm exec wrangler secret put <NOMBRE>`. |
| **Configuración de Cloudflare Hyperdrive** | ❌ **No** | El destino de conexión y `--caching-disabled true` del recurso `77f1f1217e0e4e2a9aab8ea16865b524` se gestionan aparte con `wrangler hyperdrive update`. |

---

### 5.2 Regla *Expand-and-Contract* para Migraciones SQL en Producción

Para garantizar que `wrangler rollback` al despliegue anterior **siempre sea seguro** contra el esquema vivo de PostgreSQL en Neon, toda evolución de esquema en producción debe seguir el patrón **Expand-and-Contract** en despliegues separados:

> **Regla de oro:** **Nunca** renombres ni elimines una columna/tabla, ni añadas restricciones `NOT NULL` sin valor por defecto, en el mismo despliegue que modifica el código del Worker.

1. **Fase 1 — Expand (Despliegue N):**
   - Aplicar primero la migración SQL puramente aditiva en Neon (`pnpm run db:migrate`):
     - Añadir nuevas tablas, nuevos índices o nuevas columnas **nullable** o con `DEFAULT` explícito.
     - Mantener intactas las columnas/tablas antiguas que la versión `N-1` del Worker aún lee o escribe.
   - Desplegar el código del Worker (`Deploy N`) compatible con **ambas** formas del esquema (p. ej., leer la nueva columna con fallback a la antigua o escribir en ambas mientras conviven).
   - Si algo falla tras `Deploy N`, `wrangler rollback` hacia `Deploy N-1` funciona sin errores SQL porque ninguna columna ni restricción esperada por `N-1` fue removida.

2. **Fase 2 — Backfill / Estabilización (entre despliegues):**
   - Si la nueva columna requiere poblar datos históricos, ejecutar el backfill de forma idempotente y por lotes controlados.
   - Esperar al menos **24–48 horas** (o el periodo de observación suficiente sin incidentes) confirmando en Observability que no existe tráfico ni necesidad de rollback hacia `Deploy N-1`.

3. **Fase 3 — Contract (Despliegue N+1, días después):**
   - Primero desplegar el código que deja de leer/escribir la columna o tabla antigua.
   - Una vez estable ese despliegue, aplicar la migración destructiva de limpieza (`DROP COLUMN`, `DROP TABLE`, o `SET NOT NULL` tras verificar cero `NULL`s).

**Cambios prohibidos en un solo despliegue de producción:**
- `ALTER TABLE ... DROP COLUMN ...` o `DROP TABLE ...` junto con el código que deja de usarlos.
- `ALTER TABLE ... RENAME COLUMN ...` (equivale a borrar el nombre que el Worker anterior espera).
- `ALTER TABLE ... ADD COLUMN ... NOT NULL` sin `DEFAULT`.
- Cambiar el tipo de una columna de forma incompatible o endurecer un `CHECK` / `UNIQUE` sin validar antes los datos existentes.

---

### 5.3 Restauración Point-in-Time (PITR) en Neon Free mediante Branching

Neon permite crear una rama instantánea (*copy-on-write*) en cualquier timestamp o LSN dentro de la ventana de retención configurada del plan Free (por defecto hasta **24 horas**; verificar en **Neon Console → Project Settings → Restore window**). **Nunca** pises `main` a ciegas sin inspeccionar primero la rama restaurada.

#### Paso 1: Crear una rama temporal PITR (sin tocar `main`)
1. Entra a **Neon Console → Proyecto LazUs → Branches → Create Branch**.
2. Configura:
   - **Branch name:** `recovery-pitr-YYYYMMDD-HHMM`
   - **Parent branch:** `production` (tu rama principal en Neon)
   - **Include data from:** selecciona **Time** (UTC exacto **anterior** al incidente) o **LSN**.
   - **Compute endpoint:** habilitado (para poder consultar y verificar los datos).
3. Crea la rama (toma unos segundos y no interrumpe `main`).

#### Paso 2: Inspeccionar y validar la rama restaurada localmente (solo lectura)
1. En **Neon Console → Branches → `recovery-pitr-...` → Connection Details**, copia el **Direct connection string** (sin `-pooler`, con `sslmode=require`).
2. Inspecciona las tablas afectadas desde PowerShell sin modificar `.env` del proyecto:
   ```powershell
   $env:DATABASE_URL="postgresql://<user>:<pass>@ep-<recovery-host>.neon.tech/neondb?sslmode=require"
   pnpm run db:studio
   # Al terminar la inspección, limpia siempre la variable de entorno:
   Remove-Item Env:DATABASE_URL
   ```
   *(También puedes usar `psql "$env:DATABASE_URL"` con consultas `SELECT` para verificar conteos en `couples`, `daily_activities`, `submissions`, `mural_photos`, `monthly_collages`, etc.)*

#### Paso 3: Elegir la ruta de recuperación según la gravedad

##### Ruta A — Recuperación Quirúrgica (1 pareja o pocas filas afectadas)
Recomendada cuando el resto de `main` tiene escrituras posteriores válidas que no quieres perder.
1. Exporta únicamente los registros afectados desde la rama `recovery-pitr-...` (usando `pg_dump --data-only --inserts` o una consulta filtrada por `couple_id` / `id` en `psql`).
2. Reinyecta las filas en `main` dentro de una transacción (`BEGIN; ... COMMIT;`) respetando:
   - El orden de claves foráneas (`users` → `couples` → `daily_activities` → `submissions` / `mural_photos`).
   - El invariante **Zero-Leak Blind Reveal** (verificar que `daily_activities.status` coincida con el número de `submissions` presentes).
   - Evitar colisiones con `idempotency_keys` (`ON CONFLICT DO NOTHING` cuando corresponda).
3. Verifica en producción con `GET https://lazus.app/api/health` y una prueba controlada.
4. **Limpieza obligatoria ($0 tier):** borra inmediatamente la rama `recovery-pitr-...` en **Neon Console → Branches**.

##### Ruta B — Recuperación Total (migración destructiva o corrupción masiva)
Recomendada cuando el daño afecta de forma generalizada al esquema o a múltiples tablas y conviene volver todo el estado de la base de datos al instante previo al incidente.
1. Si el problema vino de un despliegue reciente de código, ejecuta primero `wrangler rollback` (§ 5.1) para detener nuevas escrituras incompatibles.
2. En **Neon Console**, elige una de estas dos opciones de conmutación:
   - **Opción preferida (Restore / Reset de `main` desde historial en Neon):** usa la función nativa **Restore branch** de Neon sobre `main` al mismo timestamp validado (Neon guarda automáticamente una rama backup `main (old)` por seguridad).
   - **Opción alternativa (Conmutar Hyperdrive y `DATABASE_URL` hacia la rama restaurada):** si promueves o apuntas directamente a la rama `recovery-pitr-...`, actualiza Cloudflare Hyperdrive manteniendo el caché desactivado y el secreto de respaldo:
     ```powershell
     pnpm exec wrangler hyperdrive update 77f1f1217e0e4e2a9aab8ea16865b524 `
       --connection-string "postgresql://<user>:<pass>@ep-<new-host>.neon.tech/neondb?sslmode=require" `
       --caching-disabled true
     pnpm exec wrangler secret put DATABASE_URL
     ```
     *(Recuerda confirmar que la contraseña/URI pegada en `DATABASE_URL` sea la conexión directa sin `-pooler`.)*
3. Verifica `GET https://lazus.app/api/health` (`200`), confirma la tabla `drizzle.__drizzle_migrations` y revisa logs en Cloudflare Observability (`event = "http_request"` sin `5xx`).
4. **Limpieza obligatoria ($0 tier):** una vez confirmada la estabilidad total, elimina la rama temporal (`recovery-pitr-...` o la rama backup `main (old)`) en **Neon Console → Branches** para no acumular storage hacia el límite gratuito de **0.5 GB** de Neon Free.

---

### 5.4 Registro de Simulacros de Recuperación (Fase 3)

- **Cloudflare Workers (`wrangler deployments list` — solo lectura):** Validado el `2026-12-15` sobre el Worker `lazus` con Wrangler `4.173.1`. Historial accesible con 10 versiones registradas (última versión activa `5d9d62db-12b8-42d0-8355-858e3237f810`, versión previa `a6ec0484-08e5-4ac9-a116-45c6d69a5cae`). No se ejecutó `wrangler rollback` sobre producción.
- **Neon Console PITR (rama temporal de prueba):** Validado el `2026-12-15` en Neon Console mediante la creación de la rama `drill-pitr-test` (desde `production` a un punto en el tiempo pasado, `2026-12-15 19:45 GMT-06:00`) y su borrado inmediato para mantener el consumo de almacenamiento de Neon Free en `0` bytes adicionales.

---

## 6. Depuración de Traces E2E Fallidos en CI (Playwright)

El workflow [.github/workflows/e2e.yml](../.github/workflows/e2e.yml) sube `playwright-report/` y `test-results/` como artefacto (`playwright-e2e-artifacts-<evento>-<run_id>`, retención de 7 días) **únicamente cuando falla** una corrida.

1. En el run fallido de GitHub Actions (*Actions → E2E*), descarga el artefacto `playwright-e2e-artifacts-*` y descomprímelo en local.
2. Abre el `trace.zip` del caso fallido dentro de `test-results/<nombre-del-test>/trace.zip`:
   ```powershell
   pnpm exec playwright show-trace .\ruta\al\trace.zip
   ```
3. En el Trace Viewer revisa:
   - **Timeline / Actions:** qué selector o `expect.poll` expiró y el snapshot del DOM antes/después.
   - **Network:** respuestas HTTP hacia `/api/*` (códigos `401`/`403`/`500` y payloads JSON en Blind Reveal).
   - **Console:** errores de runtime, IndexedDB/Dexie o cierre inesperado de WebSocket (`/api/realtime/ws`).
4. Si el fallo ocurrió en **`webkit-iphone`** tras un merge a `main`, trátalo como bug prioritario: abre un fix inmediato o revierte el PR causante.

---

## 7. QA en Dispositivo Físico iOS (Safari / PWA Standalone) y Diagnóstico `?perf=1`

Para validar cambios que afecten el **Mural / ONNX / Baking**, **WebGL / shaders**, **Service Worker / Web Push (APNs)**, **IndexedDB (Dexie)** o **reconexión WebSocket** en un iPhone físico (lo que Playwright WebKit en Linux no puede simular):

- **Protocolo ejecutable paso a paso (7 escenarios + umbrales):** [docs/qa/IOS_REAL_DEVICE_QA_PROTOCOL.md](./qa/IOS_REAL_DEVICE_QA_PROTOCOL.md)
- **Baseline medido en iPhone 16e (iOS 27.2.1):** [docs/qa/IOS_BASELINE_REPORT.md](./qa/IOS_BASELINE_REPORT.md)

### Uso rápido del overlay opt-in `?perf=1` (100% cliente, Zero-PII, $0/mes)
1. **Activar:** Abrir la URL de preview o producción añadiendo `?perf=1` (persiste solo en `sessionStorage.lazus_perf` durante esa sesión; sin `?perf=1` no monta el overlay ni instala `PerformanceObserver`, y jamás envía tráfico al Worker).
2. **Capturar:** Tocar la pill `PERF` → **Medir FPS 5s** (opcional) → **Copiar JSON** (schema v1 con whitelist estricta Zero-PII).
3. **Desactivar:** Tocar **Cerrar** en el panel o navegar con `?perf=0`.

### Cuándo re-ejecutar el protocolo antes de un release
- Cambios en `src/features/media/cutout/`, `mural-block-baker.ts`, `collage-renderer.ts` o `MuralBlockCanvas.tsx` (verificar `bake.samples` en `image/jpeg` `≤ 350 KB`, `exportPng` `< 3,000 ms` abriendo Share Sheet nativo y `0` Jetsam).
- Cambios en shaders WebGL (`src/lib/liquidSilkShader.ts`, `LiquidSilkBackground`, `LiquidCrystalCard`) o `src/sw.ts` / Web Push / `realtime.client.ts`.


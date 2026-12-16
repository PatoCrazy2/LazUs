# Plan de Implementación — Operación en Producción, Alertas $0/mes y Recuperación ante Desastres

> **Documento Canónico de Planificación (Plan B)**  
> Workspace: `LazUs`  
> Objetivo: Dotar a LazUs de operación nivel Senior en producción (**alertas automáticas, monitoreo compatible con Neon scale-to-zero, runbook de diagnóstico con logs JSON y procedimientos probados de rollback/restauración**) manteniendo estrictamente el costo de infraestructura en **$0/mes**.  
> Restricciones no negociables: Cloudflare Workers Free + R2 Free + Durable Objects con Hibernation + Neon PostgreSQL Free ($0/mes), Zero-PII en logs, `pnpm` exclusivo.

---

## 🎯 Objetivos del Plan

1. **Monitoreo de salud sin agotar el Free Tier de Neon:** Separar el chequeo ligero de vida del Worker (`/api/health/live`, cero consultas SQL) del chequeo profundo de base de datos (`/api/health`), evitando que un monitor externo 24/7 impida el *scale-to-zero* de Neon Free y consuma sus horas mensuales gratuitas de cómputo.
2. **Runbook Operativo accionable (`docs/operations-runbook.md`):** Documentar consultas exactas para Cloudflare Workers Logs (JSON estructurado), árboles de decisión por síntoma (5xx, CPU limit `1102`, Hyperdrive, R2 CORS, Web Push, Durable Objects) y sincronizar `docs/production-deploy-checklist.md` con el estado actual (`0009` + `observability`).
3. **Alertas gratuitas y Recuperación Probada (Rollback + Neon PITR):** Configurar notificaciones reales de errores/cuotas y ejecutar un simulacro controlado de `wrangler rollback` y de restauración por rama temporal (*Point-in-Time Restore*) en Neon sin afectar a usuarios activos.

---

## 🗺️ Mapa de Fases, Modelos Recomendados y Estrategia de Conversaciones

| Fase | Alcance principal | Riesgo | ¿Requiere acción tuya en dashboard? | Modelo recomendado | Estrategia de conversación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Fase 1** | Endpoint `/api/health/live` (Neon-safe) + tests + sincronización de `production-deploy-checklist.md` y skill `cf-deploy-check` | 🟢 Bajo | No (100% código, tests y docs en repo) | **Gemini 4 Hydrogen (Medium)** o **Claude Sonnet (Medium)** | **1 sola conversación** para todo el Plan B (yendo fase por fase con confirmación). |
| **Fase 2** | Creación de `docs/operations-runbook.md` (queries JSON de Observability, diagnóstico por síntoma, configuración de alertas $0) | 🟢 Bajo | **Sí (10 min):** activar alertas en Cloudflare Dashboard y monitor externo gratuito contra `/api/health/live` | **Claude Sonnet (Medium)** o **Gemini 4 Carbon (Medium)** | Misma conversación. |
| **Fase 3** | Procedimiento y simulacro verificado de `wrangler rollback`, regla *expand-and-contract* de Drizzle y restauración PITR con Neon Branching | 🟡 Bajo-Medio | **Sí (15 min):** probar creación/borrado de rama PITR en Neon Console y verificar `wrangler deployments list` | **Claude Opus (Medium)** o **Gemini 4 Neon (High)** para validar seguridad del procedimiento de DB | Misma conversación. |

> **Cómo iniciar la conversación de este plan:** Crea una rama (ej. `ops/runbook-alerts-and-recovery`), abre una conversación limpia y escribe:  
> `"Lee @docs/plans/07_OPERATIONS_AND_RECOVERY_PLAN.md e implementa la Fase 1 esperando mi confirmación antes de continuar."`

---

## ⚠️ Hallazgo Crítico de Costo $0 (Neon Scale-to-Zero vs. Healthchecks)

Actualmente `GET /api/health` en `server/index.ts` ejecuta `SELECT 1 as connected` contra PostgreSQL en cada llamada:
- En **Neon Free**, el proyecto tiene un presupuesto mensual limitado de *compute-hours* y depende de **auto-suspend (scale-to-zero tras ~5 min de inactividad)** para mantenerse en **$0/mes** las 24 horas del día.
- Si conectas un monitor externo gratuito (UptimeRobot, Better Stack, Cloudflare Health Checks) haciendo ping cada 5 minutos a `/api/health`, **la base de datos jamás entra en reposo** (~720 h/mes activo) y agotará la cuota mensual gratuita de Neon a mitad de mes.
- **Solución en Fase 1:**
  - `GET /api/health/live`: responde `200 { status: "alive", runtime: "Cloudflare Workers (Hono)" }` sin abrir pool ni consultar Postgres (tampoco ejecuta el middleware `createRequestDb` si se registra antes o evita conectar hasta usar `db`). Ideal para monitoreo externo cada 5 minutos con **0 compute-hours** en Neon.
  - `GET /api/health`: mantiene la verificación completa `SELECT 1` contra Neon/Hyperdrive para validación post-deploy (`cf-deploy-check`), diagnóstico manual o chequeo profundo espaciado.

---

## 📋 Detalle Técnico por Fase

### Fase 1: Healthcheck Compatible con Neon Scale-to-Zero y Sincronización de Checklist

**Objetivo:** Proteger el presupuesto de cómputo gratuito de Neon ante monitores externos y actualizar la documentación de despliegue que quedó desfasada tras las migraciones `0009` y el logger JSON.

#### Archivos a modificar
- `server/index.ts`
- `tests/api/health.test.ts`
- `docs/production-deploy-checklist.md`
- `.agents/skills/cf-deploy-check/SKILL.md` *(si referencia el formato antiguo de logs o migración `0008`)*

#### Tareas específicas
1. **Optimizar `createRequestDb` / añadir `GET /api/health/live` en `server/index.ts`:**
   - Exponer `GET /api/health/live` que devuelva `200` con `{ status: 'alive', timestamp, environment }` sin abrir conexión TCP/Pool hacia PostgreSQL (registrándolo antes del middleware `/api/*` de base de datos o haciendo lazy la apertura de conexión en `createRequestDb`, teniendo en cuenta que `pg.Pool` abre conexiones de forma perezosa en la primera query pero igual conviene no instanciar/cerrar un `Pool` innecesariamente en `/api/health/live`).
   - Mantener `GET /api/health` intacto con su `SELECT 1 as connected` para pruebas de integración y verificación post-deploy.
2. **Tests en `tests/api/health.test.ts`:**
   - Añadir test para `GET /api/health/live` verificando status `200`, cabeceras de seguridad (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`) y que responde incluso si `DATABASE_URL` apunta a un puerto cerrado (demostrando cero dependencia de Postgres).
3. **Actualizar `docs/production-deploy-checklist.md`:**
   - Actualizar el rango de migraciones de `0008` a `0009_icy_starjammers.sql` (10 filas en `drizzle.__drizzle_migrations`).
   - Actualizar la sección **4. Auditoría de logs y privacidad** para reflejar `server/lib/logger.ts` (JSON estructurado con allowlist, `routePath` parametrizado y `"observability"` con `redact_query_string: true` en `wrangler.jsonc`).

#### Riesgos y mitigación
- 🟢 **Riesgo bajo:** cambio aditivo en `/api/health/live`; `/api/health` conserva exactamente su contrato actual.

#### Criterios de aceptación (Fase 1)
- [ ] `GET /api/health/live` responde `200` sin tocar PostgreSQL (verificado con test automatizado).
- [ ] `GET /api/health` sigue verificando PostgreSQL como antes.
- [ ] `docs/production-deploy-checklist.md` refleja `0009` y el logger JSON actual.
- [ ] `pnpm run lint`, `pnpm exec vitest run tests/api/health.test.ts` y `pnpm run build` en verde.
- [ ] Commit atómico: `feat(ops): add DB-free /api/health/live endpoint and sync deploy checklist`.

---

### Fase 2: Runbook de Operación, Diagnóstico con Logs JSON y Alertas $0/mes

**Objetivo:** Tener una guía única de respuesta rápida (< 5 minutos para diagnosticar cualquier caída) y alertas gratuitas configuradas.

#### Archivos a crear
- `docs/operations-runbook.md`

#### Tareas específicas (Agente)
Redactar `docs/operations-runbook.md` con 4 secciones concretas y sin relleno:
1. **Consultas listas para Cloudflare Workers Observability (Query Builder / Logs):**
   - Errores 5xx HTTP: `level = "error"` o `event = "http_unhandled_error"` / `status_code >= 500`.
   - Latencia alta en API / Hyperdrive: `event = "http_request"` con `latency_ms > 800` agrupado por `route`.
   - Fallos de Cron nocturno / horario: `event IN ("cron_media_tasks_failed", "notifications_daily_send_failed")`.
   - Fallos externos (Resend, Turnstile, Google OAuth, iTunes): `event IN ("email_send_failed", "email_send_exception", "turnstile_network_error", "turnstile_http_error", "google_oauth_token_exchange_failed", "music_search_failed")`.
   - Verificación de límite de CPU del plan Free (10 ms): dónde inspeccionar `Outcome: Exceeded CPU` (código `1102`) en Workers Metrics para `/api/auth/login` y `/api/auth/register`.
2. **Playbooks de diagnóstico por síntoma (Qué mirar → Causa probable → Acción):**
   - *Nadie puede iniciar sesión / registrarse* (Turnstile caído o clave rotada, CPU limit 1102, Neon/Hyperdrive desconectado, Resend 4xx/5xx).
   - *El Blind Reveal no se actualiza en vivo* (WebSocket / Durable Object hibernado vs reconexión en `visibilitychange`; diferencia entre fallo de DO y fallo SQL).
   - *Las fotos del mural no suben o no cargan* (CORS en R2 `lazus-media`, reloj/expiración de URLs firmadas SigV4, pesos ONNX faltantes tras recrear bucket).
   - *Cuota diaria de Workers Logs alcanzada* (cómo bajar `head_sampling_rate` de `1` a `0.25` o `0.1` en `wrangler.jsonc` sin apagar errores).
3. **Guía paso a paso de Alertas $0/mes (para que el usuario active en 10 min):**
   - **Cloudflare Dashboard → Notifications** (incluidas en el plan Free por email): alertas de uso/facturación/errores de Workers y R2 disponibles en la cuenta.
   - **Monitor externo gratuito (ej. Better Stack Free o UptimeRobot Free):** apuntar **exclusivamente** a `GET https://lazus.app/api/health/live` cada 5–10 minutos (explicando explícitamente no apuntar a `/api/health` cada 5 min para preservar el *scale-to-zero* de Neon).

#### Tareas manuales cortas (Usuario, guiadas por el agente al final de la fase)
- Activar las notificaciones por correo en Cloudflare Dashboard.
- Dar de alta el monitor gratuito apuntando a `https://lazus.app/api/health/live` (una vez desplegada la Fase 1).

#### Criterios de aceptación (Fase 2)
- [ ] `docs/operations-runbook.md` creado con nombres de `event` y campos 100% idénticos a los de `server/lib/logger.ts`.
- [ ] Commit atómico: `docs(ops): add production operations runbook and zero-cost alerting guide`.

---

### Fase 3: Recuperación ante Desastres (Rollback de Worker, Drizzle Expand-Contract y Neon PITR)

**Objetivo:** Documentar y probar en seco cómo revertir un mal despliegue en menos de 2 minutos y cómo recuperar datos en Neon sin pérdida ni pánico.

#### Archivos a modificar
- `docs/operations-runbook.md` *(ampliar con la sección de Recuperación y resultados del simulacro)*
- `.agents/skills/db-migrate/SKILL.md` *(añadir regla explícita de compatibilidad hacia atrás / expand-and-contract para producción)*

#### Tareas específicas (Agente + Verificación CLI/Dashboard)
1. **Procedimiento exacto de Rollback en Cloudflare Workers:**
   - Comandos verificados con Wrangler:
     ```powershell
     pnpm exec wrangler deployments list
     pnpm exec wrangler rollback --message "Rollback por incidente <motivo>"
     ```
   - **Tabla de alcance real del rollback** (lo que un ingeniero Senior siempre documenta):
     - ✅ **Sí revierte instantáneamente:** código del Worker (Hono API) + assets estáticos de la SPA (`dist/client`). Nota: clientes con PWA abierta actualizarán el Service Worker en la siguiente navegación/recarga.
     - ❌ **No revierte:** migraciones SQL ya ejecutadas en Neon, estado interno SQLite de `CoupleDurableObject`, objetos subidos/borrados en R2, ni secretos (`wrangler secret`) si fueron sobreescritos.
2. **Regla *Expand-and-Contract* para Migraciones SQL en Producción:**
   - Documentar en `docs/operations-runbook.md` y `.agents/skills/db-migrate/SKILL.md`: nunca renombrar ni borrar una columna/tabla en el mismo deploy que cambia el código del Worker.
     - *Deploy 1 (Expand):* añadir columna nullable o con `DEFAULT`, código compatible con ambas.
     - *Deploy 2 (Contract, días después):* retirar lecturas antiguas y eliminar columna si aplica.
   - Así `wrangler rollback` al Deploy anterior **siempre** es seguro contra la base de datos actual.
3. **Procedimiento y Simulacro de Restauración en Neon Free (Point-in-Time Restore vía Branching):**
   - Documentar el flujo seguro sin pisar `main` a ciegas en Neon Console:
     1. En Neon Console → **Branches → Create Branch** seleccionando **Time / LSN (Point in time)** dentro de la ventana de retención gratuita de Neon (antes del incidente).
     2. Copiar el connection string directo de esa nueva rama de recuperación (`ep-...`) e inspeccionar las tablas afectadas localmente con `psql` o `pnpm run db:studio` (solo lectura/verificación).
     3. Dos rutas de recuperación según gravedad:
        - *Quirúrgica (1 pareja o pocas filas afectadas):* exportar/reinsertar solo las filas afectadas hacia la rama principal.
        - *Total (migración destructiva o corrupción masiva):* promover la rama restaurada en Neon o actualizar el destino de Cloudflare Hyperdrive (`wrangler hyperdrive update <ID> ...`) + secreto `DATABASE_URL`, y luego borrar la rama temporal para no consumir almacenamiento del Free Tier de Neon (0.5 GB).

#### Simulacro de verificación (sin riesgo para producción)
- El agente ejecuta `pnpm exec wrangler deployments list` (solo lectura) para verificar acceso e historial de versiones desplegadas.
- El usuario (en 5 minutos en Neon Console) crea una rama de prueba a "hace 5 minutos", comprueba que se crea en segundos y la **elimina inmediatamente** para dejar el consumo de storage de Neon intacto.

#### Riesgos y mitigación
- 🟡 **Precaución en el simulacro:** **Nunca** ejecutar `wrangler rollback` real contra producción durante el simulacro si hay cambios activos no deseados; solo validar `wrangler deployments list` en lectura. En Neon, asegurarse de **borrar la rama de prueba** al terminar el simulacro para no acumular bytes hacia el límite de `0.5 GB` del plan Free.

#### Criterios de aceptación (Fase 3)
- [ ] `docs/operations-runbook.md` incluye los comandos exactos de rollback, la matriz de qué revierte/qué no, la regla *expand-and-contract* y el paso a paso de Neon PITR.
- [ ] `.agents/skills/db-migrate/SKILL.md` incluye la guarda *expand-and-contract* para migraciones futuras.
- [ ] Simulacro de lectura (`wrangler deployments list` + creación/borrado de branch en Neon) validado.
- [ ] Commit atómico: `docs(ops): document worker rollback, expand-contract migrations, and Neon PITR`.

<div align="center">
  <a href="https://lazus.app">
    <img src="docs/references/hero-readme.webp" alt="LazUs — PWA mobile-first para parejas" width="100%" />
  </a>

  <p>
    <strong>PWA mobile-first para parejas</strong> con interacciones físicas NFC, sincronización offline-first y revelación ciega <em>Zero-Leak</em>.
  </p>

  <p>
    <a href="https://lazus.app"><strong>lazus.app</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/PatoCrazy2/LazUs/actions/workflows/ci.yml">
      <img src="https://github.com/PatoCrazy2/LazUs/actions/workflows/ci.yml/badge.svg" alt="CI" align="absmiddle" />
    </a>
  </p>

  <p>
    <a href="#funcionalidades-implementadas">Funcionalidades</a> ·
    <a href="#arquitectura">Arquitectura</a> ·
    <a href="#offline-first-y-sincronización">Offline &amp; Sync</a> ·
    <a href="#tech-stack">Stack</a> ·
    <a href="#seguridad-y-resiliencia">Seguridad</a> ·
    <a href="#arranque-local">Arranque local</a> ·
    <a href="#documentación-y-adrs">Docs &amp; ADRs</a>
  </p>
</div>

---

## Qué es LazUs

LazUs es una aplicación web progresiva (PWA) privada diseñada exclusivamente para **dos personas vinculadas**. No es una red social ni una app de citas: reemplaza el ruido público por pequeñas dinámicas diarias, gestos físicos mediante pulseras o tags NFC y un mural privado de recuerdos compartidos, todo diseñado para operar en producción sobre el tier gratuito ($0/mes) de Cloudflare y Neon.

| Diferenciador | Enfoque técnico |
| :--- | :--- |
| **Zero-Leak Blind Reveal** | Ninguno puede ver la respuesta o foto del otro hasta que ambos completen la actividad del día. La omisión se fuerza en SQL y en los contratos WebSocket/Push, nunca en el cliente. |
| **NFC universal (iOS y Android)** | Pulseras y tags grabados con URLs HTTPS estándar (`/link/:tagId`, `/tap/:tagId`) y auto-asignación JIT, sin depender de Web NFC API. |
| **Offline-First con autoridad en servidor** | Arranque instantáneo con Dexie (IndexedDB) y cola Outbox idempotente, con PostgreSQL como única fuente de verdad para permisos y revelaciones. |
| **Tiempo real y media sin coste de egress** | Cloudflare Durable Objects con WebSocket Hibernation API, Web Push nativo (VAPID/RFC 8291) y almacenamiento privado en R2 con URLs firmadas. |

---

## Funcionalidades implementadas

- **Autenticación híbrida:** Registro e inicio de sesión con correo y contraseña o Google OAuth 2.0 (PKCE con `nonce`/`codeVerifier` en cookie `HttpOnly; SameSite=Lax` de un único uso y `state` aleatorio en URL), verificación de correo por `POST`, recuperación de contraseña y cuentas híbridas.
- **Emparejamiento NFC y respaldo digital:** Auto-reclamo silencioso de pulseras vírgenes (`/link/:tagId`), vinculación atómica con bloqueo `FOR UPDATE` en PostgreSQL y códigos temporales de 24 h (`LZ-XXXXXXXX`, 40 bits Crockford Base32 con revocación de previos y rate limiting) para parejas a distancia.
- **Actividades diarias y Blind Reveal:** Catálogo de 3 ejes (categoría, tono, ocasión), cálculo de fecha lógica por zona horaria (`couples.timezone`) con prioridad a aniversarios/fechas especiales, cadencia de ~2 retos con foto por semana, formatos interactivos (`text_only`, `choice`, `scale`, `prediction`, música vía iTunes Search API, fotos en R2 y dibujo vectorial con *replay* paralelo) y calendario mensual de recuerdos bajo demanda (`/moments`).
- **Tiempo real y notificaciones Web Push:** Presencia en vivo, gestos de afecto hápticos (`/tap/:tagId`), señales instantáneas de emparejamiento y revelación vía Durable Objects, notificaciones Web Push cifradas (`aes128gcm`), deep-linking contextual al abrir avisos (incluyendo iOS Safari Standalone) y aviso diario automático a las **09:00 hora local** de cada pareja.
- **Mural LazUs continuo (Álbum Único Unificado) y recorte de siluetas:** Fusión de fotos de retos revelados y capturas espontáneas (tope diario de 20 por pareja) en bloques fijos cronológicos de 8–10 fotos con rango de fechas automático, horneado WebP / fallback JPEG nativo en iOS Safari (`≤ 350 KB`) de bloques cerrados, virtualización $O(1)$ por viewport (máx. 3 bloques activos en RAM para iOS Safari), recorte de siluetas HD (`1080 px`) en Web Worker dedicado (`600 px` de inferencia con *fast-path* Zero-PNG) y exportación PNG 9:16 por bloque centrado desbloqueada desde 2 fotos.
- **Experiencia PWA nativa:** Instalación guiada en iOS Standalone, soporte nativo de `beforeinstallprompt` / `appinstalled` en Android (`pwaInstallStore.ts` en *Ajustes* y tarjeta descartable en *Hoy*), `<meta name="theme-color">` dinámico sincronizado con las 5 atmósferas *Liquid Silk* y navegación fluida *Liquid Glass*.

---

## Arquitectura

```mermaid
flowchart LR
    subgraph Client["PWA Mobile-First (React 19 + Vite)"]
        App["SPA + TanStack Router / Query"]
        Dexie["Dexie (IndexedDB + Outbox)"]
        SW["Service Worker (Workbox + Push)"]
        Worker["Cutout Web Worker (ONNX/WASM)"]
    end

    subgraph Edge["Cloudflare Workers"]
        API["Hono API (/api/*)"]
        DO["Durable Objects\n(WebSocket Hibernation)"]
        Cron["Cron Triggers\n0 * * * * · 0 4 * * *"]
    end

    subgraph Infra["Persistencia y Servicios"]
        PG["Neon PostgreSQL\n(Hyperdrive sin caché)"]
        R2["Cloudflare R2 Privado\n(lazus-media)"]
        Push["APNs / FCM\n(VAPID RFC 8291)"]
        Resend["Resend (Email)"]
    end

    App <--> Dexie
    App <--> Worker
    App <-->|"HTTPS JSON"| API
    App <-->|"WSS"| DO
    App -->|"PUT/GET SigV4"| R2
    API --> PG
    API --> R2
    API --> DO
    API --> Push
    API --> Resend
    Cron --> PG
    Cron --> R2
    Cron --> Push
    Push --> SW
```

### Flujo de datos y tareas programadas
- **Lecturas y mutaciones:** Todas las rutas `/api/*` entran al Worker de Hono (`run_worker_first`) con `Cache-Control: no-store` y consultan PostgreSQL vía Cloudflare Hyperdrive (`--caching-disabled true`) para garantizar consistencia *read-after-write*.
- **Media directa a R2:** El cliente solicita URLs prefirmadas de corta duración (`PUT <= 10 min`, `GET <= 15 min`) con `content-length` firmado en SigV4 y sube/lee directamente contra el bucket privado `lazus-media`, sin proxear archivos por el Worker.
- **Cron Triggers (`wrangler.jsonc`):**
  - `0 * * * *` (horario): `notifyDailyActivityAvailable` envía el aviso diario a las 09:00 locales según `couples.timezone` (excluyendo a quien ya respondió, idempotente vía `consumeRateLimit`).
  - `0 4 * * *` (diario, 04:00 UTC): purga de datos de autenticación expirados (`cleanupExpiredAuthData`), compilación de collages semanales y limpieza paginada de objetos huérfanos en R2 (`couples/` >24 h sin referencia en BD, con cursor persistido en PostgreSQL).

---

## Offline-First y sincronización

La capa local en `src/db/` está diseñada para que la PWA responda al instante incluso sin cobertura, sin comprometer la integridad de los datos:

- **Almacenamiento local (Dexie / IndexedDB):** Mantiene las tablas `profile`, `couple`, `activities`, `outbox`, `pending_media`, `subject_cutouts` (caché LRU de siluetas), `mural_wall_prefs` (ediciones por bloque) y `mural_baked_blocks` (caché LRU de bloques horneados en WebP / fallback JPEG nativo en iOS Safari `≤ 350 KB`).
- **Patrón Outbox e idempotencia:** Cada mutación originada en cliente asigna un `client_mutation_id` (UUIDv4) antes de persistirse en `db.outbox`. El servidor registra las claves procesadas en `idempotency_keys` para absorber reintentos sin duplicar respuestas, fotos ni emparejamientos.
- **Política de reintentos y Dead-Letter Queue (`src/db/outbox.ts`):**
  - Errores de red o `5xx`: reintento automático con *exponential backoff* + *jitter*.
  - Errores de cliente o negocio (`4xx`): se marcan como `failed_permanent` (Dead-Letter Queue) para evitar bucles infinitos.
- **Autoridad de datos:** IndexedDB nunca se usa para validar permisos ni desbloquear el Blind Reveal; PostgreSQL decide el estado definitivo y la PWA reconcilia al volver de segundo plano (`visibilitychange`, `focus`, `pageshow`, `online`).

---

## Tech Stack

| Responsabilidad | Tecnologías | Por qué se eligió |
| :--- | :--- | :--- |
| **Frontend** | React 19, Vite, TypeScript, Tailwind CSS v4, Framer Motion, TanStack Router | SPA móvil instalable con tipado estricto, deep-linking seguro para NFC y animaciones fluidas sin coste de SSR. |
| **Backend** | Hono, `@cloudflare/vite-plugin` (`workerd`), Zod, Web Crypto API | API edge ligera que comparte runtime local con Vite; criptografía estándar (PBKDF2, PKCE, VAPID ES256, `aes128gcm`) sin dependencias Node incompatibles. |
| **Database & Storage** | PostgreSQL (Neon en prod, Docker 16 en dev), Drizzle ORM, Cloudflare Hyperdrive, Cloudflare R2 | Integridad relacional y bloqueos `FOR UPDATE` para pairing/reveal; R2 privado zero-egress para fotos y pesos ONNX. |
| **Offline & Sync** | Dexie.js (IndexedDB), TanStack Query v5, Workbox (`vite-plugin-pwa`), Cloudflare Durable Objects | Arranque instantáneo offline con cola Outbox y sincronización en vivo de bajo coste mediante WebSocket Hibernation API. |
| **Infrastructure & Deployment** | Cloudflare Workers (Static Assets + Cron Triggers), Resend, GitHub Actions, Vitest, Oxlint | Operación en producción sobre tier gratuito ($0/mes) con CI automatizado sobre PostgreSQL real. |

---

## Seguridad y resiliencia

- **Blind Reveal Zero-Leak:** SQL omite físicamente contenido, payload y `media_key` de la pareja hasta `status === 'revealed'`; los eventos WebSocket (`SafeRealtimeEventSchema.strict()`) y Push (`SafePushPayloadSchema.strict()`) prohíben cualquier campo de contenido.
- **Hardening de autenticación y sesiones:** Rate Limiting **triple atómico** en PostgreSQL (`INSERT ... ON CONFLICT DO UPDATE`, incluyendo `ip:login_global:<ip>` 25/15m anti-*password spraying*, `ip:login:<ip>:<email>` 5/15m aislado por IP, `email:login:<email>` 30/15m con pausa acotada de 5 min sin DoS prolongado, rate limit por email/IP en `/register` y límite por `userId` en `/set-password`), respuesta genérica `400` anti-enumeración con PBKDF2 constante en `/register`, **PBKDF2 dummy anti-timing** en `verifyPassword`, expiración absoluta máxima de sesión de **90 días** (acotando *sliding expiration* y purgada en `cleanupExpiredAuthData`), consumo atómico de `auth_tokens` (`UPDATE ... WHERE used_at IS NULL AND expires_at > NOW() RETURNING`), `deleteCookie` en `/logout` con flags completas (`Path=/`, `HttpOnly`, `Secure`, `SameSite=Lax`), verificación Cloudflare Turnstile fail-closed en `/register`, `/forgot-password` y `/resend-verification`, cookie `HttpOnly` de un único uso contra Login CSRF/PKCE en Google OAuth, `sanitizeInternalRedirect` contra *open redirects* (`//` y `/\`), neutralización atómica de *squatting* en Google OAuth y desbloqueo BFCache (`pageshow`) en `GoogleAuthButton`.
- **Validación, CORS, CSRF y cabeceras HTTP:** Defensa CSRF en profundidad en rutas mutantes `/api/*` (`POST`/`PUT`/`PATCH`/`DELETE`) validando `Sec-Fetch-Site`, `Origin` y `Referer` (exigiendo origen válido cuando viaja `lazus_session` en producción), validación estricta de `Origin` en el upgrade WebSocket `/api/realtime/ws` y tope de **5 WebSockets simultáneos por `userId`** en `CoupleDurableObject`, `HTTPException → 400` ante JSON mal formado (sin falsos `500`), `jsonValidator` (`server/lib/validation.ts`) sanitizando `ZodError`/`issues` en todas las rutas, validación explícita de UUIDs en parámetros `:id` y `https:` estricto en `MusicTrackSchema`, sanitización de `media_key`/`payload` en actividades no multimedia, CORS estricto por entorno (`APP_BASE_URL` en producción), CSP en `/api/*`, `public/_headers` para Static Assets (`HSTS`, `Referrer-Policy`, `CSP` sin `'unsafe-inline'` en `script-src`) y auditoría continua de dependencias en CI (`pnpm audit`).
- **Media, Pairing, Concurrencia y Push endurecidos:** Cuotas diarias y acumuladas por pareja en `/upload-url` (`couple_media_usage`), limpieza R2 con cursor persistente (`maintenance_jobs_state`) y borrado del collage previo al re-renderizar, rate limiting en `view-url`, `view-urls`, `collages`, `segmentation-assets` (con allowlist fija de 23 assets) y `claim-tag` (atómico `WHERE owner_user_id IS NULL` + tope de 5 tags por usuario), registro obligatorio en BD para firmar `view-url(s)`, omisión de PII (`owner`) en `/couple/resolve/:identifier` para anónimos o `already_paired`, bloqueos `FOR UPDATE` en `couples`/`users` para emparejamiento, cooldown de afecto y límite diario del mural, validación de `userId`/`operationType`/`resource_id` en `idempotency_keys` después del `FOR UPDATE` (incluyendo `executeAtomicPairing`), allowlist anti-SSRF en `PushEndpointSchema`, validación de punto P-256 (`0x04` + ECDH), tope de 10 suscripciones por usuario, aislamiento `Promise.allSettled` en el cron diario, verificación servidor `HEAD` en R2 y fallo cerrado fuera de `development`/`test` en `dev-object` y credenciales R2.

> El detalle completo por subsistema está documentado en [docs/architecture/engineering-deep-dive.md](docs/architecture/engineering-deep-dive.md).

---

## Arranque local

### Requisitos previos
- **Node.js** v20+ o v22 LTS
- **pnpm** v10 (`npm install -g pnpm`) — *obligatorio; no usar `npm` ni `yarn`*
- **Docker Desktop** (PostgreSQL 16 local)

### 1. Clonar e instalar dependencias
```bash
git clone https://github.com/PatoCrazy2/LazUs.git
cd LazUs
pnpm install
```

### 2. Configurar variables de entorno
```bash
cp .env.example .env.local
```
Para el runtime local de Cloudflare Workers (`workerd`), coloca los secretos en `.dev.vars` (ignorado por Git) usando `127.0.0.1:5432` en `DATABASE_URL` para evitar timeouts IPv6 en Windows/Docker:

| Variable(s) | Uso | Requerida en dev |
| :--- | :--- | :--- |
| `DATABASE_URL`, `AUTH_SECRET`, `APP_BASE_URL` | PostgreSQL local, firma de sesiones/state y origen base (`http://localhost:5173`) | Sí |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth 2.0 (callback `http://localhost:5173/api/auth/google/callback`) | Opcional |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push P-256 (generar con `pnpm run vapid:generate`) | Opcional |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Envío de correo (en local los enlaces se imprimen en consola si falta) | Opcional |
| `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile en `/register` y `/forgot-password` | Opcional |

### 3. Base de datos, migraciones y seed
```bash
docker compose up -d
pnpm run db:migrate
pnpm run db:seed
```
*(Opcional)* Inspecciona las tablas con `pnpm run db:studio`.

### 4. Ejecutar el entorno unificado (`workerd` + Vite)
```bash
pnpm run dev
```
La SPA y la API Hono se sirven juntas en `http://localhost:5173`. Verifica salud y conexión a PostgreSQL con:
```bash
curl http://localhost:5173/api/health
```

---

## Tests y calidad

La suite de Vitest corre de forma secuencial (`fileParallelism: false`) contra PostgreSQL local con `TRUNCATE` en cascada entre pruebas *(ejecutar `pnpm test` limpia las tablas locales de desarrollo)*. El pipeline [.github/workflows/ci.yml](.github/workflows/ci.yml) valida linter, compilación, migraciones y tests en cada `push` y PR hacia `main`.

```bash
pnpm test          # Suite completa (Vitest)
pnpm run lint      # Oxlint
pnpm run build     # TypeScript estricto + bundle PWA de producción
```

### Pruebas E2E (Playwright)

Las pruebas end-to-end viven en `e2e/` y levantan la app real (`vite` + `@cloudflare/vite-plugin` con Durable Objects y R2 local) contra una base de datos aislada `lazus_e2e` (con un catálogo determinista `text_only` y truncado automático entre tests).

```bash
pnpm run test:e2e                                  # Corre Chromium y WebKit (iPhone 14)
pnpm exec playwright test --project=chromium       # Solo Chromium
pnpm run test:e2e:ui                               # Modo interactivo con Inspector/Timeline
pnpm exec playwright show-trace test-results/<caso>/trace.zip  # Inspeccionar trace tras un fallo
```

En GitHub Actions ([.github/workflows/e2e.yml](.github/workflows/e2e.yml)):
- **PRs hacia `main`:** corre únicamente `chromium` como check requerido, en paralelo con `build-and-test`.
- **`push` a `main` (post-merge):** corre `webkit-iphone` para detectar diferencias de motor (IndexedDB, Safari/iOS). **Política ante fallos:** un fallo de WebKit en `main` se trata como bug; se abre un fix inmediato o se revierte el PR causante (no se ignora).
- **Pre-release (`workflow_dispatch`):** ejecuta manualmente ambos proyectos (`chromium` + `webkit-iphone`) desde la pestaña *Actions → E2E → Run workflow*.

**Cobertura organizada por capas en `tests/`:**
- `tests/unit/` — Criptografía (PBKDF2, PKCE, VAPID/RFC 8291), esquemas Zod, tiendas Dexie offline, motor de dibujo, cadencia de fotos, presupuesto de recortes y tematización.
- `tests/middleware/` — `authMiddleware`, sliding expiration y control de sesiones.
- `tests/api/` — Integración real Hono + PostgreSQL: auth/OAuth/rate-limit, emparejamiento NFC concurrente (`409`), Blind Reveal Zero-Leak, Durable Objects Hibernation, Web Push, R2/Mural y cabeceras de seguridad.
- `tests/frontend/` — Componentes clave, navegación Liquid Glass, `MonthlyYopeWall`, `DrawingReplayViewer`, notificaciones iOS/Android y cliente Realtime.

---

## Producción y despliegue

LazUs opera en **`https://lazus.app`** sobre Cloudflare Workers + Neon + R2 (`lazus-media`).

```bash
pnpm run segmentation:sync -- --remote   # Sube pesos ONNX al bucket R2 privado (una vez)
pnpm run deploy                          # Compila (tsc + vite build) y despliega en Workers
```

Runbooks completos antes de desplegar:
- [docs/production-deploy-checklist.md](docs/production-deploy-checklist.md) — Migraciones en Neon, secretos Wrangler y auditoría $0/mes.
- [docs/r2-production-setup.md](docs/r2-production-setup.md) — CORS de R2, sincronización del modelo ONNX privado y limpieza de objetos huérfanos.

---

## Estructura del proyecto

Repositorio de paquete único organizado bajo **Vertical Slice Architecture** (los features no importan módulos internos entre sí; los contratos compartidos viven en `shared/`):

```text
LazUs/
├── public/                     # Iconos PWA, OG image y _headers (CSP/HSTS en Static Assets)
├── drizzle/migrations/         # Migraciones SQL declarativas (0000 – 0008)
├── shared/                     # Contratos compartidos Edge & Browser (esquemas Zod y tipos DTO)
├── server/                     # Backend Hono en Cloudflare Workers
│   ├── index.ts                # Entrypoint API, cabeceras globales, CORS y Cron Triggers
│   ├── db/                     # Conexión Drizzle, schema autoritativo y seeds
│   ├── lib/                    # rate-limit.ts (atómico en PG) y validation.ts (jsonValidator)
│   └── features/               # auth · couple · activities · affection · media · notifications · realtime
├── src/                        # Frontend PWA (React 19 + Vite)
│   ├── sw.ts                   # Service Worker tipado (Workbox + Web Push + deep-linking)
│   ├── db/                     # Dexie.js local, Outbox con DLQ y caché de siluetas
│   ├── components/             # Layout (FloatingBottomNav, TabCascade) y UI WebGL/Liquid Chrome
│   ├── features/               # auth · couple · activities · affection · media · nfc · notifications · realtime
│   └── router.tsx              # Rutas tipadas (TanStack Router) y deep linking NFC
├── tests/                      # Suite Vitest (unit · middleware · api · frontend · helpers)
├── docs/                       # Ingeniería profunda, ADRs, planes y guías de despliegue
├── docker-compose.yml          # PostgreSQL 16 local
├── wrangler.jsonc              # Configuración Cloudflare Workers, DO, R2, Hyperdrive y Crons
└── GEMINI.md                   # Directivas canónicas del proyecto
```

---

## Documentación y ADRs

### Ingeniería y decisiones (ADRs)
- [docs/architecture/engineering-deep-dive.md](docs/architecture/engineering-deep-dive.md) — Detalle técnico por subsistema y Cron Triggers.
- [ADR-001: NFC con URLs HTTPS estándar](docs/adr/001-nfc-standard-urls.md) — Compatibilidad iOS/Android sin Web NFC API.
- [ADR-002: Blind Reveal forzado en SQL](docs/adr/002-sql-enforced-blind-reveal.md) — Garantía Zero-Leak en API, Realtime, Push y R2.
- [ADR-003: Edge $0/mes (Hibernation + Rate Limit en PG)](docs/adr/003-zero-cost-edge-realtime-and-ratelimit.md) — Realtime sin polling y rate limiting atómico sin Redis.
- [ADR-004: Recorte de siluetas en Web Worker + R2 privado](docs/adr/004-private-r2-worker-cutouts-ios-budget.md) — Presupuesto de memoria en iOS Safari y desacoplamiento nativo.

### Operación y QA en dispositivo real
- [docs/operations-runbook.md](docs/operations-runbook.md) — Runbook de operación `< 5 min`, alertas \$0/mes, rollback y PITR en Neon.
- [docs/qa/IOS_REAL_DEVICE_QA_PROTOCOL.md](docs/qa/IOS_REAL_DEVICE_QA_PROTOCOL.md) — Protocolo reproducible en iPhone físico (`?perf=1`, Zero-PII).
- [docs/qa/IOS_BASELINE_REPORT.md](docs/qa/IOS_BASELINE_REPORT.md) — Baseline real medido en iPhone 16e (iOS 27.2.1).

### Especificaciones canónicas
- [00_PROJECT_CONTEXT.md](00_PROJECT_CONTEXT.md) — Visión del producto, tono emocional y modelo de dominio.
- [01_CORE_FLOWS.md](01_CORE_FLOWS.md) — Flujos de emparejamiento, NFC, Blind Reveal y sincronización offline.
- [02_STACK_AND_ARCHITECTURE.md](02_STACK_AND_ARCHITECTURE.md) — Principios arquitectónicos y fronteras del sistema.
- [03_DEPLOYMENT_AND_INFRA.md](03_DEPLOYMENT_AND_INFRA.md) — Estrategia de infraestructura $0/mes en Cloudflare.
- [GEMINI.md](GEMINI.md) — Invariantes y reglas de ingeniería del repositorio.

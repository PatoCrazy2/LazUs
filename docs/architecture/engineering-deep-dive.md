# LazUs — Ingeniería y Arquitectura a Fondo

> Documento técnico de referencia que concentra el detalle de implementación por subsistema de **LazUs** (`https://lazus.app`), manteniendo el [README principal](../../README.md) ágil y orientado al arranque rápido.

---

## 1. Autenticación, Criptografía y Hardening

- **Zero-Leak DTO:** `GET /api/auth/me` y los endpoints de sesión devuelven únicamente un DTO seguro (`id`, `email`, `displayName`, `avatarUrl`, `emailVerified`, `hasPassword`), omitiendo en la capa de datos hashes de contraseña y tokens.
- **PBKDF2 con Mitigación Anti-Timing:** Contraseñas derivadas con Web Crypto API (PBKDF2, 100k iteraciones). `verifyPassword` ejecuta una derivación PBKDF2 *dummy* cuando el usuario no existe o carece de contraseña local para igualar tiempos de respuesta y evitar enumeración de cuentas.
- **Sesiones Hasheadas con *Sliding Expiration*:** La cookie `lazus_session` (`HttpOnly`, `SameSite=Lax`, `Secure` en producción) se guarda como hash SHA-256 en `sessions`. Si restan menos de 7 días para expirar, se renueva automáticamente por 30 días adicionales.
- **Google OAuth 2.0 Endurecido:**
  - Flujo PKCE (`S256`), parámetro `state` firmado con HMAC-SHA256 (TTL 10 min) y `redirect_uri` derivado consistentemente de `APP_BASE_URL`.
  - `sanitizeInternalRedirect` bloquea *open redirects* incluyendo prefijos `//` y `/\`.
  - `"run_worker_first": ["/api/*"]` en `wrangler.jsonc` garantiza que las navegaciones `GET` a `/api/auth/google` y `/api/auth/google/callback` entren directamente a Hono antes del fallback SPA.
  - `GoogleAuthButton` escucha `pageshow` para desbloquear el estado de carga si el usuario vuelve mediante **BFCache** tras cancelar OAuth.
- **Prevención de Toma de Cuentas (Caso B — Squatting):** Si un usuario autentica con Google OAuth verificado sobre un correo registrado pero no verificado (`email_verified = false`), el backend de forma atómica transfiere la titularidad, marca `email_verified = true`, anula `password_hash = NULL`, revoca todas las sesiones activas y purga los tokens pendientes.
- **Verificación de Email Anti-Prefetching (`POST /api/auth/verify-email`):** Exige acción explícita `POST` desde la UI con `Referrer-Policy: no-referrer` para evitar que escáneres de correo corporativo (Outlook Safe Links, Google Workspace) consuman tokens por prefetching `GET`.
- **Cuentas Híbridas y Reseteo Estricto:** Usuarios creados vía Google pueden asignar contraseña usando `forgot-password → reset-password` en orden estricto: validar token → actualizar hash → marcar token consumido → purgar sesiones previas → emitir nueva sesión.
- **Envío de Correo Resiliente (Resend):** Envíos no bloqueantes envueltos en `try/catch`; si el proveedor falla o hay límites de sandbox, el estado y tokens persisten en PostgreSQL sin romper la respuesta HTTP.
- **Resiliencia Cliente (Auth + Offline):**
  - Sincronización del perfil en Dexie (`authStore`) para arranques en frío offline.
  - `hasResolvedInitialAuth` (transición monotónica `false → true`) desacopla el montaje de `<Outlet />` de `isLoading`/`isFetching` de TanStack Query v5.
  - Timeout de seguridad de 4 s en `useAuth` (con `clearTimeout` atómico) para evitar pantallas de carga congeladas si falla la red.
  - Purga atómica en logout: `queryClient.clear()` + `authStore.clearProfile()`.

---

## 2. Blindaje de API, Rate Limiting y Cabeceras HTTP

- **Rate Limiter Atómico en PostgreSQL (`server/lib/rate-limit.ts`):** `consumeRateLimit` usa `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` sobre `login_attempts` (sin Redis ni migraciones extra), combinado con `getClientIp(c)` (`cf-connecting-ip` → `x-forwarded-for` → `x-real-ip` → `127.0.0.1`).
- **Rate Limiting Triple en Login:**
  - **IP Global (`ip:login_global:<ip>`):** 25 intentos fallidos / 15 min por IP (anti-*password spraying* / *credential stuffing*; no se limpia al iniciar sesión).
  - **Local (`ip:login:<ip>:<email>`):** 5 intentos fallidos / 15 min por par IP + correo.
  - **Global por correo (`email:login:<email>`):** 20 intentos fallidos / 1 hora independientemente de la IP (anti-botnet / proxies rotativos).
- **Límites por Dominio (`429` + `Retry-After`):**
  - `POST /api/media/upload-url`: 40 / 15 min por pareja.
  - `POST /api/notifications/test`: 5 / 5 min por usuario.
  - `GET /api/couple/resolve/:identifier`: 30 / 15 min por IP (anti-enumeración de códigos `LZ-XXXXXX` y tags NFC).
  - `GET /api/activities/music/search`: 30 / 5 min por usuario.
- **Validación y Sanitización de Errores:**
  - `jsonValidator` (`server/lib/validation.ts`) sanitiza `ZodError`/`issues` en todas las rutas, devolviendo únicamente `{ error: string }`.
  - `app.onError` convierte `HTTPException` (incluyendo JSON mal formado) en `400` sin generar falsos `500`. En producción, los `500` registran solo metadatos técnicos (`name`, `path`, `method`, `code`) y responden `{ error: 'Error interno del servidor' }`.
  - `GET /api/health` omite mensajes crudos de PostgreSQL/Hyperdrive ante errores de conexión.
- **CORS Estricto y Cabeceras de Seguridad:**
  - En `production`, CORS permite únicamente `APP_BASE_URL` (incluyendo `PATCH` en `allowMethods`). En `development`/`test` permite también `localhost` y `127.0.0.1`.
  - Middleware global en `/api/*` (omite upgrades WebSocket `101`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(), payment=(), usb=()`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` y `Strict-Transport-Security` en producción.
  - `public/_headers` aplica cabeceras equivalentes a los Cloudflare Workers Static Assets, con **CSP calibrada sin `'unsafe-inline'` en `script-src`**.

---

## 3. Emparejamiento y Tags NFC

- **Auto-Asignación JIT (Sin Botones):** Al acercar el teléfono a un tag virgen, el backend lo resuelve como `{ type: 'nfc_tag', state: 'unclaimed' }` y la PWA lo reclama automáticamente vía `POST /api/couple/claim-tag`.
- **Inferencia de Formato:** Distingue automáticamente códigos digitales (`/^LZ-[A-Z0-9]{4,8}$/i`, generados con Web Crypto API y vigencia de 24 h) de tags físicos NFC.
- **Ritual de Unión Atómico:** Transacción PostgreSQL que bloquea ambos usuarios con `FOR UPDATE`, valida pertenencia única (`CoupleConflictError → 409`), crea `couples`, inserta `partner_a`/`partner_b` en `couple_members` y vincula ambas pulseras al `couple_id`.
- **Idempotencia y Consistencia *Read-After-Write*:** `client_mutation_id` en `idempotency_keys`, reconciliación al volver con `visibilitychange`, Hyperdrive con `--caching-disabled true` y `Cache-Control: no-store` en `/api/*`.
- **Resolución Pública Segura:** `optionalAuthMiddleware` permite inspeccionar `/link/:identifier` tanto a usuarios anónimos como autenticados sin rechazos `401` prematuros.

---

## 4. Actividades Diarias y Blind Reveal

- **Taxonomía de 3 Ejes (`activity_prompts`):** Tema/Categoría (10 categorías), Tono (`light`, `playful`, `tender`, `deep`) y Ocasión (`daily`, `special_date`, `long_distance`).
- **Zona Horaria y Fechas Especiales:** `logical_date` calculada con `couples.timezone`, dando prioridad a `anniversary_date` y fechas `MM-DD` (`02-14`, `12-25`, `01-01`).
- **Formatos Interactivos:** `text_only`, `choice`, `scale`, `prediction`, `music` (iTunes Search API con portada HD + preview 30 s), `photo_only`, `both`, `voice` y **`drawing`** (trazos normalizados `[0..1]` con `perfect-freehand` y *replay* paralelo de ~2 s al revelar).
- **Cadencia Semanal de Fotos (`prompt-cadence.ts`):** Garantiza ~2 actividades con foto por semana (1 L–V + 1 S–D) sobre 20 prompts con foto para nutrir el Mural Mensual sin repetir prompts recientes.
- **Invariante *Zero-Leak*:** Mientras `status !== 'revealed'`, SQL omite físicamente la respuesta y media de la pareja; las respuestas son inmutables (`409` al reintentar) y se revelan atómicamente al llegar la segunda entrega.
- **Calendario Bajo Demanda (`/moments`):** `GET /api/activities/calendar?month=YYYY-MM` devuelve solo fechas `revealed` (cero `submissions` ni firmas R2 al cargar); el detalle se solicita al tocar un día (`GET /api/activities/:id/results`).

---

## 5. Tiempo Real (Durable Objects) y Web Push

### Realtime con WebSocket Hibernation
- **`CoupleDurableObject`:** 1 instancia por `couple_id` con `acceptWebSocket`, `serializeAttachment` y `setWebSocketAutoResponse('ping', 'pong')` para consumo mínimo en hibernación.
- **Contrato Zero-Leak (`SafeRealtimeEventSchema.strict()`):** Solo viajan señales seguras (`partner_online`, `partner_offline`, `partner_submission_completed`, `activity_ready_to_reveal`, `affection_received`, `couple_paired`, `mural_photo_added`); nunca respuestas ni `media_key`.
- **Emparejamiento en Vivo:** Sala hibernada `user:<userId>` (0 polling a Neon) que entrega `couple_paired` y se autolimpia (`close(1000)` + `storage.deleteAll()`).
- **Cliente Resiliente:** Backoff exponencial + jitter, *pong timeout* (5 s) anti-sockets zombie en Android Chrome PWA, y reconciliación en `visibilitychange` / `focus` / `pageshow` / `online` / señal `LAZUS_PUSH_SIGNAL`.

### Notificaciones Web Push (VAPID / RFC 8291)
- **Motor Web Crypto Puro:** Firma VAPID JWT (`ES256` / RFC 8292) y cifrado `aes128gcm` (RFC 8291 / RFC 8188) nativos en Cloudflare Workers.
- **Service Worker (`src/sw.ts`):** VitePWA `injectManifest`, agrupación por `tag` (`renotify: true`), supresión del banner si la PWA está en primer plano (salvo `lazus-test`) y buzón de navegación (`pendingNavigationMailbox.ts`, TTL 45 s) para deep-linking fiable incluso al despertar iOS Safari Standalone.
- **Guardia iOS & Anti-SSRF:** Detecta `display-mode: standalone` en iOS/iPadOS antes de pedir permiso; `PushEndpointSchema` restringe endpoints a HTTPS en proveedores oficiales (Apple, FCM, Mozilla, WNS, Samsung) y purga automáticamente `404`/`410 Gone`.
- **Disparadores & Throttling:** Envío vía `executionCtx.waitUntil` para actividad diaria, revelación, mural, aniversario y latidos (cooldown 10 s / throttle Push 60 s en `POST /api/affection`), más el aviso diario automático a las **09:00 hora local** (`notifyDailyActivityAvailable`).

---

## 6. Media Privada (R2), Mural Mensual y Recorte de Siluetas

- **R2 Privado Zero-Egress (`lazus-media`):** Subidas directas desde cliente (WebP/JPEG) con URLs prefirmadas (`PUT <= 10 min`, `GET <= 15 min`) que firman `content-length` en SigV4, validación servidor `HEAD` antes de registrar `mural_photos`/collages y lectura por lotes (`POST /api/media/view-urls`, hasta 24 claves con verificación Zero-Leak por clave). En producción sin credenciales R2 falla cerrado y `/api/media/dev-object` responde `404`.
- **Fotos Espontáneas:** Registro idempotente (`POST /api/media/mural-photos`) con tope de 20 fotos/día por pareja (`429`), evento Realtime `mural_photo_added` y Push no bloqueante.
- **Mural LazUs Continuo — Álbum Único Unificado (`MomentsGallery` / `MonthlyYopeWall` / `MuralBlockCanvas` / `LazUsModeOverlay`):**
  - Consolida todas las fotos de la pareja (retos diarios revelados + fotos espontáneas `mural_photos`) en un solo álbum continuo, retirando la UI semanal redundante de frontend (endpoints y tabla `weekly_collages` conservados por compatibilidad). Desbloquea descarga/compartido **PNG 9:16** desde 2 fotos.
  - **Bloques Fijos, Baking WebP y Virtualización $O(1)$ (`mural-blocks.ts` / `mural-block-baker.ts`):** Partición cronológica en bloques de **8–10 fotos** etiquetados automáticamente con su rango de fechas (sin expulsar fotos antiguas). El bloque más reciente (`Bloque 0`) es siempre vivo/editable; los bloques cerrados se hornean a **1 imagen WebP (`~780 px @ 0.82`)** con poda LRU (`MAX_BAKED_BLOCKS = 24` en `db.mural_baked_blocks`) y edición puntual bajo demanda. Un `IntersectionObserver` + scroll pasivo `rAF` mantiene activos como máximo **3 bloques** en RAM (placeholder de altura `9:15` con revocación de `ObjectURL` fuera de ventana) y tope de scroll al ras (`pb-0` + `overscroll-y-none`).
  - **Exportación 9:16 HD por Bloque Centrado (`collage-renderer.ts`):** Detecta síncronamente el bloque centrado en el viewport (`findCenteredMuralBlockIndex`), firma en un solo lote las claves no cacheadas vía `POST /api/media/view-urls` y renderiza `1080×1920` con sus `layoutPrefs` persistidas y paridad 1:1 en `focalY`, liberando el Canvas en `finally`.
  - **Motor de Composición 2 Capas (`yope-layout.ts`):** Retículas asimétricas *edge-to-edge* (`2×2`, `2×3`, `2×4`, `2×N`, sin rectángulos flotantes centrales), encuadre focal superior en `backdrop` (`object-[50%_22%]` / `focalY = 0.24`), escala adaptativa `1/√N` desde `N >= 6`, ranking frontal por `qualityScore` y `touchesEdges`, relajación anti-colisión (10 iteraciones protegiendo el tercio superior con peso `2x` y margen superior seguro `>= 7%`), hitboxes ajustados al `aspectRatio` real, swap inteligente de equilibrio y control discreto de escala (`S` / `M` / `L`) con sincronización 1:1 en `collage-renderer.ts`.
  - **Persistencia Local (`muralPrefsStore`, Dexie v9):** `shuffleSeed`, `modeOverrides`, `positionOffsets`, `zOrderOverrides` y `scaleOverrides` persisten debounced en `db.mural_wall_prefs` por `monthKey:blockId`.
- **Recorte de Siluetas Desacoplado (`SubjectCutoutProvider`):**
  - Interfaz agnóstica lista para Capacitor / Apple Vision / ML Kit (`extractSubjectCutoutOutcome` distingue `silhouette`, `no_subject` y `transient_error`).
  - **Resolución dual y Worker efímero (`WebSubjectCutoutProvider` / `cutout.worker.ts`):** Inferencia `@imgly/background-removal` (`isnet_quint8`) acotada a `600 px` dentro de un Web Worker con `OffscreenCanvas` y auto-terminación tras **8 s** de inactividad (`DEFAULT_WORKER_IDLE_TERMINATE_MS`), componiendo la máscara alfa sobre la foto HD de hasta **`1080 px`** (`MAX_RENDER_DIMENSION`). Los pesos ONNX viven en R2 privado (`assets/segmentation/`) servidos vía `GET /api/assets/segmentation/:file` (autenticado + `immutable` + Edge Cache + `CacheFirst` en `sw.ts`).
  - **Limpieza HD, calidad y fallbacks (`cutout-canvas.ts`):** Componentes conexos 4-vecinos (elimina islas `< 3%`), erosión suave `1 px`, descontaminación RGB anti-halo sobre *Seda Obsidiana* (`#07080D`), filtro geométrico (`uncertainRatio <= 0.56` con exención para núcleo opaco sólido `>= 6%`, `perimeterComplexity <= 4.8`, `touchesAllFourEdges` evaluando esquinas y contacto `> 0.40`) con cálculo de `qualityScore` (`0..1`), y **fallback rápido por fondo uniforme** (*flood-fill* desde `>= 3/4` esquinas planas + *feather* `1.5 px` para gráficos 2D/objetos luminosos).
  - **Resiliencia y caché (`cutout-cache.service.ts` / `cutout-budget.ts`):** Cola secuencial (`SequentialCutoutQueue`, concurrencia = 1), presupuesto por bloque en dispositivos lentos (`8 s / 8 siluetas`), no persistencia de `transient_error` en Dexie (`deferred: true` para reintento al tocar), y caché LRU en `db.subject_cutouts` (Dexie v9).

---

## 7. Experiencia PWA, Navegación Líquida y Tematización

- **PWA Android e iOS:**
  - `pwaInstallStore.ts` captura `beforeinstallprompt` / `appinstalled` para ofrecer botón de instalación en **Ajustes** y tarjeta descartable post-respuesta en **Hoy**.
  - `<meta name="theme-color">` dinámico en `index.html` sincronizado con la atmósfera activa y manifest explícito (`id`, `start_url`, `scope`, `lang`) en `vite.config.ts`.
- **Identidad Líquida (`src/components/ui/`):** Fondo WebGL `LiquidSilkBackdropHost`, tarjetas refractivas `LiquidCrystalCard`, tipografía 3D `LiquidChromeText` y burbujas MatCap (`LiquidChromeHeartBubble`, `LiquidChromeBurstCanvas`), con recuperación ante `webglcontextlost`/`webglcontextrestored`.
- **Navegación (`FloatingBottomNav` + `TabCascade`):** Cápsula flotante con *scrubbing* SVG (`buildPinchedPillPath`), 3 vistas montadas para cambio instantáneo y micro-cascada direccional respetando `prefers-reduced-motion`.
- **5 Atmósferas de Seda (`silkThemeStore`):** *Rosa*, *Azul Metálico*, *Plata Titanio*, *Lavanda Perlado* y *Champagne*, derivando tokens RGB dinámicos (`--silk-shadow-rgb`, `--silk-accent-rgb`, `--silk-tint-rgb`, `--silk-magenta-rgb`).

---

## 8. Tareas Programadas (Cloudflare Cron Triggers)

Configuradas en [`wrangler.jsonc`](../../wrangler.jsonc) y despachadas en [`server/index.ts`](../../server/index.ts):

| Expresión Cron | Frecuencia | Tareas ejecutadas |
| :--- | :--- | :--- |
| `0 * * * *` | Cada hora | `notifyDailyActivityAvailable`: envía aviso diario de nueva actividad a las **09:00 hora local** según `couples.timezone`, excluyendo a quien ya respondió e idempotente vía `consumeRateLimit` (sin migraciones). |
| `0 4 * * *` | Diario (04:00 UTC) | `cleanupExpiredAuthData` (purga intentos de login >24 h, tokens y sesiones caducadas), compilación de collages semanales y `cleanupOrphanedR2Objects` (borra objetos bajo `couples/` >24 h sin referencia en PostgreSQL; nunca toca `assets/segmentation/`). |

# LazUs — Mobile-First PWA for Couples

> Intimate Progressive Web App designed exclusively for romantic couples with NFC physical interactions, offline-first data sync, and a Zero-Leak Blind Reveal mechanic.

---

## 1. Visión del Producto y Principios Clave

LazUs **no es** una red social ni una app de citas. Su propósito es fortalecer la conexión íntima de parejas mediante pequeñas dinámicas diarias y toques físicos:

- **Zero-Leak Blind Reveal:** Ninguno de los dos miembros de la pareja puede ver la respuesta del otro hasta que ambos hayan completado su participación en la actividad diaria.
- **Interacciones NFC Físicas:** Uso de pulseras o tags NFC mediante URLs estándar (`/tap/:tagId`, `/link/:tagId`) sin depender de Web NFC API (100% compatible con iOS y Android).
- **Offline-First & Alta Resiliencia:** La app abre instantáneamente y permite registrar respuestas sin conexión mediante Dexie (IndexedDB) y una cola Outbox tolerante a fallos.
- **Arquitectura Eficiente ($0/mes en free tier):** Cloudflare Workers + Durable Objects con WebSocket Hibernation + Neon PostgreSQL + Cloudflare R2.

---

## 2. Stack Tecnológico

| Capa | Tecnologías | Responsabilidad |
| :--- | :--- | :--- |
| **Frontend** | React 19, Vite, TypeScript | SPA PWA, micro-interacciones, animaciones móviles. |
| **Tooling & Runtime** | `@cloudflare/vite-plugin` (v1.56+) | Integración de Hono/Workers en Vite bajo un proceso único (`workerd`). |
| **Estilos & UI** | TailwindCSS v4, Framer Motion, Lucide | Interfaz íntima, moderna y háptica. |
| **Enrutamiento** | TanStack Router | Enrutamiento tipado, Context reactivo y deep linking para NFC. |
| **Estado Remoto** | TanStack Query v5 | Caching, reintentos y desacoplamiento de estado de sincronización. |
| **DB Local (Offline)** | Dexie.js (IndexedDB) | Persistencia local, velocidad y cola Outbox. |
| **Service Worker** | Workbox (VitePWA) | Precaching offline y Web Push Notifications. |
| **Backend API** | Hono | API edge ultraligera en Cloudflare Workers. |
| **Autenticación & Crypto** | Web Crypto API, Google OAuth 2.0 | PBKDF2 (100k iteraciones), PKCE, HMAC state, sesiones SHA-256. |
| **Servicio de Correo** | Resend | Verificación de email y reseteo de contraseñas no bloqueante. |
| **Base de Datos** | PostgreSQL (Neon en prod vía Hyperdrive sin query cache, Docker en dev) + Drizzle ORM | Verdad absoluta, integridad relacional, consistencia *read-after-write* y migraciones. |
| **Realtime** | Cloudflare Durable Objects | Sala WebSocket por pareja con WebSocket Hibernation API. |
| **Testing & CI** | Vitest (secuencial), GitHub Actions | Tests automatizados de integración y pipeline CI. |

---

## 3. Requisitos Previos

Asegúrate de tener instalados en tu máquina:
- **Node.js:** v20.x o v22.x LTS
- **pnpm:** v10.x (`npm install -g pnpm`)
- **Docker Desktop:** Activo para la base de datos PostgreSQL local
- **Git**

---

## 4. Guía Rápida para Levantar el Proyecto en Local

### 1. Clonar el repositorio y acceder a la carpeta
```bash
git clone https://github.com/TU_USUARIO/LazUs.git
cd LazUs
```

### 2. Instalar dependencias estrictas con `pnpm`
```bash
pnpm install
```

### 3. Configurar variables de entorno
Copia la plantilla de desarrollo:
```bash
cp .env.example .env.local
```
*(Para Cloudflare Workers en local, las variables se configuran en `.dev.vars` con `127.0.0.1:5432`)*.

Para habilitar **Notificaciones Web Push** en local o producción, genera un par de claves VAPID P-256 sin coste:
```bash
pnpm run vapid:generate
```
Añade `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT` en `.dev.vars` (en local) o mediante `wrangler secret put VAPID_PRIVATE_KEY` en Cloudflare Workers.

Para habilitar **Google OAuth 2.0**:
1. En [Google Cloud Console](https://console.cloud.google.com/) crea un **ID de cliente de OAuth** (*Aplicación web*):
   - **Orígenes de JavaScript autorizados:** `http://localhost:5173` (y tu dominio HTTPS en producción).
   - **URI de redireccionamiento autorizados:** `http://localhost:5173/api/auth/google/callback` (y `https://tu-dominio.com/api/auth/google/callback` en producción).
2. Añade `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y `APP_BASE_URL` en `.dev.vars` (en local) o súbelos como secretos en Cloudflare Workers (`pnpm wrangler secret put GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y `AUTH_SECRET`).

> [!TIP]
> **Resiliencia en Windows / Docker:** Se utiliza la dirección IPv4 directa `127.0.0.1` en lugar de `localhost` en la cadena de conexión (`postgresql://postgres:postgrespassword@127.0.0.1:5432/lazus_db`). Esto evita que el stack de red de Windows intente resolver primero por IPv6 (`::1`), previniendo el congelamiento de 21 segundos por timeout TCP.

### 4. Iniciar la base de datos local con Docker
```bash
docker compose up -d
```
Verifica que el contenedor esté corriendo y saludable:
```bash
docker compose ps
```

### 5. Aplicar las migraciones y seed de Base de Datos (Drizzle ORM)
Aplica las tablas de dominio e índices en tu PostgreSQL local y carga el catálogo inicial de actividades:
```bash
pnpm run db:migrate
pnpm run db:seed
```

*(Opcional)* Abre **Drizzle Studio** para explorar las tablas visualmente en el navegador:
```bash
pnpm run db:studio
```

### 6. Ejecutar el Servidor de Desarrollo Unificado

Gracias a `@cloudflare/vite-plugin`, el backend de Hono en Cloudflare Workers y la SPA de React se ejecutan en un **único proceso integrado**:

```bash
pnpm run dev
```

- La aplicación y la API de Hono estarán disponibles de inmediato en: `http://localhost:5173`.
- El código de Hono (`server/index.ts`) se ejecuta dentro del runtime local real de Cloudflare (`workerd`), leyendo automáticamente las variables y secretos de `.dev.vars`.
- No requiere proxies manuales ni mantener dos terminales abiertas.

Prueba la conectividad y estado de la base de datos:
```bash
curl http://localhost:5173/api/health
```

---

## 5. Arquitectura de Autenticación y Seguridad (Hito 1: `feature/auth`)

La autenticación de LazUs sigue los estándares más estrictos de seguridad edge, privacidad y resiliencia offline:

- **Zero-Leak Data Transfer Object:** El endpoint `GET /api/auth/me` y los endpoints de sesión devuelven estrictamente un DTO seguro (`id`, `email`, `displayName`, `avatarUrl`, `emailVerified`, `hasPassword`), omitiendo en la capa de datos cualquier hash de contraseña o token.
- **Sesiones Criptográficas Hasheadas con Sliding Expiration:** Las cookies de sesión (`lazus_session`) se almacenan con hash SHA-256 en la tabla `sessions` con flags `HttpOnly`, `SameSite=Lax` y `Secure`. Si la sesión tiene menos de 7 días restantes, se renueva automáticamente por 30 días adicionales.
- **Google OAuth 2.0 Endurecido (PKCE + HMAC State + `run_worker_first`):** Flujo completo con PKCE (`S256`), `state` firmado con HMAC-SHA256 (expiración 10 min), `redirect_uri` consistente desde `APP_BASE_URL`, protección contra *open redirect* (`//...`), redirección amigable a `/login?oauth_error=...` ante cancelaciones o fallos en navegador, y `"run_worker_first": ["/api/*"]` en `wrangler.jsonc` para que las navegaciones `GET` a `/api/auth/google` y `/api/auth/google/callback` lleguen directo a Hono antes del fallback SPA.
- **Prevención Integral de Toma de Cuentas (Caso B - Squatting):** Si un usuario inicia sesión con Google OAuth verificado sobre un correo previamente registrado pero no verificado (`email_verified = false`), el sistema de forma atómica:
  1. Transfiere la titularidad y marca `email_verified = true`.
  2. Anula la contraseña previa (`password_hash = NULL`).
  3. Revoca todas las sesiones activas del atacante o impostor.
  4. Purga todos los tokens de autenticación pendientes.
- **Verificación de Email Anti-Prefetching (`POST /api/auth/verify-email`):** Diseñado para evitar que escáneres de correo corporativo (Outlook Safe Links, Google Workspace) invaliden tokens mediante prefetching con `GET`. La verificación requiere interacción mutante del usuario vía `POST` y responde con la cabecera `Referrer-Policy: no-referrer`.
- **Rate Limiting Triple Atómico en PostgreSQL (`INSERT ... ON CONFLICT DO UPDATE`):** 
  - **IP Global (`ip:login_global:<ip>`):** Máximo 25 intentos fallidos en 15 minutos por IP (anti-*password spraying* / *credential stuffing*, no se limpia al iniciar sesión).
  - **Local (`ip:login:<ip>:<email>`):** Máximo 5 intentos fallidos en 15 minutos por IP+correo.
  - **Global (`email:login:<email>`):** Máximo 20 intentos fallidos acumulados en 1 hora independientemente de la IP (protección contra botnets y proxies rotativos).
- **Cuentas Híbridas y Reseteo con Orden Estricto:** Los usuarios creados con Google OAuth (`password_hash = NULL`) pueden usar `forgot-password` $\rightarrow$ `reset-password` para asignar contraseña. El reseteo sigue el orden estricto: validar token $\rightarrow$ actualizar hash $\rightarrow$ marcar token consumido $\rightarrow$ purgar sesiones previas $\rightarrow$ emitir nueva sesión.
- **Envío de Correo Resiliente (Resend):** Envíos no bloqueantes envueltos en `try/catch`. En caso de límites de sandbox o fallos de red, el registro y los tokens persisten en BD y se imprimen en logs en desarrollo sin quebrar la respuesta HTTP.
- **Mantenimiento Periódico (`cleanupExpiredAuthData`):** Tarea programada en Cloudflare Workers con Cron Trigger (`0 3 * * *`) que purga intentos de login inactivos (>24h), tokens caducados o consumidos, y sesiones expiradas dentro del free-tier ($0/mes).
- **Persistencia Local Offline (Dexie):** Al autenticarse, el perfil de usuario se sincroniza en la tabla `profile` de IndexedDB mediante `authStore`, permitiendo arranques en frío instantáneos sin conexión.
- **Desacoplamiento Reactivo (`hasResolvedInitialAuth`):** Resolución determinista del estado inicial de autenticación en un único sentido (`false` $\rightarrow$ `true`). Elimina por completo los bucles de remontaje (`ECONNREFUSED` o ping-pong reactivo) al desacoplar el montaje de rutas (`<Outlet />`) del estado transitorio de carga (`isLoading`/`isFetching`) de TanStack Query v5.
- **Timeout de Seguridad Anti-Splash Infinito (4s):** `useAuth` incorpora un temporizador de 4 segundos con limpieza atómica (`clearTimeout`) que desbloquea la interfaz de usuario en modo invitado si la red o el backend experimentan latencia severa o fallos de conexión, impidiendo pantallas de carga congeladas.
- **Validación Zod y Bloqueo por Rate Limit (429):** Formularios UI con validación de esquemas en tiempo real y temporizador de cuenta regresiva reactivo ante respuestas HTTP 429 (`retryAfter`).
- **Verificación de Email en Dos Pasos (UI):** Componente interactivo que requiere acción explícita del usuario mediante botón POST para evitar invalidación automática por escáneres de correo corporativos.
- **Purga Atómica de Caché en Logout:** Invalidación instantánea de caché TanStack Query (`queryClient.clear()`) y borrado seguro de IndexedDB (`authStore.clearProfile()`) en cierre de sesión.

---

## 6. Arquitectura de Emparejamiento y Tags NFC (Hito 2: `feature/couple`)

LazUs implementa un ritual de vinculación íntimo y sin fricción técnica:

- **Auto-Asignación Mágica JIT (Sin Botones):** Al aproximar el móvil a una pulsera virgen que no existe en BD o no tiene dueño, el backend la identifica en tiempo real como `{ type: 'nfc_tag', state: 'unclaimed' }` y la PWA la auto-reclama de inmediato vía `POST /api/couple/claim-tag` asignando `owner_user_id`.
- **Inferencia Inteligente de Formato:** El backend distingue automáticamente tags físicos de códigos digitales (`/^LZ-[A-Z0-9]{4,8}$/i`) sin requerir pre-registro manual de identificadores.
- **Ritual de Unión Atómico con Bloqueo Concurrente:** La unión entre dos miembros se ejecuta en una única transacción PostgreSQL:
  1. Bloqueo de filas de usuario mediante `FOR UPDATE` para neutralizar carreras.
  2. Validación estricta de pertenencia única: si alguno ya tiene pareja activa, se captura el error y se mapea a `CoupleConflictError` $\rightarrow$ respuesta HTTP `409 Conflict`.
  3. Creación de la pareja (`couples`), asignación de los 2 miembros (`couple_members` como `partner_a` y `partner_b`) y vinculación automática de ambas pulseras `nfc_tags` al nuevo `couple_id`.
- **Garantía de Idempotencia y Consistencia *Read-After-Write*:** Soporte para reintentos de red mediante `client_mutation_id` estable por identificador en `PairingRitualScreen` (registrado en `idempotency_keys`), hidratación inmediata del estado de pareja en TanStack Query y reconciliación al volver de segundo plano (`visibilitychange`) para que el invitador recupere la celebración aunque salga de la app al compartir el código. En producción, Cloudflare Hyperdrive opera con `--caching-disabled true` y las rutas dinámicas `/api/*` responden con `Cache-Control: no-store`.
- **Respaldo Digital Híbrido:** Para contingencias o parejas a distancia, el sistema genera códigos temporales de 24h (`LZ-XXXXXX`) utilizando la Web Crypto API nativa en Cloudflare Workers.
- **Inspección de Enlaces con Autenticación Opcional:** `optionalAuthMiddleware` permite que las URLs de deep linking (`/link/:identifier`) sean resueltas tanto por usuarios anónimos como autenticados sin rechazos prematuros 401.

---

## 6b. Catálogo de Actividades y Blind Reveal (Hito 3: `feature/activities`)

- **Taxonomía de 3 Ejes:** Separación estricta de **Tema/Categoría** (10 categorías con color e ícono propios), **Tono** (`light`, `playful`, `tender`, `deep`) y **Ocasión** (`daily`, `special_date`, `long_distance`) en `activity_prompts`.
- **Zona Horaria y Fechas Especiales:** Cálculo de `logical_date` según `couples.timezone` con prioridad para `anniversary_date` y fechas `MM-DD` (`02-14`, `12-25`, `01-01`).
- **Formatos Interactivos y Cadencia de Fotos:** `text_only`, `choice`, `scale`, `prediction`, `music` híbrido (buscador iTunes Search API con portada HD + preview 30s + enlace externo), `photo_only`, `both` (subida privada directa a R2), `voice` y **`drawing`** (trazos vectoriales normalizados `[0..1]` con `perfect-freehand`, lienzo táctil Liquid Crystal y *replay* paralelo de ~2s en el Blind Reveal). El selector diario (`prompt-cadence.ts`) garantiza **~2 actividades con foto por semana** (1 entre semana L–V + 1 en fin de semana S–D) sobre un catálogo ampliado de 20 prompts con foto para nutrir el Mural Mensual sin repetir prompts recientes.
- **Invariante *Zero-Leak* e Inmutabilidad:** Mientras `status !== 'revealed'`, SQL omite físicamente el contenido/payload de la pareja; las respuestas quedan selladas (`409` ante re-envío) y se desbloquean atómicamente al llegar la segunda respuesta.
- **Resiliencia en Carga Diaria:** `createOrGetDailyActivity` retorna la fila recién insertada con `.returning()`, `useTodayActivity` aplica reintentos automáticos selectivos (solo red/`5xx`, nunca `400/401/403`) con reconciliación al volver a primer plano, y `TodayActivityCard` ofrece un botón **Reintentar** en estado de error.
- **Calendario de Recuerdos Bajo Demanda (`/moments`):** `GET /api/activities/calendar?month=YYYY-MM` consulta únicamente fechas `revealed` (cero `submissions` ni firmas R2 al cargar la vista). `MomentsCalendar` renderiza los días con recuerdos en círculos cromados Liquid Crystal y descarga el detalle (`GET /api/activities/:id/results` vía `MemoryDetailCard`) solo al tocar un día.

---

## 6c. Sincronización en Tiempo Real con Durable Objects (Hito 4: `feature/realtime`)

- **WebSocket Hibernation API ($0/mes):** `CoupleDurableObject` (1 instancia por `couple_id`) usa `acceptWebSocket`, `serializeAttachment` y `setWebSocketAutoResponse('ping', 'pong')` para no consumir memoria ni CPU mientras los sockets hibernan.
- **Zero-Leak en Tiempo Real:** Todos los eventos pasan por `SafeRealtimeEventSchema` (`.strict()`). Nunca viaja contenido de respuestas ni `media_key` por WebSocket; solo señales seguras (`partner_online`, `partner_offline`, `partner_submission_completed`, `activity_ready_to_reveal`, `affection_received`, `couple_paired`, `mural_photo_added`).
- **Emparejamiento Instantáneo en Vivo:** Sala de espera hibernada `user:<userId>` (0 polling contra Neon) que entrega `couple_paired` al instante con autolimpieza (`close(1000)` + `storage.deleteAll()`), vibración háptica y transición determinista hacia `couple:<coupleId>`.
- **Cliente Resiliente:** Reconexión automática con backoff exponencial + jitter, *pong timeout* (5 s) para detectar sockets zombie en móvil (Android Chrome PWA), reconciliación automática de pareja activa en `visibilitychange` / `focus` / `pageshow` / `online` / reconexión WS y señal Zero-Leak `LAZUS_PUSH_SIGNAL` desde el Service Worker, indicador discreto *"En línea"* y animación háptica de corazón flotante.

---

## 6d. Notificaciones Web Push (Hito 7: `feature/notifications`)

- **Motor Web Crypto Puro (\$0/mes):** Implementación propia en Cloudflare Workers sin dependencias Node incompatibles: firma VAPID JWT (`ES256` / RFC 8292) y cifrado `aes128gcm` (RFC 8291 / RFC 8188) con ECDH P-256 efímero, HKDF-SHA-256 y AES-128-GCM.
- **Service Worker Tipado (`src/sw.ts`):** Compilado con VitePWA `injectManifest`, precaching Workbox, agrupación por `tag` (`renotify: true`), emisión de señal Zero-Leak `LAZUS_PUSH_SIGNAL` a ventanas abiertas y supresión automática del banner del sistema cuando la PWA ya está visible o enfocada en primer plano (Android Chrome PWA / iOS Standalone, manteniendo `lazus-test` siempre visible).
- **Deep-Linking Contextual en Notificaciones (`notificationclick` + iOS Resume):** Al pulsar una notificación, `src/sw.ts` persiste la ruta interna sanitizada en Cache Storage (`pendingNavigationMailbox.ts`, TTL 45 s) y la entrega por `LAZUS_NOTIFICATION_NAVIGATE` hacia TanStack Router (`useNotificationNavigation`, con deduplicación al despertar en `visibilitychange`/`pageshow`/`focus` para iOS Safari Standalone y fallback `openWindow`), llevando a `/?focus=activity`, `/?focus=reveal`, `/?from=affection`, `/moments?tab=lazus&month=YYYY-MM`, `/us?focus=anniversary` o `/us?open=notifications`.
- **Guardia iOS Standalone & *Contextual Soft-Ask*:** Detección obligatoria de `display-mode: standalone` / `navigator.standalone` en iOS/iPadOS antes de solicitar permisos, con guía visual de 2 pasos para Safari móvil y botón de aviso de prueba (3s) en Ajustes.
- **Zero-Leak & Auto-Purga `410 Gone`:** Payloads validados con `SafePushPayloadSchema.strict()` (nunca viajan respuestas ni claves R2), allowlist anti-SSRF en `PushEndpointSchema` (solo HTTPS sin puerto ni credenciales en proveedores oficiales: Apple, FCM/Android, Mozilla, Windows WNS, Samsung) y limpieza automática en PostgreSQL (`push_subscriptions`) cuando APNs/FCM responde `404`/`410`.
- **Disparadores & Protección Anti-Spam:** Envío en segundo plano tras responder HTTP (el `requestPool` espera la resolución de `executionCtx.waitUntil` antes de cerrarse) para respuesta diaria (`lazus-daily-activity`), revelación mutua, mural mensual (`lazus-mural`), fecha de aniversario (`lazus-anniversary` hacia `/us`) y latidos (`lazus-affection`, con cooldown de 10 s y throttle de Push de 60 s en `POST /api/affection`), además de aviso diario automático a las **09:00 hora local** por zona horaria de cada pareja (`0 * * * *` en `wrangler.jsonc`, excluyendo a quien ya respondió).

---

## 6e. Onboarding Post-Auth, Identidad Líquida y Ritual NFC (Hito 8)

- **Primitivas Visuales Procedurales (`src/components/ui/`):** Fondo continuo WebGL `LiquidSilkBackdropHost` / `LiquidSilkBackground` sincronizado con `SILK_EPOCH_MS`, tarjetas `LiquidCrystalCard` con refracción óptica, tipografía 3D `LiquidChromeText` (`lazus-chrome-atlas.webp` con soporte completo para `Ñ`/`ñ` y acentos) y burbujas esculpidas con MatCap (`LiquidChromeBurstCanvas` y `LiquidChromeHeartBubble`).
- **Transición Continua Auth $\rightarrow$ Onboarding:** `AuthSubmitMorph` contrae el botón en gota cromada 3D, asciende al centro con palomita en relieve y explota sobre el mismo fondo seda hacia `PostAuthOnboarding` (`SwipeToStartControl` WebGL y salto inteligente a Paso 1 o Paso 2 según `myTags`).
- **Visor NFC Tap-to-Pay y Auto-Claim:** `NfcTapToPayRadar` y `ViscousGlitterCrown` con físicas por giroscopio (sin Web NFC API), `AutoClaimSuccess` con expansión continua del visor (`35dvh` $\rightarrow$ `100dvh`) y salto directo al visor de Paso 2 (`?openRadar=true`).
- **Ritual de Unión y Celebración Sincronizada:** `PairingRitualScreen` recibe el visor expandido y deposita la burbuja cromada con corazón orgánico redondeado sobre `LiquidCrystalCard` (`Te vincularás con [Nombre]`). Al aceptar, `PairingSuccessScene` sincroniza la explosión `button_morph` con el overlay global `GlobalPairingCelebrationHost` / `CouplePairedCelebrationOverlay` (`center_check_synced`, aislado por `recipientUserId`) para mostrar juntos **`¡Vínculo creado!`** y **`Ahora estás con [Nombre]`**.

---

## 6f. Momentos, Mural Mensual Vivo tipo Yope y Recorte de Siluetas (`feature/media`)

- **Media Privada Zero-Egress (Cloudflare R2):** Subidas directas desde el cliente (compresión WebP/JPEG) con URLs prefirmadas de corta duración (`PUT <= 10 min`, `GET <= 15 min`) que firman el `content-length` exacto en SigV4 (sin exponer el header prohibido `Content-Length` al navegador), límite de **40 solicitudes cada 15 min por pareja** en `POST /api/media/upload-url`, validación servidor `HEAD` en R2 antes de registrar `mural_photos` y sellar collages semanales/mensuales, y lectura individual (`useSignedMediaUrl`) o por lotes (`POST /api/media/view-urls`, hasta 24 claves con verificación Zero-Leak por clave). En desarrollo local usa el origen real de la petición (`X-Forwarded-Proto` / `X-Forwarded-Host`), valida `cl` bajo firma HMAC en `dev-object` y usa el binding R2 local de Wrangler (`MEDIA_BUCKET` persistido en `.wrangler/state`). En producción sin credenciales R2 falla cerrado y `/api/media/dev-object` responde `404`.
- **Sección Momentos Simplificada (`/moments`):** `MomentsPage` muestra `MomentsCalendar` arriba y el botón cromado **`LazUs`** en la zona del pulgar abajo para abrir `LazUsModeOverlay` (cargado bajo demanda con `React.lazy`, manteniendo fallback seguro en `router.tsx` para enlaces antiguos con `?tab=album`). `GET /api/media/collages/monthly` es solo lectura (la compilación ocurre al escribir en `createMuralPhoto` o al revelar una actividad).
- **Fotos Espontáneas ("Capturar momento"):** Accesible desde `TodayPage` (junto a `AffectionGestureCard`) y mediante el botón `+` discreto dentro del Mural. Se registra de forma idempotente en `mural_photos` (`POST /api/media/mural-photos` con `client_mutation_id`), aplica un tope diario de **20 fotos espontáneas por pareja** (`429` con mensaje claro según `logical_date`), dispara el evento Realtime Zero-Leak `mural_photo_added` (`partner_only`, sin `media_key`) y envía una notificación Web Push no bloqueante hacia `/moments?tab=lazus&month=YYYY-MM`.
- **Mural Mensual Vivo (`MonthlyYopeWall` / `LazUsModeOverlay`):**
  - Fusiona automáticamente fotos de retos revelados (`status === 'revealed'`, Zero-Leak intacto) + fotos espontáneas del mes (`source: 'activity' | 'mural'`).
  - Desbloquea **Descargar / Compartir PNG 9:16** en cualquier momento a partir de **2 fotos** del mes (sin esperar al cierre de mes).
  - Animación escalonada sincronizada con *reveal gate* interno y clave estable por mes (tapiz de abajo hacia arriba, siluetas de arriba hacia abajo; instantánea con `useReducedMotionConfig`), más estado de error interactivo con botón **Reintentar** por foto.
  - **Protección de memoria en iOS Safari:** El collage 9:16 y `SubjectCutoutProvider` procesan como máximo las **14 fotos más recientes** del mes; cuando el mes supera 14 fotos, debajo del mural aparece una grilla vertical de **3 columnas con lazy loading** (`IntersectionObserver` + `loading="lazy"`) para ver todas las fotos del mes.
- **Recorte de Silueta Desacoplado (`SubjectCutoutProvider`):**
  - Interfaz agnóstica (`extractSubjectCutout(blob): Promise<Blob | null>`) lista para migrar a app nativa (Capacitor + Apple Vision / ML Kit) sin tocar el mural ni la caché.
  - Implementación Web (`WebSubjectCutoutProvider`) ejecutada en un **Web Worker dedicado (`cutout.worker.ts`) con `OffscreenCanvas`** (excluido del precache inicial junto a `ort*` y con auto-terminación tras 25 s de inactividad para liberar ~80 MB en iOS Safari) usando `@imgly/background-removal` (`isnet_quint8`, CPU/WASM), pesos alojados en **R2 privado** (`assets/segmentation/`, ~75.6 MiB) servidos vía `GET /api/assets/segmentation/:file` con autenticación, `Cache-Control: private, max-age=31536000, immutable`, Edge Cache API y caché runtime `CacheFirst` en `src/sw.ts`. Sincronización con `pnpm run segmentation:sync -- --local | --remote`.
  - Redimensionado a ~600 px, cola estrictamente secuencial de 1 foto a la vez (`SequentialCutoutQueue`), retorno de metadatos en una sola pasada sin doble escaneo, pre-recorte silencioso post-subida (`prewarmSubjectCutout`), prioridad de siluetas frontales, presupuesto adaptativo para dispositivos lentos (`cutout-budget.ts`, corte automático en 4 siluetas con recorte bajo demanda al tocar sin persistir falsos paisajes), caché local en **Dexie v6 (`subject_cutouts`)** con poda LRU y fallback rectangular limpio para paisajes.
- **Operación y Limpieza (Cron diario `0 4 * * *`):** El `scheduledHandler` en `server/index.ts` compila collages semanales y ejecuta `cleanupOrphanedR2Objects` (borra únicamente objetos bajo `couples/` con >24 h de antigüedad no referenciados en PostgreSQL, nunca toca `assets/segmentation/`). Los logs HTTP registran solo método, ruta sin query string, status y latencia.
- **Composición Editorial de 2 Capas e Interactividad:**
  - `planMonthlyYopeComposition` combina **4 plantillas asimétricas** en la capa base (cobertura 100% sin huecos) + siluetas frontales ancladas a bordes con **Painter's Algorithm** (`z-index` creciente de arriba hacia abajo para no tapar caras).
  - Controles en vivo sincronizados 1:1 con el exportador **PNG 9:16**: botón **Reordenar**, **arrastre libre táctil** con Pointer Events (`touch-none` + `setPointerCapture`), **toque** sobre cualquier foto para alternar *silueta ↔ completa* y botón **Restablecer**.

---

## 6g. Navegación Líquida, Cascada Direccional y Tematización Dinámica

- **Barra Flotante Liquid Glass (`FloatingBottomNav`):** Cápsula inferior con indicador continuo por *spring* (`smoothPos`), modo *scrubbing* por pulsación/arrastre con deformación SVG en tiempo real (`buildPinchedPillPath` + `liquid-nav-lens`), estiramiento líquido proporcional a la velocidad en tap directo (`useVelocity`) y micro-pulso en el icono activo para feedback visual en iOS.
- **Cascada Direccional entre Secciones (`TabCascade`):** `PairedAppShellContent` mantiene montadas las 3 vistas (`Hoy`, `Momentos`, `Nosotros`) para conmutación instantánea y coordina `TabCascadeContainer` / `TabCascadeItem` con dos perfiles GPU-friendly (`transform` + `opacity`):
  - `unlock`: caída vertical suave al abrir la app.
  - `switch`: micro-cascada direccional izquierda ↔ derecha siguiendo la inercia del indicador de la navbar, con soporte `preserveBackdrop` para no interrumpir el `backdrop-filter` de tarjetas `.glass-panel` y degradación instantánea con `useReducedMotion` / `MotionConfig`.
- **Sombras, Bordes y Reflejos Sincronizados con la Atmósfera (`silkThemeStore`):** Al alternar entre las 5 atmósferas de seda (*Rosa*, *Azul Metálico*, *Plata Titanio*, *Lavanda Perlado*, *Champagne*), `deriveSilkCssRgbTokens` actualiza `--silk-shadow-rgb`, `--silk-accent-rgb`, `--silk-tint-rgb` y `--silk-magenta-rgb` para adaptar dinámicamente las sombras/bordes CSS, el contorno SVG de la navbar, el shader WebGL de `LiquidCrystalCard` y los rebotes de luz en el borde del cromo (`VolumetricChromeHeart`, `LiquidChromeHeartBubble`, `LiquidChromeBurstCanvas`). En modo navegador (oculto en `@media (display-mode: standalone)`), `LiquidSilkBackground` añade un fundido suave en los bordes hacia `--silk-bg-base` para evitar cortes duros con las barras de Safari iOS; en PWA standalone, `.silk-root-backdrop` ancla el lienzo a los 4 bordes físicos (`inset: 0`) y `LiquidSilkCanvasLayer` recalcula dimensiones (`ResizeObserver`, `visualViewport`, `pageshow`, `visibilitychange`) y recupera `webglcontextlost`/`webglcontextrestored` al volver tras suspensión prolongada.

---

## 6h. Blindaje de Seguridad en Producción (Tier $0/mes)

- **Rate Limiter Compartido sin Migraciones (`server/lib/rate-limit.ts`):** `consumeRateLimit` realiza un `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` atómico sobre la tabla existente `login_attempts` (purgada diariamente por el cron `cleanupExpiredAuthData`) junto con `getClientIp(c)` centralizado (`cf-connecting-ip` → `x-forwarded-for` → `x-real-ip` → `127.0.0.1`).
- **Límites por Dominio (`429` + `Retry-After`):**
  - `POST /api/media/upload-url`: 40 solicitudes cada 15 min por pareja.
  - `POST /api/notifications/test`: 5 envíos cada 5 min por usuario.
  - `GET /api/couple/resolve/:identifier`: 30 consultas cada 15 min por IP (anti-enumeración de códigos `LZ-XXXXXX` y tags NFC).
  - `GET /api/activities/music/search`: 30 búsquedas cada 5 min por usuario (protege cuota de Workers e iTunes API).
- **CORS Estricto por Entorno (`server/index.ts`):** En `production` permite únicamente el origen de `APP_BASE_URL` (incluyendo `PATCH` en `allowMethods`); en `development`/`test` admite también `localhost` y `127.0.0.1`.
- **Cabeceras HTTP de Seguridad Globales (API + Páginas HTML):** Middleware en `*` (omite upgrades WebSocket `101`) con `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(), payment=(), usb=()`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` y `Strict-Transport-Security` en producción; además de `public/_headers` para Cloudflare Workers Static Assets (`HSTS`, `Referrer-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Permissions-Policy` y `CSP` calibrada sin `'unsafe-inline'` en `script-src`).
- **Sanitización de Errores y Validación:** `app.onError` convierte `HTTPException` (como JSON mal formado) en `400` y, para fallos `500` en producción, registra únicamente metadatos técnicos (`name`, `path`, `method`, `code`) respondiendo `{ error: 'Error interno del servidor' }`. `jsonValidator` (`server/lib/validation.ts`) devuelve `{ error: string }` en errores Zod sin exponer `ZodError`/`issues`. Ante fallo de BD, `GET /api/health` omite mensajes crudos de PostgreSQL/Hyperdrive.

---

## 7. Tests Automatizados y Calidad de Código

El proyecto cuenta con una suite completa de pruebas unitarias, de integración, middleware y seguridad ejecutadas secuencialmente (`fileParallelism: false`) para garantizar aislamiento por `TRUNCATE` *(nota: `pnpm test` limpia las tablas de usuario/pareja en la BD local; para probar resiliencia offline con recarga de página usa `pnpm run build && pnpm run preview`)*:

```bash
# Ejecutar la suite completa de tests (321 tests / 54 suites)
pnpm test

# Comprobar linter sin errores
pnpm run lint

# Validar tipado estricto de TypeScript y bundle de producción (PWA)
pnpm run build
```

### Matriz de Pruebas Implementada:
- **Helpers:** `tests/helpers/db.ts` (TRUNCATE en cascada de todas las tablas y variables de entorno de prueba).
- **Unitarias:**
  - `tests/unit/auth.crypto.test.ts`: PBKDF2 (tolerancia a null), `timingSafeEqual`, HMAC-SHA256, SHA-256 tokens y PKCE RFC 7636.
  - `tests/unit/auth.cleanup.test.ts`: Purga periódica de intentos, tokens y sesiones caducadas.
  - `tests/unit/auth.benchmark.test.ts`: Benchmark de CPU para 100k iteraciones PBKDF2 en V8.
  - `tests/unit/auth.schema.test.ts`: Zod estricto, sanitización de emails y reglas de contraseñas.
  - `tests/unit/auth.store.test.ts`: Sincronización offline en IndexedDB con `fake-indexeddb`.
  - `tests/unit/auth.ui.test.ts`: Aislamiento ante `staleTime` y refetch en segundo plano, timeout de seguridad de 4s, esquemas Zod en UI y cuenta regresiva 429.
  - `tests/unit/webpush.crypto.test.ts`: Generación VAPID P-256, JWT ES256 (RFC 8292), cifrado/descifrado `aes128gcm` (RFC 8291) y contrato Zero-Leak.
  - `tests/unit/notifications.support.test.ts`: Detección iOS Safari vs Standalone, supresión en primer plano y rutas seguras en Service Worker.
  - `tests/unit/schemas.test.ts`: Validación de contratos de dominio y outbox.
  - `tests/unit/calendar-utils.test.ts`: Grilla mensual Lunes→Domingo en fechas locales y formateo en español.
  - `tests/unit/activities.photo-cadence.test.ts`: Cadencia semanal de prompts con foto (1 L–V + 1 S–D y aplazamiento anti-consecutivos).
  - `tests/unit/activities.drawing-engine.test.ts`: Normalización `[0..1]`, simplificación RDP, presupuesto de puntos y *replay* por longitud de arco.
  - `tests/frontend/activities.drawing-viewer.test.tsx`: `DrawingReplayViewer` SSR, layout lado a lado (`RevealedSubmissionsPair`) y `reducedMotion`.
  - `tests/frontend/activities.envelope.test.tsx`: `SealedEnvelopeCard` Liquid Glass (micro-vibración periódica en `ready_to_open`), botón **Reintentar** en `TodayActivityCard` y política de reintentos selectivos en `useTodayActivity`.
  - `tests/unit/media.cutout.test.ts`: `WebSubjectCutoutProvider` (Worker dedicado + auto-terminación, recuperación ante timeout/crash, paisajes y guarda de RAM), `prewarmSubjectCutout`, prioridad frontal y presupuesto adaptativo (`cutout-budget.ts`), caché Dexie `subject_cutouts` y cola secuencial (= 1).
  - `tests/unit/media.offline-store.test.ts`: Cola offline `pending_media` + sincronización Outbox y purga automática.
  - `tests/unit/silk-theme.store.test.ts`: Derivación de tripletas RGB (`0–255`) para las 5 paletas de `silkThemeStore` y sincronización de variables CSS.
  - `tests/frontend/navigation.floating-nav.test.tsx`: `FloatingBottomNav`, deformación `buildPinchedPillPath`, indicador activo y `reducedMotion`.
  - `tests/frontend/navigation.tab-cascade.test.tsx`: Dirección física (`-1 | 0 | 1`), perfiles `unlock` / `switch` / `reduced` y `preserveBackdrop`.
- **Middleware:**
  - `tests/middleware/auth.middleware.test.ts`: Tokens válidos/manipulados, sliding expiration y código 401.
- **API & Integración:**
  - `tests/api/notifications.push.test.ts`: Suscripciones multi-dispositivo, `POST /test`, auto-purga `410 Gone`, disparadores Zero-Leak e idempotencia.
  - `tests/frontend/notifications.ui.test.tsx`: Guía iOS 2 pasos, *Contextual Soft-Ask* y modal de Ajustes Push.
  - `tests/api/activities.test.ts`: Concurrencia diaria, Zero-Leak en JSON, `403` antes de revelar, inmutabilidad (`409`), idempotencia, vigencia diaria, fechas especiales, buscador musical, cadencia semanal de fotos y calendario mensual `GET /api/activities/calendar` Zero-Leak.
  - `tests/api/media.monthly.test.ts`: `POST /api/media/mural-photos` idempotente, fusión `activity + mural` sin truncar (>14 fotos), desbloqueo libre desde 2 fotos, Zero-Leak, aislamiento entre parejas, Realtime (`mural_photo_added`) y Push no bloqueante.
  - `tests/frontend/media.collage.test.tsx`: `MonthlyYopeWall` (desbloqueo desde 2 fotos, botón `+`, tope de 14 fotos en collage y grilla vertical de 3 columnas con >14 fotos), plantillas asimétricas, Painter's Algorithm, `positionOffsets` y Web Share API Level 2.
  - `tests/frontend/headers.ui.test.tsx`: Encabezados semánticos, acción "Capturar momento" en `TodayPage`, `MomentsPage` simplificada (calendario + botón `LazUs`, sin pestaña `Álbum`) y fallback seguro de `?tab=album` en `router.tsx`.
  - `tests/api/realtime.durable-object.test.ts`: Hibernation API (`ping`/`pong`, `serializeAttachment`), presencia multi-pestaña, rechazo Zero-Leak y autolimpieza de sala de espera `user:<userId>`.
  - `tests/api/realtime.routes.test.ts`: Autorización en `GET /api/realtime/ws`, enrutamiento dinámico `user:<id>` vs `couple:<id>` y anti-spoofing.
  - `tests/api/realtime.activities-events.test.ts`: Emisión de `partner_submission_completed`, `activity_ready_to_reveal` y `affection_received` sin duplicados por idempotencia.
  - `tests/api/realtime.couple-pairing.test.ts`: Emisión de `couple_paired` al vincular con pulsera NFC o código `LZ-XXXX`.
  - `tests/frontend/realtime.client.test.ts`: Backoff exponencial, `visibilitychange`/`online`, invalidación TanStack Query y vibración háptica.
  - `tests/frontend/onboarding.ui.test.tsx`: Continuidad de `LiquidSilkBackdropHost`, `SwipeToStartControl`, `AutoClaimSuccess`, `LinkStatusCard`, `NfcTapToPayRadar`, `PairingRitualScreen`, `PairingSuccessScene` y `CouplePairedCelebrationOverlay`.
  - `tests/api/couple.pairing.test.ts`: Auto-discovery JIT, auto-claim de pulsera, reconocimiento propio, vinculación atómica, idempotencia, rechazo de autovinculación, conflictos concurrentes 409, invitaciones digitales `LZ-XXXX` y aislamiento de BD.
  - `tests/api/auth.email.test.ts`: Register, login, concurrencia (409 Conflict), logout y endpoint `GET /me`.
  - `tests/api/auth.takeover.test.ts`: Neutralización atómica de squatting y revocación de sesiones (Caso B).
  - `tests/api/auth.google.test.ts`: Flujo PKCE, verificación de estado HMAC, UserInfo de Google, cancelación (`oauth_error=cancelled`), redirección HTML en error, consistencia de `APP_BASE_URL` y bloqueo de *open redirect*.
  - `tests/api/auth.verify-email.test.ts`: Verificación mutante POST, Referrer-Policy y reenvío silencioso.
  - `tests/api/auth.password-reset.test.ts`: Recuperación de contraseña y orden estricto de purga.
  - `tests/api/auth.set-password.test.ts`: Asignación de contraseña y revocación de sesiones concurrentes.
  - `tests/api/auth.ratelimit.test.ts`: Rate limit dual por IP y anti-botnet por correo.
  - `tests/api/auth.transport.test.ts`: Flags de seguridad en cookies (HttpOnly, SameSite) y CORS.
  - `tests/api/health.test.ts`: Verificación de salud y conectividad real a PostgreSQL.
  - `tests/api/security.headers.test.ts`: CORS estricto por entorno, cabeceras HTTP de seguridad globales + HSTS en producción, sanitización de `500`/`/api/health`, y rate limits de `/api/couple/resolve/:identifier` y `/api/activities/music/search`.

---

## 8. Estructura del Proyecto (Vertical Slice Architecture)

```text
LazUs/
├── .github/workflows/          # Pipeline CI de GitHub Actions
├── .agents/                    # Reglas y Skills del asistente IA
│   ├── rules/                  # Reglas del Blind Reveal, Offline y Arquitectura
│   └── skills/                 # Runbooks (/db-migrate, /feature-scaffold, etc.)
│
├── docs/plans/                 # Especificaciones técnicas (01_FEATURE_AUTH_SPEC.md, 03_FEATURE_COUPLE_BACKEND_PLAN.md)
├── drizzle/migrations/         # Migraciones SQL declarativas generadas (0000, 0001, 0002)
│
├── shared/                     # Código y contratos compartidos (Edge & Browser)
│   ├── schemas/                # Validaciones Zod: common, auth y couple.schema.ts
│   └── index.ts                # Eventos WebSocket seguros y tipos DTO
│
├── server/                     # Backend Hono en Cloudflare Workers
│   ├── index.ts                # API Entrypoint con /api/health y scheduled handler
│   ├── db/                     # Conexión Drizzle y schema.ts autoritativo
│   ├── lib/                    # Utilidades compartidas de backend (rate-limit.ts)
│   └── features/               # Slices modulares de backend
│       ├── auth/               # crypto, email, repository, service, middleware, routes
│       ├── couple/             # repository (FOR UPDATE), service (JIT resolve), errors, routes
│       ├── activities/         # submission, cadencia semanal de fotos y reglas de Blind Reveal
│       ├── affection/          # eventos de afecto y toques NFC
│       ├── media/              # R2 presigned URLs, collages semanales y mensuales Zero-Leak
│       └── notifications/      # motor Web Crypto VAPID/RFC8291, endpoints y disparadores
│
├── src/                        # Frontend PWA (React + Vite)
│   ├── sw.ts                   # Service Worker tipado (Workbox injectManifest + Web Push)
│   ├── components/layout/      # Shell PWA, FloatingBottomNav Liquid Glass y TabCascade direccional
│   ├── components/ui/          # Primitivas WebGL/Canvas (LiquidSilk, LiquidCrystalCard, LiquidChrome, PairingSuccessScene)
│   ├── db/                     # Dexie.js local y motor Outbox con Dead-Letter Queue
│   ├── features/               # Slices modulares de frontend
│   │   ├── auth/               # api, store offline en Dexie, hook useAuth y componentes UI
│   │   ├── couple/             # vinculación, ritual de unión y estado de pulseras
│   │   ├── activities/         # hooks de envío y visualización
│   │   ├── affection/          # hooks de toques hápticos y afecto
│   │   ├── media/              # SubjectCutoutProvider, MonthlyYopeWall, AlbumScrapbookBoard y exportador PNG 9:16
│   │   └── notifications/      # guardia iOS standalone, Soft-Ask y ajustes Push
│   ├── router.tsx              # Árbol de rutas tipadas (TanStack Router) con guards guest/auth
│   ├── App.tsx                 # Shell móvil PWA y TanStack Query Provider
│   └── index.css               # Estilos globales y keyframes de animaciones
│
├── tests/                      # Suite de tests automatizados (Vitest)
│   ├── helpers/                # TRUNCATE en cascada y mocks de entorno
│   ├── unit/                   # Tests unitarios (crypto, cleanup, benchmark, schemas, store, ui)
│   ├── middleware/             # Tests de authMiddleware y sliding expiration
│   └── api/                    # Tests de integración Hono + PostgreSQL y seguridad
│
├── docker-compose.yml          # Contenedor PostgreSQL 16 local
├── wrangler.jsonc              # Configuración de Cloudflare Workers & SPA Assets
└── GEMINI.md                   # Directivas y reglas canónicas del proyecto
```

---

## 9. Referencias Canónicas

Para profundizar en las decisiones de diseño y arquitectura, consulta los documentos de especificación:
- [00_PROJECT_CONTEXT.md](00_PROJECT_CONTEXT.md): Identidad, tono emocional y modelo de dominio.
- [01_CORE_FLOWS.md](01_CORE_FLOWS.md): Flujos de onboarding, toques NFC y mecánica ciega.
- [02_STACK_AND_ARCHITECTURE.md](02_STACK_AND_ARCHITECTURE.md): Principios arquitectónicos y desacoplamiento.
- [03_DEPLOYMENT_AND_INFRA.md](03_DEPLOYMENT_AND_INFRA.md): Estrategia de despliegue $0/mes en Cloudflare.
- [docs/plans/01_FEATURE_AUTH_SPEC.md](docs/plans/01_FEATURE_AUTH_SPEC.md): Especificación técnica definitiva de autenticación (Hito 1).
- [docs/r2-production-setup.md](docs/r2-production-setup.md): CORS de R2, sincronización del modelo ONNX privado y limpieza de huérfanas.
- [docs/production-deploy-checklist.md](docs/production-deploy-checklist.md): Checklist de primer despliegue (migración `0008` en Neon, secretos Wrangler y auditoría $0/mes).
- [GEMINI.md](GEMINI.md): Directivas inmutables para desarrollo con agentes IA.


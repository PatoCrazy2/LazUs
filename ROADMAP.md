# Roadmap del Producto — LazUs PWA

> **Hoja de Ruta Oficial y Criterios de Aceptación por Hitos**  
> Workspace: `LazUs`  
> Última actualización: Noviembre 2026

---

## 💡 Decisiones Clave de Negocio y Producto

1. **Autenticación:** Híbrido de **Email + Contraseña** y **Google OAuth**.
   - *Nota técnica:* Se prescinde de "Sign in with Apple" inicialmente para evitar el coste obligatorio de \$99 USD/año del Apple Developer Program. Google OAuth es 100% gratuito en Google Cloud.
2. **Emparejamiento:** Híbrido (Tag NFC físico + Enlace/Código digital de respaldo).
   - *Nota de producto:* ⚠️ **Revisar a futuro:** Analizar si hacer el emparejamiento 100% exclusivo con la pulsera física NFC aumenta la tasa de conversión y el atractivo comercial como producto físico ("hardware-enabled intimacy").
3. **Actividades Diarias:** **Catálogo curado por el sistema** organizado en 3 ejes ortogonales (**Tema/Categoría** con color e ícono propios, **Tono** y **Ocasión**, incluyendo fechas especiales y aniversario) y múltiples formatos de respuesta (`text_only`, `choice`, `scale`, `prediction`, `music` vía iTunes Search API con portada HD + preview 30s + enlace externo, y formatos multimedia `photo_only`, `both`, `voice` respaldados por R2).
4. **Persistencia y Recuerdos:** Las respuestas diarias son dinámicas. Al finalizar cada semana, el sistema genera automáticamente un **Collage Semanal** con los momentos y fotos destacadas de la pareja, listo para guardarse en su álbum privado y compartirse en redes sociales (estilo Yope/BeReal).
5. **Toques de Afecto NFC:** **Toque único instantáneo** (vibración háptica + corazón directo al aproximar el móvil a la pulsera).
   - *Nota de producto:* ⚠️ **Revisar a futuro:** Evaluar si añadir un menú de reacciones adicionales (beso, abrazo, etc.).

---

## 🗺️ Hitos de Desarrollo (Vertical Slices)

```text
[x] Hito 1: Autenticación Híbrida y Sesión (feature/auth)
[x] Hito 2: Emparejamiento de Pareja y NFC Linking (feature/couple)
[x] Hito 3: Catálogo de Actividades y Blind Reveal (feature/activities)
[x] Hito 4: Tiempo Real con Durable Objects (feature/realtime)
[x] Hito 5: Rutas NFC y Toque de Afecto Háptico (feature/nfc)
[x] Hito 6: Almacenamiento en R2 y Collage Semanal (feature/media)
[x] Hito 7: Notificaciones Web Push (feature/notifications)
[x] Hito 8: Onboarding Post-Auth y Ritual NFC (feature/auth + feature/couple)
```

---

### [✅] Hito 1: Autenticación Híbrida y Gestión de Sesión (`feature/auth`)

**Objetivo:** Permitir a los usuarios registrarse e iniciar sesión de forma segura sin coste de licencias, manteniendo su sesión activa de forma persistente y resiliente offline con estética de producción móvil.

#### ✅ Fase 1: Backend, Persistencia Offline y Tests (COMPLETADA)
- [x] **Esquema PostgreSQL con Drizzle:** Tablas `users`, `sessions`, `login_attempts`, `auth_tokens` con índices, migraciones y tipos.
- [x] **Criptografía Web Crypto Estándar:** PBKDF2 (100k iteraciones) con tolerancia a `password_hash = NULL`, PKCE (RFC 7636), firmas HMAC-SHA256 y hashing SHA-256 de tokens.
- [x] **Invariante Crítica de Seguridad (Anti-Squatting Caso B):** Transferencia atómica de titularidad al vincular Google, anulación de `password_hash = NULL`, revocación de todas las sesiones y purga total de `auth_tokens` pendientes.
- [x] **Anti-Prefetching de Escáneres:** Verificación mutante vía `POST /api/auth/verify-email` con cabecera `Referrer-Policy: no-referrer`.
- [x] **Rate Limiting Triple Atómico en PostgreSQL:** Límite global por IP (`ip:login_global:<ip>`, 25/15m), local (`ip:login:<ip>:<email>`, 5/15m) y global anti-botnet (`email:login:<email>`, 30/15m con cooldown acotado de 5 min para evitar DoS prolongado), más defensa anti-enumeración en `/register` (respuesta genérica `400`, PBKDF2 constante y rate limit por email/IP).
- [x] **Recuperación y Reseteo con Orden Estricto:** Soporte de cuentas Google con `password_hash = NULL` y consumo atómico de `auth_tokens` (`UPDATE ... WHERE used_at IS NULL AND expires_at > NOW() RETURNING`) seguido de actualización de contraseña, purga de sesiones previas y emisión de nueva sesión.
- [x] **Resiliencia de Correo con Resend:** Envíos no bloqueantes envueltos en `try/catch` con fallback a consola en desarrollo.
- [x] **Mantenimiento Periódico:** Tarea `cleanupExpiredAuthData` expuesta para Cloudflare Cron Trigger (`0 4 * * *`), purgando sesiones vencidas por `expires_at` o por límite absoluto de 90 días.
- [x] **Middleware de Sesión y CSRF:** `authMiddleware` con sesiones hasheadas en BD, sliding expiration (+30 días si restan $<7$ días) acotada a expiración absoluta máxima de 90 días, `deleteCookie` con flags completas en `/logout` y middleware CSRF (`Origin` / `Sec-Fetch-Site`) en rutas mutantes `/api/*`.
- [x] **Persistencia Offline (Dexie):** Tabla local `profile` sincronizada vía `authStore` y hook reactivo `useAuth`.
- [x] **Suite Exhaustiva de Pruebas Automatizadas:** 17 suites y 64 tests pasando (100% éxito) con Vitest en modo secuencial (`fileParallelism: false`) incluyendo pruebas de aislamiento ante `staleTime` y timeout de seguridad.

#### ✅ Fase 2: Componentes UI Visuales, Integración y PWA Shell (COMPLETADA)
- [x] **Enrutamiento Tipado y Guards Desacoplados (TanStack Router):**
  - Implementación de `src/router.tsx` con rutas públicas (`/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`) y privadas protegidas (`/`).
  - Guards desacoplados de `isLoading` gobernados determinísticamente por `hasResolvedInitialAuth` y timeout de seguridad de 4s.
- [x] **Conexión Reactiva con Lógica de Dominio:**
  - Conexión de formularios a contratos Zod (`RegisterInputSchema`, `LoginInputSchema`, etc.) y cliente tipado `authClient`.
  - Integración con el hook `useAuth` (`login`, `register`, `logout`) y persistencia sincronizada en Dexie.
- [x] **Feedback Visual & Manejo de Errores:**
  - Visualización reactiva de errores de negocio, banner de email sin verificar (`UnverifiedEmailBanner`), pantalla dual de verificación (`VerifyEmailCard`) y temporizador de cuenta regresiva por rate limiting 429 (`Retry-After`).
- [x] **Restauración Visual 100% Fiel de Diseños Stitch / Google AI Studio:**
  - Fondo blanco puro (`#FFFFFF`), tipografía `#18181B`, ambient ribbons generativos SVG flotantes (`#FF5C7A`, `#8B5CF6`) con línea punteada adaptativa solo desktop/tablet (`hidden md:inline`).
  - Botón *specular* de grafito con highlight de 1px e inputs translúcidos con borde `#EAEAEA` y estados de foco limpios.
  - Botón de Google Auth translúcido con icono oficial multi-color.
  - Safe-areas móviles nativas (`pt-safe`, `pb-safe`, `viewport-fit=cover`) eliminando barras simuladas obsoletas.
  - Copys y placeholders optimizados: distinción estricta de registro de usuario individual ("Crea tu cuenta", "Crear cuenta") previo al emparejamiento, y placeholders consistentes (`tu@correo.com`, `Tu nombre`, `Tu contraseña`).
- [x] **Optimización de Metadatos PWA y Webmanifest para Producción:**
  - Idioma `<html lang="es">`, metadato moderno `<meta name="mobile-web-app-capable" content="yes">`, `apple-mobile-web-app-title`, `format-detection="telephone=no"`, y sincronización de colores `#FFFFFF` en `vite.config.ts`.

---

### [✅] Hito 2: Emparejamiento de Pareja y Vinculación NFC (`feature/couple`)

**Objetivo:** Conectar a los dos miembros de la relación en una entidad única `couple_id` mediante su pulsera física o un enlace de invitación con UX de 1 confirmación y auto-asignación sin botones.

#### ✅ Fase 1: Backend, DB, Idempotencia y Tests (COMPLETADA)
- [x] **Contratos Zod Compartidos (`shared/schemas/couple.schema.ts`):** DTOs canónicos (`ResolveIdentifierResponseSchema`, `ClaimTagInputSchema`, `PairCoupleInputSchema`, `PairCoupleResponseSchema`, `CreateInviteCodeResponseSchema`, `CurrentCoupleResponseSchema`).
- [x] **Esquema PostgreSQL y Migración 0002:** Tabla `couple_invitations`, índices de rendimiento en `nfc_tags` (`idx_nfc_tags_owner`, `idx_nfc_tags_couple`) y migración declarativa aplicada.
- [x] **Middleware de Autenticación Opcional (`optionalAuthMiddleware`):** Permite inspeccionar tags y códigos de deep links anónimamente (sin exponer PII de `owner` ni en `already_paired`) o identificando al usuario actual sin emitir 401.
- [x] **Auto-asignación JIT y Detección de Formato:** Inferencia inteligente en backend (`/^LZ-[A-Z0-9]{4,12}$/i`) para tags físicos vírgenes vs códigos digitales de respaldo sin pre-registro, con `claimTag` atómico (`WHERE owner_user_id IS NULL`), rate limit y tope de 5 pulseras por usuario.
- [x] **Transacción Atómica de Vinculación con Bloqueo Concurrente:** Bloqueo `FOR UPDATE` en PostgreSQL, prevención de doble pareja (mapeo del error PG `23505` a `CoupleConflictError` $\rightarrow$ 409 Conflict), inserción de 2 miembros (`partner_a`, `partner_b`) y asociación de pulseras `nfc_tags`.
- [x] **Idempotencia en el Borde:** Registro de `client_mutation_id` en `idempotency_keys` (consultado tras `FOR UPDATE` con validación estricta de `userId`, `operationType` y `resource_id`) para reintentos transparentes sin duplicación de parejas ni colisiones entre usuarios.
- [x] **Rutas Edge Hono (`/api/couple`):** Endpoints `/resolve/:identifier`, `/claim-tag`, `/pair`, `/current` y `/invite-code` montados y validados.
- [x] **Suite Exhaustiva de Tests de Integración:** 12 casos de prueba cubriendo auto-discovery, auto-claim, vinculación atómica, 409 Conflict, idempotencia, códigos digitales y purga en `tests/api/couple.pairing.test.ts`.

#### ✅ Fase 2: Frontend PWA, Store Dexie, Rutas TanStack y UI de Vinculación (COMPLETADA)
- [x] **Cliente API y Hooks TanStack Query (`couple.api.ts`, `useCouple.ts`):** Integración completa con `/api/couple/*`, mutaciones e invalidación atómica de `['auth', 'me']` y `['couple', 'current']`.
- [x] **Persistencia Local y Sincronización en Dexie (`couple.store.ts`):** Almacén `db.couple` para disponibilidad inmediata offline de la pareja y actualización de `db.profile`.
- [x] **Rutas y Deep Linking con TanStack Router (`router.tsx`):** Ruta dual `/link/$identifier` y preservación del search param `?redirect=` en Login, Register y Google OAuth (firmado en HMAC state).
- [x] **Flujo de Auto-claim Silencioso (`AutoClaimSuccess.tsx`):** Asignación automática de pulseras vírgenes en segundo plano sin botones y animación de celebración con Framer Motion.
- [x] **El Ritual de Unión (`PairingRitualScreen.tsx`):** Pantalla inmersiva a pantalla completa, validación estricta de conexión online (`navigator.onLine`), captura amigable de error 409 Conflict y celebración visual previa al dashboard.
- [x] **Respaldo Digital (`PairingSettingsModal.tsx`):** Generación de códigos `LZ-XXXXXXXX` (40 bits Crockford Base32) de 24h con revocación de previos, copia rápida al portapapeles y canje directo con validación de formato.

---

### [✅] Hito 3: Catálogo de Actividades y Mecánica Blind Reveal (`feature/activities`)

**Objetivo:** Implementar la experiencia central de la app: catálogo curado con 3 ejes (Tema, Tono, Ocasión), zona horaria por pareja, formatos interactivos y revelación bloqueada hasta que ambos completen su parte.

#### ✅ Criterios de Aceptación (COMPLETADA):
- [x] **Banco de Actividades del Sistema (3 Ejes) y Zona Horaria:**
  - Columna `timezone` (IANA, ej. `America/Mexico_City`) y `max_romance_intensity` en `couples` para calcular el `logical_date` exacto de la pareja sin desfase UTC.
  - Tabla `activity_prompts` con ejes separados:
    - `category` (Tema con color e ícono propios): `getting_to_know`, `memories`, `future`, `gratitude`, `life_values`, `music`, `romance`, `play`, `together_irl`, `daily_checkin`.
    - `tone`: `light`, `playful`, `tender`, `deep`.
    - `occasion`: `daily`, `special_date`, `long_distance` + soporte de `special_date` (`MM-DD` o `anniversary`) e `intensity` (`1..3`).
    - `response_type`: `text_only`, `choice`, `scale`, `prediction`, `music`, `photo_only`, `both`, `voice`, con `prompt_config` (`jsonb`).
  - `submissions` con `payload` (`jsonb`) inmutable (sellada al enviar) y vigencia diaria estricta.
  - Selector automático diario: prioridad a fechas especiales / aniversario, rotación sin repetir prompt ni categoría consecutiva.
- [x] **Formatos Interactivos en Hito 3 (y base lista para Hito 6):**
  - Funcionales en Hito 3: `text_only`, `choice` (opción múltiple), `scale` (check-in / emoji), `prediction` (respuesta + predicción de la pareja con puntaje al revelar) y `music` híbrido (buscador vía iTunes Search API con portada HD, preview de 30s en reproductor propio y enlace externo opcional).
  - Preparados en esquema/contrato para conectar R2 en Hito 6: `photo_only`, `both` y `voice` (notas de voz).
- [x] **Los 3 Estados Visuales en la PWA:**
  - **Estado A (Pendiente):** Chip de categoría (color + ícono), prompt del día y control interactivo según `response_type`.
  - **Estado B (Esperando):** Respuesta sellada localmente en Dexie/Outbox y en PostgreSQL. Pantalla con micro-animación emocional: *"Respuesta guardada ❤️. Esperando a tu pareja..."*.
  - **Estado C (Revelado):** Ambos completaron $\rightarrow$ Botón *"Tocar para revelar"*, animación de revelación, visualización lado a lado (incluyendo reproductor de preview 30s en `music` o puntaje en `prediction`) e historial revelado.
- [x] **Regla Zero-Leak (Invariante de Seguridad):**
  - La consulta SQL física **omite** el contenido/payload/media de la pareja mientras la actividad no esté en estado `revealed`.
  - Prohibido filtrar o tapar datos en el cliente mediante JavaScript.
- [x] **Tests:** Tests de integración que comprueben Zero-Leak, inmutabilidad (`409`), vigencia diaria, idempotencia (`client_mutation_id`), fechas especiales y desbloqueo atómico.

---

### [✅] Hito 4: Sincronización en Tiempo Real con Durable Objects (`feature/realtime`)

**Objetivo:** Conectar a los dos integrantes mediante WebSockets a coste $0/mes para una reactividad instantánea.

#### ✅ Criterios de Aceptación (COMPLETADA):
- [x] **Durable Object por Pareja:**
  - 1 instancia de `CoupleDurableObject` por cada `couple_id`.
  - Implementación obligatoria de la **WebSocket Hibernation API** de Cloudflare para no consumir memoria mientras los sockets estén inactivos (`acceptWebSocket`, `serializeAttachment`, `setWebSocketAutoResponse('ping', 'pong')`, migración `new_sqlite_classes`), con validación estricta de `Origin` en `/api/realtime/ws` y límite de 5 sockets simultáneos por `userId`.
- [x] **Eventos Seguros en Tiempo Real:**
  - Emisión de `partner_submission_completed`: actualiza la pantalla del compañero al instante sin exponer el contenido.
  - Emisión de `activity_ready_to_reveal`: desbloquea la animación de revelación en ambos móviles simultáneamente.
  - Emisión de `affection_received`: dispara animación de corazón flotante y vibración háptica (`[40, 60, 40]`).
  - Emisión de `couple_paired` en sala de espera hibernada `user:<userId>` (con autolimpieza `close(1000)` + `deleteAll()`): actualiza al instante el teléfono del dueño de la pulsera/código con celebración háptica y transición determinista a la sala de pareja.
  - Indicador discreto de presencia (*"En línea"*) con soporte multi-pestaña.
- [x] **Reconexión Automática:**
  - El cliente en React restablece la conexión con backoff exponencial + jitter al recuperar la señal (`online`) o volver de segundo plano (`visibilitychange`).

---

### [✅] Hito 5: Rutas NFC y Toque de Afecto Háptico (`feature/nfc`)

**Objetivo:** Dar vida a la pulsera física NFC resolviendo deep links con retroalimentación física.

#### ✅ Criterios de Aceptación (COMPLETADA):
- [x] **Resolución Inmediata de Rutas `/tap/:tagId`:**
  - Al aproximar el teléfono a la pulsera, el sistema operativo abre el enlace (cero dependencia de Web NFC API).
  - La app lee el estado local de Dexie en menos de 50 ms y decide:
    - *Opción A (Sin pareja activa):* Redirige automáticamente a `/link/:tagId` para auto-claim o vinculación.
    - *Caso 1:* Si el usuario no ha respondido hoy $\rightarrow$ navega a la actividad diaria.
    - *Caso 2:* Si ya respondió y la pareja no $\rightarrow$ envía un toque de afecto en segundo plano (Outbox offline + reconexión automática).
    - *Caso 3:* Si ambos respondieron $\rightarrow$ abre directamente la pantalla de resultados revelados.
- [x] **Toque de Afecto Instantáneo:**
  - Animación de corazón flotante en pantalla (`FloatingHeartBurst` al enviar + `AffectionHeartOverlay` al recibir en vivo).
  - Vibración háptica en el dispositivo móvil mediante `navigator.vibrate([40, 60, 40])`.
  - Registro del evento en `affection_events` con `client_mutation_id` y ventana anti-rebote de 2 s para evitar duplicados por toques accidentales repetidos.

---

### [✅] Hito 6: Almacenamiento en R2 (Fotos, Notas de Voz) y Collage Semanal (`feature/media`)

**Objetivo:** Manejar fotografías y notas de voz privadas (`photo_only`, `both`, `voice`) a coste de transferencia $0 y generar el resumen semanal compartible.

#### ✅ Criterios de Aceptación (COMPLETADA):
- [x] **Subida Directa a R2:**
  - Endpoint `POST /api/media/upload-url` con firma AWS Signature V4 (Web Crypto puro) que devuelve URLs prefirmadas válidas por $\le$ 10 minutos (+ fallback automático de desarrollo local).
  - El navegador comprime fotos en HD (1920 px WebP @ 0.85) y graba notas de voz (`MediaRecorder` compatible iOS/Android), subiendo directamente a Cloudflare R2 sin saturar el Worker, con respaldo offline en Dexie (`pending_media`) y purga inmediata al sincronizar.
- [x] **Visualización Privada (Zero-Leak):**
  - Bucket R2 estrictamente privado con aislamiento `couples/<couple_id>/...`.
  - Enlaces de visualización generados vía `POST /api/media/view-url` con URLs firmadas de corta duración ($\le$ 15 min) y verificación estricta Zero-Leak en PostgreSQL (`status === 'revealed'` para archivos de la pareja).
- [x] **Generador del Collage Semanal:**
  - Arquitectura híbrida \$0/mes: el backend compila la receta semanal en `weekly_collages` (perezosamente y vía Cron) y el cliente renderiza la tarjeta 9:16 (1080×1920 PNG, temas Claro/Noche) en HTML5 Canvas 2D y la persiste en R2.
  - Los collages se conservan en la sección *"Nuestros Momentos"*.
  - Botón nativo para compartir en Instagram Stories / WhatsApp mediante la `Web Share API` con fallback automático de descarga PNG.

---

### [✅] Hito 7: Notificaciones Web Push (`feature/notifications`)

**Objetivo:** Mantener a la pareja comunicada cuando la PWA está cerrada o en segundo plano.

#### ✅ Criterios de Aceptación (COMPLETADA):
- [x] **Suscripción VAPID (\$0/mes Web Crypto API):**
  - Motor criptográfico propio en Cloudflare Workers sin dependencias Node incompatibles: firma VAPID JWT (`ES256` / RFC 8292) y cifrado binario `aes128gcm` (RFC 8291 / RFC 8188) con ECDH P-256 efímero, HKDF-SHA-256 y AES-128-GCM, más generador `pnpm run vapid:generate`.
  - Service Worker tipado (`src/sw.ts` con estrategia `injectManifest`), supresión inteligente en primer plano cuando la app está enfocada y colapso por `tag` (`renotify: true`).
  - Almacenamiento multi-dispositivo en PostgreSQL (`push_subscriptions`), reasignación limpia por cambio de sesión y auto-purga automática ante respuestas `404`/`410 Gone` de APNs/FCM.
- [x] **Detección de Standalone en iOS y UX *Contextual Soft-Ask*:**
  - Detección obligatoria de instalación previa en pantalla de inicio (`display-mode: standalone` / `navigator.standalone`) en iOS/iPadOS antes de invocar permisos, desplegando guía visual de 2 pasos en Safari móvil.
  - Invitación contextual post-acción en la pantalla de espera y modal de Ajustes con botón de aviso de prueba (retardo de 3s en `waitUntil` para bloquear pantalla).
- [x] **Disparadores de Push (Zero-Leak Estricto):**
  - Notificación inmediata al recibir un toque de afecto (*"❤️ [Nombre] te envió un toque"*), protegida contra replays de idempotencia.
  - Notificación de dinamización diaria (*"✨ [Nombre] ya respondió al reto de hoy. ¡Descubre qué dijo!"* al responder primero y *"🎉 ¡Ambos respondieron hoy! Toca para revelar"* al completarse), validada por contrato `SafePushPayloadSchema.strict()` sin filtrar respuestas ni medios.

---

### [✅] Hito 8: Onboarding Post-Auth, Transiciones Líquidas y Ritual NFC (`feature/auth` + `feature/couple`)

**Objetivo:** Crear una experiencia post-autenticación continua, inmersiva y emocional sobre el fondo líquido (`AuthLiquidBackground`), guiando desde la animación de éxito del botón de acceso hasta la vinculación física de la pulsera propia y la unión con la pareja con la nueva identidad visual de LazUs.

#### Reglas de Negocio y Flujo Acordadas
- **Animación de acceso universal:** Al iniciar sesión o crear cuenta (`LoginForm` / `RegisterForm`), el botón muestra estado de carga tipo splash líquido y, al autenticar con éxito, se transforma en una burbuja circular con palomita (`Check`), sube al centro de la pantalla y explota sobre el mismo `AuthLiquidBackground`.
- **Activación condicional del Onboarding:**
  - Si el usuario **ya tiene pareja vinculada** (`Boolean(partner)`): tras la explosión de la burbuja entra directo al Dashboard compartido (`/`).
  - Si el usuario **aún no tiene pareja** (`!partner`, incluyendo retorno desde **Google OAuth**): aterriza sin cortes de fondo en **Bienvenida + Deslizar para comenzar**.
  - Si el usuario ya registró su pulsera previamente (`myTags.length > 0` y `!partner`), al deslizar salta directo a **"Vincula con tu pareja"**.
- **Compatibilidad NFC iOS/Android + Respaldo Discreto:** Cero dependencia de Web NFC API (`GEMINI.md` #7); la animación tipo *Mercado Libre Tap-to-Pay* guía al usuario a acercar el teléfono a la pulsera para que el SO abra `/tap/:tagId` o `/link/:identifier`, manteniendo debajo un enlace secundario discreto (*"Usar código digital / Hacerlo después"*) para parejas a distancia o pruebas sin NFC físico.

#### ✅ Fase 1: Animación del Botón de Auth (Splash en botón $\rightarrow$ Burbuja con Check $\rightarrow$ Centro $\rightarrow$ Explosión) (COMPLETADA)
- [x] **Coordinación de Transición Auth/Router (`authTransition.ts`, `useAuth.ts`, `router.tsx`, `App.tsx`):** Bloqueo compartido vía `useSyncExternalStore` con failsafe de 6s que evita que `guestLayoutRoute.beforeLoad` corte la animación tras `200 OK`, manteniendo persistencia inmediata en Dexie (`authStore.saveProfile`) y redirecciones `?redirect=`.
- [x] **Coreografía del Botón (`AuthSubmitMorph.tsx`, `LiquidChromeBurstCanvas.tsx`, `LoginForm.tsx`, `RegisterForm.tsx`):**
  - Motor WebGL escultórico 3D en tiempo real a pantalla completa (`100vw × 100dvh`) basado en *heightfield* continuo $C^\infty$ + *MatCap* esférico real de estudio (`lazus-chrome-matcap.png`) y *handoff* exacto en `t = 0` desde `lazus-chrome-button.webp` (acabado espejo negro-obsidiana y azul hielo 100% fiel al arte del proyecto, cero corrosión y cero borde de moneda).
  - Estado de carga estilo splash fluido + barra líquida dentro de la cápsula `lazus-chrome-button.webp` (con visibilidad mínima de 400 ms).
  - Coreografía pausada de ~2.9 s al completar login/registro: desvanecimiento del formulario, contracción lenta y viscosa en su sitio hacia gota asimétrica viva (`0–1100 ms`, fiel a los cuadros 01–02 del Storyboard), ascenso orgánico al centro (`1100–1780 ms`), esculpido en relieve 3D real de la palomita cromada con surco cóncavo obsidiana y borde ondulado vivo (`1660–2520 ms`, cuadros 04–07) y explosión limpia tipo pompa de jabón con labio capilar irisado y micro-rocío cromado sobre `AuthLiquidBackground` (con fallback accesible para `prefers-reduced-motion` o sin WebGL).
- [x] **Validación:** `pnpm run build`, `pnpm run lint` y `pnpm test` (37/37 suites, 174 tests) en verde.
- *Commit sugerido:* `feat(auth): add liquid button morph, rising check bubble, and burst transition`

#### ✅ Fase 2: Bienvenida + "Deslizar a la derecha para comenzar" e Integración Google OAuth (COMPLETADA)
- [x] **Primitivas Visuales Compartidas (`src/components/ui/`, `src/lib/`):**
  - Promoción de `LiquidSilkBackground` y `LiquidSilkBackdropHost` con reloj de ondas continuo (`SILK_EPOCH_MS`) y ventana de gracia de `220 ms` (`liquidSilkBackdropStore.ts`) para transicionar sin saltos ni reinicios desde Login $\rightarrow$ Explosión $\rightarrow$ Onboarding.
  - Atlas 3D cromado nativo de LazUs (`lazus-chrome-atlas.webp`, 80 glifos en `chromeAtlasMetrics.json` generados vía `scripts/build-chrome-atlas.mjs`) y compositor `chromeAtlasComposer.ts` para `LiquidChromeText` a 0 ms CPU con soporte completo de `Ñ`/`ñ`, vocales acentuadas nativas (`á é í ó ú ü`), composición diagonal en mayúsculas (`Á É Í Ó Ú Ü`), escalado responsivo y fallback accesible.
- [x] **Orquestador de Onboarding (`PostAuthOnboarding` en `src/features/couple/components/`):** Montado en `/` (`src/App.tsx`) sobre `LiquidSilkBackdropHost` continuo cuando el usuario autenticado no tiene pareja (`!partner`, con prefetch de `['couple', 'current']` y precarga del atlas al recibir `200 OK`), relevo exacto en `T_POP` mediante `AuthBurstHost` para que el nombre 3D brote desde el centro de la explosión seguido de *fade-in* escalonado (`Hola,` + wordmark $\rightarrow$ subtítulo $\rightarrow$ swipe), cubriendo tanto Email/Password como el retorno de **Google OAuth**.
- [x] **Pantalla de Bienvenida + Swipe-to-Start (`SwipeToStartControl.tsx` + `LiquidSwipeCanvas.tsx`):**
  - Saludo cálido neutro (`"Hola,"`) + primer nombre protagonista en metal líquido 3D nativo de LazUs sobre el fondo líquido continuo (pantalla limpia sin enlace de posponer en la bienvenida).
  - Control interactivo **"Desliza para comenzar"** en WebGL 3D con bisel cromado espejo y canal interior de cristal líquido rosa translúcido (`#FF9ED2`) + relleno continuo de mercurio líquido unido mediante *metaball* (`smin`) a la burbuja viva del tirador, estiramiento viscoso y *slosh* en rebote elástico (`drag="x"` con Framer Motion, umbral 78%), mini-pop de pompa de jabón al confirmar (~470 ms), háptica protegida por `userActivation`, soporte por teclado/clic (`Enter`/`Space`/`ArrowRight`), `prefers-reduced-motion` y fallback sin WebGL.
  - Salto inteligente: hacia Paso 1 (*"Vincula tu pulsera"*) si `myTags.length === 0`, o directo a Paso 2 (*"Vincula con tu pareja"*) si `myTags.length > 0`, con enlace discreto para posponer/código digital en la segunda vista.
- [x] **Validación:** `pnpm run lint` (`0 errors`), `pnpm run build` y suites frontend/unit (`onboarding.ui.test.tsx`, `liquid-chrome-text.test.tsx`, `auth.ui.test.ts` y 21 suites unit/frontend, 125 tests) en verde.
- *Commit sugerido:* `test(couple): verify Phase 2 chrome alphabet onboarding and update roadmap`

#### ✅ Fase 3: Paso 1 ("Vincula tu pulsera" + Visor Tap-to-Pay), Fondo Silk Procedural y Refinamiento de `AutoClaimSuccess` (COMPLETADA)
- [x] **Pantalla "Vincula tu pulsera" (`PostAuthOnboarding.tsx`):** Tarjeta de cristal líquido sobre `LiquidSilkBackground` continuo, botón protagonista **"Vincular pulsera"**, botón secundario **"Conseguir pulsera"** (`VITE_BRACELET_STORE_URL`, reservando códigos `LZ-XXXXXX` para el Paso 2) y enlace discreto *"Hacerlo después"*.
- [x] **Visor NFC Tap-to-Pay (`NfcTapToPayRadar.tsx` + `ViscousGlitterCrown.tsx`):** Dimmer *frosted plum*, visor superior de cristal líquido con shader procedural 100% WebGL de seda rosa perlada con físicas viscoelásticas por giroscopio (sin Web NFC API), emblema 3D cromado de 3 arcos supersampled (`lazus-chrome-matcap.png`), copy *"Acerca aquí tu pulsera"* / *"Vincula tu pulsera"* y botón único de cierre `✕`.
- [x] **Unificación de Fondo y Cristal Procedural (`liquidSilkShader.ts`, `LiquidSilkBackground.tsx`, `LiquidCrystalCard.tsx`):** Reemplazo de texturas estáticas `auth-liquid-bg*.webp` por shader procedural isotrópico a resolución Retina (`dpr <= 2`) con animación continua `SILK_EPOCH_MS` y refracción óptica sincronizada (-302 KiB en precache PWA).
- [x] **Refinamiento de `AutoClaimSuccess.tsx` y `LinkResolverPage.tsx` (Bloque 3):** Expansión continua del visor NFC (`35dvh → 100dvh`, `radius: 34px → 0px` sin recompilar WebGL) sin pantalla de carga genérica, palomita 3D cromada supersampled (`lazus-chrome-matcap.png`) + *"Pulsera vinculada"* con salto directo al Paso 2 (`/?onboardingStep=step_partner`), tarjetas `LiquidCrystalCard` para estados excepcionales (`error`, `owned_by_me`, `already_paired`, `invalid`), eliminación de pantallazo blanco en `TapResolverPage` y borrado de los archivos huérfanos `src/assets/auth-liquid-bg*.webp`.
- [x] **Validación final de Fase 3:** `pnpm run lint` (`0 errors`), `pnpm run build` y `pnpm exec vitest run tests/frontend/onboarding.ui.test.tsx` (11/11 tests) en verde.
- *Commit sugerido:* `feat(couple): refine AutoClaimSuccess and LinkResolverPage with liquid crystal identity`

#### ✅ Fase 4: Paso 2 ("Vincula con tu pareja"), Ritual de Corazón Cromado 3D y Celebración Sincronizada (COMPLETADA)
- [x] **Navegación directa al visor NFC en Paso 2 (`router.tsx`, `LinkResolverPage.tsx`, `App.tsx`, `PostAuthOnboarding.tsx`):** Soporte de `?openRadar=true` (`initialNfcRadarOpen`) para abrir `NfcTapToPayRadar` de Paso 2 al primer clic desde `AutoClaimSuccess` sin repetir la tarjeta de Paso 2.
- [x] **Primitivas 3D Cromadas de Corazón y Escena Compartida (`LiquidChromeBurstCanvas.tsx`, `LiquidChromeHeartBubble.tsx`, `PairingSuccessScene.tsx`, `LiquidSilkBackground.tsx`):**
  - `mode="center_heart"` con SDF orgánico redondeado (`sdOrganicHeart`, fiel a `badge-96x96.png`) y aterrizaje continuo sin corte (`getDockTarget` / `onDockArrive`) hacia la burbuja estática `LiquidChromeHeartBubble` dentro de la tarjeta.
  - `mode="center_check_synced"` sincronizado 1:1 con el `T_POP (2620 ms)` de `button_morph` (+100 ms de compensación de tránsito WebSocket) para que ambos teléfonos exploten la palomita 3D, muestren **Fase 1** (`¡Vínculo creado!` / *Todo está listo para los dos*) y revelen **Fase 2** (`Ahora estás con` + primer nombre animado en `LiquidChromeText` + botón manual `Ir a nuestro espacio`) al unísono sobre `LiquidSilkBackground` fullscreen.
- [x] **Rediseño de `PairingRitualScreen.tsx` y `CouplePairedCelebrationOverlay.tsx` + Resiliencia de Sesión:**
  - `PairingRitualScreen.tsx`: coreografía de entrada desde el visor NFC → aterrizaje de la burbuja de corazón cromado 3D en `LiquidCrystalCard` (`Te vincularás con` + nombre cromado animado, cero badges) → morph inmediato desde el botón `"Aceptar y vincularnos"` (`button_morph`, sin delay de `mode="wait"`) hacia `PairingSuccessScene`, conservando bloqueo offline, idempotencia `clientMutationId`, manejo de `409 Conflict` y cero-leak.
  - `CouplePairedCelebrationOverlay.tsx` + `RealtimeProvider.tsx` + `App.tsx`: host global persistente `<GlobalPairingCelebrationHost />` en raíz (funciona desde `/` y `/link/:identifier`), aislamiento estricto de `pairingCelebration` por `recipientUserId` + `dismissPairingCelebration()`, cierre automático de `PairingSettingsModal` al vincularse, y cancelación de `meQuery` en vuelo en `useAuth.ts` para evitar falsos `401` tras logout/registro.
- [x] **Pruebas y Verificación Final:** Cobertura ampliada en `tests/frontend/onboarding.ui.test.tsx` (16/16 tests) y validación completa con `pnpm run lint`, `pnpm run build` y `pnpm exec vitest run tests/frontend/onboarding.ui.test.tsx` en verde.
- *Commit sugerido:* `test(couple): cover Phase 4 pairing ritual, synced celebration, and update roadmap`

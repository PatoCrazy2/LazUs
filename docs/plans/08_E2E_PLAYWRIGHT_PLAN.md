# Plan de Implementación — Pruebas E2E con Playwright (Flujos Críticos de Pareja)

> **Documento Canónico de Planificación (Plan C)**  
> Workspace: `LazUs`  
> Objetivo: Cubrir de punta a punta, con **dos personas reales en dos navegadores**, los 4 flujos que hoy solo están cubiertos por piezas sueltas: **emparejamiento, Blind Reveal Zero-Leak, Outbox offline y deep link NFC**.  
> Restricciones no negociables: React + Vite SPA, Hono + Cloudflare Workers ($0/mes), Dexie offline-first, Zero-Leak Blind Reveal, `pnpm` exclusivo, cero dependencia de Web NFC API, **cero código de test dentro del bundle de producción**.

---

## 🎯 Objetivos del Plan

1. **Arnés E2E estable y aislado:** Playwright levantando la app real (`vite dev` con `@cloudflare/vite-plugin`: Worker + Durable Objects + R2 local en `workerd`) contra una base de datos dedicada `lazus_e2e`, sin tocar `lazus_db` (desarrollo) ni `lazus_test` (Vitest).
2. **Verificar la invariante #1 del producto desde el navegador:** el Blind Reveal se prueba no solo en la UI, sino **espiando las respuestas HTTP y los frames WebSocket** del partner para demostrar que el contenido nunca viaja antes de `status === 'revealed'`.
3. **Probar lo que Vitest no puede:** sincronización real de la outbox Dexie al volver la conexión (`context.setOffline`) y el enrutado por deep link `/tap/:tagId` en los distintos estados de sesión.
4. **CI sostenible en $0 y rápido:** Chromium bloquea cada PR hacia `main` (en paralelo con `build-and-test`, ~2–4 min); WebKit (lo más cercano a iOS Safari) corre automáticamente **después de cada merge a `main`** y bajo demanda antes de un release. Navegadores en caché y reportes solo cuando algo falla.

---

## 🗺️ Mapa de Fases, Modelos Recomendados y Estrategia de Conversaciones

| Fase | Alcance principal | Riesgo | Modelo recomendado | Conversación |
| :--- | :--- | :--- | :--- | :--- |
| **Fase 1** | Arnés: instalación, `playwright.config.ts`, DB `lazus_e2e` (migración + seed determinista + limpieza), `webServer`, fixtures de usuarios/pareja y spec de humo | 🔴 Alto | **Claude Opus (Medium/High)** | **Conversación 1** |
| **Fase 2** | Specs núcleo: emparejamiento por UI + Blind Reveal en dos contexts con espía de red/WebSocket (Zero-Leak) | 🟡 Medio-Alto | **Claude Opus (Medium)** o **Claude Sonnet (High)** | Misma **Conversación 1** (comparte todo el contexto del arnés) |
| **Fase 3** | Specs de resiliencia: Outbox offline → online y deep link NFC `/tap/:tagId` (4 estados) | 🟡 Medio | **Claude Sonnet (Medium)** | **Conversación 2 (nueva)** |
| **Fase 4** | CI (Chromium en PR, WebKit post-merge + manual), caza de flakiness (`--repeat-each`), documentación | 🟢 Bajo-Medio | **Claude Sonnet (Medium)** o **Gemini 4 Hydrogen (Medium)** | Misma **Conversación 2** |

> **Cómo iniciar cada conversación:** Desde `main` actualizado crea la rama `test/e2e-playwright`, abre una conversación limpia y escribe:  
> `"Lee @docs/plans/08_E2E_PLAYWRIGHT_PLAN.md e implementa la Fase 1 esperando mi confirmación antes de pasar a la siguiente."`  
> Para la Conversación 2: `"... implementa la Fase 3 ..."` (la rama y el arnés ya existen).

---

## 🔍 Diagnóstico Verificado (estado actual del repo)

| Hecho verificado | Implicación para el plan |
| :--- | :--- |
| `vite.config.ts` usa `cloudflare()` de `@cloudflare/vite-plugin` | `pnpm dev` ya ejecuta el Worker real con `CoupleDurableObject`, R2 local y Hyperdrive local en `workerd`. **No hace falta `wrangler dev` aparte.** |
| `wrangler.jsonc` → `hyperdrive.localConnectionString` apunta a `lazus_db`, y el servidor prioriza `HYPERDRIVE` sobre `DATABASE_URL` | Para aislar E2E hay que sobrescribir con la variable de entorno **`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`** (soportada por Wrangler) apuntando a `lazus_e2e`. Cambiar solo `DATABASE_URL` **no basta**. |
| `turnstile.service.ts` omite la verificación si no hay `TURNSTILE_SECRET_KEY` (y `.dev.vars` no lo define) | Registro/login por UI funcionan en E2E **sin ningún bypass en código**. Nunca agregar flags de "skip" al servidor. |
| `server/lib/origin.ts` permite orígenes loopback (`localhost`/`127.0.0.1`) en development/test | El puerto E2E puede ser distinto de `5173` sin romper CORS/CSRF. Las peticiones de `APIRequestContext` deben enviar cabecera `Origin` loopback en mutaciones. |
| `vite-plugin-pwa` con `devOptions.enabled: true` registra el Service Worker también en dev | Riesgo de caché entre tests. Usar `serviceWorkers: 'block'` por defecto en Playwright. |
| Ya hay 27 `data-testid` (p. ej. `pairing-ritual-screen`, `sealed-envelope`, `couple-paired-celebration-overlay`, `link-status-screen`, `turnstile-field`) | Reutilizarlos. Preferir `getByRole`/`getByLabel`; añadir `data-testid` **solo** donde no haya selector accesible estable. |
| Rutas frontend: `/login`, `/register`, `/link/$identifier`, `/tap/$tagId`, `/`, `/moments`, `/us` | Base de los specs de emparejamiento y NFC. |
| API: `POST /api/couple/claim-tag`, `POST /api/couple/pair`, `POST /api/couple/invite-code`, `GET /api/couple/resolve/:identifier`, `GET /api/activities/today`, `POST /api/activities/:id/submissions`, `GET /api/activities/:id/results`, `GET /api/realtime/ws` | Endpoints usados por fixtures (preparar estado rápido) y espiados en el spec Zero-Leak. |
| Outbox en `src/db/outbox.ts` (`enqueueMutation`, backoff + DLQ) con flush en `useTodayActivity.ts` / listeners `online` | El spec offline debe verificar flush real tras `setOffline(false)` y que no se duplica la submission (idempotencia). |
| `.gitignore` ya ignora `test-results/`, `playwright-report/`, `blob-report/` | No hay que tocar `.gitignore`. |
| Vitest incluye solo `tests/**/*.test.ts(x)` | Los specs E2E van en **`e2e/**/*.spec.ts`** (carpeta raíz separada) para que Vitest nunca los recoja. |

> [!IMPORTANT]
> **Punto a investigar al inicio de la Fase 1:** cómo se asigna el prompt diario (`server/features/activities/activities.service.ts` y `prompt-cadence.ts`). El Blind Reveal necesita un prompt **determinista de tipo texto** para la pareja de prueba. Resolverlo con datos sembrados en `lazus_e2e` (catálogo mínimo con un único prompt de texto, o fila de `daily_activities` preinsertada), **nunca** con lógica condicional en el servidor.

---

## 📋 Detalle Técnico por Fase

### Fase 1: Arnés E2E, Base de Datos Aislada y Spec de Humo

**Objetivo:** Que `pnpm run test:e2e` levante la app real contra `lazus_e2e`, cree usuarios de forma rápida y estable, y pase un spec de humo en Chromium.

#### Archivos a crear / modificar
- `package.json` + `pnpm-lock.yaml` (`@playwright/test` como devDependency)
- `playwright.config.ts` *(nuevo)*
- `e2e/global-setup.ts` *(nuevo)*
- `e2e/support/db.ts` *(nuevo: conexión `pg` directa a `lazus_e2e`, truncado y seed)*
- `e2e/support/fixtures.ts` *(nuevo: `test.extend` con `userA`, `userB`, `pairedCouple`)*
- `e2e/smoke.spec.ts` *(nuevo)*
- `tsconfig.node.json` o nuevo `tsconfig.e2e.json` referenciado desde `tsconfig.json` *(para que `tsc -b` tipe `e2e/` y `playwright.config.ts`)*

#### Tareas específicas
1. **Instalación (siempre con pnpm):**
   ```powershell
   pnpm add -D @playwright/test
   pnpm exec playwright install chromium webkit
   ```
2. **Base de datos `lazus_e2e` (`e2e/global-setup.ts`):**
   - Reusar el patrón de `tests/global-setup.ts`: crear `lazus_e2e` si no existe y aplicar migraciones Drizzle (`drizzle/migrations`).
   - **Guarda obligatoria:** abortar si el nombre de la DB no termina en `_e2e` (mismo espíritu que la guarda `*_test` existente).
   - Sembrar el catálogo mínimo determinista para el Blind Reveal (ver nota IMPORTANT del diagnóstico).
3. **Limpieza entre tests (`e2e/support/db.ts`):**
   - `truncateAll()` con la misma lista de tablas que `tests/helpers/db.ts` (incluye `login_attempts` y tablas de rate-limit para no chocar con límites por IP desde `127.0.0.1`).
   - Ejecutar en `test.beforeEach` de cada spec que cree datos. Los specs corren con `workers: 1` (`fullyParallel: false`) porque comparten una única DB.
4. **`playwright.config.ts`:**
   - `testDir: './e2e'`, `workers: 1`, `retries: process.env.CI ? 1 : 0`, `timeout: 60_000`, `expect.timeout: 10_000`.
   - `use`: `baseURL: 'http://localhost:5180'`, `serviceWorkers: 'block'`, `reducedMotion: 'reduce'` (desactiva animaciones WebGL/framer-motion pesadas vía `useReducedMotion`), `viewport` móvil (390×844), `locale: 'es-MX'`, `trace: 'retain-on-failure'`, `screenshot: 'only-on-failure'`, `video: 'retain-on-failure'`.
   - `projects`: solo `chromium` en esta fase (WebKit se añade en Fase 4).
   - `webServer`:
     ```ts
     {
       command: 'pnpm exec vite --port 5180 --strictPort',
       url: 'http://localhost:5180/api/health/live',
       reuseExistingServer: !process.env.CI,
       timeout: 120_000,
       env: {
         CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: E2E_DATABASE_URL,
         DATABASE_URL: E2E_DATABASE_URL,
       },
     }
     ```
     *(Si `/api/health/live` no existe en la rama, usar `/api/health`.)*
5. **Fixtures (`e2e/support/fixtures.ts`):**
   - `createUser(request, { email, displayName, password })` vía `POST /api/auth/register` (con cabecera `Origin: http://localhost:5180`), devolviendo las cookies de sesión.
   - Fixture `userA` / `userB`: cada uno en su **propio `BrowserContext`** con su `storageState` (cookies) ya autenticado.
   - Fixture `pairedCouple`: prepara la pareja **por API** (`claim-tag` + `pair`, o `invite-code` + `pair`, según lo que use `tests/api/couple.pairing.test.ts`) para que los specs de Fase 2/3 que no prueban el emparejamiento arranquen en segundos.
6. **`e2e/smoke.spec.ts`:**
   - Registro por UI en `/register` → aterriza en el onboarding post-auth.
   - Login por UI de un usuario creado por API → ve la pantalla principal.
7. **Script en `package.json`:**
   - `"test:e2e": "playwright test"` y `"test:e2e:ui": "playwright test --ui"`.

#### Riesgos y mitigación
- 🔴 **Arranque del `webServer` en Windows/CI** (workerd + Vite + Postgres): usar `--strictPort`, `url` de health como señal de listo y `timeout: 120_000`.
- 🔴 **Escribir en la DB equivocada:** guarda `_e2e` en global-setup y en `truncateAll()`; verificar en el primer run (log del nombre de DB) que el Worker realmente usa `lazus_e2e` vía la variable de Hyperdrive.
- 🟡 **Rate limits de auth desde `127.0.0.1`:** truncar `login_attempts`/tablas de rate-limit entre tests y crear usuarios por API en lugar de UI salvo en el spec que prueba el registro.

#### Criterios de aceptación (Fase 1)
- [ ] `pnpm run test:e2e` levanta el servidor y pasa `smoke.spec.ts` en Chromium (local, 3 veces seguidas).
- [ ] Verificado que `lazus_db` y `lazus_test` no reciben ninguna escritura durante E2E.
- [ ] `pnpm run lint`, `pnpm exec tsc -b`, `pnpm run test:unit` en verde (Vitest no recoge nada de `e2e/`).
- [ ] Commit atómico: `test(e2e): add Playwright harness with isolated lazus_e2e database and smoke spec`.

---

### Fase 2: Emparejamiento por UI y Blind Reveal Zero-Leak en Dos Navegadores

**Objetivo:** Probar el corazón del producto con dos personas simultáneas y demostrar desde el navegador que no hay fuga de contenido antes del reveal.

#### Archivos a crear / modificar
- `e2e/pairing.spec.ts` *(nuevo)*
- `e2e/blind-reveal.spec.ts` *(nuevo)*
- `e2e/support/leak-spy.ts` *(nuevo: helper que registra cuerpos HTTP y frames WebSocket de un `Page`)*
- Componentes de `src/features/couple/` y `src/features/activities/` **solo** para añadir `data-testid` donde no exista selector accesible estable (p. ej. campo de respuesta, botón enviar, estado "esperando a tu pareja", respuesta revelada del partner, código de invitación visible).

#### Tareas específicas
1. **`pairing.spec.ts` (UI completa, sin fixture `pairedCouple`):**
   - A y B registrados (por API) en contexts separados.
   - Respaldo digital: A genera su código `LZ-XXXX` desde la UI; B abre `/link/<código>` y confirma el emparejamiento.
   - Verificar que **ambos** contexts ven el estado emparejado (`couple-paired-celebration-overlay` o pantalla principal de pareja) **sin recargar**, gracias al evento realtime.
2. **`blind-reveal.spec.ts` (fixture `pairedCouple`):**
   - A y B abren `/` y ven el prompt de texto sembrado.
   - Instalar `leak-spy` en la página de **B** antes de que A responda: escucha `page.on('response')` de `/api/activities/*` (cuerpos JSON) y `page.on('websocket')` → `framereceived`.
   - A envía una respuesta con un marcador único (p. ej. `E2E-SECRET-<uuid>`).
   - **Asserts Zero-Leak (antes de que B responda):**
     - B ve el estado "tu pareja ya respondió / esperando" (o sobre sellado `sealed-envelope`), **no** el texto de A.
     - Ningún cuerpo HTTP ni frame WebSocket capturado en B contiene `E2E-SECRET-<uuid>`.
     - `GET /api/activities/:id/results` con la sesión de B responde `403` (o el código de bloqueo actual).
   - B responde con su propio marcador.
   - **Asserts de reveal:** ambos contexts muestran las dos respuestas **sin recargar** (evento realtime), y `results` ahora responde `200`.
3. **Espera robusta:** usar `expect.poll` / `expect(locator).toBeVisible()` contra eventos concretos; **prohibido** `page.waitForTimeout`.

#### Riesgos y mitigación
- 🟡 **Timing del WebSocket / Durable Object:** esperar a que ambos contexts tengan el socket abierto (presencia del partner o primer frame recibido) antes de que A responda.
- 🟡 **Selectores frágiles por estilos dinámicos:** preferir `getByRole`/texto accesible; `data-testid` solo como último recurso y con nombres semánticos.

#### Criterios de aceptación (Fase 2)
- [ ] `pairing.spec.ts` y `blind-reveal.spec.ts` en verde en Chromium, 3 corridas seguidas (`--repeat-each=3`).
- [ ] El spec de Blind Reveal falla si se introduce deliberadamente una fuga (verificación manual una vez: devolver temporalmente el texto del partner en local y comprobar que el spy lo detecta; revertir).
- [ ] `pnpm run lint`, `pnpm exec tsc -b`, `pnpm run test:unit` en verde.
- [ ] Commit atómico: `test(e2e): cover UI pairing and zero-leak blind reveal across two browser contexts`.

---

### Fase 3: Outbox Offline y Deep Link NFC

**Objetivo:** Probar la resiliencia offline real (Dexie + red) y el enrutado de pulseras NFC sin Web NFC API.

#### Archivos a crear / modificar
- `e2e/offline-outbox.spec.ts` *(nuevo)*
- `e2e/nfc-tap.spec.ts` *(nuevo)*
- `e2e/support/db.ts` *(helpers para sembrar `nfc_tags` reclamados/no reclamados y contar `submissions`)*

#### Tareas específicas
1. **`offline-outbox.spec.ts` (fixture `pairedCouple`):**
   - A carga `/` online (SPA ya en memoria).
   - `contextA.setOffline(true)` → A responde el prompt → la UI muestra estado pendiente/optimista (indicador de outbox si existe).
   - Verificar en DB (`e2e/support/db.ts`) que **no** existe la submission todavía.
   - `contextA.setOffline(false)` → esperar con `expect.poll` a que exista **exactamente 1** submission en DB (idempotencia por `client_mutation_id`) y que la UI salga del estado pendiente.
   - Verificar que B recibe el aviso realtime de que A completó.
2. **`nfc-tap.spec.ts` (4 casos, deep link puro con `page.goto('/tap/<tagId>')`):**
   - Sin sesión → redirige a `/login` y, tras iniciar sesión, vuelve al flujo del tag.
   - Tag no reclamado + usuario sin pareja → flujo de reclamar pulsera.
   - Tag de la propia pareja → lleva a la experiencia de pareja (p. ej. afecto/inicio).
   - Tag de **otra** pareja → estado de error/no autorizado, sin filtrar datos de esa pareja.
   - Los comportamientos exactos se toman de `tests/frontend/nfc.router.test.tsx` y `tests/unit/nfc.tap-resolver.test.ts`; el spec E2E confirma lo mismo con servidor real.

#### Riesgos y mitigación
- 🟡 **`setOffline` vs. Service Worker:** con `serviceWorkers: 'block'` la prueba mide la outbox Dexie, no el caché del SW (que es lo que se quiere aquí).
- 🟡 **Backoff con jitter tras reconectar:** ampliar `expect.poll` (p. ej. `timeout: 20_000`) en lugar de dormir; si el flush depende del evento `online`, confirmar que Playwright lo dispara al llamar `setOffline(false)`.

#### Criterios de aceptación (Fase 3)
- [ ] `offline-outbox.spec.ts` y `nfc-tap.spec.ts` en verde en Chromium, 3 corridas seguidas.
- [ ] La submission offline aparece **una sola vez** en DB tras reconectar.
- [ ] `pnpm run lint`, `pnpm exec tsc -b`, `pnpm run test:unit` en verde.
- [ ] Commit atómico: `test(e2e): cover offline outbox sync and NFC deep link routing`.

---

### Fase 4: CI, WebKit, Flakiness y Documentación

**Objetivo:** Que los E2E protejan cada PR hacia `main` sin alargar el tiempo de espera del PR, y que WebKit se verifique automáticamente sin depender de acordarse de correrlo.

#### Estrategia de navegadores (decidida)

| Disparador | Navegador | ¿Bloquea? | Por qué |
| :--- | :--- | :--- | :--- |
| `pull_request` hacia `main` | **Chromium** | **Sí** (check requerido) | Atrapa casi todos los bugs de lógica (Blind Reveal, pairing, outbox, NFC). Corre en paralelo con `build-and-test`, así que el PR no tarda más que hoy. |
| `push` a `main` (después del merge) | **WebKit (iPhone 14)** | No (avisa en el commit de `main`) | Detecta diferencias de motor (IndexedDB, APIs, CSS) minutos después del merge, solo cuando `main` cambia. |
| `workflow_dispatch` (botón manual) | **Chromium + WebKit** | No | Verificación completa antes de un release. |

> [!NOTE]
> Se descartó un `schedule` nocturno: corre aunque no haya commits (gasta minutos en vano) y GitHub desactiva los cron tras 60 días sin actividad en repos públicos. También se descartó filtrar WebKit por rutas (`paths`): es configuración extra que mantener sin beneficio claro para un proyecto de este tamaño.

#### Archivos a modificar
- `playwright.config.ts` (proyecto `webkit-iphone` con viewport de iPhone)
- `.github/workflows/e2e.yml` *(nuevo workflow, separado de `ci.yml`)*
- `README.md` (sección corta "Pruebas E2E")
- `docs/operations-runbook.md` *(si existe: cómo leer un trace de Playwright fallido en CI)*

#### Tareas específicas
1. **Proyecto WebKit:** añadir `{ name: 'webkit-iphone', use: { ...devices['iPhone 14'], serviceWorkers: 'block', reducedMotion: 'reduce' } }`. Si algún spec depende de algo no soportado en WebKit headless, marcarlo con `test.skip(browserName === 'webkit', '<motivo concreto>')`, nunca en bloque.
2. **Workflow `.github/workflows/e2e.yml` (nuevo, separado de `ci.yml`):**
   - Disparadores: `pull_request` (branches: `main`), `push` (branches: `main`) y `workflow_dispatch`.
   - Un solo job con selección de proyecto por evento:
     - `pull_request` → `pnpm exec playwright test --project=chromium`
     - `push` a `main` → `pnpm exec playwright test --project=webkit-iphone`
     - `workflow_dispatch` → `pnpm exec playwright test` (ambos)
   - Instalar **solo** el navegador necesario en cada evento (`playwright install --with-deps chromium` o `webkit`) para no pagar las dependencias de sistema de WebKit en cada PR.
   - `concurrency: { group: e2e-${{ github.ref }}, cancel-in-progress: true }` para cancelar corridas viejas si se empuja otro commit al mismo PR.
   - Servicio `postgres:16-alpine` igual que `build-and-test`.
   - Pasos: checkout → pnpm → Node 22 con caché pnpm → `pnpm install --frozen-lockfile` → caché de `~/.cache/ms-playwright` por versión de `@playwright/test` → instalar navegador → escribir un `.dev.vars` de CI con valores **no secretos de prueba** (`ENVIRONMENT="development"`, `AUTH_SECRET` de test, `APP_BASE_URL="http://localhost:5180"`, sin Resend ni Turnstile) → correr Playwright con el proyecto del evento.
   - `actions/upload-artifact` de `playwright-report/` y `test-results/` **solo si falla** (`if: failure()`), retención 7 días.
   - **Sin** `--repeat-each` en CI (eso es solo para cazar flakiness en local).
3. **Check requerido (acción manual del usuario en GitHub):** en *Settings → Branches → Branch protection rule* de `main`, marcar el check de Chromium como requerido. El de WebKit post-merge **no** se marca como requerido.
4. **Caza de flakiness:** correr localmente `pnpm exec playwright test --repeat-each=5` en ambos proyectos; cualquier fallo intermitente se corrige con esperas por evento, no subiendo timeouts a ciegas.
5. **Documentación:** en `README.md`, cómo correr `pnpm run test:e2e`, `test:e2e:ui`, `playwright show-trace`, y cómo lanzar la corrida completa manual (`workflow_dispatch`) antes de un release.
6. **Política ante un fallo de WebKit en `main`:** documentar en `README.md` (o en `docs/operations-runbook.md` si existe) que un fallo post-merge de WebKit se trata como bug: se abre un fix inmediato o se revierte el PR causante. No se ignora.

#### Riesgos y mitigación
- 🟡 **Un fallo de WebKit llega a `main` antes de detectarse:** aceptado de forma consciente; se detecta minutos después del merge (no días) y la política de la tarea 6 obliga a corregir o revertir.
- 🟡 **Avisos de fallo ignorados:** GitHub notifica por correo los fallos en `main`; revisar que las notificaciones de Actions estén activas en tu cuenta.
- 🟢 **Minutos de GitHub Actions:** ~2–4 min por PR (solo Chromium) + ~3–5 min por merge (solo WebKit). Gratis en repos públicos; en privados queda muy por debajo de la cuota mensual gratuita.
- 🟢 **Cloudflare / producción:** este plan **no** cambia `wrangler.jsonc`, ni el bundle, ni el deploy. Costo de infraestructura sigue en **$0/mes**.

#### Criterios de aceptación (Fase 4)
- [ ] `pnpm exec playwright test --repeat-each=5` en verde en `chromium` y `webkit-iphone` (local).
- [ ] En un PR de prueba hacia `main` corre **solo** Chromium, en paralelo con `build-and-test`, y en verde.
- [ ] Tras el merge, corre **solo** WebKit en `main`, en verde.
- [ ] `workflow_dispatch` corre ambos proyectos.
- [ ] Artefactos solo se suben al fallar.
- [ ] `README.md` documenta cómo correr y depurar E2E y la política ante fallos de WebKit.
- [ ] Commit atómico: `ci(e2e): run Playwright on PRs with Chromium and WebKit and document usage`.

---

## 🚫 Fuera de alcance (deliberado)

- Tests visuales/screenshots del Mural, del recorte ONNX o de shaders WebGL (lentos, frágiles y dependientes de GPU).
- Login con Google OAuth real (ya cubierto en `tests/api/auth.google.test.ts`).
- Web Push real (requiere permisos del navegador y servicios externos).
- Duplicar en E2E lo que ya prueban los 397 tests de Vitest (validaciones Zod, rate limits finos, firmas R2).

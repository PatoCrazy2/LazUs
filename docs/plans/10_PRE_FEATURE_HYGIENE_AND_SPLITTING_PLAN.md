# Plan de Implementación — Higiene Pre-Feature, Code-Splitting y Actualización de README

> **Documento Canónico de Planificación (Plan E)**  
> Workspace: `LazUs`  
> Rama: `chore/pre-feature-hygiene-and-splitting`  
> Objetivo: Dejar la base en **`0 warnings / 0 errors`** (`oxlint` + React Compiler), dividir el bundle principal de Vite (`index-*.js`, hoy `~1,216 kB` / `367 kB` gzip) sin romper la transición de `0 ms` entre tabs ni el precache offline de Workbox, y actualizar `README.md` antes de construir la próxima feature con alta carga de UI.  
> Restricciones no negociables: React + Vite SPA, `pnpm` exclusivo, TanStack Router/Query, Dexie offline-first, Workbox `injectManifest` (mantener `globIgnores: ['**/ort*', '**/cutout.worker*']`), **\$0/mes** en Cloudflare Workers.

---

## 🗺️ Mapa de Pasos y Modelos Recomendados

| Paso | Alcance principal | Riesgo | Modelo recomendado | Commit |
| :--- | :--- | :--- | :--- | :--- |
| **Paso 1** | Resolver los **17 warnings** actuales de `pnpm run lint` (`oxlint` + React Compiler) sin cambiar comportamiento funcional | 🟢 Bajo | **Gemini 4 Neon (Medium)** | `chore(lint): resolve all 17 oxlint and React Compiler warnings` |
| **Paso 2** | Code-splitting en `App.tsx`, `router.tsx` y `vite.config.ts` (`React.lazy` + `lazyRouteComponent` + *idle prefetch* + chunks vendor) | 🟡 Medio | **Gemini 4 Neon (Medium)** | `perf(bundle): split vendor and secondary route chunks with idle tab prefetch` |
| **Paso 3** | Actualizar `README.md` (enlaces a runbook/QA iOS y detalle de baking WebP/JPEG) + verificación final (`lint`, `tsc -b`, `test:unit`, `build`) | 🟢 Bajo | **Gemini 4 Hydrogen (Medium)** *(o Carbon Medium)* | `docs(readme): link operations runbook, iOS QA baseline, and WebP/JPEG baking details` |

---

## 📋 Detalle Técnico por Paso

### Paso 1 — Llevar `oxlint` a `0 warnings / 0 errors` (17 warnings reales)

**Objetivo:** Eliminar todos los warnings actuales reportados por `pnpm run lint` y habilitar la optimización completa de React Compiler en los componentes afectados, sin alterar el comportamiento ni los flujos de Auth/Drawing/Router.

1. **Variables no usadas en tests (`3 warnings` — `eslint(no-unused-vars)`):**
   - `tests/api/couple.pairing.test.ts` (líneas 135, 136 y 294): quitar `user: userA` / `user: userB` en las desestructuraciones donde solo se utiliza `cookieA` / `cookieB`.
2. **Fast Refresh (`4 warnings` — `react(only-export-components)`):**
   - `src/components/layout/FloatingBottomNav.tsx` (línea 57): extraer `buildPinchedPillPath` a `src/components/layout/pinchedPillPath.ts` y re-exportarlo desde `src/components/layout/index.ts` para mantener compatibilidad con tests existentes.
   - `src/router.tsx` (líneas 30, 64 y 108): mover los 3 wrappers JSX (`RootComponent`, `GuestLayout`, `VerifyEmailPage`) a `src/components/layout/RouteShells.tsx` para que `router.tsx` exporte únicamente rutas, tipos y `router`.
3. **React Compiler (`10 warnings` — `react(refs)` y `react(set-state-in-effect)`):**
   - `src/features/auth/components/ResetPasswordForm.tsx` (líneas 41 y 155 — *6 warnings*): reemplazar `tokenRef` + `hasPurgedUrl` por estado capturado `const [capturedToken, setCapturedToken] = useState<string | null>(() => search.token ?? null)` sincronizado en render cuando llega un `search.token` nuevo; dejar en `useEffect` únicamente el side-effect externo `navigate({ to: '/reset-password', search: {}, replace: true })`.
   - `src/features/auth/hooks/useAuth.ts` (línea 107 — *1 warning*): derivar `hasResolvedInitialAuth` en render (`latchedAuthResolved || (isDexieResolved && meQuery.isFetched)`) sin llamar `setState` síncrono en `useEffect`.
   - `src/features/auth/components/VerifyEmailCard.tsx` (línea 54 — *1 warning*): derivar el estado `alreadyVerified` directamente en render en lugar de `setIsVerifying(false); setIsVerified(true)` dentro del `useEffect` (dejando en el effect únicamente el `POST` real a la API).
   - `src/features/couple/components/PostAuthOnboarding.tsx` (línea 98 — *1 warning*): ajustar estado al cambiar `initialNfcRadarOpen` durante el render con el patrón oficial de React en lugar de `useEffect`.
   - `src/features/activities/components/DrawingReplayViewer.tsx` (línea 157 — *1 warning*): mover la actualización de estado al ciclo `requestAnimationFrame` / handlers de usuario para que el `useEffect` solo gestione la suscripción externa al `rAF`.

#### Criterios de aceptación (Paso 1)
- [ ] `pnpm run lint` reporta **`Found 0 warnings and 0 errors`**.
- [ ] `pnpm exec tsc -b` y `pnpm run test:unit` pasan al 100% (en especial `auth.ui`, `onboarding.ui`, `activities.drawing-viewer`, `navigation.floating-nav`).
- [ ] Commit atómico: `chore(lint): resolve all 17 oxlint and React Compiler warnings`.

---

### Paso 2 — Code-Splitting Quirúrgico (Tabs a `0 ms` + Offline PWA intacto)

**Objetivo:** Reducir el chunk inicial `index-*.js` (hoy `~1,216 kB` / `~367 kB` gzip) y eliminar el aviso de Vite (`> 500 kB`) preparando la app para que futuras features de UI pesada se monten en chunks lazy independientes.

1. **Lazy-loading en `src/App.tsx`:**
   - Mantener en el chunk crítico inicial únicamente lo necesario para el primer pintado autenticado (`TodayPage`, `LiquidSilkBackground`, `FloatingBottomNav`, `useAuth`, `useCouple`).
   - Convertir a `React.lazy()` + `<Suspense fallback={null}>` las vistas/modales que ya se montan bajo demanda:
     - `MomentsPage` y `UsPage` (con *idle prefetch* vía `requestIdleCallback` tras montar `TodayPage` para conservar el cambio de tab de `0 ms`).
     - `PostAuthOnboarding`, `PairingSettingsModal` y `PushSettingsModal`.
2. **Lazy-loading en `src/router.tsx`:**
   - Usar `lazyRouteComponent` (TanStack Router) en rutas secundarias/públicas: `PrivacyPolicyPage`, `TermsOfServicePage`, `ForgotPasswordModal`, `ResetPasswordForm`, `VerifyEmailCard`, `LinkResolverPage` y `TapResolverPage`.
3. **Partición de chunks vendor en `vite.config.ts` (`build.rolldownOptions.output`):**
   - Separar chunks estables:
     - `vendor-react` (`react`, `react-dom`, `@tanstack/react-router`, `@tanstack/react-query`)
     - `vendor-motion` (`framer-motion`)
     - `vendor-offline` (`dexie`, `dexie-react-hooks`, `zod`)
   - Verificar que `VitePWA` (`injectManifest`) mantiene `globIgnores: ['**/ort*', '**/cutout.worker*']` y sigue precacheando todos los chunks JS de la app para soporte offline 100%.

#### Criterios de aceptación (Paso 2)
- [ ] `pnpm run build` **sin warning** de chunks > 500 kB en el bundle de la app (el chunk de entrada `index-*.js` queda `< 450 kB`).
- [ ] `pnpm run lint`, `pnpm exec tsc -b` y `pnpm run test:unit` (incluyendo `navigation.tab-cascade`, `nfc.router`, `onboarding.ui`, `us-page.ui`) en verde.
- [ ] Commit atómico: `perf(bundle): split vendor and secondary route chunks with idle tab prefetch`.

---

### Paso 3 — Actualización de `README.md` y Cierre

**Objetivo:** Alinear `README.md` con los artefactos de operación y QA iOS cerrados en el Plan D.

1. Actualizar las menciones al horneado de bloques cerrados del Mural (líneas ~50 y ~108) para reflejar **WebP / fallback JPEG nativo en iOS Safari (`≤ 350 KB`)** y el fast-path Zero-PNG en el Worker ONNX.
2. En la sección **Documentación y ADRs** (línea ~265+), enlazar:
   - `docs/operations-runbook.md` — Runbook de operación `< 5 min`, alertas \$0/mes, rollback y PITR en Neon.
   - `docs/qa/IOS_REAL_DEVICE_QA_PROTOCOL.md` — Protocolo reproducible en iPhone físico (`?perf=1`, Zero-PII).
   - `docs/qa/IOS_BASELINE_REPORT.md` — Baseline real medido en iPhone 16e (iOS 27.2.1).
3. Verificación final completa: `pnpm run lint`, `pnpm exec tsc -b`, `pnpm run test:unit` y `pnpm run build`.

#### Criterios de aceptación (Paso 3)
- [ ] `README.md` actualizado con enlaces válidos y descripción fiel al estado actual.
- [ ] `pnpm run lint` (`0 warnings, 0 errors`), `pnpm exec tsc -b`, `pnpm run test:unit` y `pnpm run build` en verde.
- [ ] Commit atómico: `docs(readme): link operations runbook, iOS QA baseline, and WebP/JPEG baking details`.

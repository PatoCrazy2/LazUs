# Plan de Implementación — Calidad de Código (Zero-Warnings React 19) y Cobertura de Dominios Críticos

> **Documento Canónico de Planificación (Plan A)**  
> Workspace: `LazUs`  
> Objetivo: Llevar `oxlint` a **0 advertencias** reales (sin desactivar reglas) bloqueando regresiones en CI, e instrumentar cobertura V8 alcanzando **≥ 90%** en los dominios críticos (`activities`, `auth`, `couple`).  
> Restricciones no negociables: React + Vite SPA, Hono + Cloudflare Workers ($0/mes), Dexie offline-first, Zero-Leak Blind Reveal, `pnpm` exclusivo.

---

## 🎯 Objetivos del Plan

1. **Cero deuda de lint en React 19 (`0 warnings, 0 errors`):** Eliminar las 17 advertencias actuales detectadas por `oxlint` (`react/set-state-in-effect`, `react/refs`, `react/only-export-components` y `eslint/no-unused-vars`) corrigiendo los flujos de estado derivados en render en lugar de silenciar reglas.
2. **Candado anti-regresión en CI:** Endurecer el script `lint` con `--deny-warnings` una vez limpio el repositorio para que ninguna PR futura reintroduzca renders en cascada o lecturas de `ref.current` durante el render.
3. **Cobertura verificable ≥ 90% en el corazón del negocio:** Configurar `@vitest/coverage-v8` y cubrir las ramas críticas faltantes en `activities` (Blind Reveal e idempotencia), `auth` (sesiones, tokens, errores) y `couple` (emparejamiento atómico, códigos y disolución).

---

## 🗺️ Mapa de Fases, Modelos Recomendados y Estrategia de Conversaciones

| Fase | Alcance principal | Riesgo | Modelo recomendado | Estrategia de conversación |
| :--- | :--- | :--- | :--- | :--- |
| **Fase 1** | Limpieza mecánica: variables sin usar en tests y separación de exports para Fast Refresh (`4` archivos, `7` warnings) | 🟢 Bajo | **Gemini 4 Hydrogen (Medium)** o **Claude Sonnet (Low/Medium)** | **Conversación 1** (junto con Fase 2). |
| **Fase 2** | Refactor React 19 de estado derivado y refs (`5` componentes/hooks de auth, onboarding y dibujo, `10` warnings) + `--deny-warnings` | 🟡 Medio | **Claude Sonnet (Medium)** o **Gemini 4 Neon (High)** | Misma **Conversación 1**, haciendo commit separado al validar tests de auth/UI. |
| **Fase 3** | Configuración de `@vitest/coverage-v8`, medición de baseline y tests nuevos hasta ≥ 90% en `activities`, `auth` y `couple` | 🟢 Bajo | **Gemini 4 Neon (Medium/High)** o **Claude Sonnet (Medium)** | **Conversación 2 (nueva):** evita mezclar el contexto de UI de React con los servicios SQL/API y tablas de cobertura. |

> **Cómo iniciar cada conversación:** Crea una rama (ej. `chore/code-quality-and-coverage`), abre una conversación limpia y escribe:  
> `"Lee @docs/plans/06_CODE_QUALITY_AND_COVERAGE_PLAN.md e implementa la Fase 1 esperando mi confirmación antes de pasar a la siguiente."`

---

## 🔍 Diagnóstico Verificado (las 17 advertencias actuales)

Ejecución verificada de `pnpm run lint` (`288` archivos, `0` errores, `17` warnings):

| Archivo | Regla | Cant. | Causa raíz verificada |
| :--- | :--- | :---: | :--- |
| `tests/api/couple.pairing.test.ts` (L135, L136, L294) | `eslint(no-unused-vars)` | 3 | Se desestructura `user: userA` / `user: userB` en `createUser(...)` pero solo se usan `cookieA` y `cookieB`. |
| `src/components/layout/FloatingBottomNav.tsx` (L57) | `react(only-export-components)` | 1 | Exporta la función geométrica pura `buildPinchedPillPath` en el mismo archivo del componente. |
| `src/router.tsx` (L30, L64, L108) | `react(only-export-components)` | 3 | Declara `RootComponent`, `GuestLayout` y `VerifyEmailPage` con nombres PascalCase dentro del módulo que exporta `router`. |
| `src/features/auth/components/ResetPasswordForm.tsx` (L41, L155) | `react(set-state-in-effect)` (1) + `react(refs)` (5) | 6 | Captura `search.token` en `tokenRef.current` + `setHasPurgedUrl(true)` dentro de `useEffect`, y lee `!tokenRef.current` durante el render en L155. |
| `src/features/auth/hooks/useAuth.ts` (L107) | `react(set-state-in-effect)` | 1 | `useEffect` llama `setHasResolvedInitialAuth(true)` síncronamente cuando `isDexieResolved && meQuery.isFetched` pasan a `true`. |
| `src/features/auth/components/VerifyEmailCard.tsx` (L54) | `react(set-state-in-effect)` | 1 | `useEffect` llama `setIsVerifying(false)` / `setIsVerified(true)` síncronamente para ramas determinísticas (`alreadyVerified`, ausencia de `token`, validación Zod). |
| `src/features/couple/components/PostAuthOnboarding.tsx` (L98) | `react(set-state-in-effect)` | 1 | `useEffect` sincroniza `initialNfcRadarOpen` hacia `setIsNfcRadarOpen(true)`. |
| `src/features/activities/components/DrawingReplayViewer.tsx` (L157) | `react(set-state-in-effect)` | 1 | `useEffect` invoca `startReplay()`, que llama `setIsReplaying(true)` síncronamente antes del `requestAnimationFrame`. |

---

## 📋 Detalle Técnico por Fase

### Fase 1: Limpieza de Tests y Separación de Exports (Fast Refresh)

**Objetivo:** Eliminar las primeras 7 advertencias sin tocar lógica de estado ni flujos de autenticación.

#### Archivos a modificar / crear
- `tests/api/couple.pairing.test.ts`
- `src/components/layout/FloatingBottomNav.tsx`
- `src/components/layout/pinchedPillPath.ts` *(nuevo helper puro)*
- `tests/frontend/navigation.floating-nav.test.tsx` *(actualizar import si importa `buildPinchedPillPath`)*
- `src/router.tsx`
- `src/components/layout/RouteShells.tsx` *(nuevo módulo solo con componentes `RootComponent`, `GuestLayout`, `VerifyEmailPage`)*

#### Tareas específicas
1. En `tests/api/couple.pairing.test.ts` (L135, L136, L294): eliminar `user: userA` y `user: userB` no utilizados de las desestructuraciones.
2. Extraer `buildPinchedPillPath` de `FloatingBottomNav.tsx` a `src/components/layout/pinchedPillPath.ts` y actualizar sus consumidores.
3. Extraer los componentes inline de ruta (`RootComponent`, `GuestLayout`, `VerifyEmailPage`) de `src/router.tsx` a `src/components/layout/RouteShells.tsx` para que `router.tsx` solo exporte configuración de TanStack Router y `RouteShells.tsx` solo exporte componentes React.

#### Riesgos y mitigación
- 🟢 **Riesgo mínimo:** movimiento puro de funciones/componentes. Verificar imports con `tsc -b` y `pnpm run test:unit`.

#### Criterios de aceptación (Fase 1)
- [ ] `pnpm run lint` baja de `17` a `10` warnings (`0` de `no-unused-vars` y `0` de `only-export-components`).
- [ ] `pnpm run test:unit` y `pnpm exec vitest run tests/api/couple.pairing.test.ts` en verde.
- [ ] Commit atómico: `refactor(ui): separate non-component exports and clean unused test vars`.

---

### Fase 2: Refactor React 19 (Estado Derivado, Cero `setState` en Effects) y Candado CI

**Objetivo:** Eliminar las 10 advertencias restantes de React Compiler / Hooks eliminando renders en cascada y activar `--deny-warnings`.

#### Archivos a modificar
- `src/features/auth/components/ResetPasswordForm.tsx`
- `src/features/auth/hooks/useAuth.ts`
- `src/features/auth/components/VerifyEmailCard.tsx`
- `src/features/couple/components/PostAuthOnboarding.tsx`
- `src/features/activities/components/DrawingReplayViewer.tsx`
- `package.json`

#### Tareas específicas
1. **`ResetPasswordForm.tsx` (elimina 6 warnings):**
   - Reemplazar `tokenRef` + `hasPurgedUrl` por estado React inicializado desde `search.token`: `const [capturedToken, setCapturedToken] = useState<string | null>(() => search.token ?? null)`.
   - Si `search.token` aparece tras navegación (`search.token && capturedToken !== search.token`), capturarlo con ajuste de estado en render (patrón oficial de React para valores derivados de props/search) o derivar `const activeToken = search.token ?? capturedToken`.
   - Dejar el `useEffect` **únicamente** para el efecto externo sobre el router: cuando `search.token` exista, llamar `void navigate({ to: '/reset-password', search: {}, replace: true })`.
   - Usar `!activeToken` en el JSX (L155) y `activeToken` en `handleSubmit` (L53, L64), eliminando `tokenRef`.
2. **`useAuth.ts` (elimina 1 warning):**
   - Sustituir `hasResolvedInitialAuth` como estado mutable desde `useEffect` por estado exclusivo para eventos asíncronos (`hasHydratedOrTimedOut`, mutado solo en el `.then()` de Dexie y en el callback de `setTimeout` de 4 s) y **derivar en render**:
     ```ts
     const hasResolvedInitialAuth =
       hasHydratedOrTimedOut || (isDexieResolved && meQuery.isFetched)
     ```
   - Eliminar el `useEffect` redundante de L105–L109.
3. **`PostAuthOnboarding.tsx` (elimina 1 warning):**
   - Rastrear `prevInitialRadar` en estado durante render (o derivar apertura inicial sin `useEffect`) para abrir el radar cuando `initialNfcRadarOpen` transicione a `true`, permitiendo que el usuario siga pudiendo cerrarlo manualmente con `setIsNfcRadarOpen(false)`.
4. **`VerifyEmailCard.tsx` (elimina 1 warning):**
   - Evaluar de forma pura en render los casos síncronos (`alreadyVerified`, token vacío, formato inválido según `VerifyEmailInputSchema.safeParse`) para calcular el estado visual sin `setState` síncrono dentro del effect.
   - Limitar el `useEffect` al disparo único de `authApi.verifyEmail(...)` cuando `hasResolvedInitialAuth && !alreadyVerified && parsedToken.success`, actualizando el estado únicamente en los callbacks asíncronos de la promesa y soportando el botón manual de reintento.
5. **`DrawingReplayViewer.tsx` (elimina 1 warning):**
   - Separar la animación imperativa de canvas/RAF de la mutación síncrona de estado, moviendo `setIsReplaying(true)` al evento de usuario (click en replay) y al callback de `requestAnimationFrame` (o inicializando el estado acorde a `autoReplay && !shouldReduceMotion`), de modo que el `useEffect` solo sincronice el sistema externo (`canvas` + `requestAnimationFrame` / `cancelAnimationFrame`).
6. **Candado en `package.json`:**
   - Cambiar `"lint": "oxlint"` a `"lint": "oxlint --deny-warnings"`.

#### Riesgos y mitigación
- 🟡 **Riesgo medio en flujos de Auth (`ResetPasswordForm`, `VerifyEmailCard`, `useAuth`):** un error en la purga de `?token=` de la URL podría perder el token antes de enviarlo o disparar doble verificación.
- *Mitigación:* preservar la invariante de seguridad §1.4 (purga de URL tras capturar `capturedToken`) y correr `tests/unit/auth.*.test.ts`, `tests/frontend/onboarding.ui.test.tsx`, `tests/frontend/activities.drawing-viewer.test.tsx` y `tests/api/auth.*.test.ts`. Si falta un test específico de purga de token en `ResetPasswordForm` o auto-verify en `VerifyEmailCard`, agregarlo en esta misma fase.

#### Criterios de aceptación (Fase 2)
- [ ] `pnpm run lint` (con `--deny-warnings`) termina con **`0 warnings and 0 errors`** y exit code `0`.
- [ ] `pnpm run test:unit` y `pnpm run build` en verde.
- [ ] Commit atómico: `refactor(react): replace synchronous setState-in-effect and render ref reads with derived state`.

---

### Fase 3: Cobertura V8 ≥ 90% en Dominios Críticos (`activities`, `auth`, `couple`)

**Objetivo:** Medir cobertura real con V8 y cerrar huecos en las reglas de negocio más sensibles sin inflar la suite con tests triviales de UI estática.

#### Archivos a modificar / crear
- `package.json` + `pnpm-lock.yaml`
- `vitest.config.ts`
- Nuevos o ampliados archivos de test en `tests/unit/` y `tests/api/` según los huecos reales que revele el reporte V8.

#### Tareas específicas
1. **Instrumentación V8:**
   - Instalar el proveedor oficial compatible con la versión actual de Vitest (`pnpm add -D @vitest/coverage-v8@^5.1.2` o la versión exacta alineada con `vitest` en `package.json`).
   - Configurar `test.coverage` en `vitest.config.ts`:
     - `provider: 'v8'`
     - `reporter: ['text', 'json-summary', 'html']`
     - `include`: `['server/features/activities/**/*.ts', 'server/features/auth/**/*.ts', 'server/features/couple/**/*.ts', 'server/lib/**/*.ts', 'shared/schemas/**/*.ts']`
     - `exclude`: `['**/*.d.ts', 'server/db/seeds/**']`
   - Agregar script en `package.json`: `"test:coverage": "vitest run --coverage"`.
2. **Medición de baseline:**
   - Ejecutar `pnpm run test:coverage` con Postgres levantado y registrar el porcentaje inicial de líneas/ramas por dominio (`activities`, `auth`, `couple`, `server/lib`).
3. **Cierre quirúrgico de ramas críticas hasta ≥ 90%:**
   - Priorizar exclusivamente ramas de seguridad e integridad:
     - **`activities`:** ramas de Blind Reveal (`status !== 'revealed'`), replay con mismo `client_mutation_id` (idempotencia), errores de validación/permisos de pareja.
     - **`auth`:** rotación/revocación de sesiones, expiración de tokens, ramas de error de OAuth/Turnstile/rate-limit.
     - **`couple`:** carreras o estados inválidos en pairing, códigos expirados, resolución de NFC tags no reclamados o de otra pareja.
   - Configurar `thresholds` en `vitest.config.ts` (`lines: 85`, `functions: 85`, `statements: 85`, con meta operativa ≥ 90% en los tres dominios críticos) para evitar regresiones futuras.

#### Riesgos y mitigación
- 🟢 **Riesgo bajo:** no modifica lógica de producción salvo que un test nuevo descubra un bug real (en cuyo caso documentarlo y corregirlo en commit separado).
- Verificar que `pnpm test` normal **no** active `--coverage` por defecto para no ralentizar el ciclo diario ni el CI estándar.

#### Criterios de aceptación (Fase 3)
- [ ] `pnpm run test:coverage` reporta **≥ 90% de líneas/statements** en `server/features/activities`, `server/features/auth` y `server/features/couple`.
- [ ] `pnpm run lint`, `pnpm run test:unit`, `pnpm test` y `pnpm run build` en verde.
- [ ] Commit atómico: `test(coverage): configure v8 coverage and reach 90%+ on core backend domains`.

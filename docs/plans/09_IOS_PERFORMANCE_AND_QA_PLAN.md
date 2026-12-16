# Plan de Implementación — Rendimiento, Memoria y QA Real en iOS Safari / PWA

> **Documento Canónico de Planificación (Plan D)**  
> Workspace: `LazUs`  
> Objetivo: **Medir antes de optimizar** el rendimiento, la memoria (Jetsam) y el ciclo de vida real de LazUs en un **iPhone físico** (Safari y PWA instalada en Home Screen), cubriendo todo lo que Playwright WebKit en Linux no puede probar, y aplicar **solo optimizaciones condicionales** justificadas por evidencia.  
> Restricciones no negociables: React + Vite SPA, Hono + Cloudflare Workers (\$0/mes, sin exceder cuota gratuita de Workers Logs), Dexie offline-first, Zero-Leak Blind Reveal, **100% Zero-PII** en diagnósticos/telemetría, `pnpm` exclusivo, cero dependencia de Web NFC API, sin duplicar optimizaciones ya entregadas en el Mural Yope V2 (`ADR-004` / `04_MURAL_YOPE_V2_PLAN.md`).

---

## 🎯 Objetivos del Plan

1. **Medir antes de optimizar (telemetría local Zero-PII):** Instrumentar métricas concretas 100% en cliente (tiempos de recorte ONNX, baking WebP, FPS/INP en scroll del Mural, Web Vitals básicos, estado de almacenamiento persistente y reconexión WebSocket) activables solo bajo demanda (`?perf=1`), con **0 llamadas extra a Cloudflare Workers** y **0 PII**.
2. **Protocolo reproducible en iPhone real (Safari + PWA Standalone):** Definir y ejecutar un runbook paso a paso que valide los 7 frentes que Playwright WebKit en Linux no puede simular: **Jetsam (OOM)**, `display-mode: standalone`, `navigator.storage.persist()` / evicción de IndexedDB, **Web Push real vía APNs**, reconexión WebSocket tras background (`visibilitychange` / `pageshow`), GPU/thermal en WebGL y **lectura física de tag NFC del sistema operativo** (`/tap/:tagId`).
3. **Optimización estrictamente condicional (puerta de decisión):** Evaluar los resultados reales contra umbrales objetivos (*Pass / Warn / Fail*). Solo se modifica código de producción si alguna métrica supera su presupuesto; si todo pasa en verde, **la Fase 3 se omite** y el plan cierra en estado **"Medido, sin cambios"**.
4. **Baseline documentado para releases futuros:** Dejar registrado el baseline real de iOS (`docs/qa/IOS_BASELINE_REPORT.md`) y enlazar el protocolo de verificación manual al runbook operativo (`docs/operations-runbook.md`), manteniendo intacto el presupuesto de **\$0/mes**.

---

## 🗺️ Mapa de Fases, Modelos Recomendados y Estrategia de Conversaciones

| Fase | Alcance principal | Quién ejecuta | Riesgo | Modelo recomendado | Conversación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Fase 1** | Instrumentación local Zero-PII (`perfDiagnostics.ts`), marcas en ONNX/baking/WS/storage, unificación de `ensureStoragePersistence()`, overlay/exportador `?perf=1` y tests unitarios | **Agente** | 🟢 Bajo | **Gemini 4 Neon (Medium)** o **Claude Sonnet (Medium)** | **Conversación 1** |
| **Fase 2** | Redacción del protocolo reproducible (`docs/qa/IOS_REAL_DEVICE_QA_PROTOCOL.md`) + ejecución manual de los 7 escenarios en iPhone real (Safari y PWA Home Screen) + captura del reporte JSON | **Agente** (protocolo) + **Usuario** (pruebas en iPhone real) | 🟡 Medio | **Gemini 4 Neon (Medium)** | Misma **Conversación 1** |
| **Fase 3** *(condicional)* | **Solo si alguna métrica falla umbral en Fase 2:** aplicar exclusivamente las palancas de optimización correspondientes (WebGL/GPU, `drop-shadow` en bloque `live`, DPR en Canvas 2D, `webglcontextlost`, reconexión WS o Push iOS) | **Agente** (código) + **Usuario** (re-medición en iPhone) | 🟡 Medio-Alto *(o ⚪ Omitida si todo pasa)* | **Gemini 4 Neon (High)** o **Claude Opus (Medium)** *(solo si se activa)* | **Conversación 2 (nueva)** pegando el reporte JSON de Fase 2 |
| **Fase 4** | Baseline final (`docs/qa/IOS_BASELINE_REPORT.md`), enlace en `docs/operations-runbook.md` y verificación final (`lint`, `tsc -b`, `test`, `build`) | **Usuario** (confirmación final) + **Agente** (documentación y cierre) | 🟢 Bajo | **Gemini 4 Neon (Medium)** | Misma **Conversación 2** *(o cierre de **Conversación 1** si Fase 3 se omitió)* |

> **Cómo iniciar cada conversación:** Desde `main` actualizado crea la rama `perf/ios-qa-baseline`, abre una conversación limpia y escribe:  
> `"Lee @docs/plans/09_IOS_PERFORMANCE_AND_QA_PLAN.md e implementa la Fase 1 esperando mi confirmación antes de pasar a la siguiente."`  
> Si tras ejecutar la Fase 2 en tu iPhone real alguna métrica supera los umbrales, abre la **Conversación 2** en la misma rama, pega el JSON exportado por `?perf=1` + tus notas de los 7 escenarios y pide ejecutar la **Fase 3** únicamente para los ítems fuera de presupuesto.

---

## 🔍 Diagnóstico Verificado (estado actual del repo)

| Hecho verificado en el código | Ya cubierto (no duplicar) | Brecha / hipótesis a medir en iPhone real |
| :--- | :--- | :--- |
| `src/features/media/cutout/` (`cutout.worker.ts`, `web-subject-cutout.provider.ts`, `cutout-cache.service.ts`, `cutout-budget.ts`) | Worker dedicado a `600 px`, render HD a `1080 px`, cola secuencial (`concurrencia = 1`), auto-terminación a `8_000 ms`, caché LRU (`MAX_CACHED_CUTOUTS = 48`) y presupuesto adaptativo (`8 s / 8 siluetas`). | `cutout-budget.ts` depende de `navigator.deviceMemory` (no expuesto en iOS Safari); en iPhone solo reacciona si una foto tarda `>= 8_000 ms`. Además, `inferenceDurationMs` no se registra en ningún reporte de diagnóstico. |
| `src/features/media/utils/mural-block-baker.ts` y `collage-renderer.ts` | Baking WebP `780×1300 @ 0.82` con `canvas.release()` (`width = 0; height = 0`) en `finally`, poda LRU (`MAX_BAKED_BLOCKS = 24`), exportación `1080×1920` con firma en lote y liberación de Canvas en `finally`. | No se mide la duración real del baking WebP, ni si iOS cae al fallback JPEG, ni el tamaño del Blob en Dexie ni el pico de RAM al exportar PNG `1080×1920` tras scrollear varios bloques. |
| `src/features/media/components/MonthlyYopeWall.tsx` y `MuralBlockCanvas.tsx` | Virtualización por viewport (`MAX_ACTIVE_MURAL_BLOCKS = 3`), bloques `1..N` horneados como 1 solo `<img>` sin `drop-shadow` ni listeners, revocación de `ObjectURL` al desmontar. | En el bloque `live` (Bloque 0 o bloque en edición), cada silueta aplica CSS `filter: drop-shadow(...)` (`SILHOUETTE_DEPTH_FILTER` y triple `drop-shadow` en `SILHOUETTE_ACTIVE_FILTER`, líneas 108–110 y 1711–1715). Hay que medir FPS/INP en iOS al hacer scroll y drag en un bloque `live` con 8–10 fotos. |
| `src/lib/liquidSilkShader.ts`, `LiquidSilkBackground.tsx`, `LiquidCrystalCard.tsx`, `LiquidGlassDroplet.tsx` | `LiquidSilkBackground` usa 1 solo contexto WebGL raíz con `dpr <= 2`, pausa en `visibilitychange` (`document.hidden`), maneja `webglcontextlost`/`webglcontextrestored` y desactiva WebGL con `prefers-reduced-motion: reduce`. | `LiquidCrystalCard` abre su **propio contexto WebGL** y ejecuta un blur de 5 taps sobre `sampleAmbientLiquidSilk` (20 evaluaciones de `evalAmbientSilkDrape` por píxel/frame). Además, ni `LiquidCrystalCard` ni `LiquidGlassDroplet` escuchan `webglcontextlost`/`webglcontextrestored` tras volver de background en iOS. |
| `LiquidChromeHeartBubble.tsx`, `VolumetricChromeHeart.tsx`, `LiquidChromeText.tsx` | Renderizado Canvas 2D desacoplado de WebGL. | Usan `dpr` hasta `3` (`Math.min(3, ...)`), lo que en iPhones Retina 3× multiplica por 9× el área de píxeles del backing store. Medir impacto en RAM/paint antes de tocar. |
| `src/App.tsx` (líneas 377–389 y 492–496) | Mantiene montadas `TodayPage`, `MomentsPage` y `UsPage` con `className="hidden"` para cambios de tab de `0 ms`. Llama `void navigator.storage.persist()` al arranque. | El booleano de `navigator.storage.persist()` se descarta (`ensureStoragePersistence()` en `src/db/index.ts:272` quedó sin usar). Verificar que `MomentsPage` oculta no retiene `ObjectURL` del overlay del Mural y que `LiquidCrystalCard` en `TodayPage` queda pausado cuando `activeTab !== 'today'`. |
| `vite.config.ts` y `src/sw.ts` | `globIgnores: ['**/ort*', '**/cutout.worker*']` excluye ONNX del precache inicial; `src/sw.ts` usa `CacheFirst` en `lazus-segmentation-assets-v1` y `pendingNavigationMailbox.ts` para `notificationclick` en iOS. | Falta medir en iPhone real el tamaño total de almacenamiento (IndexedDB + Cache Storage de pesos ONNX), el comportamiento ante cierre forzado de la PWA y la llegada de Web Push vía APNs en frío. |
| `src/features/realtime/realtime.client.ts` y `RealtimeProvider.tsx` | Heartbeat `'ping'` cada `25 s` (compatible con `setWebSocketAutoResponse` del DO), `pongTimeoutMs = 5_000`, reconexión en `visibilitychange` + `online`, reconciliación de queries en `focus` / `pageshow` / `visibilitychange`. | En iOS PWA suspendida en segundo plano (>1–5 min) o restaurada desde BFCache (`pageshow`), verificar en dispositivo real cuánto tarda la reconexión y si hay falsos desconectados o pérdida de eventos sin recargar. |
| `src/features/notifications/utils/pushSupport.ts` y `src/features/nfc/` | Detección `ios_needs_install` (`isIos && !isStandalone`), botón de push de prueba con cuenta regresiva, deep link `/tap/:tagId` 100% basado en HTTPS (cero Web NFC API). | Solo validables en iPhone físico: instalación en Home Screen → transición a `prompt`/`granted`, entrega APNs en background/cerrada, y escaneo físico de tag NFC nativo de iOS. |
| `wrangler.jsonc` y `server/lib/logger.ts` | `observability.enabled: true` (`head_sampling_rate: 1`, `redact_query_string: true`) y `sanitizeLogMeta()` con whitelist estricta Zero-PII. | Cero ingesta de telemetría de rendimiento en Workers para preservar la cuota gratuita de Cloudflare Workers Logs (\$0/mes) y evitar cualquier riesgo de PII. |

---

## 📋 Detalle Técnico por Fase

### Fase 1: Instrumentación Local Zero-PII y Presupuesto de Métricas

**Objetivo:** Disponer de un recolectador liviano, 100% en cliente y sin dependencias nuevas, que mida las métricas reales de LazUs en iPhone (ONNX, baking WebP, FPS/INP, Web Vitals básicos, storage/Dexie, reconexión WS y eventos de pérdida de contexto WebGL) **solo cuando se activa `?perf=1`**, y permita copiar un reporte JSON limpio (Zero-PII) desde el propio iPhone.

**Quién ejecuta:** Agente.

#### Archivos a crear / modificar
- `src/lib/perfDiagnostics.ts` *(nuevo: bus de métricas en memoria, `PerformanceObserver` para LCP/CLS/INP/Long Tasks, sampler de FPS, snapshot de `navigator.storage` + conteo de filas Dexie y sanitizador estricto Zero-PII)*
- `src/components/ui/PerfDiagnosticsOverlay.tsx` *(nuevo: mini HUD flotante activado únicamente por `?perf=1` o `sessionStorage.lazus_perf === '1'`, con botón "Copiar JSON" y "Limpiar", carga lazy para 0 impacto cuando está inactivo)*
- `src/App.tsx` *(unificar `navigator.storage.persist()` usando `ensureStoragePersistence()` de `src/db/index.ts`, registrar el booleano en `perfDiagnostics` y montar el overlay lazy solo si `isPerfDiagnosticsEnabled()`)*
- `src/features/media/cutout/cutout-cache.service.ts` *(emitir marca técnica `{ durationMs, mode, fromCache, deferred }` sin `mediaKey` ni URL)*
- `src/features/media/utils/mural-block-baker.ts` *(emitir marca técnica `{ durationMs, fromCache, blobBytes, mimeType, photoCount }` sin `blockId` con datos sensibles ni URLs)*
- `src/features/media/utils/collage-renderer.ts` *(emitir marca técnica `{ durationMs, blobBytes, photoCount }` al exportar PNG 9:16)*
- `src/features/realtime/realtime.client.ts` *(emitir marca técnica de latencia de reconexión tras `visibilitychange` / `online` y conteo de timeouts de `pong`)*
- `tests/unit/perf.diagnostics.test.ts` *(nuevo: verifica Zero-PII, no-op cuando está desactivado, agregación de percentiles p50/p95 y exportación JSON segura)*

#### Tareas específicas
1. **Activación segura y cero impacto por defecto (`src/lib/perfDiagnostics.ts`):**
   - Activar solo si `location.search` contiene `perf=1` (persistido opcionalmente en `sessionStorage` para sobrevivir a navegaciones SPA dentro de la sesión de QA, desactivable con `?perf=0`).
   - Cuando está desactivado, todas las funciones `record*()` retornan inmediatamente en $O(1)$ sin asignar buffers ni registrar `PerformanceObserver`.
   - **Cero dependencias npm nuevas** (usar `PerformanceObserver` nativo con guards `try/catch` porque iOS Safari no soporta todos los `entryTypes`, p. ej. degradar limpiamente si `event` / INP o `longtask` no están disponibles).
2. **Métricas capturadas (strictly Zero-PII):**
   - **Entorno:** `isIos`, `isStandalone`, `dpr`, `viewport` (`w×h`), `prefersReducedMotion`, `storagePersisted` (`boolean | null`), `storageUsageMb`, `storageQuotaMb`, conteo de filas en `subject_cutouts`, `mural_baked_blocks`, `mural_wall_prefs`, `outbox` (solo números, jamás claves ni payloads).
   - **Web Vitals básicos:** `lcpMs`, `cls`, `inpMs` (o `maxInteractionMs` si Safari no expone `interactionId`), `longTasksCount`, `maxLongTaskMs`.
   - **Pipeline Media / Mural:** lista acotada (máx. 50 entradas) de `cutout` (`durationMs`, `mode`, `fromCache`, `deferred`), `bake` (`durationMs`, `fromCache`, `blobKb`, `mimeType`, `photoCount`), `exportPng` (`durationMs`, `blobKb`, `photoCount`) y sesión de muestreo de **FPS** (`minFps`, `avgFps`, `droppedFrames` sobre ventana de 5 s durante scroll del Mural o pantalla `TodayPage`).
   - **Realtime / WebGL:** conteo de `visibilitychange` → `connected` (`reconnectMs`), `pongTimeouts`, `webglContextLostCount`.
3. **Exportador móvil autónomo (`PerfDiagnosticsOverlay.tsx`):**
   - Pensado para usar directamente en el iPhone **sin necesidad obligatoria de Mac / Safari Web Inspector**: pill discreta en una esquina con botones *"Medir FPS 5s"*, *"Copiar JSON"* (`navigator.clipboard.writeText` con fallback a `<textarea>` seleccionable por si iOS bloquea portapapeles) y *"Cerrar"*.
   - Incluir un campo `schemaVersion: 1` y un sanitizador que rechace cualquier string que parezca email, URL con query/token o UUID de contenido.
4. **Unificación de `ensureStoragePersistence()`:**
   - Reemplazar la llamada directa en `src/App.tsx:493-495` por `ensureStoragePersistence()` de `src/db/index.ts`, guardando el booleano en `perfDiagnostics` (sin afectar el comportamiento en producción).

#### Riesgos y mitigación
- 🟢 **Crecimiento del bundle principal:** cargar `PerfDiagnosticsOverlay.tsx` con `React.lazy` solo cuando `isPerfDiagnosticsEnabled()` es `true`; el core de `perfDiagnostics.ts` debe pesar `< 3 KB` minificado.
- 🟢 **APIs no soportadas en Safari iOS (`PerformanceObserver` de `layout-shift` / `event` / `longtask`):** envolver cada `observe()` en `try/catch` individual y reportar `null` para métricas no expuestas por WebKit en lugar de lanzar excepciones.
- 🟢 **Fuga accidental de PII en el JSON:** whitelist estricta de campos numéricos y enums fijos (mismo patrón que `server/lib/logger.ts`), probada con test unitario dedicado.

#### Criterios de aceptación (Fase 1)
- [ ] Sin `?perf=1`, la app no renderiza el overlay, no registra `PerformanceObserver` y no genera ningún tráfico de red adicional.
- [ ] Con `?perf=1`, el overlay permite medir FPS por 5 s y copiar un JSON válido con todas las secciones (entorno, vitals, cutout, bake, export, realtime, storage) libre de PII.
- [ ] `pnpm exec vitest run tests/unit/perf.diagnostics.test.ts`, `pnpm run lint`, `pnpm exec tsc -b` y `pnpm run build` en verde.
- [ ] Commit atómico: `perf(diagnostics): add opt-in zero-PII client metrics and iOS QA overlay`.

---

### Fase 2: Protocolo Reproducible de QA y Medición en iPhone Real (Safari + PWA Standalone)

**Objetivo:** Ejecutar una batería reproducible de pruebas en tu **iPhone físico** contra un entorno HTTPS real (preview/producción en Cloudflare o túnel HTTPS), midiendo tanto **Safari** como la **PWA instalada en Home Screen**, y evaluar los resultados contra la tabla de umbrales de decisión.

**Quién ejecuta:** **Agente** (redacta el protocolo y la plantilla de captura) + **Usuario** (ejecuta las pruebas manualmente en el iPhone real y devuelve el JSON + observaciones).

#### Archivos a crear / modificar
- `docs/qa/IOS_REAL_DEVICE_QA_PROTOCOL.md` *(nuevo: guía paso a paso ejecutable desde iPhone, con y sin Mac Web Inspector, checklist de los 7 escenarios y tabla de umbrales Pass / Warn / Fail)*

#### Tareas específicas
1. **Preparación del entorno de prueba (Usuario en iPhone real):**
   - Abrir la URL HTTPS de prueba con `?perf=1` en **iOS Safari** (modo normal, no privado) usando una cuenta de pareja con al menos **24–30 fotos en un mismo mes** (3+ bloques en el Mural) para estresar realmente ONNX, baking WebP y virtualización.
   - Anotar modelo de iPhone, versión de iOS, porcentaje de batería inicial y si *Modo de bajo consumo* o *Reducir movimiento* están desactivados.
   - *(Opcional si hay Mac disponible)* Conectar por cable y abrir *Safari → Desarrollar → [iPhone]* para observar la línea de tiempo de memoria/GPU en paralelo; **no es obligatorio** gracias al reporte JSON de `?perf=1`.
2. **Los 7 escenarios obligatorios en iPhone real (lo que Playwright WebKit en Linux no puede probar):**
   - **Escenario 1 — Jetsam y estrés de RAM en el Mural (3+ bloques / 24–30+ fotos):**
     - Abrir `Moments → Modo LazUs`, esperar a que procese el bloque visible, scrollear rápido ida y vuelta hasta el último bloque y de regreso 3 veces, tocar *"Editar"* en un bloque antiguo, mover 1 silueta, tocar *"Listo"* (dispara re-horneado WebP) y pulsar *"Compartir"* (exporta PNG `1080×1920`).
     - Verificar: **0 recargas forzadas por Jetsam** (pantalla blanca/reload espontáneo), `ObjectURL` limpios al cerrar el Mural, exportación PNG completa.
   - **Escenario 2 — Recorte ONNX y Baking WebP (Cold vs. Warm):**
     - Medir primera ejecución (descarga de pesos ONNX desde `/api/assets/segmentation/` + caché SW) vs. segundo bloque (pesos ya en `lazus-segmentation-assets-v1`).
     - Registrar `cutout.durationMs` (p50/p95), `bake.durationMs`, tamaño en KB y `mimeType` (`image/webp` vs. fallback `image/jpeg`).
   - **Escenario 3 — GPU, FPS, INP y `prefers-reduced-motion` (WebGL + Mural `live`):**
     - En `TodayPage` (`LiquidSilkBackground` + `LiquidCrystalCard`), activar *"Medir FPS 5s"* en reposo y durante interacción (escribir/abrir modal). Repetir dentro del bloque `live` del Mural haciendo scroll y drag.
     - Mantener `TodayPage` abierta 2–3 minutos y anotar si hay calentamiento notable o caída progresiva de FPS (thermal throttling).
     - Activar *Ajustes → Accesibilidad → Movimiento → Reducir movimiento* en iOS, recargar y confirmar que WebGL se desactiva limpiamente (CSS fallback) y no hay animaciones bruscas.
   - **Escenario 4 — `display-mode: standalone`, `storage.persist()` y evicción de IndexedDB:**
     - En Safari (sin instalar): verificar que el flujo de Push muestra `ios_needs_install` (`IosStandaloneInstallGuide`).
     - Instalar en pantalla de inicio (*Compartir → Añadir a pantalla de inicio*), abrir el ícono con `?perf=1` (o navegar a `?perf=1`): verificar `isStandalone: true`, revisar el valor de `storagePersisted` y `storageUsageMb` / `storageQuotaMb`.
     - Cerrar la PWA desde el selector de apps (swipe up), reabrirla y confirmar que `subject_cutouts`, `mural_baked_blocks` y `mural_wall_prefs` siguen intactos (0 recálculos ONNX repetidos).
   - **Escenario 5 — Web Push real en iOS Standalone (APNs):**
     - Conceder permiso de notificaciones desde la PWA instalada, confirmar estado `subscribed` y disparar *"Enviar aviso de prueba"* (`sendTestNotification`).
     - Probar entrega en 3 estados: (a) PWA en background (pantalla de inicio), (b) iPhone bloqueado, (c) PWA cerrada en frío (force-quit).
     - Tocar la notificación en estado (a) y (c) y confirmar que abre la ruta objetivo correcta (validando `pendingNavigationMailbox.ts` + `sw.ts`).
   - **Escenario 6 — Reconexión WebSocket tras background (`visibilitychange` / `pageshow`):**
     - Con la PWA abierta en `TodayPage`, enviar a segundo plano 60 s y luego 5 min (y bloquear pantalla). Desde otro dispositivo (pareja), enviar un corazón o responder el reto diario.
     - Volver a la PWA: medir `reconnectMs` en el reporte JSON, verificar que el estado de pareja/reto se reconcilia **sin recargar** y que los canvas WebGL (`LiquidSilkBackground` y `LiquidCrystalCard`) reanudan sin quedarse negros ni congelados.
   - **Escenario 7 — Lectura física de tag NFC del sistema operativo (`/tap/:tagId`):**
     - Con el iPhone desbloqueado (pantalla encendida, fuera de la app), acercar un tag NFC físico grabado con `https://lazus.app/tap/<tagId>` (o el dominio de prueba).
     - Verificar que el banner nativo de iOS abre la URL y resuelve correctamente sin Web NFC API (con sesión activa: acción de pareja/afecto; sin sesión: login + retorno).
3. **Tabla de Umbrales de Decisión (Puerta hacia Fase 3):**

| Métrica / Escenario | ✅ Pass (no tocar código) | ⚠️ Warn (vigilar / documentar) | ❌ Fail (activa Fase 3) |
| :--- | :--- | :--- | :--- |
| **Jetsam / OOM en Mural (3+ bloques + export PNG)** | 0 recargas forzadas | — | ≥ 1 recarga espontánea o crash de pestaña |
| **Inferencia ONNX por foto (warm, Worker 600 px)** | p95 ≤ 4,500 ms | 4,500 – 8,000 ms | p95 > 8,000 ms o timeouts frecuentes |
| **Baking WebP por bloque (8–10 fotos cacheadas)** | ≤ 1,200 ms y Blob ≤ 350 KB | 1,200 – 2,500 ms o Blob 350–600 KB | > 2,500 ms, Blob > 600 KB o fallo de codificación |
| **Exportación PNG 9:16 (`1080×1920`)** | ≤ 3,000 ms sin congelar UI | 3,000 – 5,000 ms | > 5,000 ms o fallo de memoria |
| **FPS en `TodayPage` y scroll del Mural (`live` / `baked`)** | avg ≥ 50 FPS y min ≥ 35 FPS | avg 40–49 FPS | avg < 40 FPS, jank severo o thermal throttling notable |
| **Web Vitals (LCP / CLS / INP en móvil)** | LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms | LCP 2.5–4 s o INP 200–350 ms | LCP > 4 s, CLS > 0.25 o INP > 350 ms |
| **Recuperación WebGL tras background** | 100% de contextos visibles y animados | Parpadeo breve (< 500 ms) | Tarjeta/fondo negro o congelado (`webglcontextlost` sin recuperar) |
| **Reconexión WS tras background (1–5 min)** | ≤ 3,000 ms + reconciliación automática | 3,000 – 6,000 ms | > 6,000 ms o requiere reload manual |
| **PWA Standalone + Storage + Web Push + NFC físico** | Los 4 flujos completan sin error | `storagePersisted: false` sin evicción en reinicio | Push no llega/no navega, IndexedDB se borra al reabrir o `/tap/:tagId` falla |

#### Riesgos y mitigación
- 🟡 **Variabilidad de red móvil vs. Wi-Fi en descarga inicial de pesos ONNX:** registrar tipo de red (Wi-Fi / 5G) y separar siempre medición *cold* (primera vez) de *warm* (desde caché SW).
- 🟡 **Sesión de iPhone sin Mac conectado:** el panel `?perf=1` permite copiar el JSON completo en 1 toque sin depender de Web Inspector; si además se nota Jetsam, el reinicio visible de la PWA es evidencia directa.
- 🟢 **Contaminación de datos reales:** ejecutar los 7 escenarios con una pareja de prueba o cuenta propia dedicada, sin exponer nunca el JSON con datos personales (ya garantizado por whitelist Zero-PII).

#### Criterios de aceptación (Fase 2)
- [ ] Existe `docs/qa/IOS_REAL_DEVICE_QA_PROTOCOL.md` completo y autocontenido.
- [ ] El usuario completó los 7 escenarios en un iPhone real (Safari + PWA standalone) y entregó el JSON exportado de `?perf=1` junto con el resultado Pass/Warn/Fail de cada escenario.
- [ ] Decisión explícita tomada con base en la tabla de umbrales: **ir a Fase 3** (listando exactamente qué ítems fallaron) o **saltar directo a Fase 4 ("Medido, sin cambios")**.
- [ ] Commit atómico del protocolo: `docs(qa): add reproducible real-device iOS Safari and PWA QA protocol`.

---

### Fase 3: Optimización Condicional Basada en Evidencia *(Opcional — Solo si Fase 2 reporta ❌ Fail)*

**Objetivo:** Corregir **únicamente** los cuellos de botella demostrados en iPhone real durante la Fase 2, con cambios mínimos, acotados y verificables antes/después. **Si todas las métricas de Fase 2 pasaron en ✅ Pass (o ⚠️ Warn aceptable), esta fase se omite por completo.**

**Quién ejecuta:** **Agente** (implementa únicamente las palancas activadas por un ❌ Fail) + **Usuario** (re-mide en el mismo iPhone real).

#### Catálogo de palancas condicionales (no aplicar especulativamente)

| Síntoma ❌ Fail medido en Fase 2 | Palanca quirúrgica a aplicar | Archivos objetivo |
| :--- | :--- | :--- |
| **FPS < 40 o thermal throttling en `TodayPage` (WebGL)** | Bajar cap de `dpr` en `LiquidCrystalCard` (`<= 1.5`), simplificar el blur de 5 taps en iOS o limitar a 30 fps en reposo, y verificar que recibe `paused={activeTab !== 'today'}`. | `src/components/ui/LiquidCrystalCard.tsx`, `src/pages/TodayPage.tsx` |
| **Tarjeta/gota WebGL negra o congelada tras background** | Añadir listeners `webglcontextlost` / `webglcontextrestored` (con `event.preventDefault()` y reinicialización limpia) replicando el patrón ya probado de `LiquidSilkBackground.tsx`. | `src/components/ui/LiquidCrystalCard.tsx`, `src/components/ui/LiquidGlassDroplet.tsx` |
| **FPS < 40 en scroll/drag del bloque `live` del Mural** | En iOS, eliminar `SILHOUETTE_DEPTH_FILTER` (`filter: drop-shadow(...)`) en reposo sobre las 8–10 siluetas del bloque `live` y aplicarlo solo durante arrastre (`isDraggingThis`) o pre-hornear sombra sutil en el PNG en `cutout-canvas.ts`. | `src/features/media/components/MuralBlockCanvas.tsx`, `src/features/media/cutout/cutout-canvas.ts` |
| **Jetsam / OOM en Mural o picos de RAM en Canvas 2D** | Limitar `outDpr` de Canvas 2D de `3` a `2` (`LiquidChromeHeartBubble`, `VolumetricChromeHeart`, `LiquidChromeText`), reducir `MAX_CACHED_CUTOUTS` (48 → 32) o `BAKED_BLOCK_WIDTH` (780 → 640), y desmontar `ObjectURL` activos del Mural cuando `activeTab !== 'moments'`. | `src/components/ui/LiquidChromeHeartBubble.tsx`, `VolumetricChromeHeart.tsx`, `LiquidChromeText.tsx`, `src/features/media/utils/mural-block-baker.ts`, `src/features/media/cutout/cutout-cache.service.ts` |
| **Reconexión WS > 6 s o estado desincronizado tras background** | Escuchar `pageshow` (`event.persisted`) en `CoupleRealtimeClient` y forzar reconexión limpia inmediata si el tiempo en segundo plano superó `30 s` en vez de esperar al `pongTimeoutMs` de `5 s`. | `src/features/realtime/realtime.client.ts` |
| **Push en frío no navega o falla suscripción en iOS standalone** | Ajustar ventana de reintento/lectura de `pendingNavigationMailbox` en arranque en frío y timeout de `getReadyServiceWorkerRegistration`. | `src/sw.ts`, `src/features/notifications/hooks/useNotificationNavigation.ts`, `src/features/notifications/utils/pushSupport.ts` |

#### Riesgos y mitigación
- 🟡 **Regresiones visuales en shaders o paridad Canvas del Mural:** cada palanca aplicada debe mantener intacta la paridad 1:1 del export PNG y pasar la suite completa de Vitest (`media.cutout`, `media.collage`, `realtime`, `notifications`).
- 🟡 **Sobre-ingeniería ("ya que estamos..."):** prohibido tocar archivos fuera de las palancas disparadas por un ❌ Fail concreto de Fase 2.

#### Criterios de aceptación (Fase 3 — solo si se ejecuta)
- [ ] Cada cambio de código está ligado explícitamente a un ❌ Fail del JSON de Fase 2.
- [ ] Re-medición en el mismo iPhone real demuestra que las métricas fallidas pasan a ✅ Pass sin degradar el resto de escenarios.
- [ ] `pnpm run lint`, `pnpm exec tsc -b`, `pnpm test` y `pnpm run build` en verde.
- [ ] Commit(s) atómico(s) con prefijo `perf(ios): ...` o `fix(ios): ...`.

---

### Fase 4: Baseline Documentado y Cierre del Plan D

**Objetivo:** Consolidar los números reales medidos en iPhone en un reporte permanente (sea *"Medido, sin cambios"* o *"Antes vs. Después"* tras Fase 3) e integrar el protocolo al flujo operativo de releases.

**Quién ejecuta:** **Usuario** (confirmación de resultados finales en iPhone) + **Agente** (redacción del reporte y actualización de docs).

#### Archivos a crear / modificar
- `docs/qa/IOS_BASELINE_REPORT.md` *(nuevo: dispositivo, versión de iOS, fecha, tabla de métricas medidas vs. umbrales, estado de los 7 escenarios y decisión final)*
- `docs/operations-runbook.md` *(añadir referencia corta al protocolo `docs/qa/IOS_REAL_DEVICE_QA_PROTOCOL.md` y al modo `?perf=1` como verificación previa a releases que toquen media, WebGL, SW o Push)*

#### Tareas específicas
1. **Redactar `docs/qa/IOS_BASELINE_REPORT.md`:**
   - Registrar metadata de hardware/SO (modelo de iPhone, versión de iOS, fecha, commit SHA) — **cero PII**.
   - Incluir tabla resumen con resultados de los 7 escenarios (Safari vs. PWA Standalone) y, si hubo Fase 3, comparativa *Antes vs. Después*.
   - Si no hubo Fase 3, dejar constancia explícita: **Estado: Medido en iPhone real, dentro de presupuesto (sin cambios de código requeridos)**.
2. **Integración operativa (`docs/operations-runbook.md`):**
   - Documentar cómo activar/desactivar `?perf=1` en producción o preview, cómo copiar el JSON Zero-PII y cuándo conviene re-ejecutar el protocolo de iOS.
3. **Verificación final de integridad y presupuesto \$0/mes:**
   - Confirmar con `pnpm run build` que el bundle principal no creció de forma anómala (overlay lazy separado), que no se agregó ningún endpoint en `server/` ni logs extra en Cloudflare Workers, y que `pnpm run lint`, `pnpm exec tsc -b` y `pnpm test` pasan en verde.

#### Riesgos y mitigación
- 🟢 **Dejar el overlay visible por accidente:** verificar que sin `?perf=1` (y tras limpiar `sessionStorage`) no se monta `PerfDiagnosticsOverlay`.
- 🟢 **Costo de infraestructura:** cero cambios en `wrangler.jsonc`, cero endpoints nuevos, cero consumo adicional de Workers Logs. Costo se mantiene estrictamente en **\$0/mes**.

#### Criterios de aceptación (Fase 4)
- [ ] `docs/qa/IOS_BASELINE_REPORT.md` creado con las mediciones reales del iPhone y conclusión clara.
- [ ] `docs/operations-runbook.md` referencia el protocolo de QA en iOS y el modo `?perf=1`.
- [ ] `pnpm run lint`, `pnpm exec tsc -b`, `pnpm test` y `pnpm run build` en verde.
- [ ] Commit atómico: `docs(qa): record real-device iOS performance baseline and link runbook`.

---

## 🚫 Fuera de alcance (deliberado)

- Re-implementar o rediseñar optimizaciones ya entregadas en el Mural Yope V2 (`ADR-004` / `04_MURAL_YOPE_V2_PLAN.md`: Worker ONNX a `600 px`, cola secuencial, auto-terminación a `8 s`, baking WebP `780 px`, virtualización de 3 bloques).
- Enviar telemetría RUM a servicios de terceros (Sentry, Datadog, PostHog) o crear endpoints de ingesta en Cloudflare Workers (rompería la disciplina de **\$0/mes** y añadiría superficie de PII).
- Granjas de dispositivos pagos (BrowserStack / Sauce Labs) o automatización XCUITest/Appium en macOS CI.
- Migración a app nativa (Capacitor / Apple Vision) — la abstracción `SubjectCutoutProvider` ya está lista en `ADR-004` si algún día se decide dar ese paso, pero no forma parte de este plan.
- Usar Web NFC API (inviable en iOS Safari e invariante prohibida en `GEMINI.md`).

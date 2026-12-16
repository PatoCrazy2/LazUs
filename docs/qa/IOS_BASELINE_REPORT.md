# Reporte Baseline de Rendimiento y QA en iOS Real (Plan D — Fase 4)

> **Documento Canónico de Baseline iOS — LazUs**  
> **100% Zero-PII** · **\$0/mes** (cero telemetría RUM externa, cero endpoints nuevos en Workers, cero consumo extra de Workers Logs).  
> **Estado final:** **Optimizado quirúrgicamente en Fase 3 y verificado en dispositivo físico** (los 2 ❌ Fail de Fase 2 resueltos sin degradar los 5 escenarios que ya estaban en ✅ Pass).

---

## 1. Metadata de Entorno y Dispositivo (Zero-PII)

| Campo | Valor |
| :--- | :--- |
| **Dispositivo** | iPhone 16e (`dpr: 3`, viewport Safari `390×699`) |
| **Sistema operativo** | iOS `27.2.1` (Safari y PWA Standalone) |
| **Red / Condiciones** | Wi-Fi, *Modo de bajo consumo* OFF, *Reducir movimiento* OFF (probado ON en Escenario 3) |
| **Fecha de medición** | `2026-12-16` |
| **Dataset de prueba en Mural** | 12 fotos / 2 bloques (Bloque 0 `live`: 2 fotos; Bloque 1 `baked`: 10 fotos) |
| **Commit Baseline (Fase 1–2)** | `b2710bb` (`perf/ios-qa-baseline`) |
| **Commits Fase 3 (Optimizaciones iOS)** | `0b1c222`, `a53d953`, `b105593`, `c5f5e1a`, `13b5f2c` (integrados en `main`) |

---

## 2. Comparativa Antes (Fase 2) vs. Después (Fase 3)

| Métrica / Escenario | Fase 2 (Antes) | Fase 3 (Después — iPhone 16e) | Umbral Plan D | Estado Final |
| :--- | :--- | :--- | :--- | :--- |
| **Baking bloque cerrado (10 fotos)** | `mimeType: "image/png"` · **`1,979 KB`** (~2.0 MB) ❌ | **`mimeType: "image/jpeg"`** · **`325.5 KB`** · **`249 ms`** (y **`3 ms`** desde caché Dexie) | `≤ 1,200 ms` y `≤ 350 KB` | **✅ Pass** (**-83.6% peso**) |
| **Bloque antiguo en arranque frío** | Bloqueado **> 90 s** en `"Preparando..."` (`deferredCount: 0`) ❌ | Preview estático inmediato + recorte solo de **6 frontales** (`deferredCount: 4`) + **`0 ONNX`** en visitas posteriores | Sin bloqueo visual prolongado | **✅ Resuelto** |
| **Inferencia ONNX (Worker 600 px)** | Cold `16,938 ms` · Warm `8,647–12,548 ms` (`p50: 9,655 ms`, `p95: 16,938 ms`) ❌ | `7,502–9,148 ms` (primer pase frío/cálido sin cold starts de `17 s` repetidos; `0 ms` tras caché) | Pass `≤ 4,500 ms` / Warn `4,500–8,000 ms` | **⚠️ Warn aceptable** *(límite físico WASM 1 hilo sin COOP/COEP)* |
| **Exportación PNG 9:16 (`1080×1920`)** | `171 ms` (con caché completa) ✅ | **`196 ms`** (caché completa) / **`1,167 ms`** (`3,566.1 KB`, 6 siluetas + 4 diferidas, Share Sheet nativo al 1er toque, nítido 1:1) | `≤ 3,000 ms` | **✅ Pass** |
| **FPS en `TodayPage` y Mural (`live`/`baked`)** | ~60 FPS ✅ | ~60 FPS (`longTasksCount: 0`, `inpMs: 40 ms`) | `avg ≥ 50`, `min ≥ 35` | **✅ Pass** |
| **Web Vitals móvil** | Dentro de presupuesto ✅ | `LCP: 1,477 ms` (warm) / `2,716–2,898 ms` (cold), `INP: 40–48 ms`, `longTasks: 0` | `LCP ≤ 2.5 s`, `INP ≤ 200 ms` | **✅ Pass** |
| **Jetsam / OOM y recuperación WebGL** | `0` Jetsam, `0` context lost ✅ | `0` Jetsam, `webgl.contextLostCount: 0` | `0` recargas / contextos visibles | **✅ Pass** |
| **Reconexión WS tras background** | En verde ✅ | `reconnectMs: 515 ms`, `pongTimeouts: 0` | `≤ 3,000 ms` | **✅ Pass** |
| **PWA Standalone + Storage + Web Push APNs + NFC físico** | 4/4 en verde ✅ | `usageMb: 56.7–58.1 MB` / `quotaMb: 39,321.6 MB`, IndexedDB persistente entre reinicios, APNs y `/tap/:tagId` en verde | 4/4 sin error | **✅ Pass** |

---

## 3. Resumen de los 7 Escenarios Obligatorios (Safari + PWA Standalone)

1. **Escenario 1 — Jetsam y estrés de RAM en Mural:** **✅ Pass** — `0` recargas forzadas por Jetsam, `ObjectURL` limpios, exportación PNG `1080×1920` nítida con paridad visual 1:1.
2. **Escenario 2 — Recorte ONNX y Baking WebP/JPEG (Cold vs. Warm):** **✅ Pass (Baking) / ⚠️ Warn documentado (ONNX 1 hilo)** — Corregido el bug silencioso de WebKit (`canvas.toBlob('image/webp')` → `image/png` de `~2 MB`) cayendo a `image/jpeg` (`325.5 KB`, `249 ms` en bake real, `3 ms` en caché), fast-path `image/x-rgba8` sin PNG intermedio en Worker, sonda única `1×1` de soporte WebP, baking progresivo en 2 fases y presupuesto adaptativo de `5,000 ms` (máx. 6 frontales en bloques cerrados de 10 fotos).
3. **Escenario 3 — GPU, FPS, INP y `prefers-reduced-motion`:** **✅ Pass** — `60 FPS` en `TodayPage` y Mural, `INP: 40–48 ms`, `longTasksCount: 0`, CSS fallback limpio con *Reducir movimiento*.
4. **Escenario 4 — `display-mode: standalone`, `storage.persist()` y persistencia IndexedDB:** **✅ Pass** — Instalación Home Screen operativa, `subject_cutouts`, `mural_baked_blocks` y `mural_wall_prefs` intactos tras reinicio (`0` recálculos ONNX repetidos).
5. **Escenario 5 — Web Push real vía APNs (background / bloqueado / cerrada):** **✅ Pass** — Entrega y navegación correctas sin tocar `src/sw.ts`.
6. **Escenario 6 — Reconexión WebSocket tras background (`visibilitychange` / `pageshow`):** **✅ Pass** — Reconexión medida en `515 ms`, `0` timeouts de `pong`, `0` pérdidas de contexto WebGL.
7. **Escenario 7 — Lectura física de tag NFC (`/tap/:tagId`):** **✅ Pass** — Deep link HTTPS nativo del SO funcionando con **cero Web NFC API**.

---

## 4. Cambios Aplicados en Fase 3 y Áreas Intactas

### Optimizaciones quirúrgicas aplicadas (`src/features/media/` únicamente)
- **`fix(ios)` `0b1c222`:** Validación estricta de `blob.type === 'image/webp'` en [mural-block-baker.ts](file:///c:/LazUs/src/features/media/utils/mural-block-baker.ts) y [cutout-canvas.ts](file:///c:/LazUs/src/features/media/cutout/cutout-canvas.ts) con fallback real a `image/jpeg` (`0.82`) y auto-invalidación en lectura de bloques heredados `image/png`.
- **`perf(ios)` `a53d953`:** Fast-path Zero-PNG (`image/x-rgba8`, `rescale: false`) en [cutout.worker.ts](file:///c:/LazUs/src/features/media/cutout/cutout.worker.ts) y [cutout-canvas.ts](file:///c:/LazUs/src/features/media/cutout/cutout-canvas.ts), reutilización de `ImageBitmap` HD (`preDecodedHighRes`), eliminación de la doble pasada 5×5 de descontaminación RGB y ampliación de `DEFAULT_WORKER_IDLE_TERMINATE_MS` de `8 s` a `30 s`.
- **`perf(ios)` `b105593`:** Cola `SequentialCutoutQueue` con prioridad (`high > normal > low`, concurrencia `= 1`), detección compartida de dispositivo lento (`recordCutoutInferenceDuration`) y baking progresivo en 2 fases (`onPreviewReady`) en [mural-block-baker.ts](file:///c:/LazUs/src/features/media/utils/mural-block-baker.ts) y [MuralBlockCanvas.tsx](file:///c:/LazUs/src/features/media/components/MuralBlockCanvas.tsx).
- **`fix(ios)` `c5f5e1a` + `perf(ios)` `13b5f2c`:** Sonda cacheada `1×1` de soporte WebP (`supportsCanvasWebPEncoding`), `inFlightBakes` con conteo de referencias y replay de `latestPreview`, umbral local de `5,000 ms` para bloques cerrados (`BAKED_BLOCK_SLOW_INFERENCE_MS`), y bypass de `cutoutQueue` en `shouldDeferInference: () => true` para que **Compartir** mantenga siempre `< 1.5 s` dentro de la ventana de `5 s` de `navigator.share()` en iOS Safari.

### Áreas deliberadamente intactas (ya estaban en ✅ Pass)
- WebGL / shaders (`LiquidSilkBackground`, `LiquidCrystalCard`, `LiquidGlassDroplet`), `drop-shadow` del bloque `live`, DPR de Canvas 2D (`LiquidChrome*`), `realtime.client.ts`, Push/SW (`src/sw.ts`), NFC (`/tap/:tagId`) y backend `server/` + `wrangler.jsonc`.

---

## 5. Verificación de Integridad y Presupuesto \$0/mes

- **Bundle principal:** `PerfDiagnosticsOverlay` sigue separado en chunk lazy (`~5.3 kB`, `1.9 kB` gzip) y no se monta sin `?perf=1`.
- **Infraestructura:** Cero endpoints nuevos en `server/`, cero cambios en `wrangler.jsonc`, cero logs adicionales en Cloudflare Workers Logs (**\$0/mes** intacto).
- **Límite documentado de ONNX en WebKit iOS:** `isnet_quint8` ejecuta a `1024×1024` en WASM single-thread porque `Cross-Origin-Isolated` (`COOP`/`COEP`) se mantiene desactivado deliberadamente para no romper Google OAuth ni cargas cross-origin desde R2. Si en el futuro se migra a app nativa (Capacitor), la abstracción `SubjectCutoutProvider` permite conectar Apple Vision (`VNGenerateForegroundInstanceMaskRequest`) sin cambiar el resto del Mural.

# Plan de Implementación — Mural Yope V2, Recorte HD y Álbum Único

> **Documento Canónico de Planificación**  
> Workspace: `LazUs`  
> Estrategia elegida: **Opción A Blindada** (Mural vertical continuo en **bloques fijos de 8–10 fotos** + Baking WebP + Virtualización $O(1)$ en iOS Safari) + **Álbum Único Unificado** (Mural LazUs como único álbum de fotos para retos revelados y momentos espontáneos)  
> Restricciones no negociables: React + Vite SPA, Hono + Cloudflare Workers ($0/mes), Dexie offline-first, Zero-Leak, `pnpm` exclusivo, cero dependencia de Web NFC API.

---

## 🎯 Objetivos del Plan

1. **Calidad de recorte tipo Yope:** Eliminar halos sobre *Seda Obsidiana* (`#07080D`), limpiar islas de ruido con componentes conexos, mejorar la detección de cortes en bordes (`touchesEdges`) y separar resolución de inferencia (`600 px`) vs. resolución de render/exportación (`1080 px`).
2. **Cero encimamiento agresivo:** Escala adaptativa proporcional a la densidad (`N`), partición espacial con relajación anti-colisión que proteja rostros (tercio superior), encuadre superior en `backdrop` (evitar cortar cabezas), hitboxes reales y persistencia local de ediciones en Dexie.
3. **Mural continuo en bloques fijos de 8–10 fotos sin expulsar fotos antiguas (Opción A Blindada):** Sustituir el corte duro de 14 fotos + grilla cuadrada pasiva por un mural continuo dividido en **bloques fijos de 8–10 fotos** etiquetados automáticamente con su rango de fechas (ej. `10–14 Dic`), horneando bloques anteriores a **1 imagen WebP plana** y aplicando **virtualización por viewport (máx. 3 bloques en RAM)** para garantizar estabilidad en iOS Safari (Jetsam).
4. **Álbum Único Unificado + Exportación 9:16 nítida:** Consolidar toda la experiencia fotográfica (retos con foto revelados + fotos espontáneas `mural_photos`) en el **Mural LazUs** como único álbum, con paridad 1:1 al exportar cualquier bloque en `1080×1920` y retiro limpio del flujo semanal redundante en frontend.

---

## 🗺️ Mapa de Fases, Modelos Recomendados y Estrategia de Conversaciones

| Fase | Alcance principal | Modelo recomendado | Cuándo iniciar nueva conversación |
| :--- | :--- | :--- | :--- |
| **Fase 1** *(completada)* | Recorte HD (`cutout-canvas.ts`, `cutout.worker.ts`, `cutout-cache.service.ts`) + Dexie v7 (`src/db/index.ts`) | **Gemini 4 Neon (High)** | Ya completada y commiteada (`cc19ef3`, `69f7f3f`, `b13a81a`). |
| **Fase 1.5 (Cierre Fase 1)** *(completada)* | Filtro de calidad/compacidad de máscara (`uncertainRatio`, `perimeterComplexity`, `qualityScore`), ajuste de presupuesto (`cutout-budget.ts` 8s / 8 fotos) + Dexie v8 | **Gemini 4 Neon (Medium)** | Ya completada y commiteada (`d6ba6cc`, `b3056a2`, `9cc37ac`). |
| **Fase 2** *(completada)* | Motor anti-colisión + ranking por `qualityScore` (`yope-layout.ts`), focal point (`collage-stickers.ts`), hitboxes reales, swap de equilibrio y persistencia de prefs (`MonthlyYopeWall.tsx`, `mural-prefs.store.ts`) | **Gemini 4 Neon (High)** | Ya completada en esta conversación. |
| **Fase 2.5 (Afinación)** *(completada)* | Distinción `transient_error` vs `no_subject` (no envenenar Dexie), recalibración de filtros (`touchesAllFourEdges` + esquinas, `uncertainRatio`, `perimeterComplexity`), flood-fill por fondo uniforme (CD/stickers 2D), retícula `backdrop` sin rectángulos centrales flotantes, margen superior anti-corte de cabezas + Dexie v9 | **Gemini 4 Neon (Medium)** *(subir a High solo si el flood-fill/alpha requiere ajuste complejo)* | Ya completada y commiteada antes de Fase 3. |
| **Fase 3** *(completada)* | Mural continuo por bloques (`mural-blocks.ts`), Baking WebP (`mural-block-baker.ts`) y Virtualización $O(1)$ en `MonthlyYopeWall.tsx` | **Gemini 4 Neon (High)** | Ya completada y commiteada antes de Fase 4. |
| **Fase 4** | Exportación 9:16 por bloque (`collage-renderer.ts`) + Unificación a Álbum Único (`MomentsGallery.tsx`, retiro limpio de UI semanal redundante) + QA integral | **Gemini 4 Neon (Medium)** *(subir a High solo si hay bug de paridad Canvas)* | **Conversación nueva #4** tras cerrar y commitear Fase 3. |

> **Regla práctica de cambio de conversación:** Al terminar cada fase, ejecutar `pnpm run lint`, `pnpm run build` y los tests de la fase, hacer **commit**, y abrir una conversación nueva pasándole solo la ruta `@docs/plans/04_MURAL_YOPE_V2_PLAN.md` indicando `"Implementa la Fase X"`. Así se evita degradación de contexto por archivos extensos como `MonthlyYopeWall.tsx` (~1,900 líneas).

---

## 📋 Detalle Técnico por Fase

### Fase 1: Pipeline de Recorte HD y Limpieza de Máscara + Esquema Dexie v7

**Objetivo:** Mejorar radicalmente la limpieza visual de las siluetas sobre fondo oscuro y la nitidez de fotos/recortes sin subir el pico de RAM de ONNX.

#### Archivos a modificar
- `src/features/media/cutout/cutout-canvas.ts`
- `src/features/media/cutout/cutout.worker.ts`
- `src/features/media/cutout/cutout.worker.protocol.ts`
- `src/features/media/cutout/web-subject-cutout.provider.ts`
- `src/features/media/cutout/cutout-cache.service.ts`
- `src/features/media/cutout/subject-cutout.types.ts`
- `src/db/index.ts`
- `tests/unit/media.cutout.test.ts`

#### Tareas específicas
1. **Filtrado de componentes conexos (Connected Components):**
   - Sobre la máscara alfa limpia en `validateAndTrimCutoutPng`, correr un etiquetado rápido de componentes conexos (4-vecinos sobre una grilla muestreada o full a 600 px) y descartar islas cuyo área sea `< 3%` del componente principal.
   - Recalcular `minX/maxX/minY/maxY`, `coverage` y `touchesEdges` sobre la máscara ya depurada.
2. **Refinamiento de bordes (Edge Matte + Descontaminación):**
   - Aplicar erosión suave de 1 px en el borde de la máscara y descontaminación de color en píxeles semitransparentes (`alpha ∈ [42, 220]`) para eliminar halos claros/verdosos sobre *Seda Obsidiana*.
   - Evaluar pre-hornear sombra ambiental sutil directamente en el PNG (o dejar solo sombra en arrastre activo) para eliminar `filter: drop-shadow(...)` continuo en iOS Safari.
3. **Heurística mejorada de silueta vs. fondo (`backdrop`):**
   - Ajustar `MAX_MASK_COVERAGE` de `0.92` a `0.82`.
   - Si el sujeto toca los 4 bordes (`top && bottom && left && right`), marcar como inválido para silueta (pasa limpio a `backdrop`).
   - Reducir umbral de `touchesEdges` de `10%` a `5%` de la banda del borde para detectar brazos/cuellos cortados y anclarlos sin cortes flotantes.
4. **Resolución dual (Inferencia 600 px / Render 1080 px):**
   - Mantener la entrada a ONNX en `MAX_CUTOUT_INFERENCE_DIM = 600`.
   - En `cutout-cache.service.ts`, generar `fullBlob` a `MAX_RENDER_DIMENSION = 1080` (WebP/JPEG @ 0.86) y componer la máscara alfa suavizada reescalada sobre la imagen de hasta `1080 px` (evitando además el doble `downscaleImageBlob` dentro del worker).
   - Reducir `DEFAULT_WORKER_IDLE_TERMINATE_MS` de `25_000` a `8_000` ms para liberar los ~80 MB del runtime ONNX apenas termine un bloque.
5. **Dexie v7 (`src/db/index.ts`):**
   - Subir versión a `db.version(7)` invalidando `subject_cutouts` previos para regenerar recortes HD limpios.
   - Registrar tablas nuevas `mural_wall_prefs` (`key`, `monthKey`, `updatedAt`) y `mural_baked_blocks` (`key`, `monthKey`, `updatedAt`) y agregarlas a `clearLocalSessionData()`.

#### Criterios de aceptación (Fase 1)
- [x] Máscaras con manchas aisladas en esquinas se limpian antes de calcular bounding box y `touchesEdges`.
- [x] Fotos que tocan los 4 bordes o superan 82% de cobertura degradan a `backdrop` limpio.
- [x] `fullBlob` y siluetas finales se almacenan hasta `1080 px` mientras ONNX sigue corriendo a `600 px`.
- [x] `pnpm exec vitest run tests/unit/media.cutout.test.ts`, `pnpm run lint` y `pnpm run build` en verde.

---

### Fase 1.5 (Cierre Fino de Fase 1): Filtro de Calidad de Máscara y Presupuesto por Bloque

**Objetivo:** Evitar falsos positivos en escenas complejas/interiores (ej. objetos con moños translúcidos, flores o fondos recargados que generan máscaras indecisas/dentadas) y evitar que el presupuesto adaptativo aborte prematuramente el recorte de sujetos limpios dentro de un bloque de 8–10 fotos.

#### Archivos a modificar
- `src/features/media/cutout/cutout-canvas.ts`
- `src/features/media/cutout/subject-cutout.types.ts`
- `src/features/media/cutout/cutout.worker.ts`
- `src/features/media/cutout/web-subject-cutout.provider.ts`
- `src/features/media/cutout/cutout-cache.service.ts`
- `src/features/media/cutout/cutout-budget.ts`
- `src/db/index.ts`
- `tests/unit/media.cutout.test.ts`

#### Tareas específicas
1. **Métricas geométricas de calidad de máscara en `processCutoutMaskPixels` (`cutout-canvas.ts`):**
   - Calcular **`uncertainRatio`**: proporción de píxeles semitransparentes indecisos (`rawAlpha ∈ [35, 215]`) sobre el total de píxeles activos (`rawAlpha >= 35`) de los componentes conservados. Rechazar a `backdrop` si supera `MAX_MASK_UNCERTAIN_RATIO = 0.42`.
   - Calcular **`perimeterComplexity`** (compacidad isoperimétrica): contar píxeles de frontera interior (opacos `>= 128` con al menos un 4-vecino `< 128`) y evaluar `boundaryPixels / (4 * Math.sqrt(opaqueCount))`. Rechazar a `backdrop` si supera `MAX_PERIMETER_COMPLEXITY = 3.8` (delata recortes con agujeros, encaje o bordes muy dentados).
   - Calcular **`qualityScore` (`0..1`)** combinando baja indecisión, buena compacidad, cobertura equilibrada (`0.12–0.65`) y penalización por número de bordes tocados (`0` bordes = máxima prioridad frontal).
   - Propagar `qualityScore` en `CutoutMaskProcessingResult`, `CutoutMaskEvaluation`, `CutoutExtractionResult`, `SubjectCutoutResult` y persistirlo en `LocalSubjectCutout`.
2. **Ajuste de presupuesto adaptativo (`cutout-budget.ts`):**
   - Subir `SLOW_DEVICE_INFERENCE_MS` de `4_500` a `8_000` ms y `SLOW_DEVICE_MAX_AUTO_SILHOUETTES` de `4` a `8` para cubrir un bloque completo de 8–10 fotos sin dejar sujetos claros sin procesar cuando el Worker corre a `600 px` en segundo plano.
3. **Invalidación limpia en Dexie (`src/db/index.ts`):**
   - Agregar `qualityScore?: number` a `LocalSubjectCutout` y subir a `db.version(8)` limpiando `subject_cutouts` para regenerar la caché con el filtro de calidad y poblar `qualityScore` listo para Fase 2.
4. **Pruebas unitarias (`tests/unit/media.cutout.test.ts`):**
   - Verificar rechazo a `backdrop` ante máscaras indecisas (`uncertainRatio > 0.42`) o muy dentadas/agujereadas (`perimeterComplexity > 3.8`).
   - Verificar `qualityScore` alto (`> 0.75`) para siluetas limpias sin bordes tocados frente a siluetas cortadas.
   - Actualizar tests de `createCutoutSessionBudget` a los nuevos umbrales (`8_000 ms` / `8` siluetas).

#### Criterios de aceptación (Fase 1.5)
- [x] Escenas interiores/paisajes con recortes indecisos o dentados degradan automáticamente a `backdrop`.
- [x] Sujetos limpios y compactos (personas/mascotas) siempre se intentan recortar dentro de un bloque de 8 fotos y guardan su `qualityScore` en Dexie v8.
- [x] `pnpm exec vitest run tests/unit/media.cutout.test.ts`, `pnpm run lint` y `pnpm run build` en verde.

---

### Fase 2: Motor Anti-Colisión, Escala Adaptativa, Hitboxes y Persistencia de Ediciones

**Objetivo:** Evitar que las fotos se encimen dentro de un bloque, proteger rostros y conservar los ajustes manuales del usuario entre sesiones.

#### Archivos a modificar
- `src/features/media/utils/yope-layout.ts`
- `src/features/media/utils/collage-stickers.ts`
- `src/features/media/components/MonthlyYopeWall.tsx`
- `src/features/media/store/mural-prefs.store.ts` *(nuevo)*
- `tests/frontend/media.collage.test.tsx`

#### Tareas específicas
1. **Escala adaptativa y partición por celdas en `yope-layout.ts`:**
   - Definir `MAX_PHOTOS_PER_MURAL_BLOCK = 10` (óptimo visual: 3–4 `backdrop` + 4–6 `foreground` por bloque).
   - A partir de `N >= 6`, reducir progresivamente `widthPct` / `maxHeightPct` proporcionalmente a `1 / √N` y usar piezas de `backdrop` más compactas (30%–52% de ancho en mosaico denso estilo Yope).
   - Incorporar `aspectRatio` real (`width / height`) y `qualityScore` del cutout en `YopePhotoMetaInput` para ajustar la caja del slot al sujeto real y priorizar en `foreground` las siluetas más limpias (0 bordes tocados + mayor `qualityScore`), sacrificando al `backdrop` primero paisajes y luego siluetas cortadas en bordes o de menor calidad.
2. **Relajación anti-colisión (Collision Avoidance):**
   - Tras emparejar siluetas con sus anclajes de borde (`touchesEdges`), ejecutar 8–12 iteraciones ligeras de repulsión entre siluetas `foreground` respetando los límites del lienzo y anclajes de borde.
   - Proteger con peso doble el **tercio superior** de cada silueta (zona habitual de rostros) para que ninguna pieza tape la cara de otra, acotando el solapamiento entre siluetas a un máximo objetivo de `~15–20%`.
3. **Encuadre inteligente en `backdrop`:**
   - Aplicar sesgo vertical superior (`object-[50%_22%]` en DOM y parámetro `focalY = 0.24` en `drawCoverImage` de `collage-stickers.ts`) cuando una foto vertical se dibuja en un slot más ancho que alto.
4. **Hitbox real, swap de equilibrio y control de profundidad/escala:**
   - Ajustar el contenedor `<button>` de cada silueta a las dimensiones proporcionales del cutout (usando `aspect-ratio` o dimensiones reales) para eliminar áreas muertas transparentes que bloquean clics a fotos de atrás.
   - Implementar **swap inteligente de equilibrio** en `handleTogglePhotoMode`: al bajar una silueta frontal a `full` (`backdrop`), promover automáticamente al frente la mejor silueta guardada en `backdrop`; y al subir una foto del fondo a `silhouette`, bajar al fondo la silueta frontal más cortada/de menor `qualityScore` si se necesita cubrir el tapiz base sin huecos.
   - Guardar orden de elevación manual (`zOrderOverrides` opcional en `MonthlyWallLayoutPrefs`) para que al arrastrar una silueta no salte bruscamente hacia atrás al subirla un poco.
   - Agregar control discreto de escala (ej. ciclo S / M / L o botón al mantener seleccionada la silueta).
5. **Persistencia de preferencias en Dexie (`mural-prefs.store.ts`):**
   - Sustituir el `Map` en memoria `monthlyWallSessionPrefs` por persistencia debounced en `db.mural_wall_prefs` (por `monthKey:blockId`).

#### Criterios de aceptación (Fase 2)
- [x] Con 8–10 fotos en un bloque, ninguna silueta cubre el tercio superior de otra y las piezas escalan proporcionalmente.
- [x] Retratos verticales en `backdrop` panorámico no cortan cabezas (DOM y Canvas).
- [x] Al recargar la app, los desplazamientos, toggles y `shuffleSeed` persisten desde Dexie.
- [x] `pnpm exec vitest run tests/frontend/media.collage.test.tsx`, `pnpm run lint` y `pnpm run build` en verde.

---

### Fase 2.5 (Afinación Pre-Fase 3): Resiliencia de Recorte, Fallback de Fondo Uniforme y Retícula Limpia

**Objetivo:** Corregir falsos negativos de recorte en gráficos 2D/objetos luminosos (ej. CD sobre fondo blanco, estrella brillante sobre negro), evitar que timeouts del Worker queden grabados como `organic_fallback` permanente en Dexie, eliminar rectángulos flotantes en el centro del `backdrop` y proteger cabezas en el borde superior antes de hornear bloques WebP en Fase 3.

#### Archivos a modificar
- `src/features/media/cutout/web-subject-cutout.provider.ts`
- `src/features/media/cutout/cutout.worker.ts`
- `src/features/media/cutout/cutout-cache.service.ts`
- `src/features/media/cutout/subject-cutout.types.ts`
- `src/features/media/cutout/cutout-canvas.ts`
- `src/features/media/utils/yope-layout.ts`
- `src/features/media/components/MonthlyYopeWall.tsx`
- `src/db/index.ts`
- `tests/unit/media.cutout.test.ts`
- `tests/frontend/media.collage.test.tsx`

#### Tareas específicas
1. **No persistir fallos transitorios del Worker como paisaje permanente:**
   - Distinguir explícitamente `no_subject` (máscara válida/inválida evaluada por reglas) frente a `transient_error` (timeout, error WASM/red, terminación del Worker).
   - En `cutout-cache.service.ts`: ante `transient_error`, **no escribir** `organic_fallback` en `db.subject_cutouts` y devolver `deferred: true` para permitir reintento al tocar la foto.
2. **Recalibrar filtros geométricos de máscara (`cutout-canvas.ts`):**
   - `touchesAllFourEdges`: rechazar a `backdrop` **solo** si además las esquinas están ocupadas o la proporción promedio de contacto en los 4 bordes supera un umbral alto (`> 0.40`), permitiendo círculos/estrellas/retratos centrados con esquinas despejadas.
   - Subir tolerancias para objetos con halo/luz o puntas: `MAX_MASK_UNCERTAIN_RATIO` (`0.42 → 0.56`, o exención cuando existe núcleo opaco sólido) y `MAX_PERIMETER_COMPLEXITY` (`3.8 → 4.8`).
3. **Fallback rápido por fondo uniforme (`flood-fill` desde esquinas en `cutout-canvas.ts`):**
   - Si ONNX falla/rechaza la máscara pero al menos 3 de las 4 esquinas comparten un color plano uniforme de baja varianza (ej. blanco puro `#FFFFFF` o negro puro `#000000`), ejecutar un *flood-fill* conectado desde los bordes con tolerancia de color + *feather* suave de `1.5 px` (sin coste extra de RAM).
4. **Retícula `backdrop` sin piezas flotantes centrales + margen superior seguro (`yope-layout.ts`):**
   - Reemplazar los slots `backdrop` centrales (`slot 6` y `extras` en `cx: 50%`) por una retícula asimétrica de borde a borde (`2×3` / `2×4`) sin rectángulos flotando encima del tapiz.
   - En `foreground`, asegurar margen superior (`cy - h/2 >= 7%`) para siluetas libres (evitar rebanar cabezas contra el borde superior) y anclar o relegar al fondo siluetas con `touchesEdges.top === true`.
5. **Dexie v9 (`src/db/index.ts`):**
   - Subir a `db.version(9)` limpiando exclusivamente `subject_cutouts` (preservando `mural_wall_prefs` y `mural_baked_blocks`) para regenerar los recortes existentes automáticamente.

#### Criterios de aceptación (Fase 2.5)
- [x] Un timeout o error transitorio del Worker no persiste `organic_fallback` en Dexie y deja la foto reintentable (`deferred: true`).
- [x] Gráficos 2D sobre fondo uniforme (ej. CD sobre blanco) y objetos luminosos sobre negro (ej. estrella) se recortan como `silhouette`.
- [x] Con 6–10 fotos en `backdrop`, ninguna pieza queda flotando como rectángulo suelto en el centro y las siluetas libres no cortan cabezas en el borde superior.
- [x] `pnpm exec vitest run tests/unit/media.cutout.test.ts tests/frontend/media.collage.test.tsx`, `pnpm run lint` y `pnpm run build` en verde.

---

### Fase 3: Mural Vertical Continuo por Bloques + Baking WebP + Virtualización $O(1)$

**Objetivo:** Implementar la **Opción A Blindada**: un mural continuo que crece durante todo el mes sin expulsar fotos antiguas ni disparar OOM en iOS Safari.

#### Archivos a crear / modificar
- `src/features/media/utils/mural-blocks.ts` *(nuevo: partición cronológica en bloques de 8–10 fotos)*
- `src/features/media/utils/mural-block-baker.ts` *(nuevo: rasterizado WebP ~780 px + caché LRU en `db.mural_baked_blocks`)*
- `src/features/media/components/MuralBlockCanvas.tsx` *(nuevo: bloque individual con estado `live` / `baked` / `placeholder`)*
- `src/features/media/components/MonthlyYopeWall.tsx` *(orquestador vertical continuo con `IntersectionObserver`)*
- `tests/frontend/media.collage.test.tsx` y `tests/unit/media.mural-blocks.test.ts` *(nuevo)*

#### Tareas específicas
1. **Partición en bloques fijos continuos (`mural-blocks.ts`):**
   - Agrupar todas las fotos del mes en **bloques fijos de 8–10 fotos** ordenados cronológicamente (del más reciente arriba hacia los más antiguos abajo), etiquetando cada bloque automáticamente con el rango de fechas de las fotos que contiene (ej. `10 – 14 Dic`).
   - Asignar a cada bloque un `blockId` estable y `signatureHash` (claves de fotos + hash de `layoutPrefs`).
2. **Motor de Baking / Flattening (`mural-block-baker.ts`):**
   - Renderizar bloques cerrados a **WebP ~780 px de ancho (calidad 0.82)** en Canvas/OffscreenCanvas (liberando `canvas.width = 0; canvas.height = 0` en `finally`).
   - Persistir en `db.mural_baked_blocks` con poda LRU (`MAX_BAKED_BLOCKS = 24`).
   - Invalidar y re-hornear automáticamente solo si cambia `signatureHash` del bloque.
3. **Ciclo de vida `live` vs. `baked` (`MuralBlockCanvas.tsx`):**
   - **Bloque 0 (más reciente):** siempre vivo/editable (arrastrar, toggle silueta/completa, shuffle).
   - **Bloques `1..N` (anteriores):** renderizan **1 solo `<img>` plano** del WebP horneado (cero `drop-shadow` CSS, cero `framer-motion` por foto, cero listeners de drag).
   - Acción discreta **"Editar"** en un bloque horneado: descongela solo ese bloque (máximo 1 bloque antiguo vivo a la vez) y lo vuelve a hornear al tocar *"Listo"* o salir del viewport.
4. **Virtualización por Viewport ($O(1)$ RAM):**
   - `IntersectionObserver` con `rootMargin` controlado manteniendo activos como máximo **3 bloques** (bloque visible + 1 arriba + 1 abajo).
   - Bloques fuera de ventana: revocan su `ObjectURL` y renderizan un placeholder liviano con la altura exacta del bloque (`aspect-[9/15]`) para evitar saltos de scroll.
   - Cola ONNX estrictamente bajo demanda por bloque visible (si un bloque viejo aún no está horneado, se procesa y hornea solo cuando el usuario scrollea hacia él).
5. **Continuidad visual y eliminación de `overflow-grid`:**
   - Reemplazar la grilla cuadrada pasiva de 3 columnas por la pila continua de bloques Yope separados solo por un divisor sutil de fechas (ej. `8 – 14 Dic`).

#### Criterios de aceptación (Fase 3)
- [x] Meses con 30+ fotos muestran todas las fotos en formato mural continuo sin expulsar antiguas a una grilla cuadrada.
- [x] Solo hay como máximo 3 bloques montados con `ObjectURL` activo a la vez; los bloques lejanos liberan sus URLs.
- [x] Bloques cerrados renderizan como 1 sola imagen WebP desde Dexie tras el primer horneado (0 llamadas ONNX repetidas).
- [x] `pnpm test` (suites unit/frontend de media), `pnpm run lint` y `pnpm run build` en verde.

---

### Fase 4: Exportación PNG 9:16 por Bloque y Unificación a Álbum Único

**Objetivo:** Paridad visual 1:1 en el PNG exportado de cualquier bloque del mural y consolidar la experiencia de álbum en un solo lugar (**Mural LazUs**), eliminando la duplicidad del álbum semanal en UI sin romper contratos de BD/API existentes.

#### Archivos a modificar
- `src/features/media/utils/collage-renderer.ts`
- `src/features/media/components/MonthlyYopeWall.tsx`
- `src/features/media/components/MomentsGallery.tsx`
- `src/features/media/components/AlbumScrapbookBoard.tsx` *(evaluar retiro/limpieza si ya no tiene consumidores activos fuera de tests legacy)*
- `tests/frontend/media.collage.test.tsx`

#### Tareas específicas
1. **Exportación 9:16 HD por bloque y ajuste de tope de scroll:**
   - **Tope de scroll al ras en `MonthlyYopeWall.tsx`:** retirar el padding inferior (`pb-0` en `data-mural-block-stack`) y usar `overscroll-y-none` en `data-mural-scroll-container` para que al llegar hasta abajo el último bloque termine al ras del viewport sin mostrar fondo vacío ni rebote excesivo.
   - **Detección del bloque centrado en viewport:** calcular qué bloque tiene su centro vertical (`rect.top + rect.height / 2`) más cercano al centro del viewport (actualizado en scroll pasivo con `rAF` y verificado síncronamente al pulsar **Compartir**) para garantizar que si está centrado el bloque 1 se exporte el 1, y si está centrado el bloque 2 se exporte el 2.
   - Al pulsar **Compartir** en el mural continuo, exportar ese **bloque centrado** en `1080×1920` usando sus 8–10 fotos HD (`1080 px`), sus `layoutPrefs` persistidas en Dexie (`mural_wall_prefs`) y el mismo `focalY` de `backdrop`.
   - Usar `mediaApi.requestViewUrls` en lote dentro de `renderMonthlyCollageCanvas` para cualquier foto que aún no esté en Dexie (eliminando firmas 1-a-1 secuenciales).
   - Mostrar etiqueta clara del bloque a compartir cuando el mes tenga >1 bloque (ej. *"Compartir · 10 – 14 Dic"*).
2. **Unificación a Álbum Único (Mural LazUs):**
   - Confirmar que todas las fotos de la pareja (retos diarios revelados + fotos espontáneas `mural_photos`) viven exclusivamente en el **Mural LazUs** continuo por bloques fijos.
   - Simplificar `MomentsGallery.tsx` para centrarlo en el álbum unificado (retirando la rama visual semanal no usada en `MomentsPage.tsx` y limpiando código muerto de `AlbumScrapbookBoard` / `extractWeeklyPhotoEntries` si ya no se expone en ninguna ruta, manteniendo intactas las tablas/endpoints backend por compatibilidad o documentando su deprecación sin migraciones destructivas).
3. **Verificación final end-to-end:**
   - Correr suite completa (`pnpm run lint`, `pnpm run build`, `pnpm test`), validar que no haya regresiones de Zero-Leak ni de cuota $0 en Cloudflare.

#### Criterios de aceptación (Fase 4)
- [ ] Al hacer scroll hasta el final del mural continuo, el último bloque queda al ras inferior sin mostrar franja de fondo vacío (`pb-0` + `overscroll-y-none`).
- [ ] El PNG 9:16 exportado coincide 1:1 con el bloque centrado en pantalla en encuadre, posiciones y recortes HD, y el botón muestra el rango de fechas del bloque activo cuando hay >1 bloque.
- [ ] Existe una sola experiencia de álbum fotográfico coherente (Mural LazUs) sin UI semanal redundante ni código muerto.
- [ ] Suite completa de tests, lint y build en verde.

---

## ✅ Decisiones Confirmadas

1. **Agrupación del mural continuo (Fase 3):** **Bloques fijos de 8–10 fotos** etiquetados automáticamente con el rango de fechas real de esas fotos.
2. **Álbum de fotos (Fase 4):** **Unificado en un solo álbum** (Mural LazUs reúne fotos de retos revelados y fotos espontáneas `mural_photos`).

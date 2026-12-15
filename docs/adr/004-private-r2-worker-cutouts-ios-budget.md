# ADR-004: Segmentación de siluetas en Web Worker + R2 privado con presupuesto de memoria para iOS

- **Estado:** Aceptado
- **Fecha:** 2026

## Contexto
El Mural Mensual estilo Yope recorta siluetas de sujetos en las fotos de la pareja para componer collages 9:16. Ejecutar inferencia ONNX/WASM en el hilo principal congela la UI móvil, alojar modelos públicos de ~75 MiB en el bundle rompe los límites de precache PWA y procesar decenas de fotos simultáneas provoca cierres por OOM en iOS Safari.

## Decisión
1. **Abstracción desacoplada:** Definir `SubjectCutoutProvider` (`extractSubjectCutout` / `extractSubjectCutoutOutcome`) para permitir migrar a APIs nativas (Apple Vision / ML Kit vía Capacitor) sin modificar el mural ni la caché, distinguiendo `silhouette`, `no_subject` y `transient_error` para no envenenar Dexie ante timeouts o fallos de Worker.
2. **Ejecución aislada, resolución dual y liberación rápida:** Correr `@imgly/background-removal` (`isnet_quint8`) en un **Web Worker dedicado** (`cutout.worker.ts`) con `OffscreenCanvas` a **`600 px`** de inferencia, cola estrictamente secuencial de 1 foto a la vez y auto-terminación tras **8 s** de inactividad (~80 MB liberados), componiendo la máscara limpia (componentes conexos `< 3%`, erosión `1 px`, descontaminación RGB, filtro geométrico + *flood-fill* para fondos uniformes) sobre la imagen HD de hasta **`1080 px`**.
3. **Pesos en R2 privado:** Servir los modelos desde `assets/segmentation/` vía `GET /api/assets/segmentation/:file` (autenticado, `immutable`, Edge Cache API y `CacheFirst` en `src/sw.ts`), excluyendo `ort*` del precache inicial.
4. **Presupuesto de memoria por bloques continuos:** Particionar el Mural LazUs en **bloques fijos cronológicos de 8–10 fotos** (`mural-blocks.ts`), hornear bloques cerrados a **1 imagen WebP (`~780 px @ 0.82`)** con poda LRU (`MAX_BAKED_BLOCKS = 24` en `mural-block-baker.ts`) y virtualizar el viewport a un máximo de **3 bloques activos** en memoria (`MonthlyYopeWall` / `MuralBlockCanvas`), con presupuesto adaptativo por bloque en dispositivos lentos (`8 s / 8 siluetas` en `cutout-budget.ts`) y caché LRU en Dexie v9 (`subject_cutouts`, `mural_wall_prefs`, `mural_baked_blocks`).

## Consecuencias
- **Positivas:** Experiencia fluida en iOS Safari y Android sin costos de GPU en servidor ni fugas de egress; degradación elegante a tarjetas rectangulares en paisajes o dispositivos con poca RAM.
- **Negativas / Trade-offs:** La primera ejecución del mes descarga los pesos ONNX una única vez (quedan cacheados en el Service Worker).

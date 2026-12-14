# ADR-004: Segmentación de siluetas en Web Worker + R2 privado con presupuesto de memoria para iOS

- **Estado:** Aceptado
- **Fecha:** 2026

## Contexto
El Mural Mensual estilo Yope recorta siluetas de sujetos en las fotos de la pareja para componer collages 9:16. Ejecutar inferencia ONNX/WASM en el hilo principal congela la UI móvil, alojar modelos públicos de ~75 MiB en el bundle rompe los límites de precache PWA y procesar decenas de fotos simultáneas provoca cierres por OOM en iOS Safari.

## Decisión
1. **Abstracción desacoplada:** Definir `SubjectCutoutProvider` (`extractSubjectCutout(blob): Promise<Blob | null>`) para permitir migrar a APIs nativas (Apple Vision / ML Kit vía Capacitor) sin modificar el mural ni la caché.
2. **Ejecución aislada y efímera:** Correr `@imgly/background-removal` (`isnet_quint8`) en un **Web Worker dedicado** (`cutout.worker.ts`) con `OffscreenCanvas`, cola estrictamente secuencial de 1 foto a la vez y auto-terminación tras 25 s de inactividad (~80 MB liberados).
3. **Pesos en R2 privado:** Servir los modelos desde `assets/segmentation/` vía `GET /api/assets/segmentation/:file` (autenticado, `immutable`, Edge Cache API y `CacheFirst` en `src/sw.ts`), excluyendo `ort*` del precache inicial.
4. **Presupuesto de memoria:** Limitar el collage y el recorte a las **14 fotos más recientes** del mes (el resto pasa a una grilla vertical lazy de 3 columnas), con presupuesto adaptativo en dispositivos lentos (`cutout-budget.ts`) y caché LRU en Dexie (`subject_cutouts`).

## Consecuencias
- **Positivas:** Experiencia fluida en iOS Safari y Android sin costos de GPU en servidor ni fugas de egress; degradación elegante a tarjetas rectangulares en paisajes o dispositivos con poca RAM.
- **Negativas / Trade-offs:** La primera ejecución del mes descarga los pesos ONNX una única vez (quedan cacheados en el Service Worker).

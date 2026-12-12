# Configuración de Cloudflare R2 para Producción (LazUs)

Este documento versiona la configuración de **Cloudflare R2 privado** requerida antes del primer despliegue en producción (`$0/mes` free tier, cero buckets públicos, cero proxy de subidas).

---

## 1. Política CORS del bucket `lazus-media` (4A.1)

El navegador sube fotos/audios/collages directamente a R2 con `PUT` prefirmado y descarga imágenes privadas en el Mural Mensual con `GET` (`mode: 'cors'`, `credentials: 'omit'`).

La política está versionada en [`docs/r2-cors.json`](./r2-cors.json). **Antes de aplicarla**, reemplaza `https://app.lazus.app` por el dominio final exacto de producción (sin `*` ni orígenes de desarrollo).

### Aplicar y verificar con Wrangler

```bash
# 1. Crear el bucket privado (si aún no existe)
pnpm exec wrangler r2 bucket create lazus-media

# 2. Aplicar la política CORS estricta
pnpm exec wrangler r2 bucket cors set lazus-media --file docs/r2-cors.json

# 3. Verificar la política aplicada
pnpm exec wrangler r2 bucket cors list lazus-media
```

> **Invariante de privacidad:** nunca habilitar acceso público (`r2.dev` ni custom domain público) sobre `lazus-media`. Todo acceso pasa por URLs prefirmadas de corta duración (`PUT <= 10 min`, `GET <= 15 min`) o rutas autenticadas del Worker.

---

## 2. Modelo de recorte ONNX (`@imgly/background-removal@1.7.0`) en R2 privado (4A.3 · Decisión D4)

### Medición real de tamaños (`resources.json` de `@imgly/background-removal-data@1.7.0`)

| Recurso | Tamaño total | Chunks | Tamaño máx. por chunk | Uso en LazUs |
| :--- | ---: | ---: | ---: | :--- |
| `/models/isnet_quint8` | **42.29 MiB** | 11 | 4.00 MiB | Sí (modelo cuantizado) |
| `/onnxruntime-web/ort-wasm-simd-threaded.wasm` | **11.27 MiB** | 3 | 4.00 MiB | Sí (CPU/WASM) |
| `/onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm` | **21.95 MiB** | 6 | 4.00 MiB | Sí (JSEP/WASM) |
| `/onnxruntime-web/ort-wasm-simd-threaded.mjs` | **0.02 MiB** | 1 | 0.02 MiB | Sí |
| `/onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs` | **0.05 MiB** | 1 | 0.05 MiB | Sí |
| `/models/isnet_fp16` *(no usado)* | 84.07 MiB | 22 | 4.00 MiB | Omitido |
| `/models/isnet` *(no usado)* | 167.99 MiB | 42 | 4.00 MiB | Omitido |

### Decisión arquitectónica (D4)
El conjunto mínimo necesario (`isnet_quint8` + runtimes WASM) pesa **~75.6 MiB** y el modelo supera por sí solo el tope de activos por archivo de Cloudflare Workers (~25 MiB). Por ello:

1. Los archivos se almacenan en **R2 privado** bajo el prefijo `assets/segmentation/`.
2. El Worker los sirve únicamente a sesiones autenticadas en `GET /api/assets/segmentation/:file` vía binding `MEDIA_BUCKET`, con:
   - `Cache-Control: private, max-age=31536000, immutable`
   - Edge Cache API (`caches.default`) tras pasar `authMiddleware`.
3. `WebSubjectCutoutProvider` configura `publicPath` apuntando a `${window.location.origin}/api/assets/segmentation/` con `fetchArgs: { credentials: 'same-origin' }`.
4. El Service Worker (`src/sw.ts`) cachea `/api/assets/segmentation/*` en **runtime** (estrategia CacheFirst, sin precachear al instalar la PWA), evitando descargas repetidas y lecturas redundantes a R2.

### Sincronizar el modelo hacia R2 (local dev o producción)

```bash
# Subir al binding R2 local de Wrangler (.wrangler/state) para pruebas en dev:
pnpm run segmentation:sync -- --local

# Subir al bucket R2 privado real de producción:
pnpm run segmentation:sync -- --remote
```

*(Si necesitas sobreescribir el origen del modelo en desarrollo local sin sincronizar el bucket local, puedes definir `VITE_SEGMENTATION_PUBLIC_PATH`.)*

---

## 3. Limpieza de objetos huérfanos en R2 (4B.2)

Los objetos subidos a `couples/<coupleId>/...` que nunca se registraron en PostgreSQL (por cierre de pestaña o error de red) se limpian automáticamente en el cron diario (`0 4 * * *` en `wrangler.jsonc` → `scheduledHandler` → `MediaService.cleanupOrphanedR2Objects`):

- Escanea únicamente el prefijo `couples/` (nunca toca `assets/segmentation/`).
- Respeta una **ventana de gracia de 24 horas** para no interferir con subidas en curso ni sincronización offline (Outbox).
- Cruza las claves candidatas contra `submissions`, `mural_photos`, `weekly_collages` y `monthly_collages` en PostgreSQL y borra solo las no referenciadas (máximo 200 objetos por ejecución para mantenerse en el tier $0).

> **Regla de ciclo de vida en R2:** no configures expiración automática sobre `couples/` (borraría recuerdos permanentes de las parejas). Si en el futuro agregas un prefijo temporal (p. ej. `tmp/`), puedes aplicar una regla de ciclo de vida de 24 h con `pnpm exec wrangler r2 bucket lifecycle add lazus-media expire-tmp --prefix tmp/ --expire-days 1`.


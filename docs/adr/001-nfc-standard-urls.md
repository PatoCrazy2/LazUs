# ADR-001: Interacciones NFC mediante URLs HTTPS estándar (sin Web NFC API)

- **Estado:** Aceptado
- **Fecha:** 2026

## Contexto
Las pulseras y tags físicos NFC son un pilar de la experiencia de LazUs (vinculación de pareja y envío de gestos de afecto). La Web NFC API (`NDEFReader`) solo existe en Chrome para Android y no tiene soporte en iOS Safari ni en PWAs instaladas en iOS.

## Decisión
Grabar únicamente **URLs HTTPS estándar** en los tags NFC (`/link/:tagId` y `/tap/:tagId`). El sistema operativo (iOS y Android) lee el tag de forma nativa en segundo plano y abre la PWA mediante *deep linking*, resuelto por TanStack Router y los endpoints de backend (`/api/couple/resolve/:identifier`).

## Consecuencias
- **Positivas:** 100% compatible con iPhone y Android sin instalar app nativa; cero permisos extra de navegador; auto-asignación JIT de pulseras vírgenes sin pre-registro manual.
- **Negativas / Trade-offs:** No se pueden escribir datos dinámicos en el tag desde el navegador; la identidad del tag es estática y toda la lógica de estado vive en PostgreSQL.

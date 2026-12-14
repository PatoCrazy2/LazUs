# ADR-002: Blind Reveal forzado en SQL y contrato Zero-Leak

- **Estado:** Aceptado
- **Fecha:** 2026

## Contexto
La mecánica central de LazUs es el *Blind Reveal*: ninguno de los dos miembros de la pareja debe poder ver la respuesta o foto del otro hasta que ambos hayan respondido la actividad del día. Filtrar o difuminar la respuesta únicamente en el frontend expone el contenido en las DevTools, en el payload JSON o en los frames WebSocket.

## Decisión
1. **Capa SQL/API:** Mientras `daily_activities.status !== 'revealed'`, las consultas omiten físicamente el texto, payload estructurado y `media_key` de la pareja. El endpoint `GET /api/activities/:id/results` responde `403` antes de la revelación.
2. **Capa Realtime & Push:** Todos los eventos WebSocket (`SafeRealtimeEventSchema.strict()`) y notificaciones Web Push (`SafePushPayloadSchema.strict()`) prohíben cualquier campo de contenido o clave de R2; solo transmiten señales de estado.
3. **Capa Media:** Las URLs firmadas de R2 se emiten por lote (`POST /api/media/view-urls`) verificando pertenencia de pareja y estado `revealed` por cada clave.

## Consecuencias
- **Positivas:** Garantía criptográfica y estructural de privacidad incluso frente a inspección de red o clientes modificados.
- **Negativas / Trade-offs:** Requiere que el cliente invalide y recargue el detalle al recibir `activity_ready_to_reveal` en lugar de recibir la respuesta embebida en el evento WebSocket.

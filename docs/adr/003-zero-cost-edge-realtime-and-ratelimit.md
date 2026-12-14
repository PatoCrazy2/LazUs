# ADR-003: Arquitectura Edge $0/mes (WebSocket Hibernation + Rate Limiting en PostgreSQL)

- **Estado:** Aceptado
- **Fecha:** 2026

## Contexto
LazUs requiere presencia en tiempo real, notificaciones instantáneas de emparejamiento/afecto, consistencia fuerte *read-after-write* y protección anti-abuso (login, resolución de tags, subidas a R2), manteniendo los costos de infraestructura en el tier gratuito ($0/mes) de Cloudflare y Neon.

## Decisión
1. **Realtime:** Usar **Cloudflare Durable Objects** (1 instancia por `couple_id` y salas efímeras `user:<userId>` para espera de vinculación) con la **WebSocket Hibernation API** (`acceptWebSocket`, `serializeAttachment`, `setWebSocketAutoResponse('ping', 'pong')`), evitando consumo de CPU/memoria en reposo y eliminando el polling contra Neon.
2. **Rate Limiting sin Redis:** Implementar `consumeRateLimit` de forma atómica en PostgreSQL (`INSERT ... ON CONFLICT DO UPDATE ... RETURNING` sobre `login_attempts`), reutilizando la misma tabla purgada diariamente por el Cron Trigger (`0 4 * * *`), incluyendo idempotencia del aviso diario de las 09:00 locales.
3. **Hyperdrive sin query cache:** Operar Cloudflare Hyperdrive con `--caching-disabled true` y `Cache-Control: no-store` en `/api/*` para evitar lecturas obsoletas tras mutaciones críticas (pairing, reveal).

## Consecuencias
- **Positivas:** $0/mes en producción con latencia baja, cero servicios externos adicionales (sin Redis/Upstash) y alta consistencia transaccional.
- **Negativas / Trade-offs:** El rate limiting consume una consulta ligera a PostgreSQL por petición protegida; si el tráfico creciera masivamente, podrá migrarse a Cloudflare Rate Limiting / KV manteniendo la misma interfaz `consumeRateLimit`.

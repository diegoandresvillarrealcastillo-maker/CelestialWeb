# ADR 0004: Entornos y staging

Estado: aceptada · Fecha: 2026-12-03

## Contexto

Hoy hay un solo entorno real (Vercel, Render y Supabase de producción) y el desarrollo local. Todo lo que no se puede probar con una base desechable se prueba en producción.

## Decisión

- Un entorno de staging con su propio proyecto de Supabase, su propio servicio en Render y los despliegues de vista previa de Vercel apuntando a esa API. Datos ficticios, nunca copias de producción.
- Una matriz de variables por entorno en el README, con una columna que diga cuáles son secretos distintos entre staging y producción.
- Migraciones: primero en staging, después en producción, con la secuencia de release que ya describe el README.

## Qué falta decidir

- Cuántos proyectos de Supabase y servicios de Render permiten los planes gratuitos actuales: hay que comprobarlo antes de crear nada.
- Si el costo de mantener un segundo entorno compensa mientras el volumen de pedidos sea bajo.

## Aprobación y estado

Quien administra las cuentas aprobó el entorno de staging el 2026-12-03 y habilitó una organización de Supabase con cupo para crearlo.

- Creado: proyecto de Supabase `celestialweb-staging` (plan gratuito), con esquema y catálogo verificados contra el repo. Detalles en `docs/STAGING.md`.
- Sin crear: el servicio de Render y las variables Preview de Vercel. Necesitan secretos y cuentas que debe aportar quien las administra; los pasos están en `docs/STAGING.md`.
- Cualquier recurso que tenga costo se confirma antes de crearlo.

# Hoja de ruta

Estado a 2026-12-03. El flujo de trabajo está en `docs/WORKFLOW.md` y las decisiones técnicas en `docs/adr/`.

## Decisiones tomadas por quien administra la tienda

- **Pagos:** no habrá pasarela. El cliente transfiere, carga el comprobante y eso avisa al administrador, que aprueba el pago o contacta al cliente si ve algo irregular. No se integra Wompi, PayU ni similares.
- **Pedidos reales:** todavía no ha entrado ninguno. Por eso no hay pedidos que migrar ni datos de clientes que proteger de un cambio de esquema, pero tampoco hay evidencia de uso real del flujo (ver el bug de checkout del Ciclo 1).
- **Dominio:** se usará `vsdc.app`, administrado con Cloudflare. Se deja para el final (Ciclo 5).
- **Staging:** aprobado (ADR 0004). La base de datos está creada; faltan Render y Vercel (`docs/STAGING.md`).
- **Estilo:** CSS propio. No se introduce Tailwind.

## Ciclos

**Ciclo 0, base de calidad. Terminado.** Pruebas de integración con el rol de producción, e2e con Playwright, contratos compartidos, panel dividido por pestañas, CI y documentación.

**Ciclo 1, estabilizar. Casi terminado.**
- Hecho: el checkout fallaba para cualquier invitado con el rol de producción (`FOR SHARE`); un error de una conexión inactiva tumbaba la API; volver a correr el seed revertía las ediciones del panel. Cada uno tiene su prueba.
- Staging: la base de Supabase ya existe y está verificada contra el repo. Faltan el servicio de Render y las variables Preview de Vercel, que dependen de secretos de quien administra las cuentas (`docs/STAGING.md`).

**Ciclo 2, pedidos y pagos.**
- Al cargar un comprobante, avisar al administrador. Hoy el panel solo detecta pedidos nuevos cada 30 segundos y no distingue "comprobante recién subido".
- Flujo de revisión: aprobar el pago, rechazarlo con motivo, o dejar constancia de que se contactó al cliente.
- Marcar un reembolso pendiente cuando se cancela un pedido con pago ya verificado.
- Revisar el caso del pedido que se pierde al abrir otra pestaña: la confirmación con su token vive en `sessionStorage`, que es por pestaña. Falta comprobar con qué otra vía puede el cliente volver a su pedido.

**Ciclo 3, panel de administración.** Mejoras de uso diario del panel, a definir con quien usa el panel después del Ciclo 2.

**Ciclo 4, tienda y conversión.**
- Confirmar con quien lleva el negocio las afirmaciones del producto ("libre de parafina" frente a "cera 100% vegetal") antes de publicarlas.
- Reemplazar las fotos que parecen generadas por fotos reales.
- Enlazar la tienda desde la bio de Instagram.
- Volver a mirar si el e2e debe correr contra un build de producción en lugar de `next dev`.

**Ciclo 5, dominio `vsdc.app`.** DNS en Cloudflare apuntando a Vercel y a la API, redirecciones desde el dominio actual, actualizar `WEB_ORIGIN` y `PUBLIC_API_URL`, cookies y CORS, y probar el flujo completo antes de cambiar el tráfico.

## Pendiente de decidir

- **Migración 006 en Supabase.** Falla al aplicarse sobre una base nueva porque un rol sin superusuario no puede ejecutar `ALTER ROLE … NOSUPERUSER` en PostgreSQL 16 o posterior. Propuesta y alternativa en `docs/STAGING.md`.
- **Dónde corre la API.** Mantener Express en Render (plan gratuito, que se duerme) o mover los endpoints a Route Handlers de Next en Vercel. Afecta al Ciclo 2, porque el aviso de comprobante conviene que no dependa de una API dormida.

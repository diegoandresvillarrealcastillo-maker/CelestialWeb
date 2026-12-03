# ADR 0003: Pila desechable para las pruebas e2e

Estado: aceptada · Fecha: 2026-12-03

## Contexto

Los flujos que más importan (un invitado que compra, la administradora que confirma el envío) cruzan la web, la API y la base de datos. Probar cada pieza por separado no detecta que el panel dejó de entender a la API, ni que un cambio de estilos escondió un botón.

## Decisión

- `scripts/e2e-stack.ts` crea una base temporal (migrada y sembrada), aprovisiona una administradora con contraseña real, arranca la API y `next dev`, y lo borra todo al recibir SIGTERM. Playwright lo lanza como su `webServer`.
- Dos specs en `e2e/`: la compra de un invitado y el recorrido del panel (resumen, productos, pedidos, pagos, categorías y promociones, incluido el estado que debe sobrevivir al cambiar de pestaña).
- `@playwright/test` va fijado a 1.63.0, la versión que coincide con el Chromium ya instalado en el entorno de desarrollo.
- Puertos 3100 y 4100 para no chocar con el desarrollo normal.

## Consecuencias

- La API del e2e se conecta como dueño de la base, porque con el rol de producción el checkout falla hoy (ver ADR 0001). Está marcado con `TODO(cycle-1)` en `scripts/e2e-stack.ts`.
- Se usa `next dev` y no un build de producción. Un build exigiría tener la API y la base listas antes de compilar, porque la portada se prerenderiza con datos de la API. Conviene revisarlo en el Ciclo 4.
- La subida de comprobantes no se prueba en e2e (no hay almacenamiento real); la cubren las pruebas de integración con `fetch` simulado.

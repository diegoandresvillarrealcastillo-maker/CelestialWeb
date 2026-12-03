# ADR 0002: Contratos compartidos en `shared/`, inferidos de zod

Estado: aceptada · Fecha: 2026-12-03

## Contexto

La tienda y el panel tenían copias escritas a mano de lo que devuelve la API (`CreatedOrder`, `Order`, `Product`, `Category`, `Promotion`, `Overview`, `PaymentSettings`), cinco copias de la expresión regular de UUID y dos de `formatCop` y `stableJson`. Nada impedía que el servidor cambiara una forma y el panel se rompiera sin avisar.

## Decisión

- `shared/schemas.ts` define con zod lo que la API acepta y lo que devuelve. Los tipos del navegador salen de ahí con `import type`, así que no añaden nada al bundle (comprobado importando un esquema como valor a propósito: ahí sí aparece zod).
- `tests/integration/contracts.test.ts` valida la salida real de los servicios contra los esquemas de respuesta, después de pasarla por JSON como viaja. Los objetos no son estrictos: el servidor puede añadir campos, no quitarlos ni cambiarles el tipo.
- `shared/uuid.ts`, `shared/format.ts` y `shared/stable-json.ts` reemplazan las copias.
- Los archivos de `shared/` solo importan `zod`. El servidor usa resolución NodeNext (imports con `.js`) y Turbopack no resuelve `.js` hacia `.ts`, así que un import entre archivos compartidos rompería el build de uno de los dos.
- `Dockerfile.api` copia `shared/`.

## Consecuencias

- Cambiar una respuesta obliga a tocar su esquema y deja un fallo visible en CI si se olvida.
- Para validar una respuesta en el navegador habría que importar el esquema como valor y aceptar el peso de zod. Hoy no se hace.
- `AuthService` y la sesión (`User` en `account-panel.tsx`) todavía no tienen esquema de respuesta.

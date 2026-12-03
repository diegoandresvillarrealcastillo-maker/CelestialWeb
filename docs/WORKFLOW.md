# Cómo trabajamos en este repo

Este documento describe el flujo que seguimos para cambiar Celestial sin romper lo que ya funciona. Las decisiones técnicas detrás están en `docs/adr/`.

## Ciclos

El trabajo se reparte en ciclos pequeños, cada uno con un objetivo que se pueda verificar:

0. Base de calidad (pruebas, contratos, CI, documentación). Sin cambios funcionales.
1. Estabilizar: un test que falla por cada bug conocido, y luego el arreglo.
2. Pedidos y pagos.
3. Panel de administración.
4. Tienda y conversión.
5. Dominio propio.

Reglas:

- Una rama por ciclo. Se integra cuando el ciclo cumple su definición de hecho, no antes.
- Commits pequeños y con un solo propósito, con el motivo en el mensaje y no solo el qué. Un refactor y un cambio de comportamiento nunca van en el mismo commit.
- Un bug se arregla en dos pasos: primero una prueba que falla por la causa real, después el cambio que la pone en verde.
- Nada de arreglos que callen un síntoma. Si una prueba falla, se entiende por qué antes de tocar el código.

## Definición de hecho

Un cambio está terminado cuando, en la rama:

- `npm run typecheck` y `npm run lint` pasan.
- `npm test`, `npm run test:integration` y, si toca un flujo de compra o del panel, `npm run test:e2e` pasan.
- `npm run build` y `npm run build:api` pasan.
- Hay una prueba que habría fallado antes del cambio.
- Los documentos afectados (README, SECURITY, ARCHITECTURE, ADR) dicen lo que el código hace ahora.

El CI repite todo esto en cada push (`security.yml` y `tests.yml`).

## Capas de pruebas

| Capa | Comando | Qué cubre |
| --- | --- | --- |
| Unitarias | `npm test` | Seguridad HTTP, criptografía y SQL, sin servicios externos |
| Integración | `npm run test:integration` | Los servicios de pedidos y administración contra PostgreSQL real, con el mismo rol restringido de producción, más el contrato de respuestas |
| End to end | `npm run test:e2e` | Compra de un invitado y recorrido del panel en Chromium, sobre una base, una API y una web desechables |

Integración y e2e necesitan un PostgreSQL local con un superusuario y la variable `TEST_DATABASE_URL`, por ejemplo:

```bash
export TEST_DATABASE_URL=postgres://usuario:clave@localhost:5432/postgres
npm run test:integration
npm run test:e2e
```

Cada archivo de integración crea su propia base temporal, la migra y la siembra con el mismo código del despliegue, y la borra al terminar. El arnés se niega a correr contra un host que no sea local, para que nadie apunte esto a Supabase por accidente.

La primera vez que corras e2e en tu máquina necesitas el navegador: `npx playwright install chromium`.

## Bugs conocidos y `it.fails`

Cuando una prueba descubre un bug que no toca arreglar en ese momento, se deja escrita con `it.fails` y un comentario que dice qué pasa y en qué ciclo se arregla. La prueba pasa mientras el bug exista y se pone roja cuando alguien lo arregle, que es la señal para quitar el `.fails` y retirar el rodeo asociado. Hoy no hay ninguno pendiente: los tres que salieron al construir el arnés se corrigieron en el Ciclo 1 (checkout con el rol de producción, error del pool, seed que pisaba ediciones).

## Contratos compartidos

`shared/` contiene lo que web y API deben entender igual: los esquemas de zod de peticiones y respuestas, el formato de pesos, la comparación de UUID y el JSON estable. Dos reglas:

- Los archivos de `shared/` solo importan `zod`. El servidor resuelve imports relativos con `.js` explícito y el bundler de Next no resuelve `.js` hacia `.ts`, así que un import entre archivos compartidos rompería uno de los dos.
- El navegador importa solo tipos (`import type`). Si un componente importa un esquema como valor, `zod` entra al bundle, y debe ser una decisión consciente.

Si cambias lo que un servicio devuelve, `tests/integration/contracts.test.ts` te dice qué esquema actualizar.

## Base de datos

- Una migración aplicada nunca se edita: se añade otra.
- Toda tabla nueva con datos de la aplicación activa RLS. La prueba `harness.test.ts` falla si falta, salvo que la tabla figure como excepción con motivo.
- Los servicios se prueban siempre con el rol restringido. El pool de dueño solo sirve para preparar datos y revisar resultados.

# ADR 0001: Pruebas de integración contra PostgreSQL real y rol restringido

Estado: aceptada · Fecha: 2026-12-03

## Contexto

La seguridad de pedidos de invitado, el estado de los pedidos y la auditoría dependen de políticas RLS, de `set_config` por transacción y de restricciones de la base de datos. Las 39 pruebas unitarias existentes usaban mocks, así que nada comprobaba esa capa. En producción la API solo arranca con un rol que no es dueño de las tablas, no es superusuario y no tiene `BYPASSRLS`; un entorno de pruebas que use otro rol no prueba lo que corre en producción.

## Decisión

- Cada archivo de integración crea una base temporal, la migra con `scripts/lib/migrate.ts` y la siembra con `scripts/lib/seed.ts`, el mismo código del despliegue.
- Los servicios bajo prueba se conectan con `celestial_it_app`, un rol `LOGIN` que hereda de `celestial_app`. El pool de dueño queda para preparar y revisar datos.
- Una prueba del propio arnés comprueba que el rol no puede saltarse RLS y que cada tabla tiene RLS o es una excepción justificada.
- El arnés rechaza hosts que no sean locales salvo `ALLOW_REMOTE_TEST_DATABASE=true`.
- El CI usa un contenedor `postgres:16`.

## Consecuencias

- Al construirlo salió un bug real: `SELECT ... FOR SHARE` sobre `products` devuelve cero filas con el rol de producción, porque PostgreSQL aplica las políticas de UPDATE a las filas bloqueadas. Se dejó fijado con `it.fails` hasta el Ciclo 1.
- Las pruebas necesitan un PostgreSQL local y son más lentas que las unitarias, aunque la suite completa sigue en segundos.
- Mientras ese bug existió, las pruebas que crean pedidos usaron el pool de dueño como rodeo. Las lecturas, los comprobantes y el panel siempre corrieron con el rol restringido.

## Actualización (Ciclo 1)

El bug está corregido: `create()` ya no bloquea las filas de `products` (los precios se copian a `order_items`, así que una edición posterior equivale a que el pedido se hubiera hecho un instante antes). El rodeo desapareció y todos los servicios se prueban con el rol restringido. Dos pruebas lo protegen: una crea un pedido de invitado con ese rol y otra comprueba que el rol del arnés pasa `assertProductionDatabaseSecurity` mientras el pool de dueño lo rechaza.

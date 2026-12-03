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

- Al construirlo salió un bug real: `SELECT ... FOR SHARE` sobre `products` devuelve cero filas con el rol de producción, porque PostgreSQL aplica las políticas de UPDATE a las filas bloqueadas. Está fijado con `it.fails` y se arregla en el Ciclo 1.
- Las pruebas necesitan un PostgreSQL local y son más lentas que las unitarias, aunque la suite completa sigue en segundos.
- Mientras ese bug exista, las pruebas que crean pedidos lo hacen con el pool de dueño (marcado con `TODO(cycle-1)`). Las lecturas, los comprobantes y el panel sí corren con el rol restringido.

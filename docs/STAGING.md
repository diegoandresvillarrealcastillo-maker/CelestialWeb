# Staging

Estado a 2026-12-03. La decisión está en `docs/adr/0004-entornos-y-staging.md`. Todo lo de este documento usa datos ficticios; nunca se copia nada de producción.

## Lo que ya existe

**Base de datos.** Proyecto de Supabase `celestialweb-staging`, organización Vsd2.0 (plan gratuito), región us-west-1.

- Tiene las 14 migraciones aplicadas y registradas en `schema_migrations`, igual que lo hace `scripts/lib/migrate.ts`, así que `npm run db:migrate` contra esta base no volverá a aplicarlas.
- Tiene el catálogo de 22 productos con sus categorías y 24 imágenes.
- Existe el rol `celestial_app` (sin login, sin superusuario, sin `BYPASSRLS`).
- Se verificó contra una base local migrada con el runner del repo: coinciden columnas, políticas, restricciones, índices, RLS, triggers, funciones y los permisos de `celestial_app`, y el catálogo coincide fila por fila.
- El asesor de seguridad de Supabase solo marca cuatro avisos, ninguno de RLS: tres funciones sin `search_path` fijo (`set_updated_at`, `app_user_id`, `app_is_admin`) y `citext` instalado en `public`.

**Una diferencia con el repo.** La migración 006 incluye `ALTER ROLE celestial_app NOSUPERUSER NOBYPASSRLS`. En PostgreSQL 16 o posterior, un rol que no es superusuario (como `postgres` en Supabase) no puede ejecutar esa sentencia ni siquiera sobre un rol que ya es `NOSUPERUSER`: falla con `permission denied to alter role`. Por eso `npm run db:migrate` no funciona contra una base de Supabase nueva. En staging se aplicó la 006 sin esa línea, y es equivalente porque el `CREATE ROLE` anterior ya crea el rol con esos mismos atributos (se comprobó después en la base). En CI pasa porque el usuario de pruebas es superusuario. Ver "Pendiente de decidir".

## Lo que falta, y por qué lo haces tú

Todo lo que sigue implica secretos o cuentas que no deben pasar por mí.

1. **Rol de login para la API.** En el SQL Editor de Supabase de `celestialweb-staging`, con una contraseña larga que elijas tú:

   ```sql
   CREATE ROLE celestial_staging_app LOGIN PASSWORD '<contraseña larga>'
     NOSUPERUSER NOBYPASSRLS IN ROLE celestial_app;
   ```

   Esta sentencia se probó con un rol desechable y funciona con el usuario `postgres` de Supabase.

2. **Cadena de conexión.** En el dashboard (botón Connect) copia la del Session pooler y cambia el usuario por `celestial_staging_app.<ref del proyecto>`. La conexión directa suele ser solo IPv6 y puede no funcionar desde Render. Usa `DATABASE_SSL=true`.

3. **Dos administradores ficticios.** La API en modo producción arranca solo con exactamente 2 administradores y ningún otro usuario (`EXPECTED_ADMIN_COUNT` solo acepta 2). Desde tu máquina, con la cadena del usuario `postgres` de Supabase como `DATABASE_URL`, ejecuta dos veces `npm run admin:provision` con `ADMIN_EMAIL`, `ADMIN_FULL_NAME` y `ADMIN_PASSWORD` distintos (la contraseña pide 12 caracteres, mayúscula, minúscula, número y símbolo).

4. **Servicio nuevo en Render** (plan gratuito, separado del de producción). Variables, según el README:
   `NODE_ENV=production`, `DATABASE_URL` (paso 2), `DATABASE_SSL=true`, `WEB_ORIGIN` (el origen HTTPS de Vercel que uses para staging), `PUBLIC_API_URL` (la URL HTTPS del propio servicio), `TRUST_PROXY=true`, `IP_HASH_SECRET`, `ORDER_TOKEN_SECRET` y `HEALTHCHECK_SECRET` (tres secretos distintos de producción, de 32 caracteres o más), `SUPABASE_URL=https://igspkvoxspfbcvdbuklg.supabase.co`, `SUPABASE_SERVICE_ROLE_KEY` (del dashboard; la herramienta que uso no la entrega) y `WHATSAPP_NUMBER` con un número de prueba.
   En modo producción la API también exige `EMAIL_PROVIDER_URL`, `EMAIL_PROVIDER_API_KEY` y `EMAIL_FROM`. Para staging sirven valores ficticios con formato válido, porque la única persona que recibe correos de restablecimiento es un administrador ficticio.
   Los buckets de Storage no hay que crearlos: la API los crea en la primera subida.

5. **Vercel.** El proyecto `celestial-web` solo tiene variables de Production. Para las vistas previas hay que añadir variables de entorno Preview: `NEXT_PUBLIC_API_URL` con la URL del servicio de staging de Render, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_WHATSAPP_NUMBER` y `PUBLIC_API_URL`. Sin ellas, una vista previa apunta a `http://localhost:4000` y no puede hablar con ninguna API. Puedo configurarlas yo en cuanto exista la URL de Render. Las vistas previas están detrás del login de Vercel (protección SSO), lo cual conviene para staging.

## Pendiente de decidir

- **La migración 006 y Supabase.** Opción recomendada: cambiar el `ALTER ROLE` de la 006 por un bloque que solo se ejecute si el rol existente tiene `SUPERUSER` o `BYPASSRLS`. En cualquier base donde la 006 ya corrió el resultado es el mismo, y en una base nueva de Supabase deja de fallar. Rompe la regla de no editar migraciones aplicadas, aunque el runner no valida checksums, así que no afecta a bases existentes. Acompañaría el cambio con una prueba de integración que migre con un rol no superusuario con `CREATEROLE`, que es lo que habría detectado el problema. Alternativa: no tocar nada y documentar que las bases nuevas necesitan ese rodeo.

# Guía inicial — SaaS multi-tenant de encuestas NFC

> **Objetivo:** levantar un MVP donde cada negocio tenga su cuenta, configure formularios, reciba respuestas desde enlaces NFC y consulte estadísticas y análisis de sentimiento.
>
> **Stack:** Next.js (App Router) + TypeScript + Tailwind CSS · pnpm · PostgreSQL 17 · Prisma ORM 7.10.1 · Docker Compose. shadcn/ui se evaluará al construir el panel.
>
> Actualizada: **14 de diciembre de 2026**. Comandos pensados para macOS/Linux o terminal compatible con Bash; en Windows puede usarse WSL.

## 1. Arquitectura y decisiones iniciales

```text
Cliente ──▶ Next.js (puerto 3000)
            Páginas · Route Handlers · lógica de negocio del servidor
                              │
                              ▼
             PostgreSQL 17 independiente, vía Prisma
```

**Separación de responsabilidades:** Next.js sirve la interfaz y sus Route Handlers ofrecen la API en el mismo origen. El acceso a datos está en el servidor mediante Prisma; PostgreSQL es un servicio independiente. La página principal consulta la sesión y requiere la base. Registro, inicio de sesión, selección del negocio activo, permisos básicos y consulta/edición del nombre ya existen; formularios, NFC y respuestas siguen pendientes.

**Multi-tenancy recomendado para el MVP:** una sola base y esquema PostgreSQL, con tablas compartidas y columna `tenantId`. Es más barato y sencillo de operar inicialmente que una base de datos por tenant, pero **exige controles de aislamiento** estrictos en la API.

## 2. Requisitos y estructura

Instala **Node.js 24 LTS**, **pnpm 11.25.0** y Docker Compose. Desde la raíz del proyecto:

```bash
pnpm install
cp -n .env.example .env
docker compose up -d
pnpm db:generate
pnpm db:deploy
pnpm dev
```

`cp -n` deja intacto un `.env` local que ya exista. Abre `http://localhost:3000` con PostgreSQL disponible; el endpoint `http://localhost:3000/api/v1/health` devuelve HTTP `200` y `{"status":"ok"}` aun sin conexión a la base. `APP_ORIGIN` debe indicar el origen público al desplegar detrás de un proxy. Para validación ejecuta `pnpm lint`, `pnpm build` y `pnpm db:test`; después de compilar, `pnpm start` inicia el servidor de producción.

```text
encuestas-nfc/
├── prisma/              # Esquema y migraciones
├── src/app/             # App Router, páginas y API
├── src/lib/             # Lógica del servidor y módulos compartidos
├── tests/               # Pruebas automatizadas
├── scripts/             # Utilidades de pruebas
├── compose.yaml
└── package.json
```

La aplicación incluye cuentas, encuestas, enlaces NFC/QR y el panel de resultados. La preparación del piloto sigue pendiente.

## 3. Estilos

Tailwind está instalado. La paleta compartida está en `src/app/palette.css` y se utiliza desde los estilos globales y las clases semánticas de Tailwind.

## 4. PostgreSQL local con Docker

El archivo [`compose.yaml`](./compose.yaml) levanta `postgres:17-alpine`, una base local persistente y una comprobación de disponibilidad. PostgreSQL escucha únicamente en `127.0.0.1:15432` para no ocupar el puerto 5432. La base principal es `encuestas_nfc`; las credenciales de desarrollo están en [`.env.example`](./.env.example).

```bash
docker compose up -d
docker compose ps
```

Para integración, crea una base separada una sola vez por volumen:

```bash
docker compose exec postgres createdb -U encuestas_nfc encuestas_nfc_test
```

Los datos sobreviven a reinicios de Compose. Las credenciales del archivo de ejemplo son solo para desarrollo; usa credenciales y copias de seguridad apropiadas al desplegar un servicio.

## 5. Prisma ORM 7 y configuración del servidor

El proyecto fija `prisma`, `@prisma/client` y `@prisma/adapter-pg` en la misma versión `7.10.1`, junto con el driver `pg`. La configuración está en `prisma.config.ts`; su URL proviene de `DATABASE_URL` en `.env`. El esquema no contiene credenciales y `.env` está excluido del control de versiones. No uses el prefijo `NEXT_PUBLIC_` para variables de base de datos.

El proveedor `prisma-client` genera el cliente en `src/generated/prisma`. `src/lib/prisma.ts` expone `getPrismaClient()`, un cliente lazy con el adaptador PostgreSQL y el marcador `server-only`. Importar el módulo no abre una conexión. `getPrismaClient()` necesita `DATABASE_URL`; la conexión se abre al consultar la base. Las rutas actuales de bienvenida y salud no importan ni consultan Prisma.

```bash
pnpm db:generate
```

La generación, `pnpm dev` y `pnpm build` funcionan sin conexión a PostgreSQL. El cliente generado no se guarda en Git.

## 6. Esquema multi-tenant y migraciones

La fuente de verdad del esquema es [`prisma/schema.prisma`](./prisma/schema.prisma). Los modelos actuales son:

| Modelo | Datos principales |
| --- | --- |
| `Tenant` | Nombre y slug globalmente único del negocio |
| `User` | Email único y hash de contraseña |
| `Membership` | Relación única por usuario y tenant, con rol `OWNER`, `ADMIN` o `VIEWER` |
| `Form` | Slug por tenant, título, estado, definición JSON editable y marcas de tiempo |
| `FormVersion` | Snapshot JSON y número único dentro de su formulario |
| `NfcTag` | Token único, estado activo y formulario al que pertenece |
| `Response` | Respuestas JSON, tenant/formulario, versión contestada y etiqueta NFC opcional |

Las preguntas editables se guardan en `Form.draftDefinition`. Al publicar en un hito futuro, el servidor deberá guardar el contenido en una fila nueva de `FormVersion`; modificar el borrador no cambia el snapshot existente. La aplicación todavía no incorpora publicación ni escritura de respuestas.

Las siguientes claves compuestas hacen que PostgreSQL también valide la pertenencia entre filas:

- `NfcTag(tenantId, formId)` y `Response(tenantId, formId)` referencian `Form(tenantId, id)`, por lo que una etiqueta o respuesta no puede cruzar de tenant o formulario.
- `FormVersion` tiene unicidad por `(formId, versionNumber)` y `(formId, id)`.
- `Response(formId, versionId)` referencia `(formId, id)` en `FormVersion`, así no puede guardar una versión de otro formulario.
- `Response(tenantId, formId, tagId)` referencia `NfcTag(tenantId, formId, id)`. Como `tagId` es opcional, se aceptan respuestas sin etiqueta.
- Las relaciones entre formulario, versión, etiqueta y respuesta usan `ON DELETE RESTRICT`; una versión que tenga respuestas no se puede borrar.

La migración inicial está versionada en [`prisma/migrations/20261214000000_init/migration.sql`](./prisma/migrations/20261214000000_init/migration.sql). Para aplicar migraciones registradas en un entorno, usa:

```bash
pnpm db:deploy
```

Para cambiar el esquema durante el desarrollo, genera y aplica una migración nueva:

```bash
pnpm exec prisma --config prisma.config.ts migrate dev --name nombre_del_cambio
```

En producción usa `pnpm db:deploy`; no uses `migrate dev`. Las pruebas de integración se ejecutan con `pnpm db:test`, que requiere una `TEST_DATABASE_URL` dedicada y aplica allí las migraciones antes de probar las restricciones. El comando comprueba que no apunte a la misma base que `DATABASE_URL`, incluso si una URL local usa `localhost` y la otra `127.0.0.1`.

## 7. Conectar Prisma con Next.js

El cliente compartido ya existe en `src/lib/prisma.ts` y se crea de forma lazy con el adaptador PostgreSQL. Las futuras páginas de servidor y Route Handlers pueden llamar `getPrismaClient()`; no pases credenciales, el cliente de base de datos ni datos sensibles a componentes cliente. La validación, autorización y operaciones de negocio todavía pertenecen a hitos posteriores.

El arranque actual utiliza un solo proceso:

```bash
pnpm dev   # bienvenida y /api/v1/health en http://localhost:3000
```

## 8. Autenticación, permisos y aislamiento

Flujo de cuentas implementado: **registrarse → crear tenant y Membership con rol OWNER → iniciar sesión → seleccionar el tenant activo**. Cada sesión guarda su propio `activeTenantId`, que puede ser nulo y tiene una relación `ON DELETE SET NULL` con `Tenant`. La selección no se asigna automáticamente. La interfaz permite elegir entre las membresías vigentes de la cuenta; si no hay membresías, muestra ese estado. Si se elimina la membresía activa, el servidor limpia la selección y solicita elegir un negocio disponible.

- Las contraseñas se guardan con Argon2id; el correo se recorta y normaliza a minúsculas.
- La sesión usa un token opaco, guarda solo su hash SHA-256 y vence a los siete días. Logout revoca el token. La cookie es `HttpOnly`, `SameSite=Lax` y `Secure` en producción.
- Registro, login y logout comparan el encabezado `Origin` con el origen de la aplicación. `APP_ORIGIN` configura el origen canónico detrás de un proxy. El límite de intentos persistido en PostgreSQL se aplica por correo normalizado; no se usa una IP sin proxy de confianza configurado.
- El token de sesión opaco identifica la sesión, **pero no autoriza por sí mismo a consultar un tenant**: comprueba la sesión vigente y `Membership` para el tenant seleccionado en cada request. `OWNER`, `ADMIN` y `VIEWER` tienen permisos diferentes.
- `GET /api/v1/me/tenants` lista las membresías propias. `PATCH /api/v1/me/tenant` selecciona un tenant de esa lista o acepta `{"tenantId":null}` para limpiar la selección; exige sesión vigente, membresía y mismo origen.
- `GET /api/v1/tenant` devuelve el negocio activo y rol para los tres roles. `PATCH /api/v1/tenant` permite actualizar su nombre a `OWNER` y `ADMIN`; `VIEWER` recibe HTTP `403`. Los dos endpoints resuelven el negocio mediante sesión y membresía; el cuerpo no decide qué tenant se consulta o modifica.
- Todas las consultas administrativas deben filtrarse por el `tenantId` **verificado desde la sesión**, no por un identificador confiado al cliente.

Ejemplo de consulta que sí respeta el tenant:

```ts
const forms = await getPrismaClient().form.findMany({
  where: { tenantId: authenticatedTenantId },
  orderBy: { createdAt: 'desc' },
});
```

En actualizaciones/borrados utiliza condiciones que incluyan **ambos** `id` y `tenantId` (`updateMany`, `deleteMany` o claves compuestas). En rutas públicas de encuesta, resuelve el tenant **en el servidor** usando `NfcTag.token`; jamás aceptes `tenantId` del cuerpo como fuente de autorización.

## 9. Módulos y API REST inicial

Organiza la lógica del servidor en `src/lib` por dominios como `auth`, `tenants`, `forms`, `nfc-tags`, `responses`, `analytics` y `ai`. Los Route Handlers expondrán HTTP, mientras que las páginas de servidor podrán leer desde esos mismos módulos y las mutaciones internas podrán utilizar Server Actions. La validación y los permisos deben compartirse entre los puntos de entrada. Endpoints implementados y propuestos:

| Método | Endpoint | Acción | Acceso |
|---|---|---|---|
| POST | `/api/v1/auth/register` | Crear usuario y tenant inicial | Público, limitado |
| POST | `/api/v1/auth/login` | Iniciar sesión | Público, limitado |
| POST | `/api/v1/auth/logout` | Cerrar sesión | Autenticado |
| GET | `/api/v1/me/tenants` | Listar negocios del usuario | Autenticado |
| PATCH | `/api/v1/me/tenant` | Seleccionar o limpiar el negocio activo | Autenticado, miembro; mismo origen |
| GET | `/api/v1/tenant` | Consultar nombre, slug y rol del negocio activo | Miembro |
| PATCH | `/api/v1/tenant` | Cambiar el nombre del negocio activo | OWNER / ADMIN; mismo origen |
| GET/POST | `/api/v1/tenant/forms` | Listar/crear formularios | Miembro / Admin |
| PUT | `/api/v1/tenant/forms/:formId` | Editar configuración en borrador | Admin |
| POST | `/api/v1/tenant/forms/:formId/publish` | Crear versión publicada | Admin |
| POST | `/api/v1/tenant/nfc-tags` | Vincular token NFC a formulario | Admin |
| GET | `/api/v1/public/tags/:token` | Obtener encuesta publicada | Público |
| POST | `/api/v1/public/tags/:token/responses` | Enviar respuestas | Público, limitado |
| GET | `/api/v1/tenant/analytics/summary` | KPIs agregados | Miembro |
| GET | `/api/v1/tenant/analytics/sentiment` | Distribución de sentimiento | Miembro |

Antes de publicar una nueva versión, valida y normaliza los tipos de preguntas. Para evitar ambigüedad, cada respuesta debe almacenar el `versionId` de la definición que respondió.

### Flujo NFC de extremo a extremo

1. El negocio crea un formulario y lo **publica**.
2. El backend genera un token aleatorio y un enlace `https://tu-dominio.com/s/t/{token}`.
3. Graba ese enlace en una etiqueta NFC; idealmente ofrece un **QR equivalente** para teléfonos sin NFC.
4. El cliente abre la URL y la página de servidor de Next.js consulta la versión publicada mediante el módulo de negocio del servidor y muestra el formulario.
5. El servidor de Next.js valida límites, versión publicada, preguntas y opciones; registra la respuesta y asocia el tenant **derivado del token**.
6. El dashboard muestra estadísticas agregadas; la IA puede procesar comentarios en segundo plano más adelante.

## 10. Dashboard y configuración del tenant

**Rutas propuestas:**

- `/app/dashboard`: cantidad de respuestas, satisfacción media, distribución de calificaciones, tendencia por fechas.
- `/app/dashboard/forms`: listado, editor de preguntas, vista previa, publicar/versionar, activar/desactivar.
- `/app/dashboard/nfc`: enlaces, tags vinculados y QR para cada formulario.
- `/app/dashboard/analytics`: filtros por formulario y fecha, gráficos, sentimiento e indicadores.
- `/app/dashboard/settings`: nombre/logo del negocio, miembros/roles, idioma, configuración general y privacidad.

**Editor de formularios MVP:** tipos `RATING`, `SCALE`, `TEXT`, `SINGLE_CHOICE` y `YES_NO`; soporta reordenamiento, obligatoriedad, opciones, validaciones y previsualización móvil. Comienza con un editor basado en un arreglo de preguntas; deja la lógica condicional avanzada para otra fase.

**KPIs iniciales sin IA:** total de respuestas, promedio de satisfacción, distribución 1–5, tasa de recomendación/NPS cuando proceda, intención declarada de regreso y evolución por período. Usa consultas agregadas e índices en `(tenantId, formId, submittedAt)`; pagina las respuestas detalladas.

## 11. Análisis de datos con IA (módulo opcional)

**Categorías de sentimiento** (las etiquetas internas se traducen en la UI):

| Valor interno | Etiqueta visible |
|---|---|
| `HAPPY` | Cliente feliz |
| `DISAPPOINTED` | Cliente decepcionado |
| `SAD` | Cliente triste |
| `FURIOUS` | Cliente muy enojado / enojadísimo |
| `INDIFFERENT` | Cliente indiferente / no le importa |

Los cinco estados son una **taxonomía de producto**, no emociones objetivamente demostrables. Un cliente puede estar satisfecho y triste a la vez, o escribir con sarcasmo. Agrega nivel de confianza y permite `sin suficiente evidencia` en la lógica de presentación cuando un comentario no permita clasificarse.

**Pipeline simple:** guardar respuesta → registrar análisis pendiente → llamar a proveedor de IA → validar **JSON estructurado** con un esquema → guardar en `ResponseAnalysis` → actualizar dashboard. El análisis puede comenzar síncrono para pruebas, pero en producción conviene usar una cola/worker con reintentos, idempotencia y límites de costos.

Salida orientativa del analizador:

```json
{
  "sentiment": "DISAPPOINTED",
  "confidence": 0.82,
  "summary": "Buena atención, pero tiempos de espera largos",
  "topics": ["atención", "tiempo de espera"],
  "returnIntent": "LOW",
  "reviewIntent": "UNKNOWN"
}
```

**Diferencia crítica entre intención y probabilidad:**

- **¿Volverá?** Al principio informa **intención declarada de regresar**, basada en la pregunta 0–10 de la encuesta; no muestres `80 % de probabilidad real de volver` sin datos de visitas posteriores para calibrar un modelo.
- **¿Dejará una review?** El sentimiento no prueba que publique una reseña. Pregunta por la **intención** o mide posteriormente reseñas reales vinculadas de manera lícita; sin esas etiquetas, marca el dato como estimación exploratoria o desconocido.
- **Sentimiento:** es clasificación automática aproximada, auditada con muestras de respuestas humanas. Nunca afirmes que describe con certeza una emoción.
- **Privacidad/costo:** anonimiza comentarios, informa a los usuarios del análisis con terceros cuando corresponda, establece retención y evita enviar datos personales innecesarios a la IA. Crea una política por tenant para activar/desactivar el módulo.

**Recomendación:** inicia con IA solo para categorizar comentarios y detectar problemas recurrentes. Los indicadores numéricos iniciales deben venir de las preguntas contestadas; predicción probabilística real es una fase posterior.

## 12. Orden de implementación: del esqueleto al MVP

**Fase 1 — Entorno, datos y cuentas iniciales (parcialmente implementada).** Repositorio, Next.js, Docker PostgreSQL, Prisma, migraciones y health check `/api/v1/health`; registro, membresías, login, sesiones, selección del tenant y permisos básicos están implementados. El panel y el aislamiento entre negocios cuentan con pruebas automatizadas. shadcn/ui no está incorporado.

**Fase 2 — SaaS.** Selección del tenant, autorización por membresía, roles y pruebas para evitar acceso entre tenants.

**Fase 3 — Formularios + NFC (completada).** El editor, la publicación versionada, los tokens y QR, la encuesta pública y la persistencia están implementados. La suite automatizada cubre el aislamiento, las versiones y los límites de envío.

**Fase 4 — Dashboard.** Métricas SQL sin IA, filtros, gráficos, estados vacíos, paginación y ajustes del negocio.

**Fase 5 — IA y producto comercial.** Sentimiento, resúmenes por tema, límites por plan, facturación, colas y observabilidad. Solo después evaluar predicciones calibradas.

### Checklist mínimo antes de invitar a un negocio piloto

- [ ] Usuario de **Tenant A** no puede leer, modificar ni exportar datos de **Tenant B** (tests e2e).
- [ ] Los formularios publicados conservan una **versión histórica inmutable**.
- [ ] El `tenantId` de las respuestas públicas se resuelve por token y se verifican las relaciones entre formulario, versión y tag.
- [ ] Endpoints públicos tienen rate limiting, validación, tamaño máximo de texto y mitigación de spam.
- [ ] No se exponen secretos, JWT ni credenciales PostgreSQL al cliente Next.js.
- [ ] Hay respaldo y restauración de PostgreSQL probados, HTTPS, logs y métricas de errores.
- [ ] El manejo de respuestas incluye aviso de privacidad, consentimiento cuando aplique y políticas de retención/borrado.
- [ ] La IA es opcional, con costos controlados y sin prometer probabilidades no validadas.

## 13. Referencias oficiales

- [Next.js: create-next-app](https://nextjs.org/docs/app/api-reference/cli/create-next-app)
- [shadcn/ui para Next.js](https://ui.shadcn.com/docs/installation/next)
- [Next.js: Route Handlers](https://nextjs.org/docs/app/api-reference/file-conventions/route)
- [Prisma ORM v7: configuración](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference)
- [Prisma ORM v7: PostgreSQL y driver adapter](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql)

---

**Siguiente hito:** preparar el piloto, el despliegue HTTPS, los respaldos y la validación con negocios.

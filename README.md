# Encuestas NFC

Encuestas NFC permite a cada negocio crear y publicar encuestas, compartirlas por NFC o código QR y recibir respuestas. El panel permite consultar resultados y métricas.

## Primeros pasos

La aplicación Next.js incluye cuentas y selección de negocio, el editor de encuestas, publicación versionada, gestión de etiquetas NFC/QR, el formulario público en `/s/t/{token}` y el panel de resultados en `/app/dashboard`. `/dashboard` redirige al panel nuevo. PostgreSQL 17, Prisma ORM 7 y las migraciones multi-tenant están configurados para desarrollo local. Usa Node.js 24 LTS y pnpm 11.25.0. Desde la raíz:

```bash
pnpm install
cp -n .env.example .env
docker compose up -d
pnpm db:generate
pnpm db:deploy
pnpm dev
```

`cp -n` deja intacto un `.env` local que ya exista. Compose enlaza PostgreSQL solo a `127.0.0.1:15432` y conserva los datos en un volumen. Las credenciales de `.env.example` son únicamente para desarrollo local.

La [página principal](http://localhost:3000), [registro](http://localhost:3000/registro) e [inicio de sesión](http://localhost:3000/iniciar-sesion) están en español. La landing ofrece acceso al registro y login, y muestra un enlace al panel cuando existe una sesión válida. El panel protegido está en `/app/dashboard`; `/app/business` permite seleccionar o editar el negocio activo. La página principal evita consultar PostgreSQL si no hay cookie de sesión; valida la sesión en la base cuando recibe una cookie. El [estado de salud](http://localhost:3000/api/v1/health) sigue funcionando sin conexión a la base y devuelve HTTP `200` con `{"status":"ok"}`.

Para habilitar verificación de correo y recuperación de contraseña, configura `APP_ORIGIN`, `RESEND_API_KEY` y un `EMAIL_FROM` verificado por Resend. `APP_ORIGIN` debe ser el origen HTTPS público en producción. Para passkeys, configura además `PASSKEY_RP_ID` con el hostname de la app o su dominio padre. Fija el dominio de producción antes de que las personas registren passkeys; las credenciales creadas para otro dominio no se trasladan.

Las encuestas públicas requieren `SURVEY_SNAPSHOT_SECRET`, una clave aleatoria de al menos 32 bytes. Genérala con `openssl rand -base64 32` y configura el mismo valor en todas las instancias de la app. No hay un valor predeterminado: sin la clave, las rutas públicas de encuesta responden HTTP `503`. Rellena la variable en `.env` local y configúrala como secreto en producción; no la compartas en el repositorio.

Para crear una migración nueva durante el desarrollo usa `pnpm db:migrate --name nombre_del_cambio`; para aplicar migraciones ya versionadas usa `pnpm db:deploy`. Para pruebas automatizadas, crea una vez la base separada con `docker compose exec postgres createdb -U encuestas_nfc encuestas_nfc_test` y ejecuta `pnpm db:test`. El comando usa `TEST_DATABASE_URL`, falla si apunta a la misma base que `DATABASE_URL` y ejecuta pruebas de validación y de integración de rutas. Para validar el código ejecuta `pnpm lint` y `pnpm build`. `pnpm start` inicia la aplicación compilada.

## Alcance y calendario del piloto

El piloto planeado cubre el recorrido completo. La fase actual permite crear y publicar una encuesta, compartir su enlace por NFC o QR y recibir respuestas; el panel permite consultarlas y filtrarlas. La estimación parte de una persona desarrolladora a tiempo completo, uno o dos negocios piloto, interfaz en español y revisiones oportunas en cada hito.

| Hito | Entregable | Jornadas |
| --- | --- | ---: |
| Arranque | Guía, bienvenida y API base | 1–2 |
| Datos | PostgreSQL local en Docker, Prisma y primera migración | 3–4 |
| Cuentas | Registro, acceso, membresías, roles y aislamiento entre negocios | 5–7 |
| Encuestas y NFC | Editor básico, publicación versionada, enlaces y QR, encuesta móvil y recepción de respuestas | 9–12 |
| Panel | Respuestas, métricas de satisfacción y recomendación, y filtros por formulario y fecha | 5–7 |
| Preparación del piloto | HTTPS, límites de envío, privacidad, respaldos, despliegue y correcciones | 5–8 |
| **Total estimado** | **Piloto funcional** | **28–40** |

## Encuestas, publicación y etiquetas

Las rutas administrativas requieren sesión y un negocio seleccionado. `OWNER` y `ADMIN` pueden crear, editar, publicar y gestionar etiquetas; `VIEWER` puede consultar formularios y etiquetas, pero no modificarlos. Las mutaciones administrativas validan `Origin` contra el origen de la aplicación.

| Método | Ruta | Uso |
| --- | --- | --- |
| GET / POST | `/api/v1/tenant/forms` | Listar o crear formularios en borrador |
| GET / PUT | `/api/v1/tenant/forms/{formId}` | Consultar o actualizar el borrador |
| POST | `/api/v1/tenant/forms/{formId}/publish` | Publicar una versión validada |
| POST | `/api/v1/tenant/forms/{formId}/activate` | Elegir la encuesta publicada que abrirán las etiquetas del negocio |
| GET / POST | `/api/v1/tenant/nfc-tags` | Listar o vincular una etiqueta a un formulario publicado |
| PATCH | `/api/v1/tenant/nfc-tags/{tagId}` | Activar o desactivar una etiqueta |
| GET | `/api/v1/public/tags/{token}` | Obtener la encuesta publicada y su versión actual |
| POST | `/api/v1/public/tags/{token}/responses` | Validar y guardar una respuesta pública |

La definición admite `RATING` (1–5), `SCALE` (enteros 0–10), `TEXT` (hasta 2.000 caracteres), `SINGLE_CHOICE` (2–10 opciones al publicar) y `YES_NO`. Un borrador puede estar vacío; para publicar necesita título y al menos una pregunta con etiquetas válidas. El límite es 20 preguntas, 160 caracteres para el título y 500 para descripción y agradecimiento.

Cada publicación guarda un snapshot inmutable. Publicar la misma definición conserva la versión existente; una distinta crea la siguiente. El primer formulario publicado queda activo automáticamente; `OWNER` o `ADMIN` puede elegir otro publicado con la ruta de activación. Las etiquetas resuelven la encuesta activa del negocio y conservan su formulario de origen y su estado de pausa. Las respuestas guardan el formulario y la versión que la persona vio, junto con la etiqueta de origen.

Al abrir una etiqueta activa, la API entrega la versión más reciente de la encuesta activa y un `snapshotToken` firmado con HMAC que vence en una hora. El envío público requiere ese comprobante, `versionId` y respuestas. El servidor permite terminar una encuesta abierta aunque el negocio active otra; devuelve HTTP `409` con `VERSION_CHANGED` si se volvió a publicar la encuesta que se estaba respondiendo.

Las etiquetas usan tokens aleatorios de 32 bytes. La API entrega la URL canónica `/s/t/{token}` y un QR SVG generado localmente; el panel permite copiar el enlace y descargar el QR. En producción, `APP_ORIGIN` es obligatorio y debe ser HTTPS; en desarrollo, sin esa variable, se usa el origen del request. El límite público es de 300 respuestas por etiqueta cada 15 minutos, persistido en PostgreSQL y sin confiar en `X-Forwarded-For` o `X-Real-IP`.

El total incluye el arranque y equivale a **unas 6–8 semanas de trabajo**. Se cuenta desde el inicio del desarrollo, con disponibilidad para revisar cada entrega. El análisis de sentimiento con IA, la facturación y las predicciones se estimarán por separado para una fase posterior.

## Responsables, dependencias y presupuesto

| Responsable | Entrega o decisión |
| --- | --- |
| Responsable del producto | Aprobar el alcance, identificar los negocios piloto, preparar una encuesta de ejemplo y validar cada hito |
| Desarrollo | Implementar y verificar cada hito, actualizar la estimación si cambia el alcance y preparar el entorno piloto |
| Negocios piloto | Probar la encuesta en sus teléfonos y validar que sus respuestas aparecen en el panel |

- **Desarrollo.** Presupuestar `28–40 jornadas × tarifa diaria acordada`. La tarifa y el monto quedan por definir.
- **Operación.** Cotizar registro del dominio, alojamiento de la aplicación Next.js, PostgreSQL y almacenamiento de respaldos según el volumen del piloto.
- **Etiquetas.** Cotizar las unidades NFC que requiera cada negocio y acordar quién las comprará, grabará y distribuirá. Definir el dominio HTTPS antes de grabar las etiquetas que se usarán en el piloto.
- **Datos.** Acordar quién aprueba el aviso de privacidad y los plazos de retención y borrado antes de recopilar respuestas reales.

## Cuentas y sesiones

El registro usa `POST /api/v1/auth/register` para enviar un enlace de verificación. La cuenta, el negocio y la membresía inicial `OWNER` se crean en una transacción únicamente cuando la persona completa el enlace y establece una contraseña. Los tokens se guardan como hashes, vencen a las 24 horas y solo se consumen mediante `POST /api/v1/auth/verification/complete`; abrir el enlace no los consume. `POST /api/v1/auth/verification/resend` permite solicitar otro enlace. Las contraseñas usan Argon2id y el correo se normaliza con espacios recortados y minúsculas.

El acceso conserva contraseña mediante `POST /api/v1/auth/login` y también ofrece passkeys. La gestión de passkeys está en `/app/seguridad`; requiere correo verificado y confirmar la contraseña actual. Los desafíos WebAuthn vencen en cinco minutos y se verifican contra el origen y el RP ID configurados. `POST /api/v1/auth/logout` revoca la sesión actual.

La recuperación usa `POST /api/v1/auth/password-reset` y `POST /api/v1/auth/password-reset/complete`. La respuesta de solicitud es genérica exista o no la cuenta; los enlaces vencen en una hora, solo se consumen mediante `POST`, y al cambiar la contraseña se revocan las sesiones. Para una cuenta creada antes de esta migración, el enlace de verificación también permite establecer la contraseña nueva.

Al desplegar la migración de verificación y passkeys, todas las cuentas existentes quedarán sin verificar, se borrarán sus hashes de contraseña y se revocarán sus sesiones. Cada persona tendrá que verificar su correo y crear una contraseña nueva antes de entrar. La migración debe aplicarse como parte del despliegue previsto; no se aplicó a la base de desarrollo de esta implementación.

Las sesiones usan tokens aleatorios opacos: PostgreSQL conserva solo su hash SHA-256 y cada sesión vence siete días después de su creación, sin renovación automática. La cookie es `HttpOnly`, `SameSite=Lax` y `Secure` en producción. Las mutaciones de autenticación comprueban `Origin`; `APP_ORIGIN` debe contener el origen público de la aplicación al desplegar detrás de un proxy. Los límites compartidos en PostgreSQL se aplican por correo o sesión preautenticada, según el flujo. No se usan direcciones IP porque este entorno aún no configura un proxy de confianza.

Cada sesión conserva su negocio activo y la cuenta debe seleccionarlo explícitamente después de iniciar sesión. `GET /api/v1/me/tenants` lista únicamente las membresías de esa cuenta. `PATCH /api/v1/me/tenant` selecciona un negocio al que pertenece o limpia la selección con `{"tenantId":null}`; comprueba `Origin` y no acepta negocios sin membresía vigente. Sin selección, las rutas de negocio responden HTTP `409` con `TENANT_NOT_SELECTED`.

`GET /api/v1/tenant` consulta el negocio activo y su rol. `PATCH /api/v1/tenant` cambia el nombre solo para `OWNER` o `ADMIN`; `VIEWER` puede consultar, pero no modificar. Ambas rutas obtienen el negocio desde la sesión y vuelven a comprobar sesión y membresía en el servidor; no reciben un `tenantId` como autorización. Las mutaciones comparan `Origin`. Si se elimina la membresía del negocio activo, la selección se limpia y la persona debe elegir otro negocio. La interfaz muestra el estado sin membresías y permite elegir uno cuando está disponible.

Para validar el registro, verificación de correo, recuperación, passkeys, acceso, selección, roles, logout, transacciones, aislamiento, validación de encuestas, publicación versionada, respuestas y límites persistidos ejecuta `pnpm db:test` con la base de pruebas dedicada. La suite incluye aislamiento entre negocios y pruebas del panel.

## Decisiones técnicas del hito de datos

La [guía técnica](./guia-inicial-saas-encuestas-nfc.md) describe la arquitectura y los módulos previstos. Next.js aloja la lógica del servidor, Prisma accede a PostgreSQL mediante `@prisma/adapter-pg` y el cliente compartido está limitado al servidor en `src/lib/prisma.ts`. El esquema y la primera migración están en `prisma/`.

1. **Borradores e historial.** `Form.draftDefinition` guarda la definición editable; `FormVersion` guarda snapshots numerados por formulario. Cada respuesta conserva el formulario y la versión a la que contestó.
2. **Aislamiento relacional.** Las claves compuestas exigen que etiquetas y respuestas usen el formulario del tenant indicado, que la versión pertenezca a ese formulario y que una etiqueta opcional coincida con ambos. Las respuestas pueden existir sin etiqueta y una versión con respuestas no se puede borrar.
3. **Migraciones locales y despliegue.** `pnpm db:migrate` usa `prisma migrate dev`; `pnpm db:deploy` aplica las migraciones existentes sin generarlas. El primer SQL se guarda en `prisma/migrations/`.

El hito de datos entrega persistencia y restricciones de esquema. Cuentas, selección de negocio, permisos, editor, publicación versionada, etiquetas y recepción de respuestas están implementados y cuentan con validación automatizada. La preparación del piloto sigue pendiente.

## Criterios de aceptación

- **Arranque.** La aplicación compila, la ruta `/` muestra la bienvenida y el endpoint de salud devuelve el estado acordado.
- **Datos.** PostgreSQL local conserva sus datos; Prisma aplica la primera migración y las pruebas verifican claves compuestas, respuestas con o sin etiqueta, versionado e impedimento de borrar versiones con respuestas.
- **Cuentas.** El registro verifica el correo antes de crear usuario, negocio y membresía `OWNER`; las pruebas cubren Argon2id, tokens de un solo uso, recuperación con revocación de sesiones, login con contraseña y passkey, cookie y expiración de sesión, errores genéricos, validación de origen, logout, límites compartidos, selección de negocio y denegación de escrituras a `VIEWER`.
- **Flujo de encuestas.** Un negocio publica una encuesta. Una persona abre el enlace desde una etiqueta NFC o su QR y envía una respuesta. Consultar respuestas desde el panel está disponible.
- **Aislamiento e historial.** Las pruebas automatizadas verifican que dos negocios solo pueden acceder a sus propios datos y que publicar una versión nueva conserva las respuestas y su versión original.
- **Operación piloto.** El entorno usa HTTPS, limita los envíos públicos, tiene un aviso de privacidad y cuenta con un respaldo cuya restauración ya fue verificada.

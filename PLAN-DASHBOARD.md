# Dashboard de resultados por negocio

**Estado:** implementado y validado automáticamente. [Tracker del piloto](./TRACKER.md)

## Base completada

1. PostgreSQL, Prisma y migraciones multi-tenant.
2. Registro, sesiones, permisos y selección del negocio activo.
3. Encuestas versionadas y recepción de respuestas por NFC o QR.

## Alcance

- **Resumen.** Total de respuestas y tendencia diaria, con tabla accesible de los datos. Promedio y distribución por pregunta de satisfacción; NPS por pregunta de recomendación de 0 a 10. Usar «Sin datos» cuando falten respuestas válidas para una métrica.
- **Filtros.** Formulario y rango de fechas persistidos en la URL. Por defecto, los últimos 30 días, incluido hoy, en `America/Guatemala`. Ambos días incluidos; los mismos filtros se aplican al resumen y a la lista. El rango máximo es de 3.661 días para acotar la serie diaria; los rangos inválidos muestran un error.
- **Resultados.** 25 respuestas por página, ordenadas por fecha e identificador descendentes. El detalle conserva el título, las preguntas, las opciones y las respuestas de la versión exacta que recibió la persona. Al volver se mantienen filtros y página.

## Acceso y cálculo

- Abrir `/app/dashboard` para el negocio activo de la sesión. Permitir la consulta a `OWNER`, `ADMIN` y `VIEWER`. Verificar la membresía en el servidor y limitar cada consulta, incluido el detalle de una respuesta, al negocio autorizado.
- Calcular las métricas en el servidor de Next.js, con agregación parametrizada en PostgreSQL. Agrupar por formulario, identificador de pregunta, métrica y escala; combinar solo versiones compatibles. No mezclar preguntas diferentes aunque compartan escala. Las omisiones no forman parte del denominador.
- Satisfacción: promedio y distribución por valor. NPS: porcentaje de promotores (9–10) menos porcentaje de detractores (0–6); las respuestas 7–8 son pasivas.
- Consultas: `GET /api/v1/tenant/results` y `GET /api/v1/tenant/results/[responseId]`. Cada solicitud verifica sesión, negocio activo y membresía. Formularios y respuestas ajenos devuelven 404.
- No incluye exportaciones ni IA. No requirió migraciones ni dependencias adicionales.

## Criterios de entrega

- [x] Dos negocios pueden consultar sus propios resultados y no pueden acceder al resumen, la lista ni el detalle del otro al cambiar la URL.
- [x] Las métricas coinciden con un conjunto de respuestas conocido y los filtros se aplican tanto al resumen como a la paginación.
- [x] Los períodos vacíos muestran «Sin datos», las escalas diferentes se calculan por separado y una respuesta anterior a una republicación conserva su versión original.

## Validación

El 15 de diciembre de 2026 pasaron `pnpm lint`, `pnpm build` y `pnpm db:test` (37 pruebas). La suite usa una base de datos dedicada y cubre aislamiento entre dos negocios, permisos, filtros, límites de fechas en Guatemala, paginación, cálculos, preguntas independientes, versiones e historial.

No se realizó QA manual ni se abrió un navegador. La verificación visual y de interacción queda a cargo del desarrollador.

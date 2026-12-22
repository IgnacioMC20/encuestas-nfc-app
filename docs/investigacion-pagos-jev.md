# Investigación de pagos y clasificación con Jev

Revisión de fuentes públicas oficiales realizada el 20 de diciembre de 2026. Las tarifas cambian y pueden depender del comercio, el medio de pago, el país y un acuerdo privado. La comparación no es una cotización ni una recomendación contractual.

## Comparación para una suscripción SaaS en Guatemala

| Proveedor | Información pública comprobada | Límites para comparar |
| --- | --- | --- |
| Recurrente | Para una cuenta comercial, tarjeta en quetzales: 4.5% + Q2 por pago exitoso; API, webhooks y Sandbox sin costo adicional. Publica sin mensualidad ni costo de implementación. | La tarifa publicada incluye IVA. La retención de IVA del comercio es aparte. Cuotas, POS y otros medios tienen tarifas distintas. |
| BAC Credomatic | El tarifario oficial disponible lista E-Commerce: activación Q1,600, Q400 mensuales, Q1.20 por transacción por 3DS y Q1 por transacción con marcas no certificadas. “API Token Xpress Pago” figura con Q960 de integración única. | El documento no publica una tasa porcentual de descuento del comercio para tarjetas; estos cargos fijos no bastan para calcular el costo total. Solicitar propuesta, requisitos, procesamiento recurrente y contrato de webhooks por escrito. |
| Pagadito | La página oficial de cargos indica que la comisión de procesamiento se fija individualmente durante la validación del comercio. La página oficial “¿Qué es Pagadito?” también publica 5% + US$0.25 + IVA local. | Las páginas oficiales no coinciden en presentar esa cifra como tarifa universal. Tomar la evaluación individual vigente como condición y pedir una cotización escrita. El cargo de afiliación de US$1 también aparece en la página de cargos. |
| Paddle | Publica 5% + US$0.50 por transacción Checkout, sin cuota mensual. Incluye pagos, suscripciones y gestión fiscal como Merchant of Record. | Para transacciones menores de US$10, Paddle pide consultar precio personalizado. Su página de países describe ventas a compradores; no confirma por sí sola que una entidad guatemalteca pueda completar onboarding y recibir payouts. |
| Stripe | Guatemala no aparece en la lista actual de países/regiones donde se puede abrir Stripe Payments. Stripe sí publica 2.9% + US$0.30 para tarjetas domésticas de EE. UU. | La tasa de EE. UU. no aplica como cotización para Guatemala. La tarifa de una cuenta en otro país dependería de que el negocio pueda cumplir los requisitos y de las tarifas de ese país. |

Fuentes: [tarifas comerciales de Recurrente](https://ayuda.recurrente.com/es/p/cual-es-el-costo-de-usar-mi-cuenta-comercial-en-recurrente), [API y Sandbox de Recurrente](https://www.recurrente.com/desarrolladores), [tarifario de BAC para comercios afiliados](https://www.baccredomatic.com/sites/default/files/2026-02/GTM%20_TARIFARIO_COMERCIOS_ASOCIADOS.pdf), [cargos de Pagadito](https://www.pagadito.com/contenido/CARGOS), [página de Pagadito con su tarifa pública](https://pagoseguro.pagadito.com/que-es-pagadito/), [precios de Paddle](https://www.paddle.com/pricing), [países de venta de Paddle](https://developer.paddle.com/concepts/sell/supported-countries-locales/), [disponibilidad de Stripe](https://stripe.com/global), [precios de Stripe](https://stripe.com/pricing?locale=en-US).

## Contratos de eventos de Recurrente

La guía vigente distingue los pagos unificados `intent.*` de los eventos de suscripción `subscription.*`. Para una cuenta nueva, los escenarios publicados son:

| Escenario | Eventos principales | Estado observable documentado |
| --- | --- | --- |
| Cobro inicial | `intent.succeeded` y `subscription.create` | checkout pagado, suscripción activa |
| Renovación cobrada | `intent.succeeded` con `billing_reason: "subscription_cycle"` | nueva factura pagada y nuevo período |
| Renovación rechazada | `intent.failed` y `subscription.past_due` | atraso y reintentos según la configuración de la cuenta |
| Recuperación | `intent.succeeded` | pago del período y vuelta a activa |
| Cancelación | `subscription.cancel` | cancelada, sin cobros futuros |

No se debe deducir una renovación solo porque el evento tenga `subscription.id`: también hay cargos extra y prorrateos. Los reintentos de suscripción dependen de la cuenta y pueden terminar en cancelación, pausa o estado impago. Los reintentos de entrega de webhook son otro calendario.

La simulación local en [`recurrente-contract.test.ts`](../tests/simulations/recurrente-contract.test.ts) cubre la secuencia anterior en una proyección TypeScript deliberadamente pequeña. Incluye deduplicación por ID de evento, aislamiento por Sandbox y suscripción, separación entre `subscription_cycle` y cargos adicionales, recuperación tras rechazo, y una entrega de éxito retrasada después de cancelar. No usa el esquema JSON completo de Recurrente, no verifica firmas, no crea checkouts, no consulta APIs y no forma parte de un endpoint productivo. La guía real recomienda validar la firma, deduplicar por `eventId` y comprobar `data.sandbox_id`; la integración deberá hacer eso con el contrato exacto de la versión de webhook configurada.

Fuentes: [webhooks y catálogo de eventos](https://docs.recurrente.com/guias-espanol/comenzar/webhooks), [secuencia de Sandboxes y Test Clocks](https://docs.recurrente.com/guias-espanol/guias/sandboxes-y-test-clocks), [cómo identificar una renovación](https://docs.recurrente.com/guias-espanol/guias/opciones-de-facturacion-para-suscripciones).

## Fixtures de Jev

El SDK JavaScript/TypeScript oficial de TypeSafe es `@typesafe-ai/sdk`. La guía actual indica Node.js 22 o superior, `TypeSafeClient`, `systemOne` y respuestas tipadas inferidas a partir de preguntas como `choice`, `score` y `noul`. El código de la versión 0.7.0 permite inyectar `fetch` en `TypeSafeClient`; eso sirve para pruebas con fetch mock sin usar el servicio remoto.

El fixture de [`jev-contract.test.ts`](../tests/simulations/jev-contract.test.ts) usa estado ficticio y un fetch mock que responde desde una URL `.invalid`. Sus respuestas imitan la forma pública de `systemOne` para categoría, prioridad y revisión humana. Los casos de baja confianza/ambiguos, 429, cuerpo inválido y error de conexión terminan en revisión/error, no en una clasificación automática. El umbral de 0.70 es solo una regla de este ejemplo.

Los números de `confidence` y `probabilities` son datos inventados para ejercitar el flujo. No son observaciones de Jev, resultados de benchmark, estimaciones de precisión ni evidencia para automatizar decisiones. La salida tipada limita las formas posibles; eso no demuestra que la categoría o prioridad elegida sea correcta.

TypeSafe dice que no ofrece créditos gratuitos ni de prueba; las llamadas reales requieren saldo de créditos prepagados. Al revisar esta página, publicaba US$0.042 por millón de tokens de entrada y salida sin cargo, con promoción temporal para Jev 1.16 hasta el 31 de diciembre de 2026 UTC. Consultar precio y condiciones antes de cualquier prueba real.

Fuentes: [guía oficial del SDK JS](https://docs.typesafe.ai/sdk/javascript), [código oficial del cliente v0.7.0 con `fetch` inyectable](https://github.com/typesafe-ai/typesafe-sdk-js/blob/v0.7.0/src/client.ts), [precios y créditos gratuitos](https://help.typesafe.ai/articles/5187202169-how-much-does-jev-cost), [precios actuales de TypeSafe](https://typesafe.ai/pricing).

## Ejecutar las simulaciones

Con las dependencias ya presentes en el proyecto:

```sh
pnpm exec node --import tsx --test tests/simulations/*.test.ts
```

Node ejecuta el test runner integrado y carga TypeScript mediante `tsx`. El comando solo ejecuta fixtures locales: no agrega dependencias, no requiere credenciales y no conecta con Recurrente, BAC, Pagadito, Paddle, Stripe ni TypeSafe.

## Sandbox y siguientes pasos

La documentación de Recurrente describe Sandboxes con llaves TEST y relojes de prueba. Para una futura prueba real del contrato habría que usar una cuenta Sandbox gestionada por el dueño del comercio, confirmar los eventos seleccionados en el panel y comprobar firma, ID de evento y `sandbox_id`. No copiar llaves LIVE al entorno local ni pegar llaves o secretos de webhook en documentación o chats. Este repositorio aún no tiene handler ni cliente de pagos, y estas fixtures no sustituyen esa prueba.

Para una prueba real de Jev se necesitaría una cuenta TypeSafe y saldo prepagado; esta carpeta solo prepara respuestas y errores falsos. No se instaló el SDK ni se realizó una llamada de Jev. Una prueba posterior debe usar el SDK oficial con su `fetch` inyectable, datos ficticios revisables, control de gasto y un conjunto de respuestas humanas etiquetadas antes de evaluar desempeño.

# Tracker de Encuestas NFC

**Pendiente hasta el piloto:** 5–8 jornadas para una persona a tiempo completo. **Estimación total del piloto:** 28–40 jornadas.

## Hitos

| Hito | Estado | Jornadas | Entregable |
| --- | --- | ---: | --- |
| Arranque | Hecho | 1–2 | Bienvenida y endpoint de salud en Next.js |
| Datos | Hecho | 3–4 | PostgreSQL, Prisma y primera migración multi-tenant verificada |
| Cuentas | Hecho | 5–7 | Registro, sesiones, selección del negocio activo y permisos OWNER/ADMIN/VIEWER |
| Encuestas y NFC | Hecho | 9–12 | Editor, publicación, enlaces NFC y QR, y recepción de respuestas |
| Panel | Hecho | 5–7 | Respuestas, filtros y métricas de satisfacción y recomendación |
| Piloto | Pendiente | 5–8 | Despliegue, respaldos y validación con uno o dos negocios |

## Próximos pasos

- [x] Implementar el registro e inicio de sesión.
- [x] Aplicar las membresías y los permisos por negocio.
- [x] Implementar pruebas de aislamiento con dos negocios para cuentas y permisos.
- [x] Completar la validación automatizada del editor, publicación, etiquetas y respuestas públicas.
- [x] Verificar integralmente el aislamiento con dos negocios.
- [x] Implementar el panel de respuestas, filtros y métricas.

Validación automatizada del panel completada el 15 de diciembre de 2026: `pnpm lint`, `pnpm build` y `pnpm db:test` (37 pruebas). El aislamiento cubre cuentas, permisos, encuestas, NFC y resultados, incluidos resumen, lista y detalle. No se realizó QA manual; queda a cargo del desarrollador antes del piloto.

IA, facturación y predicciones se estimarán en una fase posterior. [Alcance del piloto](./README.md#alcance-y-calendario-del-piloto)

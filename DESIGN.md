---
name: Encuestas NFC
description: Sistema visual de la landing pública, el panel, la autenticación y las encuestas públicas.
colors:
  landing-blue: "#1549d9"
  landing-active: "#1036a7"
  landing-tint: "#eff5ff"
  landing-paper: "#ffffff"
  landing-ink: "#101e38"
  landing-muted: "#475873"
  landing-rule: "#d7e1f1"
  ui-accent: "#065f46"
  ui-accent-hover: "#064e3b"
  ui-page-ground: "#fafafa"
  ui-ground: "#f5f4ef"
  ui-surface: "#ffffff"
  ui-ink: "#171c19"
  ui-muted: "#626a64"
  ui-line: "#dfe3dc"
  ui-input-line: "#cbd3ca"
  ui-button-ink: "#2f3b32"
  ui-choice-selected: "#e3f1e6"
  ui-error-ground: "#fff7f5"
  ui-error-ink: "#9d2c22"
  ui-success-ground: "#edf7ef"
  ui-success-ink: "#235a35"
typography:
  landing-display:
    fontFamily: '"Avenir Next", Avenir, "Segoe UI", sans-serif'
    fontSize: "clamp(1.5rem, 7.3vw, 3.25rem)"
    fontWeight: 800
    lineHeight: 1.12
    letterSpacing: "-0.04em"
  landing-display-wide:
    fontFamily: '"Avenir Next", Avenir, "Segoe UI", sans-serif'
    fontSize: "clamp(1.75rem, 3.3vw, 3rem)"
    fontWeight: 800
    lineHeight: 1.12
    letterSpacing: "-0.04em"
  landing-headline:
    fontFamily: '"Avenir Next", Avenir, "Segoe UI", sans-serif'
    fontSize: "clamp(1.875rem, 3.5vw, 3rem)"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.035em"
  landing-intro:
    fontFamily: '"Avenir Next", Avenir, "Segoe UI", sans-serif'
    fontSize: "clamp(1rem, 1.55vw, 1.25rem)"
    fontWeight: 400
    lineHeight: 1.4
  landing-action:
    fontFamily: '"Avenir Next", Avenir, "Segoe UI", sans-serif'
    fontSize: "clamp(1rem, 1.45vw, 1.1875rem)"
    fontWeight: 700
    lineHeight: 1.5
  ui-body:
    fontFamily: "system-ui, sans-serif"
    fontSize: "0.9375rem"
    lineHeight: 1.5
  ui-heading:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.035em"
  ui-action:
    fontFamily: "system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
  ui-field-value:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.45
  ui-label:
    fontFamily: "system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 550
rounded:
  landing-action: "0.625rem"
  landing-toggle: "0.5rem"
  landing-toggle-track: "0.75rem"
  landing-card: "1rem"
  ui-action: "0.7rem"
  ui-field: "0.6rem"
  ui-card: "1rem"
  auth-card: "1.5rem"
spacing:
  compact: "0.5rem"
  control: "0.75rem"
  group: "1rem"
  section: "1.5rem"
  landing-section: "clamp(3rem, 6vw, 5.5rem)"
components:
  landing-action:
    backgroundColor: "{colors.landing-blue}"
    textColor: "{colors.landing-paper}"
    typography: "{typography.landing-action}"
    rounded: "{rounded.landing-action}"
    padding: "0.85rem 1.4rem"
    height: "3.25rem"
  landing-period-selected:
    backgroundColor: "{colors.landing-blue}"
    textColor: "{colors.landing-paper}"
    rounded: "{rounded.landing-toggle}"
    padding: "0.5rem 1rem"
    height: "2.75rem"
  workspace-button-primary:
    backgroundColor: "{colors.ui-accent}"
    textColor: "{colors.ui-surface}"
    typography: "{typography.ui-action}"
    rounded: "{rounded.ui-action}"
    padding: "0.65rem 1.1rem"
  workspace-button-secondary:
    backgroundColor: "{colors.ui-surface}"
    textColor: "{colors.ui-button-ink}"
    typography: "{typography.ui-action}"
    rounded: "{rounded.ui-action}"
    padding: "0.65rem 1.1rem"
  ui-input:
    backgroundColor: "{colors.ui-surface}"
    textColor: "{colors.ui-ink}"
    typography: "{typography.ui-field-value}"
    rounded: "{rounded.ui-field}"
    padding: "0.7rem 0.85rem"
    height: "2.875rem"
  auth-card:
    backgroundColor: "{colors.ui-surface}"
    textColor: "{colors.ui-ink}"
    rounded: "{rounded.auth-card}"
    padding: "1.75rem"
    width: "min(100%, 28rem)"
  workspace-nav-current:
    textColor: "{colors.ui-accent}"
    typography: "{typography.ui-body}"
    padding: "0.85rem 0 1rem"
  public-survey-card:
    backgroundColor: "{colors.ui-surface}"
    textColor: "{colors.ui-ink}"
    rounded: "{rounded.ui-card}"
    padding: "2.5rem"
    width: "min(100%, 38rem)"
  survey-choice-selected:
    backgroundColor: "{colors.ui-choice-selected}"
    textColor: "{colors.ui-accent}"
    rounded: "{rounded.ui-field}"
    padding: "0.75rem 0.9rem"
---

# Design System: Encuestas NFC

## Overview

**Creative North Star: "Pregunta y respuesta"**

La portada presenta el servicio con titulares Avenir, azul intenso, una imagen principal y ejemplos de planes con fondos graduales. El ritmo es abierto y expresivo, pero mantiene la acción y la información de producto fáciles de localizar.

El panel, el acceso y la encuesta pública comparten una interfaz más sobria: sistema-ui, verde como acento funcional, fondos neutros claros, superficies blancas y bordes suaves. La separación de estos dos lenguajes forma parte de la identidad existente; el azul de la portada no se extiende al trabajo diario.

**Key Characteristics:**
- La portada combina titulares grandes, azul y gradientes limitados a las tarjetas de planes.
- Las superficies de producto priorizan lectura, navegación y estados visibles.
- Controles sencillos con foco, selección y validación claramente marcados.

## Colors

La portada tiene una paleta azul propia; el producto usa una paleta verde y neutros cálidos. Los estados de éxito y error conservan colores semánticos dedicados.

### Primary
- **Azul de portada**: destaca la frase principal, la acción principal, el periodo elegido y los enlaces de la página pública.
- **Verde de interfaz**: identifica acciones principales, enlaces, navegación activa y elecciones seleccionadas en el panel y las encuestas.

### Secondary
- **Verde suave de selección**: acompaña la opción elegida sin competir con el acento de interfaz.

### Tertiary
- **Estados semánticos**: el rojo suave comunica errores y el verde de éxito confirma acciones completadas.

### Neutral
- **Papel de portada**: mantiene libre el fondo principal de la landing.
- **Tinta de portada y texto de apoyo**: separa titulares de lectura secundaria.
- **Fondo de interfaz y superficie**: el gris cálido delimita el espacio de trabajo; las superficies blancas contienen formularios, tarjetas y resultados.
- **Líneas e inputs**: separadores de bajo contraste organizan grupos y campos sin peso visual excesivo.

**The Surface Boundary Rule.** Conserva el azul y la tipografía Avenir en la portada. Usa el sistema verde-neutral para el panel, la autenticación y las encuestas públicas.

## Typography

La landing usa Avenir Next con Avenir y Segoe UI como alternativas. El panel, la autenticación y las encuestas usan system-ui. Los tamaños del producto varían según la tarea y la densidad de cada pantalla.

### Hierarchy
- **Titular de portada**: el rol de display, con ajuste móvil y variante amplia, se reserva para la promesa principal.
- **Titular de sección**: encabeza beneficios, planes y preguntas frecuentes.
- **Introducción**: limita la anchura de lectura junto al titular principal.
- **Título de interfaz**: organiza páginas del panel; autenticación y encuesta pública ajustan el tamaño al ancho de su tarjeta.
- **Etiqueta**: acompaña campos y acciones de interfaz con una jerarquía contenida.

## Layout

La portada centra el contenido en un ancho del 90% con máximo de 74rem. A partir de 48rem, el hero empareja texto e imagen, los planes forman tres columnas y las preguntas frecuentes se distribuyen en dos. A partir de 70rem, el encabezado de cada plan reduce su altura reservada.

El encabezado y el contenido del panel comparten un máximo de 75rem. En pantallas pequeñas se reducen los márgenes interiores; el editor se apila por debajo de 800px y activa el selector entre edición y vista previa. Los filtros de resultados se reorganizan por debajo de 950px.

La autenticación centra una tarjeta estrecha en la pantalla. La encuesta pública limita su hoja a 38rem y reduce el relleno en pantallas de hasta 600px. Estas proporciones mantienen el mismo sistema de color y tipo, con densidades acordes a cada tarea.

## Elevation & Depth

La portada no usa sombras: separa secciones con fondos, bordes y gradientes acotados a los planes. El panel y la encuesta pública usan principalmente superficie y borde para definir tarjetas. La tarjeta de autenticación lleva la única sombra tenue, como separación adicional sobre el fondo claro.

## Shapes

Los controles de portada tienen esquinas suaves y los contenedores de preguntas y planes un radio mayor. El sistema de interfaz mantiene botones y campos compactos, con tarjetas de radio mayor. La tarjeta de autenticación es más redondeada que la hoja de encuesta. Los bordes finos y consistentes sostienen la estructura sin crear paneles pesados.

## Components

### Buttons
Las acciones usan relleno sólido solo cuando son el siguiente paso principal.
- **Portada:** la acción principal azul incluye una flecha. Se oscurece al pasar el puntero y vuelve a oscurecerse al presionarla; los enlaces de acceso se subrayan.
- **Panel y encuesta:** el botón principal verde tiene una variante secundaria blanca con borde. La activación produce un desplazamiento corto; se eliminan esas transiciones si se prefiere movimiento reducido.

### Cards / Containers
- **Planes:** Inicio y Escala usan fondos claros con gradientes; Crecimiento usa un fondo azul oscuro y conserva el mayor contraste. No dependen de sombras para diferenciarse.
- **Autenticación:** la tarjeta centrada reúne marca, título y formulario sobre superficie blanca. Incluye una sombra mínima y aumenta su relleno en pantallas más anchas.
- **Encuesta pública:** la hoja blanca contiene título, preguntas, privacidad y envío; el negocio aparece encima y la marca al pie. Las tarjetas y estados vacíos del panel usan el mismo tratamiento claro con borde.

### Inputs / Fields
Las etiquetas se mantienen visibles. Los campos usan fondo blanco y borde fino; el foco cambia el borde al color de acción y muestra un indicador visible. Los errores de encuesta marcan el campo y añaden texto de error, y los mensajes de acceso distinguen error de confirmación.

### Navigation
La portada oculta los enlaces de sección en móvil y los muestra desde 48rem, mientras mantiene la marca y el acceso. En el panel, la navegación del negocio subraya la sección activa y cambia su texto al color de acción. En móvil reparte los enlaces disponibles a lo ancho.

### Selectors / Survey choices
El selector mensual/anual de la portada usa un carril claro y desplaza el acento al periodo activo. En una encuesta, las opciones y escalas usan celdas con borde; una selección cambia el fondo, el borde y el peso del texto. Las calificaciones incluyen un icono además del número.

## Do's and Don'ts

### Do:
- **Do:** conserva la separación entre la identidad de la landing y las superficies del producto.
- **Do:** mantén un indicador de foco visible en acciones y campos.
- **Do:** combina el color con borde, texto, icono o peso tipográfico para comunicar estados.

### Don't:
- **Don't:** lleves el azul y la tipografía de la portada al panel, la autenticación o la encuesta pública.
- **Don't:** dependas de sombras para dar jerarquía a las tarjetas del panel o las encuestas.
- **Don't:** presentes una respuesta de ejemplo de la portada como testimonio.


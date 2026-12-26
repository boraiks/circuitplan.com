<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Te guía paso a paso para armar tu esquema en una protoboard.

<a href="https://circuitplan.com"><img src="../hero.webp" width="720" height="405" alt="Se lee la foto de un esquema, los componentes se listan y se revisan, y luego se van colocando uno a uno en una protoboard en 3D, con cables jumper o puentes rígidos. Al final se eligen una placa y un módulo, aparecen sus cables y también se montan en una protoboard."></a>

**[circuitplan.com](https://circuitplan.com)** · gratis, sin cuenta · código abierto · [busco patrocinadores](#busco-patrocinadores)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="En la portada de Hacker News, 108 puntos, 11 de diciembre de 2026"></a>&nbsp;
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="Reseñado en FabScene, Japón, 6 de diciembre de 2026"></a>

[English](../../README.md) · [Deutsch](README.de.md) · Español · [Français](README.fr.md) · [Português](README.pt-BR.md) · [Türkçe](README.tr.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

</div>

## Cómo funciona

<table>
  <tr>
    <th width="33%">1. Fotografía</th>
    <th width="33%">2. Revisa</th>
    <th width="33%">3. Arma</th>
  </tr>
  <tr>
    <td><img src="../snap.png" alt="La página de inicio en el teléfono: un esquema con un 555 y un botón para fotografiar el tuyo"></td>
    <td><img src="../check.png" alt="Arriba, la foto de un esquema; abajo, el mismo esquema redibujado. El capacitor C1 está marcado en los dos, con la pregunta “Same on your schematic?” (¿En tu esquema también es así?)"></td>
    <td><img src="../build.png" alt="Paso 8 de 20: un capacitor sobre los agujeros c9 y c10, con la pata positiva y la negativa marcadas"></td>
  </tr>
  <tr>
    <td valign="top">Toma una foto de tu esquema. También puedes abrir un archivo de LTspice (<code>.asc</code>) o de KiCad (<code>.kicad_sch</code>), una netlist SPICE (<code>.cir</code>, <code>.net</code>) o dibujar el circuito en la app.</td>
    <td valign="top">El resultado aparece junto a tu foto. Repasa los componentes uno a uno: si coincide, sigue; si no, corrígelo.</td>
    <td valign="top">Cada pata ya tiene su agujero. Coloca los componentes uno a uno siguiendo la vista en 3D y repasa la lista de verificación antes de conectar la alimentación.</td>
  </tr>
</table>

Los archivos se leen en tu propio navegador, sin IA. Las fotos las lee una IA y, antes de empezar a armar,
comparas cada componente con tu foto.

## Qué ofrece

- **466 componentes.** Los pines de cada uno salen de la hoja de datos del fabricante y se revisaron al menos
  dos veces. La lista está en [`catalog/`](../../catalog/).
- **36 módulos** de kits de inicio y de robótica, como el HC-SR04, un servo y un driver de motores. Sus pines se
  identifican por las etiquetas de tu propia placa; los cables de un servo, por sus colores.
- **[Connect](https://circuitplan.com/#/connect).** ¿No tienes esquema? Elige tu placa y tus módulos y mira dónde va cada cable. Sin IA. Después lo armas en
  la protoboard.
- **Placas con microcontrolador:** Arduino Uno y Nano, Raspberry Pi Pico y dos placas ESP32.
- **Cables jumper o puentes rígidos.** Si usas puentes rígidos, cada paso indica a cuántos milímetros
  cortarlos.
- **Revisión antes de encender:** un LED o un capacitor electrolítico al revés, un LED sin resistencia, un
  integrado sin alimentación, una señal de 5 V en una placa de 3,3 V, un motor alimentado desde la placa.
- **Compartir.** Un enlace corto abre el circuito completo. En la [página de la
  comunidad](https://circuitplan.com/#/community) puedes abrir circuitos de otras personas, revisarlos y
  armarlos.

**¿Qué componentes usan en tu laboratorio?** Si en las prácticas de tu universidad, instituto o escuela
técnica usan alguno que falta aquí, abre un [issue](https://github.com/boraiks/circuitplan.com/issues) con su
número de parte. También puedes pegar tal cual la lista de materiales de la guía de prácticas. Escribe en
español sin problema. Reviso dos veces la hoja de datos y lo agrego.

## Qué tan bien se leen las fotos

**Cerca del 97 % de acierto, tanto en esquemas dibujados a mano como en los hechos en computadora.** Medido en
diciembre de 2026 con 33 esquemas que la IA nunca había visto.

<details>
<summary>Detalles</summary>

| | A mano | En computadora |
| --- | --- | --- |
| Componentes bien leídos (F1) | 95,5 % | 97,0 % |
| Conexiones bien leídas (F1) | 98,1 % | 96,6 % |

- El porcentaje de arriba es el promedio de los dos valores F1. El F1 penaliza tanto lo que se pasa por alto
  como lo que se agrega de más. Las respuestas correctas se escribieron a mano antes de la primera lectura. Los
  chips cuyo nombre no se reconoció se comparan por los nombres impresos en sus patas.
- Los 16 esquemas a mano son de [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd) (DFKI, CC BY). Los 17
  hechos en computadora se crearon con programas como Proteus, KiCad, EasyEDA y Tinkercad, y vienen de Wikimedia
  Commons, GitHub y OSHWLab.
- Los errores más comunes son leer una µ manuscrita como n, confundir el contacto móvil de un interruptor con
  otra de sus patas y tomar por unidas dos líneas que se cruzan sin punto. Si las lecturas no coinciden en un
  valor, un tipo de componente o una pata, la app puede preguntarte al revisar.
- Los esquemas de prueba siguen aumentando: toma estas cifras como orientación, no como garantía.

</details>

## Límites

- No es un simulador: no te dirá si el circuito hace lo que esperas.
- Por ahora solo admite protoboards de tamaño completo (830 puntos).
- Puede haber errores al leer una foto, sobre todo si el esquema está dibujado a mano. Compara cada paso con
  tu esquema antes de conectar la alimentación.

## Privacidad

Los archivos de LTspice y KiCad y las netlists no salen de tu navegador. La foto solo se envía al servicio de
IA (Anthropic) cuando presionas “Read”, y CircuitPlan solo la guarda si marcas la casilla correspondiente. Lo
que compartes no revela quién eres. Todos los detalles (en inglés): [docs/privacy.md](../privacy.md).

## Comentarios

¿El montaje salió mal? [Abre un issue](https://github.com/boraiks/circuitplan.com/issues) y adjunta el
esquema.

## Busco patrocinadores

CircuitPlan es gratis y no tiene publicidad. Está pensado para quienes dan sus primeros pasos en el laboratorio
de electrónica, para sus docentes y para makers. Si les vendes componentes, placas o herramientas, tu logo puede
aparecer en todas las páginas del sitio y también aquí.

**[Qué incluye el patrocinio (en inglés)](../sponsors.md)** ·
**[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## Licencia

Copyright (C) 2026 boraiks. Software libre bajo la [AGPL-3.0](../../LICENSE) (AGPL-3.0-only): puedes usarlo,
modificarlo y compartirlo. Si ofreces una versión modificada a otras personas, también debes publicar tus
cambios. La licencia no cubre el nombre ni el logo: una versión modificada tiene que llevar otro nombre.

En caso de diferencias, vale el README en inglés.

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Convierte un esquema en un montaje en protoboard que puedes armar paso a paso.

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="Se lee un esquema y sus componentes se colocan uno por uno en una protoboard en 3D, con cables jumper o puentes rígidos."></a>

**[circuitplan.com](https://circuitplan.com)** · gratis, sin cuenta · código abierto

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Destacado en Hacker News: portada, 11 de diciembre de 2026"></a><br>
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="Destacado en FabScene, Japón, 6 de diciembre de 2026"></a>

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
    <td><img src="../snap.png" alt="La página de inicio en un teléfono: un esquema de un 555 y un botón para fotografiar el tuyo"></td>
    <td><img src="../check.png" alt="La foto de un esquema sobre el esquema redibujado. El capacitor C1 está marcado en ambos, con la pregunta “Same on your schematic?” (¿Igual en tu esquema?)"></td>
    <td><img src="../build.png" alt="Paso 8 de 20: un capacitor sobre los agujeros h7 y h8, con sus patas negativa y positiva marcadas"></td>
  </tr>
  <tr>
    <td valign="top">Toma una foto de tu esquema, abre un archivo <code>.asc</code> de LTspice o <code>.kicad_sch</code> de KiCad, o dibújalo en la app.</td>
    <td valign="top">Mira lo que se leyó junto a tu foto, componente por componente. ¿Igual? Sigue. ¿Diferente? Corrígelo.</td>
    <td valign="top">Cada pata recibe su agujero. Los componentes se colocan uno por uno en 3D, y antes de encender el circuito aparece una lista de verificación.</td>
  </tr>
</table>

Los archivos se leen en tu navegador, sin IA. Las fotos se leen con Claude, y tú comparas cada componente
con tu foto antes de armar.

## Qué conoce

- **466 componentes**, desde resistencias y 555 hasta integrados lógicos, amplificadores operacionales y
  MOSFET. Cada pin sale de la hoja de datos del fabricante, leída al menos dos veces. La lista está en
  [`catalog/`](../../catalog/).
- **Placas de microcontrolador.** El Arduino Uno y dos placas ESP32 van al lado de la protoboard; el Arduino
  Nano y la Raspberry Pi Pico van insertados en ella.
- **Cables jumper o puentes rígidos.** Los cables jumper pasan en arco por encima de la protoboard; los
  puentes rígidos se cortan a medida y van pegados a la placa, a lo largo de sus filas. Cada paso te dice
  cuánto cortar cada uno, en mm de agujero a agujero. Los puentes rígidos también sirven al lado de un Arduino
  o un ESP32: solo los cables de la propia placa siguen siendo jumpers.
- **Revisión antes de encender.** Te avisa de los errores que queman componentes o dejan muerto un circuito de
  laboratorio: un LED al revés o sin resistencia, un electrolítico invertido, un chip sin alimentación.
- **Un enlace corto para compartir.** Share te da un enlace como `circuitplan.com/s/k7Qm2xP` que abre todo el
  circuito. El mismo circuito siempre recibe el mismo enlace, y un enlace nunca se borra.
- **Una comunidad de circuitos.** Publica un circuito para que otros lo encuentren y lo armen: mira
  [Comunidad](#comunidad).

**Cuéntanos qué componentes usan en tu laboratorio.** Si en las prácticas de tu universidad, escuela técnica o
ciclo de FP usan componentes que todavía no están, dinos su número de parte en un
[issue](https://github.com/boraiks/circuitplan.com/issues). Puedes pegar tal cual la lista de materiales de tu
guía de prácticas. Puedes escribir en español. Leemos la hoja de datos dos veces y los añadimos.

## Comunidad

En la [página de la comunidad](https://circuitplan.com/#/community), estudiantes comparten circuitos que
hicieron con CircuitPlan, y cualquiera puede abrir uno, revisarlo y armarlo. No necesitas cuenta.

- **Publica el tuyo.** En la pantalla Build presiona Share y luego *Post it in the community*. Ponle un título
  y hasta tres temas: LED, Timer, Logic, Counter, Amplifier, Sensor, Motor, Sound, Power, Microcontroller o
  Lab sheet. Aparece en la página al instante.
- **Encuentra uno.** Busca por título o por número de pieza (`555`, `74LS04`), o elige un tema. Cada tarjeta
  muestra el esquema; su flecha la gira hacia la protoboard terminada, dibujada en tu navegador.
- **Di que funciona.** ¿Armaste un circuito de la comunidad y funciona? Presiona *It works* en su último paso.
  *Most built* pone primero los circuitos que les funcionaron a otros.
- **Reporta lo que no corresponde.** La bandera roja de una tarjeta la reporta; los reportes desde tres redes
  la ocultan hasta que la revisemos. ¿La presionaste por error? *Undo* lo deshace el mismo día.

Nada en la página dice quién publicó, armó o reportó un circuito.

## Qué tan bien se leen las fotos

**Alrededor del 96 % de acierto en esquemas dibujados a mano y del 98 % en esquemas dibujados con software.**

Medido en diciembre de 2026 con esquemas que la IA nunca había visto, componente por componente y conexión por
conexión, frente a respuestas escritas a mano antes de la primera lectura.

<details>
<summary>Detalles</summary>

| | A mano | Con software |
| --- | --- | --- |
| Componentes bien leídos (F1) | 93,6 % | 98,3 % |
| Conexiones bien leídas (F1) | 99,0 % | 98,8 % |

- El acierto de arriba es el promedio de los dos valores F1. F1 cuenta en ambos sentidos: se encuentra todo lo
  que hay y no se añade nada que no esté.
- Las fotos de esquemas a mano son de [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd) (DFKI,
  CC BY); los esquemas hechos con software se eligieron al azar entre los diagramas de circuitos de Wikimedia
  Commons. Se dejaron fuera los esquemas con componentes que CircuitPlan no puede armar, como un medidor o una
  pantalla que solo existe en el simulador.
- Los errores habituales en los dibujos a mano son leer una µ escrita a mano como n y tomar una flecha por un
  componente de más. En el paso Revisa se te pregunta por un componente cuando solo una de las dos lecturas lo
  vio.
- Los conjuntos de prueba todavía están creciendo: toma las cifras como una guía, no como una promesa.

</details>

## Límites

- No es un simulador. Hace que la protoboard coincida con el esquema y detecta errores de cableado comunes,
  pero no puede saber si el circuito hace lo que quieres.
- Por ahora, solo protoboards de tamaño completo (830 puntos).
- Una foto todavía puede leerse mal, sobre todo un dibujo a mano (ver arriba). Compara cada componente con tu
  foto en el paso Revisa.
- Versión temprana. Compara cada paso con tu esquema antes de encender el circuito.

## Privacidad

No necesitas cuenta. Los archivos de LTspice y KiCad nunca salen de tu navegador. Una foto se envía a Claude
(Anthropic) solo cuando presionas "Read"; nuestro servidor no guarda nada, y Anthropic normalmente la borra en
un plazo de 30 días y no la usa para entrenar modelos. Cuando presionas Share, el circuito (no la foto) se
guarda en nuestro servidor con su enlace corto y el día en que se compartió por primera vez, sin nada que diga
quién lo compartió. Un circuito que publicas en la comunidad lo ve cualquiera, con su título y sus temas, también
sin nada que diga quién eres. Para los límites diarios no guardamos tu dirección de red, sino un hash con clave
secreta, que se borra al día siguiente. Además, el servidor cuenta por día y por país cuántas veces se hace cada cosa
(una foto leída, un montaje terminado, un circuito compartido), nunca quién lo hizo.
Si marcas "Keep my photo to improve CircuitPlan", guardamos esa foto y su circuito durante un año, sin nada
que indique de quién es.

## En la prensa

- [FabScene](https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/), Japón, 6 de diciembre de 2026: una app que convierte la foto de un esquema en los pasos para montarlo en la protoboard (en japonés)

## Comentarios

¿Salió mal un montaje? [Abre un issue](https://github.com/boraiks/circuitplan.com/issues) con el esquema. Para
añadir un componente, consulta [`catalog/README.md`](../../catalog/README.md) (en inglés).

## Licencia

Copyright (C) 2026 boraiks. CircuitPlan es software libre bajo la
[GNU Affero General Public License v3.0](../../LICENSE) (AGPL-3.0-only). Puedes usarlo, modificarlo y compartirlo.
Si ofreces una versión modificada a otras personas, por ejemplo como sitio web, debes compartir tus cambios
bajo la misma licencia.

El nombre y el logo de CircuitPlan no están cubiertos por la licencia: un fork o un servicio basado en este
código necesita un nombre propio.

Esta versión en español se basa en el README en inglés. Si hay diferencias, prevalece la versión en inglés.

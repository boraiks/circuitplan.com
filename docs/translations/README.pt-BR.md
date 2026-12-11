<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Transforma um esquema em uma montagem na protoboard que você pode fazer passo a passo.

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="Um esquema é lido e seus componentes são colocados um a um em uma protoboard em 3D, com jumpers ou fios rígidos."></a>

**[circuitplan.com](https://circuitplan.com)** · grátis, sem conta · código aberto

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Destaque no Hacker News: página principal, 11 de dezembro de 2026"></a><br>
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="Destaque no FabScene, Japão, 6 de dezembro de 2026"></a>

[English](../../README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · Português · [Türkçe](README.tr.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

</div>

## Como funciona

<table>
  <tr>
    <th width="33%">1. Fotografe</th>
    <th width="33%">2. Confira</th>
    <th width="33%">3. Monte</th>
  </tr>
  <tr>
    <td><img src="../snap.png" alt="A página inicial no celular: um esquema de 555 e um botão para fotografar o seu"></td>
    <td><img src="../check.png" alt="A foto de um esquema acima do esquema redesenhado. O capacitor C1 está marcado nos dois, com a pergunta “Same on your schematic?” (Igual no seu esquema?)"></td>
    <td><img src="../build.png" alt="Passo 8 de 20: um capacitor em pé sobre os furos h7 e h8, com os terminais negativo e positivo marcados"></td>
  </tr>
  <tr>
    <td valign="top">Tire uma foto do seu esquema, abra um arquivo <code>.asc</code> do LTspice ou <code>.kicad_sch</code> do KiCad, ou desenhe no app.</td>
    <td valign="top">Veja o que foi lido ao lado da sua foto, um componente por vez. Igual? Siga em frente. Diferente? Corrija.</td>
    <td valign="top">Cada terminal ganha um furo. Os componentes entram um a um em 3D, e um checklist aparece antes de ligar a alimentação.</td>
  </tr>
</table>

Os arquivos são lidos no seu navegador, sem IA. As fotos são lidas pelo Claude, e você confere cada componente
com a sua foto antes de montar.

## O que ele conhece

- **466 componentes**, de resistores e 555 a CIs lógicos, amplificadores operacionais e MOSFETs. Cada pino vem
  do datasheet do fabricante, lido pelo menos duas vezes. A lista está em [`catalog/`](../../catalog/).
- **Placas de microcontrolador.** O Arduino Uno e duas placas ESP32 ficam ao lado da protoboard; o Arduino
  Nano e o Raspberry Pi Pico ficam encaixados nela.
- **Jumpers ou fios rígidos.** Os jumpers passam em arco por cima da protoboard; os fios rígidos são cortados
  na medida e ficam deitados ao longo das fileiras. Cada passo diz quanto cortar, em mm de furo a furo. Os
  fios rígidos também funcionam ao lado de um Arduino ou ESP32: só os fios da própria placa continuam como
  jumpers.
- **Verificação antes de ligar.** Avisa sobre os erros que queimam componentes ou deixam um circuito de
  laboratório sem funcionar: um LED ao contrário ou sem resistor, um eletrolítico invertido, um CI sem
  alimentação.
- **Um link curto para compartilhar.** Share dá um link como `circuitplan.com/s/k7Qm2xP` que abre o circuito
  inteiro. O mesmo circuito sempre recebe o mesmo link, e um link nunca é apagado.
- **Uma comunidade de circuitos.** Publique um circuito para outros encontrarem e montarem: veja
  [Comunidade](#comunidade).

**Conte para a gente quais componentes vocês usam no laboratório.** Se faltar algum componente usado nas aulas
práticas da sua universidade, instituto federal ou escola técnica, mande o código dele em uma
[issue](https://github.com/boraiks/circuitplan.com/issues). Pode colar a lista de materiais do roteiro do
jeito que está. Pode escrever em português. A gente lê o datasheet duas vezes e adiciona.

## Comunidade

Na [página da comunidade](https://circuitplan.com/#/community), estudantes compartilham circuitos que fizeram
com o CircuitPlan, e qualquer pessoa pode abrir um, conferir e montar. Não precisa de conta.

- **Publique o seu.** Na tela Build, aperte Share e depois *Post it in the community*. Dê um título e até três
  temas: LED, Timer, Logic, Counter, Amplifier, Sensor, Motor, Sound, Power, Microcontroller ou Lab sheet. Ele
  aparece na página na hora.
- **Encontre um.** Busque por título ou pelo código de um componente (`555`, `74LS04`), ou escolha um tema.
  Cada cartão mostra o esquema; a seta dele vira para a protoboard montada, desenhada no seu navegador.
- **Diga que funciona.** Montou um circuito da comunidade e funcionou? Aperte *It works* no último passo.
  *Most built* coloca primeiro os circuitos que funcionaram para outras pessoas.
- **Denuncie o que não deveria estar lá.** A bandeira vermelha de um cartão o denuncia; denúncias vindas de
  três redes o escondem até a gente olhar. Apertou sem querer? *Undo* desfaz no mesmo dia.

Nada na página diz quem publicou, montou ou denunciou um circuito.

## Quão bem as fotos são lidas

**Cerca de 96% de acerto em esquemas desenhados à mão e cerca de 98% em esquemas feitos no computador.**

Medido em dezembro de 2026 com esquemas que a IA nunca tinha visto, componente por componente e ligação por
ligação, comparando com respostas escritas à mão antes da primeira leitura.

<details>
<summary>Detalhes</summary>

| | À mão | No computador |
| --- | --- | --- |
| Componentes lidos certo (F1) | 93,6% | 98,3% |
| Ligações lidas certo (F1) | 99,0% | 98,8% |

- O acerto acima é a média das duas notas F1. O F1 conta os dois lados: tudo o que está lá é encontrado, e
  nada que não esteja lá é adicionado.
- As fotos de esquemas à mão são do [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd) (DFKI, CC BY);
  os esquemas feitos no computador foram sorteados entre os diagramas de circuito do Wikimedia Commons.
  Esquemas com componentes que o CircuitPlan não consegue montar, como um medidor ou um display que só existe
  no simulador, ficaram de fora.
- Os erros mais comuns em desenhos à mão são um µ escrito à mão lido como n e uma seta tomada por um
  componente a mais. Na etapa Confira, aparece uma pergunta quando só uma das duas leituras viu um componente.
- Os conjuntos de teste ainda estão crescendo: use os números como referência, não como promessa.

</details>

## Limitações

- Não é um simulador. Ele faz a protoboard bater com o esquema e encontra erros comuns de ligação, mas não
  consegue dizer se o circuito faz o que você quer.
- Por enquanto, só protoboards de tamanho completo (830 furos).
- Uma foto ainda pode ser lida errado, principalmente um desenho à mão (veja acima). Compare cada componente
  com a sua foto na etapa Confira.
- Versão inicial. Compare cada passo com o seu esquema antes de ligar.

## Privacidade

Não precisa de conta. Arquivos do LTspice e do KiCad nunca saem do seu navegador. Uma foto só é enviada ao
Claude (Anthropic) quando você aperta "Read"; nosso servidor não guarda nada, e a Anthropic normalmente a
apaga em até 30 dias e não a usa para treinar modelos. Quando você aperta Share, o circuito (não a foto)
fica guardado no nosso servidor com o link curto e o dia em que foi compartilhado pela primeira vez, sem nada que
diga quem compartilhou. Um circuito publicado na comunidade fica visível para todos com título e temas, também
sem nada que identifique você. Para os limites diários, não guardamos o seu endereço de rede, e sim um hash com
chave secreta, apagado no dia seguinte. O servidor também conta, por dia e por país, quantas vezes cada coisa é feita (uma foto
lida, uma montagem terminada, um circuito compartilhado), nunca quem fez. Se
você marcar "Keep my photo to improve CircuitPlan", guardamos essa foto e o circuito dela por um ano, sem nada
que diga de quem ela é.

## Na imprensa

- [FabScene](https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/), Japão, 6 de dezembro de 2026: um app que transforma a foto de um esquema nos passos de montagem na protoboard (em japonês)

## Feedback

A montagem saiu errada? [Abra uma issue](https://github.com/boraiks/circuitplan.com/issues) com o esquema.
Para adicionar um componente, veja [`catalog/README.md`](../../catalog/README.md) (em inglês).

## Licença

Copyright (C) 2026 boraiks. CircuitPlan é software livre sob a
[GNU Affero General Public License v3.0](../../LICENSE) (AGPL-3.0-only). Você pode usar, modificar e compartilhar.
Se você rodar uma versão modificada para outras pessoas, por exemplo como site, precisa compartilhar suas
alterações sob a mesma licença.

O nome e o logo do CircuitPlan não estão cobertos pela licença: um fork ou serviço feito com este código
precisa de um nome próprio.

Esta versão em português se baseia no README em inglês. Se houver diferença, vale a versão em inglês.

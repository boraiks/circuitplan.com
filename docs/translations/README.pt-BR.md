<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Transforma um esquema em uma montagem na protoboard que você pode fazer passo a passo.

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="Um esquema é lido e seus componentes são colocados um a um em uma protoboard em 3D, com jumpers ou fios rígidos."></a>

**[circuitplan.com](https://circuitplan.com)** · grátis, sem conta · código aberto · [procuram-se patrocinadores](#procuram-se-patrocinadores)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Destaque no Hacker News: página principal, 90 pontos, 11 de dezembro de 2026"></a><br>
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

## Procuram-se patrocinadores

O CircuitPlan é grátis e não tem anúncios. É um projeto de uma pessoa só e ainda não tem patrocinadores, então
pago do meu bolso cada foto que ele lê. Ele é feito para estudantes nos primeiros laboratórios de eletrônica,
seus professores e makers. Se você vende componentes, placas ou ferramentas para eles, o seu logo pode estar em
todas as páginas do site e aqui.

**[O que os patrocinadores recebem (em inglês)](../sponsors.md)** · **[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## O que ele conhece

- **466 componentes.** Cada pino vem do datasheet do fabricante, lido pelo menos duas vezes. A lista está em
  [`catalog/`](../../catalog/).
- **Placas de microcontrolador:** Arduino Uno e Nano, Raspberry Pi Pico e duas placas ESP32.
- **Jumpers ou fios rígidos.** Para um fio rígido, cada passo diz quanto cortar, em mm.
- **Verificação antes de ligar:** um LED ou um eletrolítico ao contrário, um LED sem resistor, um CI sem
  alimentação.
- **Compartilhar.** Um link curto abre o circuito inteiro, e na [página da comunidade](https://circuitplan.com/#/community)
  você pode abrir, conferir e montar o que outras pessoas publicaram.

**Conte para a gente quais componentes vocês usam no laboratório.** Se faltar algum componente usado nas aulas
práticas da sua universidade, instituto federal ou escola técnica, mande o código dele em uma
[issue](https://github.com/boraiks/circuitplan.com/issues). Pode colar a lista de materiais do roteiro do
jeito que está. Pode escrever em português. A gente lê o datasheet duas vezes e adiciona.

## Quão bem as fotos são lidas

**Cerca de 96% de acerto em esquemas desenhados à mão e cerca de 98% em esquemas feitos no computador.** Medido em
dezembro de 2026 com esquemas que a IA nunca tinha visto.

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

- Não é um simulador: não consegue dizer se o circuito faz o que você quer.
- Por enquanto, só protoboards de tamanho completo (830 furos).
- Uma foto pode ser lida errado, principalmente um desenho à mão. Compare cada passo com o seu esquema antes de
  ligar.

## Privacidade

Arquivos do LTspice e do KiCad nunca saem do seu navegador. Uma foto só é enviada ao Claude (Anthropic) quando
você aperta "Read", e só a guardamos se você marcar a caixa para isso. Nada do que você compartilha diz quem você
é. Todos os detalhes (em inglês): [docs/privacy.md](../privacy.md).

## Feedback

A montagem saiu errada? [Abra uma issue](https://github.com/boraiks/circuitplan.com/issues) com o esquema.

## Licença

Copyright (C) 2026 boraiks. Software livre sob a [AGPL-3.0](../../LICENSE) (AGPL-3.0-only): use, modifique,
compartilhe. Se você rodar uma versão modificada para outras pessoas, compartilhe também as suas alterações. O
nome e o logo não estão cobertos pela licença: uma versão modificada precisa de um nome próprio.

Esta versão em português se baseia no README em inglês. Se houver diferença, vale a versão em inglês.

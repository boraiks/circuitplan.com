<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Mostra passo a passo como montar o seu esquema na protoboard.

<a href="https://circuitplan.com"><img src="../hero.webp" width="720" height="405" alt="A foto de um esquema é lida, os componentes são listados e conferidos e depois encaixados um a um em uma protoboard em 3D, com jumpers ou fios rígidos. No final, uma placa e um módulo são escolhidos, os fios aparecem e eles também são montados em uma protoboard."></a>

**[circuitplan.com](https://circuitplan.com)** · grátis, sem cadastro · código aberto · [procuro patrocinadores](#procuro-patrocinadores)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Na página principal do Hacker News, 108 pontos, 11 de dezembro de 2026"></a>&nbsp;
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="Destaque no FabScene, do Japão, 6 de dezembro de 2026"></a>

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
    <td><img src="../snap.png" alt="A página inicial no celular: um esquema com um 555 e um botão para fotografar o seu"></td>
    <td><img src="../check.png" alt="Em cima, a foto de um esquema; embaixo, o mesmo esquema redesenhado. O capacitor C1 está marcado nos dois, com a pergunta “Same on your schematic?” (No seu esquema também está assim?)"></td>
    <td><img src="../build.png" alt="Passo 8 de 20: um capacitor sobre os furos c9 e c10, com os terminais positivo e negativo marcados"></td>
  </tr>
  <tr>
    <td valign="top">Tire uma foto do seu esquema. Se preferir, abra um arquivo do LTspice (<code>.asc</code>) ou do KiCad (<code>.kicad_sch</code>), uma netlist SPICE (<code>.cir</code>, <code>.net</code>) ou desenhe o circuito no app.</td>
    <td valign="top">O resultado aparece junto com a sua foto. Passe pelos componentes um a um: se estiver certo, siga em frente; se não, corrija.</td>
    <td valign="top">Cada terminal já tem o furo certo. Encaixe os componentes um a um, acompanhando em 3D, e passe pelo checklist antes de ligar a alimentação.</td>
  </tr>
</table>

Os arquivos são lidos no seu próprio navegador, sem IA. Já as fotos são lidas por uma IA, e você compara cada
componente com a sua foto antes de começar a montar.

## O que ele oferece

- **466 componentes.** A pinagem de todos vem do datasheet do fabricante e foi conferida pelo menos duas
  vezes. A lista está em [`catalog/`](../../catalog/).
- **36 módulos** de kits para iniciantes e de robótica, como o HC-SR04, um servo e um driver de motores. Os pinos
  são identificados pelo que está impresso na sua própria placa; os fios de um servo, pelas cores.
- **[Connect](https://circuitplan.com/#/connect).** Não tem esquema? Escolha sua placa e seus módulos e veja onde vai cada fio. Sem IA. Depois é só montar na
  protoboard.
- **Placas com microcontrolador:** Arduino Uno e Nano, Raspberry Pi Pico e duas placas ESP32.
- **Jumpers ou fios rígidos.** Com fios rígidos, cada passo mostra em quantos milímetros cortar.
- **Verificação antes de ligar:** LED ou capacitor eletrolítico invertido, LED sem resistor, CI sem
  alimentação, sinal de 5 V em uma placa de 3,3 V, motor alimentado pela placa.
- **Compartilhamento.** Um link curto abre o circuito completo. Na [página da
  comunidade](https://circuitplan.com/#/community), dá para abrir, conferir e montar circuitos de outras
  pessoas.

**Quais componentes vocês usam no laboratório?** Se faltar algum que vocês usam nas aulas práticas da
universidade, do instituto federal ou da escola técnica, abra uma
[issue](https://github.com/boraiks/circuitplan.com/issues) com o código dele. Também pode colar a lista de
materiais do roteiro do jeito que está, em português mesmo. Eu confiro o datasheet duas vezes e adiciono.

## As fotos são lidas direito?

**Cerca de 97% de acerto, tanto em esquemas desenhados à mão quanto nos feitos no computador.** Medido em
dezembro de 2026 com 33 esquemas que a IA nunca tinha visto.

<details>
<summary>Detalhes</summary>

| | À mão | No computador |
| --- | --- | --- |
| Componentes lidos corretamente (F1) | 95,5% | 97,0% |
| Ligações lidas corretamente (F1) | 98,1% | 96,6% |

- O percentual acima é a média dos dois valores de F1. O F1 penaliza tanto o que passou despercebido quanto o
  que foi acrescentado a mais. As respostas certas foram escritas à mão antes da primeira leitura. Um chip cujo
  nome não foi reconhecido é comparado pelos nomes impressos nos seus terminais.
- Os 16 esquemas à mão são do [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd) (DFKI, CC BY). Os 17 feitos no
  computador foram criados em programas como Proteus, KiCad, EasyEDA e Tinkercad e vêm do Wikimedia Commons, do
  GitHub e do OSHWLab.
- Os erros mais comuns são ler um µ manuscrito como n, confundir o contato móvel de uma chave com outro dos seus
  terminais e tomar como ligados fios que se cruzam sem ponto. Quando as leituras não concordam sobre um valor,
  um tipo de componente ou um terminal, o app pode perguntar na hora de conferir.
- Os conjuntos de teste continuam crescendo: use os números como referência, não como garantia.

</details>

## Limitações

- Não é um simulador: não diz se o circuito vai fazer o que você espera.
- Por enquanto, só funciona com protoboards de tamanho completo (830 furos).
- A leitura de uma foto pode ter erros, principalmente se o esquema foi desenhado à mão. Compare cada passo
  com o seu esquema antes de ligar a alimentação.

## Privacidade

Arquivos do LTspice e do KiCad e netlists não saem do seu navegador. A foto só é enviada ao serviço de IA
(Anthropic) quando você aperta “Read”, e o CircuitPlan só a guarda se você marcar a opção para isso. Nada do
que você compartilha mostra quem você é. Todos os detalhes (em inglês): [docs/privacy.md](../privacy.md).

## Feedback

A montagem saiu errada? [Abra uma issue](https://github.com/boraiks/circuitplan.com/issues) e anexe o esquema.

## Procuro patrocinadores

O CircuitPlan é gratuito e não tem anúncios. A ideia é ajudar quem está começando no laboratório de eletrônica,
além de professores e makers. Se você vende componentes, placas ou ferramentas para esse público, o seu logo
pode aparecer em todas as páginas do site e aqui também.

**[O que o patrocínio inclui (em inglês)](../sponsors.md)** ·
**[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## Licença

Copyright (C) 2026 boraiks. Software livre sob a [AGPL-3.0](../../LICENSE) (AGPL-3.0-only): você pode usar,
modificar e compartilhar. Se disponibilizar uma versão modificada para outras pessoas, também precisa publicar
as suas alterações. A licença não cobre o nome nem o logo: uma versão modificada precisa ter outro nome.

Se houver alguma diferença, vale o README em inglês.

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

回路図をもとに、ブレッドボードでの組み立てを1ステップずつ案内します。

<a href="https://circuitplan.com"><img src="../hero.webp" width="720" height="405" alt="回路図の写真を読み取り、部品を一覧にして確認し、3Dのブレッドボードに1つずつ挿していく様子。配線はジャンパーワイヤーか単線。最後にボードとモジュールを選ぶと配線が表示され、同じようにブレッドボードで組み立てる。"></a>

**[circuitplan.com](https://circuitplan.com)** · 無料・登録不要 · オープンソース · [スポンサー募集中](#スポンサー募集中)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Hacker News のトップページに掲載、108ポイント（2026年12月11日）"></a>&nbsp;
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="FabScene で紹介（2026年12月6日）"></a>

[English](../../README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt-BR.md) · [Türkçe](README.tr.md) · 日本語 · [简体中文](README.zh-CN.md)

</div>

## 使い方

<table>
  <tr>
    <th width="33%">1. 撮影</th>
    <th width="33%">2. 確認</th>
    <th width="33%">3. 組み立て</th>
  </tr>
  <tr>
    <td><img src="../snap.png" alt="スマートフォンのスタート画面。555の回路図の例と、自分の回路図を撮影するボタン"></td>
    <td><img src="../check.png" alt="上に回路図の写真、下に描き直した回路図。どちらもコンデンサーC1に印が付き、「Same on your schematic?」（お手元の回路図と同じですか？）と表示されている"></td>
    <td><img src="../build.png" alt="全20ステップの8番目。穴c9とc10の上にコンデンサーがあり、プラスとマイナスの足に印が付いている"></td>
  </tr>
  <tr>
    <td valign="top">回路図を撮影します。LTspice（<code>.asc</code>）、KiCad（<code>.kicad_sch</code>）、SPICEネットリスト（<code>.cir</code>、<code>.net</code>）のファイルを開くことも、アプリで回路を描くこともできます。</td>
    <td valign="top">読み取った結果が写真と一緒に表示されます。部品を1つずつ見て、合っていれば次へ進み、違っていれば直します。</td>
    <td valign="top">どの足をどの穴に挿すかは決まっています。3D表示を見ながら部品を1つずつ挿し、電源を入れる前にチェックリストで確認します。</td>
  </tr>
</table>

ファイルはAIを使わず、ブラウザー内で読み込みます。写真の読み取りにはAIを使います。組み立てを始める前に、部品を1つずつ写真と見比べて確認できます。

## 主な機能

- **466種類の部品。** ピン配置はすべてメーカーのデータシートに基づき、2回以上確認しています。一覧は[`catalog/`](../../catalog/)にあります。
- **36種類のモジュール。** HC-SR04、サーボ、モータードライバーなど、スターターキットやロボット工作でおなじみのものです。ピンはお手元の基板に印刷された表示で、サーボの線は色で見分けます。
- **[Connect](https://circuitplan.com/#/connect)。** 回路図がなくても、ボードとモジュールを選ぶだけで、どの線をどこにつなぐかがわかります。AIは使いません。そのあとブレッドボードで組み立てられます。
- **マイコンボード：** Arduino UnoとNano、Raspberry Pi Pico、ESP32ボード2種類。
- **ジャンパーワイヤーと単線に対応。** 単線を使う場合は、切る長さがステップごとにmm単位で表示されます。
- **電源を入れる前のチェック：** LEDや電解コンデンサーの向きの間違い、LEDの抵抗の入れ忘れ、ICの電源のつなぎ忘れ、3.3Vのボードに入る5Vの信号、ボードから直接電源を取っているモーターなど。
- **共有。** 短いリンクから回路全体を開けます。[コミュニティのページ](https://circuitplan.com/#/community)では、ほかの人が投稿した回路を開いて確認し、組み立てることもできます。

## 日本の皆さんへ

[FabScene](https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/)でご紹介いただきました。ありがとうございます。アプリの画面は今のところ英語のみです。

日本でよく使われる部品にも対応しています。

- **2SC1815、2SA1015、2SC945、2SA733、2SC2240、2SA970。** 足の並びは、平らな面を手前にして左からE・C・Bです。2N3904などと違い、真ん中がコレクターになります。回路図に「C1815」や「2SC1815-GR」と書かれていても、同じ部品として扱います。
- **日本メーカーの部品。** 東芝のTBD62083APG（トランジスターアレイ）、シャープのPC817（フォトカプラ）、オムロンのB3F-1000（タクトスイッチ）とG5V-2（リレー）。
- **東芝のロジックIC。** TC74HC00APなどのTC74HCシリーズと、TC4011BPなどのTC4000シリーズは、ピン配置が同じTIのICとして扱います。
- 東芝は2SC1815などのデータシートの公開をすでに終えているため、現在も製造しているUTCとBlue Rocketのデータシートを使っています。

**学校の実験で使っている部品を教えてください。** 大学や高専、工業高校の実験で使う部品がまだ入っていない場合は、[Issue](https://github.com/boraiks/circuitplan.com/issues)で型番をお知らせください。実験テキストの部品表をそのまま貼り付けていただいても構いません。日本語で大丈夫です。データシートを2回確認したうえで追加します。

## 写真の読み取り精度

**手描きの回路図でも、パソコンで描いた回路図でも、約97%です。** 2026年12月に、AIが一度も見たことのない33枚の回路図で測定しました。

<details>
<summary>詳細</summary>

| | 手描き | パソコンで作図 |
| --- | --- | --- |
| 部品の読み取り（F1） | 95.5% | 97.0% |
| 接続の読み取り（F1） | 98.1% | 96.6% |

- 上の精度は、2つのF1スコアの平均です。F1では、見落としも、実際にはないものを読み取った場合も減点されます。正解は、最初の読み取りの前に手作業で書いたものです。名前を読み取れなかったICは、ピンに書かれた名前で比べています。
- 手描きの16枚は[CGHD](https://huggingface.co/datasets/lowercaseonly/cghd)（DFKI、CC BY）の写真です。パソコンで描いた17枚は、Proteus、KiCad、EasyEDA、Tinkercadなどで作られたもので、Wikimedia Commons、GitHub、OSHWLabから集めました。
- 多い間違いは、手書きのµをnと読むこと、スイッチの可動接点を別の端子と取り違えること、点のない交差を接続と見なすことです。値、部品の種類、端子について読み取り結果が食い違うと、確認のときにお尋ねすることがあります。
- テスト用の回路図は今も増やしています。数値は保証ではなく、目安としてご覧ください。

</details>

## ご注意

- シミュレーターではないため、回路が思いどおりに動くかどうかは判断できません。
- 対応しているのは、今のところフルサイズ（830穴）のブレッドボードのみです。
- 写真の読み取りには間違いが出ることがあります。手描きの回路図では特にご注意ください。電源を入れる前に、各ステップを回路図と見比べてください。

## プライバシー

LTspiceやKiCadのファイル、ネットリストがブラウザーの外に送られることはありません。写真は「Read」を押したときにだけAIサービス（Anthropic）へ送信されます。CircuitPlanが写真を保存するのは、保存を許可するチェックを入れた場合だけです。共有した回路に、共有した人の情報は含まれません。詳しくは[docs/privacy.md](../privacy.md)（英語）をご覧ください。

## フィードバック

組み立て方に間違いを見つけたら、回路図を添えて[Issue](https://github.com/boraiks/circuitplan.com/issues)でお知らせください。

## スポンサー募集中

CircuitPlanは無料で、広告もありません。電子回路の実験を始めたばかりの学生、先生方、電子工作を楽しむ方のためのサービスです。こうした方々に部品やボード、工具を販売している企業やショップは、サイトの全ページとこのページにロゴを掲載できます。

**[スポンサー特典の詳細（英語）](../sponsors.md)** · **[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## ライセンス

Copyright (C) 2026 boraiks. [AGPL-3.0](../../LICENSE)（AGPL-3.0-only）のフリーソフトウェアです。自由に使用、改変、共有できます。改変版をほかの人に提供する場合は、変更内容も公開してください。名前とロゴはライセンスの対象外です。改変版には別の名前を付けてください。

英語版のREADMEと内容が異なる場合は、英語版が優先されます。

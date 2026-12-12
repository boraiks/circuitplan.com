<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

回路図から、1ステップずつ組み立てられるブレッドボードの配置を作ります。

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="回路図を読み取り、部品を1つずつ3Dのブレッドボードに挿していく様子。配線はジャンパーワイヤーか、ボードに沿わせる単線。"></a>

**[circuitplan.com](https://circuitplan.com)** · 無料・アカウント不要 · オープンソース · [スポンサー募集](#スポンサー募集)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Hacker News のトップページに掲載、90ポイント（2026年12月11日）"></a><br>
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="FabScene で紹介（2026年12月6日）"></a>

[English](../../README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt-BR.md) · [Türkçe](README.tr.md) · 日本語 · [简体中文](README.zh-CN.md)

</div>

## 使い方

<table>
  <tr>
    <th width="33%">1. 撮る</th>
    <th width="33%">2. 確かめる</th>
    <th width="33%">3. 組む</th>
  </tr>
  <tr>
    <td><img src="../snap.png" alt="スマートフォンで開いたスタート画面。555の回路図と、自分の回路図を撮影するボタン"></td>
    <td><img src="../check.png" alt="回路図の写真と、それを描き直した図。両方でコンデンサーC1に印が付き、「Same on your schematic?」（回路図と同じですか？）と聞いている"></td>
    <td><img src="../build.png" alt="20ステップ中の8番目。コンデンサーが穴h7とh8に立ち、マイナスとプラスの足に印が付いている"></td>
  </tr>
  <tr>
    <td valign="top">回路図を撮影するか、LTspiceの<code>.asc</code>やKiCadの<code>.kicad_sch</code>ファイルを開くか、アプリで描きます。</td>
    <td valign="top">読み取った結果を、写真の横に部品1つずつ表示します。同じなら次へ。違っていれば直します。</td>
    <td valign="top">すべての足に挿す穴が決まります。部品を1つずつ3Dで挿していき、電源を入れる前にチェックリストが出ます。</td>
  </tr>
</table>

ファイルはAIを使わず、ブラウザーの中で読み込みます。写真はClaudeで読み取り、組み立てる前に部品を1つずつ写真と見比べて確認します。

## スポンサー募集

CircuitPlanは無料で、広告もありません。個人開発のプロジェクトで、まだスポンサーがいないため、写真の読み取りにかかる費用はすべて自分で払っています。初めて電子回路の実験をする学生、その先生、そして電子工作を楽しむ人のために作っています。部品やボード、工具を販売されている方は、サイトの全ページとこのページにロゴを掲載できます。

**[スポンサーの特典（英語）](../sponsors.md)** · **[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## できること

- **466点の部品。** ピンはすべてメーカーのデータシートから取り、少なくとも2回読んで確かめています。一覧は[`catalog/`](../../catalog/)にあります。
- **マイコンボード：** Arduino UnoとNano、Raspberry Pi Pico、2種類のESP32ボード。
- **ジャンパーワイヤーか単線か。** 単線の場合は、切る長さを各手順にmmで書いてあります。
- **電源を入れる前のチェック：** 逆向きのLEDや電解コンデンサー、抵抗のないLED、電源のつながっていないICなど。
- **共有。** 短いリンクで回路全体を開けます。[コミュニティのページ](https://circuitplan.com/#/community)では、ほかの人が投稿した回路を開いて確かめ、組み立てられます。

## 日本の皆さんへ

[FabScene](https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/)で紹介していただきました。ありがとうございます。アプリの画面は今のところ英語です。

日本でよく使われる部品も入れました。

- **2SC1815、2SA1015、2SC945、2SA733、2SC2240、2SA970。** 足の並びは、平らな面を手前にして左からE・C・Bです。2N3904などと違い、真ん中がコレクターです。回路図に「C1815」や「2SC1815-GR」と書かれていても、同じ部品として扱います。
- **日本のメーカーの部品。** 東芝のTBD62083APG（トランジスターアレイ）、シャープのPC817（フォトカプラ）、オムロンのB3F-1000（タクトスイッチ）とG5V-2（リレー）。
- **東芝のロジックIC。** TC74HC00APのようなTC74HCシリーズや、TC4011BPのようなTC4000シリーズは、ピン配置が同じTIのICで組み立てます。
- 東芝は2SC1815などのデータシートをもう公開していないため、今も製造しているUTCとBlue Rocketのデータシートを使っています。

**学校の実験で使う部品を教えてください。** 大学や高専、工業高校の実験で使う部品のうち、まだ入っていないものがあれば、[Issue](https://github.com/boraiks/circuitplan.com/issues)で型番を教えてください。実験テキストの部品表をそのまま貼っていただいても構いません。日本語で大丈夫です。データシートを2回読んで追加します。

## 写真の読み取り精度

**手描きの回路図で約96%、コンピューターで描いた回路図で約98%の精度です。** 2026年12月に、AIがまだ見たことのない回路図で測りました。

<details>
<summary>詳細</summary>

| | 手描き | コンピューターで作図 |
| --- | --- | --- |
| 部品の正しさ（F1） | 93.6% | 98.3% |
| 接続の正しさ（F1） | 99.0% | 98.8% |

- 上の精度は、2つのF1スコアの平均です。F1は両方向を数えます。あるものはすべて見つけ、ないものは何も足さない、ということです。
- 手描きの写真は[CGHD](https://huggingface.co/datasets/lowercaseonly/cghd)（DFKI、CC BY）から、コンピューターで描いた回路図はWikimedia Commonsの回路図からランダムに選びました。計器やシミュレーター専用の表示器など、CircuitPlanで組めない部品を使う回路図は除外しています。
- 手描きでよくある間違いは、手書きのµをnと読むことと、矢印を余分な部品と読むことです。2回の読み取りのうち片方だけが見つけた部品については、「確かめる」で質問します。
- テスト用の回路図はまだ増やしているところなので、数字は約束ではなく目安としてご覧ください。

</details>

## 制限

- シミュレーターではありません。回路が思いどおりに動くかどうかは分かりません。
- 今のところ、フルサイズ（830穴）のブレッドボードだけに対応しています。
- 写真を読み間違えることがあり、特に手描きの回路図で起こりやすいです。電源を入れる前に、各ステップを回路図と見比べてください。

## プライバシー

LTspiceやKiCadのファイルがブラウザーの外に出ることはありません。写真がClaude（Anthropic）に送られるのは「Read」を押したときだけで、保存するのは、そのためのチェックを入れた場合だけです。共有したものから、あなたが誰かは分かりません。詳しくは[docs/privacy.md](../privacy.md)（英語）をご覧ください。

## フィードバック

組み立てが間違っていたら、回路図を添えて[Issueを開いてください](https://github.com/boraiks/circuitplan.com/issues)。

## ライセンス

Copyright (C) 2026 boraiks. [AGPL-3.0](../../LICENSE)（AGPL-3.0-only）のフリーソフトウェアです。使うことも、変えることも、共有することもできます。変更した版を他の人に提供する場合は、その変更も公開してください。名前とロゴはライセンスの対象外です。変更した版には別の名前を付けてください。

この日本語版は英語のREADMEを元にしています。内容が異なる場合は、英語版に従ってください。

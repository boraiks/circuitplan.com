<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

照着你的电路图，一步一步在面包板上搭出电路。

<a href="https://circuitplan.com"><img src="../hero.webp" width="720" height="405" alt="读取一张电路图照片，列出并核对元件，然后在 3D 面包板上逐个插入，用杜邦线或硬跳线连接。最后选择一块开发板和一个模块，连线随即出现，并同样在面包板上搭建。"></a>

**[circuitplan.com](https://circuitplan.com)** · 免费，无需注册 · 开源 · [寻求赞助](#寻求赞助)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="登上 Hacker News 首页，108 分（2026 年 12 月 11 日）"></a>&nbsp;
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="日本网站 FabScene 报道（2026 年 12 月 6 日）"></a>

[English](../../README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt-BR.md) · [Türkçe](README.tr.md) · [日本語](README.ja.md) · 简体中文

</div>

## 使用方法

<table>
  <tr>
    <th width="33%">1. 拍照</th>
    <th width="33%">2. 核对</th>
    <th width="33%">3. 搭建</th>
  </tr>
  <tr>
    <td><img src="../snap.png" alt="手机上的首页：一张 555 电路图示例，以及拍摄自己电路图的按钮"></td>
    <td><img src="../check.png" alt="上方是电路图照片，下方是重新绘制的电路图，两张图都标出了电容 C1，并询问“Same on your schematic?”（和你的电路图一致吗？）"></td>
    <td><img src="../build.png" alt="第 8 步，共 20 步：电容位于 c9 和 c10 孔上方，正负极引脚都有标记"></td>
  </tr>
  <tr>
    <td valign="top">给电路图拍张照。也可以打开 LTspice（<code>.asc</code>）、KiCad（<code>.kicad_sch</code>）或 SPICE 网表（<code>.cir</code>、<code>.net</code>）文件，或者直接在应用里画电路。</td>
    <td valign="top">识别结果会和照片一起显示。逐个核对元件：没问题就继续，有错就改。</td>
    <td valign="top">每个引脚插哪个孔都已经排好。跟着 3D 画面逐个插入元件，通电前再对照清单检查一遍。</td>
  </tr>
</table>

文件直接在浏览器里读取，不用 AI。照片由 AI 识别，动手搭建之前，你可以对照照片逐个核对元件。

## 主要功能

- **466 种元件。** 所有引脚信息都来自厂商的数据手册，并至少核对过两遍。完整列表见 [`catalog/`](../../catalog/)。
- **36 种模块**，来自入门套件和机器人制作，例如 HC-SR04、舵机和电机驱动板。引脚以你手中模块上印的标注为准，舵机的线按颜色区分。
- **[Connect](https://circuitplan.com/#/connect)。** 没有电路图？选好开发板和模块，就能看到每根线接到哪里。不用 AI。然后在面包板上搭建。
- **单片机开发板：** Arduino Uno 和 Nano、Raspberry Pi Pico，以及两款 ESP32 开发板。
- **杜邦线或硬跳线。** 使用硬跳线时，每一步都会标明要剪多长（毫米）。
- **通电前检查：** LED 或电解电容接反、LED 没接限流电阻、芯片没接电源、5 V 信号接入 3.3 V 开发板、电机直接由开发板供电。
- **分享。** 一个短链接就能打开整个电路。在[社区页面](https://circuitplan.com/#/community)，你可以打开别人发布的电路，核对后自己动手搭建。

**你们的实验课用哪些元件？** 如果大学、高职或中职实验课上用到的元件还没有收录，欢迎提交 [Issue](https://github.com/boraiks/circuitplan.com/issues)，写上型号就行。也可以直接贴上实验指导书里的元件清单，用中文写就可以。我会把数据手册核对两遍，再把元件加进来。

## 照片识别准确吗？

**无论手绘还是电脑绘制的电路图，准确率都约为 97%。** 2026 年 12 月用 33 张 AI 从未见过的电路图测得。

<details>
<summary>详情</summary>

| | 手绘 | 电脑绘制 |
| --- | --- | --- |
| 元件识别（F1） | 95.5% | 97.0% |
| 连接识别（F1） | 98.1% | 96.6% |

- 上面的准确率是两个 F1 分数的平均值。无论是漏认还是多认，F1 都会扣分。标准答案在第一次识别之前就已人工写好。没能认出型号的芯片，按引脚上标注的名称来比对。
- 16 张手绘图来自 [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd)（DFKI，CC BY）的照片。17 张电脑绘制的电路图由 Proteus、KiCad、EasyEDA、Tinkercad 等软件绘制，取自 Wikimedia Commons、GitHub 和 OSHWLab。
- 最常见的错误，是把手写的 µ 认成 n，把开关的活动触点和其他引脚弄混，以及把没有圆点的交叉线当成相连。如果几次识别在数值、元件类型或引脚上不一致，核对时可能会请你确认。
- 测试用的电路图还在不断增加，这些数字仅供参考，不是保证。

</details>

## 局限

- CircuitPlan 不是仿真软件，无法判断电路能否按你的预期工作。
- 目前只支持全尺寸（830 孔）面包板。
- 照片识别可能出错，手绘图更容易出错。通电前，请把每一步都和电路图对照一遍。

## 隐私

LTspice、KiCad 和网表文件不会离开你的浏览器。只有在你按下“Read”后，照片才会发送给 AI 服务（Anthropic）；只有在你勾选相应选项后，CircuitPlan 才会保存照片。你分享的内容不会显示你是谁。详细说明（英文）：[docs/privacy.md](../privacy.md)。

## 反馈

搭建步骤有错？请[提交 Issue](https://github.com/boraiks/circuitplan.com/issues)，并附上电路图。

## 寻求赞助

CircuitPlan 免费，没有广告。CircuitPlan 面向刚开始上电子实验课的学生、他们的老师和创客。如果你向这些人销售元件、开发板或工具，你的标志可以出现在网站的每个页面和这里。

**[赞助权益（英文）](../sponsors.md)** · **[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## 许可证

Copyright (C) 2026 boraiks. 本项目是采用 [AGPL-3.0](../../LICENSE)（AGPL-3.0-only）许可证的自由软件，你可以使用、修改和分享。如果你把修改后的版本提供给别人使用，也需要公开你的修改。名称和标志不在许可范围内，修改后的版本请使用其他名称。

如与英文版 README 有出入，以英文版为准。

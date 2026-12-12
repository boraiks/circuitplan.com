<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

把电路图变成可以一步一步搭建的面包板布局。

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="读取一张电路图，把元件一个个插到 3D 面包板上，用杜邦线或硬跳线连接。"></a>

**[circuitplan.com](https://circuitplan.com)** · 免费、无需账号 · 开源 · [寻找赞助商](#寻找赞助商)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="登上 Hacker News 首页，90 分（2026年12月11日）"></a><br>
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="FabScene 报道（日本，2026年12月6日）"></a>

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
    <td><img src="../snap.png" alt="手机上的开始页面：一张 555 电路图，以及拍摄你自己电路图的按钮"></td>
    <td><img src="../check.png" alt="上面是电路图的照片，下面是重新绘制的电路图。两边都标出了电容 C1，并询问“Same on your schematic?”（和你的电路图一样吗？）"></td>
    <td><img src="../build.png" alt="第 8 步，共 20 步：一个电容立在 h7 和 h8 两个孔上方，负极和正极引脚都做了标记"></td>
  </tr>
  <tr>
    <td valign="top">给你的电路图拍张照，打开 LTspice 的 <code>.asc</code> 或 KiCad 的 <code>.kicad_sch</code> 文件，或者直接在应用里画。</td>
    <td valign="top">识别结果显示在你的照片旁边，一次一个元件。一样？继续。不一样？改过来。</td>
    <td valign="top">每个引脚都有对应的孔。元件在 3D 中一个个插上，通电前还会给出一份检查清单。</td>
  </tr>
</table>

文件在浏览器里读取，不使用 AI。照片由 Claude 识别，搭建之前，你会把每个元件和照片逐一核对。

## 寻找赞助商

CircuitPlan 免费，也没有广告。这是一个个人项目，目前还没有赞助商，所以每张照片的识别费用都由我自己承担。它是为第一次上电子实验课的学生、他们的老师和创客做的。如果你向他们销售元件、开发板或工具，你的标志可以出现在网站的每个页面和这里。

**[赞助商能得到什么（英文）](../sponsors.md)** · **[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## 能做什么

- **466 种元件。** 每个引脚都来自厂商的数据手册，并且数据手册至少读过两遍。完整列表在 [`catalog/`](../../catalog/)。
- **单片机开发板：** Arduino Uno 和 Nano、Raspberry Pi Pico，以及两款 ESP32 开发板。
- **杜邦线或硬跳线。** 用硬跳线时，每一步都写明要剪多长，单位是毫米。
- **通电前检查：** LED 或电解电容接反、LED 没串限流电阻、芯片没接电源。
- **分享。** 一个短链接就能打开整个电路；在[社区页面](https://circuitplan.com/#/community)上，你可以打开、核对并搭建别人发布的电路。

**告诉我们你们实验课用的元件。** 如果你在大学、高职或中职的实验课上用到的元件还没有收录，请在 [Issue](https://github.com/boraiks/circuitplan.com/issues) 里告诉我们型号。可以直接贴上实验指导书里的元件清单。用中文写就可以。我们会把数据手册读两遍再加进去。

## 照片识别得有多准

**手绘电路图约 96% 准确，电脑绘制的电路图约 98% 准确。** 2026 年 12 月用 AI 从未见过的电路图测得。

<details>
<summary>详情</summary>

| | 手绘 | 电脑绘制 |
| --- | --- | --- |
| 元件识别正确率（F1） | 93.6% | 98.3% |
| 连接识别正确率（F1） | 99.0% | 98.8% |

- 上面的准确率是两个 F1 分数的平均值。F1 同时看两方面：该有的都找到，不该有的一个也不加。
- 手绘照片来自 [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd)（DFKI，CC BY），电脑绘制的电路图是从 Wikimedia Commons 的电路图中随机挑选的。用到 CircuitPlan 搭不了的元件（比如电表或只在仿真软件里才有的显示器）的电路图没有计入。
- 手绘图最常见的错误是把手写的 µ 认成 n，以及把箭头当成多出来的元件。如果两次识别中只有一次看到了某个元件，“核对”步骤会就这个元件向你提问。
- 测试集还在扩充中：这些数字只能作参考，不是承诺。

</details>

## 限制

- 它不是仿真软件：无法判断电路能不能实现你想要的功能。
- 目前只支持全尺寸（830 孔）面包板。
- 照片可能识别错误，手绘图尤其如此。通电前请把每一步都和你的电路图对照一下。

## 隐私

LTspice 和 KiCad 文件永远不会离开你的浏览器。只有在你按下“Read”时，照片才会发送给 Claude（Anthropic）；只有你勾选了相应的选项，我们才会保存照片。你分享的内容不会透露你是谁。详细说明（英文）：[docs/privacy.md](../privacy.md)。

## 反馈

搭建结果不对？请附上电路图[提交 Issue](https://github.com/boraiks/circuitplan.com/issues)。

## 许可证

Copyright (C) 2026 boraiks. 基于 [AGPL-3.0](../../LICENSE)（AGPL-3.0-only）发布的自由软件：你可以使用、修改和分享它。如果你把修改后的版本提供给别人使用，也请公开你的修改。名称和标志不在许可证范围内：修改后的版本需要使用自己的名字。

本中文版基于英文 README。如有不一致，以英文版为准。

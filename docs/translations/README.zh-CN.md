<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

把电路图变成可以一步一步搭建的面包板布局。

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="读取一张电路图，把元件一个个插到 3D 面包板上，用杜邦线或硬跳线连接。"></a>

**[circuitplan.com](https://circuitplan.com)** · 免费、无需账号 · 开源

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

## 能做什么

- **466 种元件**，从电阻、555 到逻辑芯片、运放和 MOSFET。每个引脚都来自厂商的数据手册，并且数据手册至少读过两遍。完整列表在 [`catalog/`](../../catalog/)。
- **单片机开发板。** Arduino Uno 和两款 ESP32 开发板放在面包板旁边；Arduino Nano 和 Raspberry Pi Pico 直接插在面包板上。
- **杜邦线或硬跳线。** 杜邦线从面包板上方拱过去；硬跳线按长度剪好，沿着面包板的行平贴在板上。在 Arduino 或 ESP32 旁边也能用硬跳线：只有开发板自己的连线还是杜邦线。
- **通电前检查。** 它会提醒那些会烧坏元件、或让实验电路完全不工作的错误：LED 接反或没串限流电阻、电解电容接反、芯片没接电源。
- **分享链接。** 用一个链接把整个电路发给同组的同学。

**告诉我们你们实验课用的元件。** 如果你在大学、高职或中职的实验课上用到的元件还没有收录，请在 [Issue](https://github.com/boraiks/circuitplan.com/issues) 里告诉我们型号。可以直接贴上实验指导书里的元件清单。用中文写就可以。我们会把数据手册读两遍再加进去。

## 照片识别得有多准

**手绘电路图约 96% 准确，电脑绘制的电路图约 98% 准确。**

2026 年 12 月，我们用 23 张 AI 从未见过的电路图做了测试：在第一次识别之前先手写好答案，再逐个元件、逐条连接地比对。

<details>
<summary>详情</summary>

| | 手绘 | 电脑绘制 |
| --- | --- | --- |
| 电路图数量 | 11 | 12 |
| 元件识别正确率（F1） | 93.6% | 98.3% |
| 连接识别正确率（F1） | 99.0% | 98.8% |
| 第一次识别就完全正确的电路图 | 11 张中 6 张 | 12 张中 11 张 |
| 回答“核对”步骤的提问后完全正确的电路图 | 11 张中 8 张 | 12 张中 12 张 |

- 上面的准确率是两个 F1 分数的平均值。F1 同时看两方面：该有的都找到，不该有的一个也不加。
- 手绘照片来自 [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd)（DFKI，CC BY），电脑绘制的电路图是从 Wikimedia Commons 的电路图中随机挑选的。另有 7 张用到了 CircuitPlan 搭不了的元件（比如电表或只在仿真软件里才有的显示器），没有计入。
- 手绘图最常见的错误是把手写的 µ 认成 n，以及把箭头当成多出来的元件。如果两次识别中只有一次看到了某个元件，“核对”步骤会就这个元件向你提问。
- 测试集规模很小：这些数字只能作参考，不是承诺。

</details>

## 限制

- 它不是仿真软件。它能让面包板和电路图保持一致，并找出常见的接线错误，但无法判断电路能不能实现你想要的功能。
- 目前只支持全尺寸（830 孔）面包板。
- 照片仍可能识别错误，手绘图尤其如此（见上文）。请在“核对”步骤把每个元件和照片逐一对照。
- 早期版本。通电前请把每一步都和你的电路图对照一下。

## 隐私

无需账号。LTspice 和 KiCad 文件永远不会离开你的浏览器。只有在你按下“Read”时，照片才会发送给 Claude（Anthropic）；我们的服务器不保存任何内容，Anthropic 通常会在 30 天内删除照片，并且不会用它来训练模型。分享链接里保存的是电路，而不是照片。如果你勾选“Keep my photo to improve CircuitPlan”，我们会把这张照片和它的电路保存一年，不附带任何能表明照片属于谁的信息。

## 媒体报道

- [FabScene](https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/)（日本，2026年12月6日）：一款把电路图照片变成面包板搭建步骤的应用（日文）

## 开发

需要 Node.js 22.18 或更高版本。

```bash
npm install
npm run dev    # http://localhost:5173
npm test
```

识别照片需要在 `.env.local` 中设置 Claude API 密钥（复制 `.env.example` 即可）。其他功能都不需要密钥。想知道真实照片的识别效果，可以把照片放进一个文件夹，每张旁边放一个手工做好的标准答案，然后运行 `npm run measure -- <folder>`（原理写在 [`server/measure.ts`](../../server/measure.ts) 的开头）。

搭建结果不对？请附上电路图[提交 Issue](https://github.com/boraiks/circuitplan.com/issues)。添加元件的方法见 [`catalog/README.md`](../../catalog/README.md)（英文）。

## 许可证

Copyright (C) 2026 boraiks. CircuitPlan 是基于 [GNU Affero General Public License v3.0](../../LICENSE)（AGPL-3.0-only）发布的自由软件。你可以使用、修改和分享它。如果你把修改后的版本提供给别人使用，比如做成网站，就需要以同一许可证公开你的修改。

CircuitPlan 的名称和标志不在许可证范围内：基于这份代码的 fork 或服务需要使用自己的名字。

本中文版基于英文 README。如有不一致，以英文版为准。

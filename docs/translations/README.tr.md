<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Bir devre şemasını, adım adım kurabileceğiniz bir breadboard yerleşimine dönüştürür.

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="Bir devre şeması okunuyor ve parçaları, jumper kablolar ya da düz tellerle birlikte tek tek 3D bir breadboard'a yerleştiriliyor."></a>

**[circuitplan.com](https://circuitplan.com)** · ücretsiz, hesap gerekmez · açık kaynak · [sponsor aranıyor](#sponsor-aranıyor)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Hacker News'te öne çıktı: ön sayfa, 90 puan, 11 Aralık 2026"></a><br>
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="FabScene'de yer aldı, Japonya, 6 Aralık 2026"></a>

[English](../../README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt-BR.md) · Türkçe · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

</div>

## Nasıl çalışır

<table>
  <tr>
    <th width="33%">1. Fotoğrafla</th>
    <th width="33%">2. Kontrol et</th>
    <th width="33%">3. Kur</th>
  </tr>
  <tr>
    <td><img src="../snap.png" alt="Telefonda başlangıç sayfası: bir 555 şeması ve kendi şemanızın fotoğrafını çekmek için bir düğme"></td>
    <td><img src="../check.png" alt="Bir şemanın fotoğrafı, altında da yeniden çizilmiş hali. C1 kondansatörü ikisinde de işaretli ve “Same on your schematic?” (Şemanızda da aynı mı?) diye soruluyor"></td>
    <td><img src="../build.png" alt="Adım 8 / 20: bir kondansatör h7 ve h8 deliklerinin üzerinde duruyor, eksi ve artı bacakları işaretli"></td>
  </tr>
  <tr>
    <td valign="top">Şemanızın fotoğrafını çekin, bir LTspice <code>.asc</code> ya da KiCad <code>.kicad_sch</code> dosyası açın veya şemayı uygulamada çizin.</td>
    <td valign="top">Okunan şemayı fotoğrafınızın yanında, parçaları tek tek görerek inceleyin. Aynı mı? Devam edin. Farklı mı? Düzeltin.</td>
    <td valign="top">Her bacak için bir delik belirlenir. Parçalar 3D'de tek tek yerleştirilir ve enerji vermeden önce bir kontrol listesi çıkar.</td>
  </tr>
</table>

Dosyalar yapay zekâ kullanılmadan tarayıcınızın içinde okunur. Fotoğraflar Claude ile okunur ve kurmaya
başlamadan önce her parçayı fotoğrafınızla karşılaştırarak kontrol edersiniz.

## Sponsor aranıyor

CircuitPlan ücretsizdir ve reklam içermez. Tek kişilik bir projedir ve henüz sponsoru yoktur; bu yüzden okuduğu
her fotoğrafın parasını kendim ödüyorum. İlk elektronik laboratuvarına giren öğrenciler, öğretmenleri ve devre
kurmayı sevenler için yapıldı. Onlara parça, kart ya da alet satıyorsanız logonuz sitenin her sayfasında ve
burada yer alabilir.

**[Sponsorlar ne alır (İngilizce)](../sponsors.md)** · **[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## Neler biliyor

- **466 parça.** Her pin üreticinin datasheet'inden alınır ve en az iki kez okunur. Liste
  [`catalog/`](../../catalog/) klasöründe.
- **Mikrodenetleyici kartları:** Arduino Uno ve Nano, Raspberry Pi Pico ve iki ESP32 kartı.
- **Jumper kablo ya da düz tel.** Düz telin kaç mm kesileceğini her adım yazar.
- **Enerji vermeden önce kontrol:** ters takılmış bir LED ya da elektrolitik kondansatör, dirençsiz bir LED,
  beslemesi bağlanmamış bir entegre.
- **Paylaşma.** Kısa bir link devrenin tamamını açar. [Topluluk sayfasında](https://circuitplan.com/#/community) da
  başkalarının gönderdiği devreleri açıp kontrol edebilir ve kurabilirsiniz.

**Okulunuzun laboratuvarında kullanılan parçaları bize yazın.** Üniversitede, meslek yüksekokulunda ya da
meslek lisesinde deneylerde kullandığınız parçalardan listede olmayan varsa, parça kodlarını bir
[issue](https://github.com/boraiks/circuitplan.com/issues) açarak yazın. Deney föyündeki malzeme listesini
olduğu gibi yapıştırabilirsiniz. Türkçe yazabilirsiniz. Datasheet'i iki kez okuyup ekleriz.

## Fotoğraflar ne kadar doğru okunuyor

**Elle çizilmiş şemalarda yaklaşık %96, bilgisayarda çizilmiş şemalarda yaklaşık %98 doğruluk.** Aralık 2026'da,
yapay zekânın daha önce hiç görmediği şemalar üzerinde ölçüldü.

<details>
<summary>Ayrıntılar</summary>

| | Elle çizilmiş | Bilgisayarda çizilmiş |
| --- | --- | --- |
| Doğru okunan parçalar (F1) | %93,6 | %98,3 |
| Doğru okunan bağlantılar (F1) | %99,0 | %98,8 |

- Yukarıdaki doğruluk, iki F1 puanının ortalamasıdır. F1 iki yönü de sayar: orada olan her şey bulunur ve
  olmayan hiçbir şey eklenmez.
- Elle çizilmiş fotoğraflar [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd) veri setinden (DFKI,
  CC BY), bilgisayarda çizilmiş şemalar ise Wikimedia Commons'taki devre şemaları arasından rastgele seçildi.
  CircuitPlan ile kurulamayan parçalar içeren şemalar (örneğin bir ölçü aleti ya da yalnızca simülatörde
  bulunan bir gösterge) dışarıda bırakıldı.
- Elle çizilmiş şemalarda en sık görülen hatalar, elle yazılmış µ harfinin n okunması ve bir okun fazladan
  parça sanılmasıdır. İki okumadan yalnızca biri bir parçayı gördüyse, Kontrol et adımında o parça size
  sorulur.
- Test setleri hâlâ büyüyor: sayıları bir söz olarak değil, fikir vermesi için okuyun.

</details>

## Sınırlar

- Simülatör değildir: devrenin istediğiniz şeyi yapıp yapmadığını söyleyemez.
- Şimdilik yalnızca tam boy (830 delikli) breadboard destekleniyor.
- Bir fotoğraf yanlış okunabilir, en çok da elle çizilmiş bir şema. Enerji vermeden önce her adımı şemanızla
  karşılaştırın.

## Gizlilik

LTspice ve KiCad dosyaları tarayıcınızdan hiç çıkmaz. Bir fotoğraf yalnızca "Read" düğmesine bastığınızda
Claude'a (Anthropic) gönderilir; biz onu yalnızca bunun için olan kutuyu işaretlerseniz saklarız. Paylaştığınız
hiçbir şey kim olduğunuzu göstermez. Bütün ayrıntılar (İngilizce): [docs/privacy.md](../privacy.md).

## Geri bildirim

Yerleşim yanlış mı çıktı? Şemayı da ekleyerek bir [issue açın](https://github.com/boraiks/circuitplan.com/issues).

## Lisans

Copyright (C) 2026 boraiks. [AGPL-3.0](../../LICENSE) (AGPL-3.0-only) kapsamında özgür yazılım: kullanın,
değiştirin, paylaşın. Değiştirilmiş bir sürümü başkalarına sunarsanız değişikliklerinizi de paylaşın. Ad ve logo
lisansın kapsamında değildir: değiştirilmiş bir sürümün kendine ait bir adı olmalıdır.

Bu Türkçe çeviri İngilizce README'ye dayanır. İkisi arasında fark varsa İngilizce sürüm esas alınır.

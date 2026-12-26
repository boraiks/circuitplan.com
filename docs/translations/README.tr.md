<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Elinizdeki devre şemasını breadboard'a nasıl kuracağınızı adım adım gösterir.

<a href="https://circuitplan.com"><img src="../hero.webp" width="720" height="405" alt="Bir devre şemasının fotoğrafı okunuyor, parçalar listelenip kontrol ediliyor, sonra 3D breadboard'a tek tek takılıyor; bağlantılar jumper kabloyla ya da tek damarlı telle yapılıyor. Sonda bir kart ve bir modül seçiliyor, kabloları beliriyor ve onlar da breadboard'da kuruluyor."></a>

**[circuitplan.com](https://circuitplan.com)** · ücretsiz, üyelik yok · açık kaynak · [sponsor arıyorum](#sponsor-arıyorum)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Hacker News ana sayfasında, 108 puan, 11 Aralık 2026"></a>&nbsp;
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="Japonya'dan FabScene'de haber oldu, 6 Aralık 2026"></a>

[English](../../README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt-BR.md) · Türkçe · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

</div>

## Nasıl çalışıyor?

<table>
  <tr>
    <th width="33%">1. Fotoğraf</th>
    <th width="33%">2. Kontrol</th>
    <th width="33%">3. Kurulum</th>
  </tr>
  <tr>
    <td><img src="../snap.png" alt="Telefonda açılış sayfası: örnek bir 555 şeması ve kendi şemanızı çekmeniz için bir düğme"></td>
    <td><img src="../check.png" alt="Üstte şemanın fotoğrafı, altta yeniden çizilmiş hâli. İkisinde de C1 kondansatörü işaretli, altında “Same on your schematic?” (Sizin şemanızda da böyle mi?) sorusu var"></td>
    <td><img src="../build.png" alt="20 adımın 8.'si: kondansatör c9 ve c10 deliklerinin üzerinde, artı ve eksi bacağı işaretli"></td>
  </tr>
  <tr>
    <td valign="top">Şemanızın fotoğrafını çekin. Dilerseniz LTspice (<code>.asc</code>), KiCad (<code>.kicad_sch</code>) ya da SPICE netlist (<code>.cir</code>, <code>.net</code>) dosyası açın veya devreyi uygulamada çizin.</td>
    <td valign="top">Okunan devre, fotoğrafınızla birlikte ekrana gelir. Parçalara tek tek bakın: doğruysa geçin, yanlışsa düzeltin.</td>
    <td valign="top">Hangi bacağın hangi deliğe gireceği hazır. Parçaları 3D görünüme bakarak sırayla takın. Güç vermeden önce de kısa bir kontrol listesi çıkar.</td>
  </tr>
</table>

Dosyalar yapay zekâ kullanılmadan, doğrudan tarayıcınızda okunur. Fotoğrafları ise yapay zekâ okur; kuruluma
geçmeden önce her parçayı fotoğrafınızla karşılaştırırsınız.

## Neler var?

- **466 parça.** Pin bilgilerinin tamamı üreticinin datasheet'inden alındı ve en az iki kez kontrol edildi.
  Liste [`catalog/`](../../catalog/) klasöründe.
- **36 modül.** Başlangıç kitlerinden ve robotik setlerden: HC-SR04, servo, motor sürücü gibi. Pinler kendi
  modülünüzün üzerinde yazan etiketlere göre, servonun kabloları renklerine göre belirtilir.
- **[Connect](https://circuitplan.com/#/connect).** Şemanız yok mu? Kartınızı ve modüllerinizi seçin, hangi kablonun nereye gideceğini görün. Yapay zekâ
  kullanılmaz. Sonra breadboard üzerinde kurun.
- **Mikrodenetleyici kartları:** Arduino Uno ve Nano, Raspberry Pi Pico ve iki ESP32 kartı.
- **Jumper kablo ya da tek damarlı tel.** Tek damarlı tel kullanırsanız her adımda telin kaç mm kesileceği
  yazar.
- **Güç vermeden önce kontrol:** ters takılmış LED ya da elektrolitik kondansatör, dirençsiz LED, beslemesi
  bağlanmamış entegre, 3,3 V'luk karta giren 5 V sinyal, karttan beslenen motor.
- **Paylaşım.** Kısa bir link devrenin tamamını açar. [Topluluk
  sayfasında](https://circuitplan.com/#/community) başkalarının paylaştığı devreleri de inceleyip
  kurabilirsiniz.

**Okulunuzun laboratuvarında hangi parçalar kullanılıyor?** Üniversitede, meslek yüksekokulunda ya da meslek
lisesinde kullandığınız bir parça listede yoksa [issue](https://github.com/boraiks/circuitplan.com/issues)
açıp parça kodunu yazın. Deney föyündeki malzeme listesini olduğu gibi yapıştırabilirsiniz. Türkçe yazmanız
yeterli. Datasheet'ini iki kez kontrol edip eklerim.

## Fotoğraflar ne kadar doğru okunuyor?

**Elle çizilmiş şemalarda da bilgisayarda çizilmiş şemalarda da yaklaşık %97 doğruluk.** Aralık 2026'da, yapay
zekânın daha önce hiç görmediği 33 şemayla ölçüldü.

<details>
<summary>Ayrıntılar</summary>

| | Elle çizilmiş | Bilgisayarda çizilmiş |
| --- | --- | --- |
| Doğru okunan parçalar (F1) | %95,5 | %97,0 |
| Doğru okunan bağlantılar (F1) | %98,1 | %96,6 |

- Yukarıdaki oran iki F1 değerinin ortalaması. F1, hem gözden kaçan hem de fazladan eklenen parça ve
  bağlantıları hata sayar. Doğru cevaplar ilk okumadan önce elle yazıldı. Adı tanınmayan çipler, bacaklarında
  yazan adlara göre karşılaştırıldı.
- Elle çizilmiş 16 şema [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd) veri setinden (DFKI, CC BY).
  Bilgisayarda çizilmiş 17 şema Proteus, KiCad, EasyEDA ve Tinkercad gibi programlarla hazırlanmış; Wikimedia
  Commons, GitHub ve OSHWLab'dan alındı.
- En sık çıkan hatalar: el yazısıyla yazılmış µ'nün n diye okunması, anahtarın hareketli ucunun başka bir
  bacakla karıştırılması ve noktasız kesişen tellerin bağlı sanılması. Okumalar bir değerde, parça türünde ya
  da bacakta uyuşmazsa kontrol adımında size sorulabilir.
- Test setleri büyümeye devam ediyor. Bu sayıları garanti olarak değil, fikir vermesi için paylaşıyorum.

</details>

## Sınırlar

- Simülatör değil; devrenin istediğiniz gibi çalışıp çalışmayacağını söylemez.
- Şimdilik yalnızca tam boy (830 delikli) breadboard destekleniyor.
- Fotoğraflar, özellikle de elle çizilmiş şemalar yanlış okunabilir. Güç vermeden önce her adımı şemanızla
  karşılaştırın.

## Gizlilik

LTspice, KiCad ve netlist dosyalarınız tarayıcınızdan dışarı çıkmaz. Fotoğrafınız ancak “Read” düğmesine
bastığınızda yapay zekâ servisine (Anthropic) gönderilir. CircuitPlan'da saklanması için ayrıca izin kutusunu
işaretlemeniz gerekir. Paylaştığınız devrelerde kim olduğunuz görünmez. Ayrıntılar (İngilizce):
[docs/privacy.md](../privacy.md).

## Geri bildirim

Yerleşim yanlış mı çıktı? Bir [issue açıp](https://github.com/boraiks/circuitplan.com/issues) şemanızı
ekleyin.

## Sponsor arıyorum

CircuitPlan ücretsiz ve reklamsız. Elektronik laboratuvarına yeni başlayan öğrenciler, hocaları ve hobi olarak
devre kuranlar için yapıyorum. Bu kişilere parça, geliştirme kartı ya da alet satıyorsanız logonuz sitenin her
sayfasında ve burada yer alabilir.

**[Sponsorluk ayrıntıları (İngilizce)](../sponsors.md)** ·
**[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## Lisans

Copyright (C) 2026 boraiks. [AGPL-3.0](../../LICENSE) (AGPL-3.0-only) lisanslı özgür yazılım: kullanabilir,
değiştirebilir ve paylaşabilirsiniz. Değiştirdiğiniz sürümü başkalarının kullanımına açarsanız
değişikliklerinizi de paylaşmanız gerekir. İsim ve logo lisansa dahil değil; değiştirilmiş sürümler başka bir
isim kullanmalı.

İngilizce README ile bu metin arasında fark varsa İngilizcesi geçerlidir.

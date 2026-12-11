<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Bir devre şemasını, adım adım kurabileceğiniz bir breadboard yerleşimine dönüştürür.

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="Bir devre şeması okunuyor ve parçaları, jumper kablolar ya da düz tellerle birlikte tek tek 3D bir breadboard'a yerleştiriliyor."></a>

**[circuitplan.com](https://circuitplan.com)** · ücretsiz, hesap gerekmez · açık kaynak

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Hacker News'te öne çıktı: ön sayfa, 11 Aralık 2026"></a><br>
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

## Neler biliyor

- **466 parça**, dirençlerden ve 555'lerden lojik entegrelere, op-amp'lara ve MOSFET'lere kadar. Her pin
  üreticinin datasheet'inden alınır ve en az iki kez okunur. Liste [`catalog/`](../../catalog/) klasöründe.
- **Mikrodenetleyici kartları.** Arduino Uno ve iki ESP32 kartı breadboard'un yanında durur; Arduino Nano ve
  Raspberry Pi Pico breadboard'un üzerine takılır.
- **Jumper kablo ya da düz tel.** Jumper kablolar breadboard'un üzerinden kavis çizerek geçer; düz teller
  gereken uzunlukta kesilir ve breadboard'un satırları boyunca yatırılır. Her adım telin kaç mm kesileceğini,
  delikten deliğe yazar. Düz teller bir Arduino ya da ESP32'nin yanında da kullanılabilir: yalnızca kartın
  kendi kabloları jumper olarak kalır.
- **Enerji vermeden önce kontrol.** Parçaları yakan ya da deney devresinin hiç çalışmamasına yol açan hatalara
  karşı uyarır: ters ya da dirençsiz takılmış bir LED, ters takılmış bir elektrolitik kondansatör, beslemesi
  bağlanmamış bir entegre.
- **Paylaşmak için kısa link.** Share, devrenin tamamını açan `circuitplan.com/s/k7Qm2xP` gibi bir link verir.
  Aynı devre hep aynı linki alır ve link hiç silinmez.
- **Devre topluluğu.** Bir devreyi başkaları bulsun ve kursun diye gönderin: [Topluluk](#topluluk).

**Okulunuzun laboratuvarında kullanılan parçaları bize yazın.** Üniversitede, meslek yüksekokulunda ya da
meslek lisesinde deneylerde kullandığınız parçalardan listede olmayan varsa, parça kodlarını bir
[issue](https://github.com/boraiks/circuitplan.com/issues) açarak yazın. Deney föyündeki malzeme listesini
olduğu gibi yapıştırabilirsiniz. Türkçe yazabilirsiniz. Datasheet'i iki kez okuyup ekleriz.

## Topluluk

[Topluluk sayfasında](https://circuitplan.com/#/community) öğrenciler CircuitPlan ile yaptıkları devreleri
paylaşır; herkes birini açıp kontrol edebilir ve kurabilir. Hesap gerekmez.

- **Kendi devrenizi gönderin.** Build ekranında Share'e, sonra *Post it in the community*'ye basın. Bir
  başlık ve en fazla üç konu seçin: LED, Timer, Logic, Counter, Amplifier, Sensor, Motor, Sound, Power,
  Microcontroller ya da Lab sheet. Devre hemen sayfada görünür.
- **Bir devre bulun.** Başlıkta ya da parça kodunda arayın (`555`, `74LS04`) veya bir konu seçin. Her kart
  şemayı gösterir; kenarındaki ok onu tarayıcınızda çizilen kurulmuş breadboard'a çevirir.
- **Çalıştığını söyleyin.** Topluluktan bir devreyi kurdunuz ve çalıştı mı? Son adımda *It works*'e basın.
  *Most built* başkaları için çalışan devreleri öne alır.
- **Uygun olmayanı bildirin.** Karttaki kırmızı bayrak gönderiyi bildirir; üç farklı ağdan bildirilen
  gönderi biz bakana kadar gizlenir. Yanlışlıkla mı bastınız? *Undo* aynı gün geri alır.

Sayfada bir devreyi kimin gönderdiğini, kurduğunu ya da bildirdiğini gösteren hiçbir şey yoktur.

## Fotoğraflar ne kadar doğru okunuyor

**Elle çizilmiş şemalarda yaklaşık %96, bilgisayarda çizilmiş şemalarda yaklaşık %98 doğruluk.**

Aralık 2026'da, yapay zekânın daha önce hiç görmediği şemalar üzerinde ölçüldü: her parça ve her bağlantı, ilk
okumadan önce elle yazılmış cevaplarla tek tek karşılaştırıldı.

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

- Bir simülatör değildir. Breadboard'u şemayla aynı hale getirir ve sık yapılan bağlantı hatalarını yakalar,
  ama devrenin istediğiniz şeyi yapıp yapmadığını söyleyemez.
- Şimdilik yalnızca tam boy (830 delikli) breadboard destekleniyor.
- Bir fotoğraf yine de yanlış okunabilir, en çok da elle çizilmiş bir şema (yukarıya bakın). Kontrol et
  adımında her parçayı fotoğrafınızla karşılaştırın.
- Erken sürüm. Enerji vermeden önce her adımı şemanızla karşılaştırın.

## Gizlilik

Hesap gerekmez. LTspice ve KiCad dosyaları tarayıcınızdan hiç çıkmaz. Bir fotoğraf yalnızca "Read" düğmesine
bastığınızda Claude'a (Anthropic) gönderilir; sunucumuz hiçbir şey saklamaz, Anthropic de fotoğrafı normalde
30 gün içinde siler ve model eğitiminde kullanmaz. Share'e bastığınızda devre (fotoğraf değil) kısa linkiyle
ve ilk paylaşıldığı günle sunucumuzda saklanır; kimin paylaştığını gösteren hiçbir bilgi tutulmaz.
Topluluğa gönderdiğiniz devre başlığı ve konularıyla herkese açık görünür, yine kimin gönderdiğini gösteren bir
şey olmadan. Günlük sınırlar için ağ adresiniz değil, onun anahtarlı bir özeti tutulur ve bir gün sonra silinir.
Sunucu ayrıca her gün ve ülke için hangi işin kaç kez yapıldığını sayar (okunan fotoğraf, biten kurulum,
paylaşılan devre); kimin yaptığını tutmaz.
"Keep my photo to improve CircuitPlan" kutusunu işaretlerseniz, o fotoğrafı ve devresini, kime ait olduğunu
gösteren hiçbir bilgi olmadan bir yıl saklarız.

## Basında

- [FabScene](https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/), Japonya, 6 Aralık 2026: bir şema fotoğrafını breadboard kurulum adımlarına çeviren uygulama (Japonca)

## Geri bildirim

Yerleşim yanlış mı çıktı? Şemayı da ekleyerek bir
[issue açın](https://github.com/boraiks/circuitplan.com/issues). Parça eklemek için İngilizce olan
[`catalog/README.md`](../../catalog/README.md) dosyasına bakın.

## Lisans

Copyright (C) 2026 boraiks. CircuitPlan, [GNU Affero General Public License v3.0](../../LICENSE) (AGPL-3.0-only)
kapsamında özgür bir yazılımdır. Kullanabilir, değiştirebilir ve paylaşabilirsiniz. Değiştirilmiş bir sürümü
başkalarına, örneğin bir web sitesi olarak sunarsanız, değişikliklerinizi de aynı lisansla paylaşmanız
gerekir.

CircuitPlan adı ve logosu lisansın kapsamında değildir: bu koda dayanan bir fork ya da hizmetin kendine ait
bir adı olmalıdır.

Bu Türkçe çeviri İngilizce README'ye dayanır. İkisi arasında fark varsa İngilizce sürüm esas alınır.

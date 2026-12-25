# BandMap

Android telefondaki navigasyonu Xiaomi Smart Band 11'e taşıyan uygulama: Rota haritası bileğinizde.

> "Navigasyonunuz, doğrudan bileğinizde."

Xiaomi, Mi Fitness ve AstroBox ile bağlantılı değildir.

## 📥 İndir

[![APK indir](https://img.shields.io/github/v/release/brtoz/mi-bandmap?style=for-the-badge&color=red&label=APK%20indir&logo=android)](https://github.com/brtoz/mi-bandmap/releases/latest/download/bandmap.apk)
[![Bileklik RPK indir](https://img.shields.io/github/v/release/brtoz/mi-bandmap?style=for-the-badge&color=red&label=Bileklik%20RPK%20indir&logo=xiaomi)](https://github.com/brtoz/mi-bandmap/releases/latest/download/bandmap-bileklik.rpk)

**[En son sürümü indir (APK)](https://github.com/brtoz/mi-bandmap/releases/latest/download/bandmap.apk)** · [Bileklik uygulaması (RPK)](https://github.com/brtoz/mi-bandmap/releases/latest/download/bandmap-bileklik.rpk) · [Tüm sürümler ve notları](https://github.com/brtoz/mi-bandmap/releases)

- Android 7.0 ve üzeri, 64 bit ARM telefonlar; Mi Fitness ile eşleştirilmiş Xiaomi Smart Band 11.
- **Yalnızca APK yeterli:** bileklik uygulaması onun içindedir. RPK, bileklik uygulamasını AstroBox ile kuracaklar içindir.
- Kurulum adımları için: [Kurulum](#kurulum-kullanıcı).
- Dosyaları yalnızca bu deponun Releases bölümünden indirin. Her sürümün altında dosyaların SHA-256 özeti ve imza
  sertifikasının parmak izi yazılıdır; başka yerlerden alınan kopyalara güvenmeyin.

---

## Ekranlar

Bileklik (tarayıcıda, bilekliğin gerçek şablonundan çizilmiş önizleme; fotoğraf değil):

![Bileklik ekranları](docs/img/band-screens-preview.png)

Gerçek bina verisiyle harita (İstanbul'da simüle bir yolculuğun kareleri):

![Binalı harita](docs/img/band-map-real-data.png)

Telefon (uygulamanın tarayıcı sürümünden ekran görüntüleri):

![Telefon ekranları](docs/img/app-screens.png)

## Neler yapıyor

**Telefon uygulaması**

- Adres ve yer arama (yazarken öneri), haritadan nokta seçme, son gidilenler
- Araba, bisiklet ve yaya için rota; alternatif rotalar
- Adım adım navigasyon: büyük dönüş kartı, ardından gelen dönüş ("sonra"), sokak adı, kalan süre, varış saati, hız
- Yakın, eğik harita: konumunuz gidiş yönünü gösteren mavi bir oktur ve rotanın üzerinde ilerler; sıradaki dönüşte yolun üzerinde beyaz ok çizilir. Harita şehirde ve dönüşlerde yakınlaşır, hızlandıkça uzaklaşır; + / − ile ayarlanır
- Haritayı elle kaydırabilir, **Ortala** ile yolculuğa dönebilirsiniz
- Araba rotasında hız sınırı: haritada kayıtlı sınır **kırmızı halkalı** levhayla, kayıtlı olmayan yolda o yol türünün olağan sınırı **gri halkalı ve "tahmini"** yazısıyla gösterilir. Sınır 3 km/sa'ten fazla aşılınca hız kırmızı (tahminde turuncu) olur
- Haritada arazi gölgesi (ayarlardan kapatılabilir)
- Rotadan çıkınca otomatik yeniden rota
- Hareket etmeden denemek için yolculuk simülasyonu
- Bileklik uygulamasını bilekliğe BandMap'in içinden kurma (yeni; aşağıdaki [Durum](#durum) bölümüne bakın)
- Türkçe arayüz (cihaz İngilizce ise İngilizce), metrik birimler

**Bileklik uygulaması**

- Harita görünümü: önünüzdeki rota, gidiş yönünü gösteren mavi ok, dönüşte beyaz ok, binalar ve yan sokak çıkışları; gidiş yönüne göre döner, dönüşe yaklaşınca yakınlaşır
- Altta solda hız, sağda hız sınırı (kırmızı halka: kayıtlı, gri halka: tahmini)
- Ayrıntı görünümü: büyük dönüş oku, mesafe, sokak adı, hız, hız sınırı
- Kalan süre, kalan mesafe, varış saati ve ilerleme çubuğu
- Dönüşlere yaklaşırken titreşim
- Telefonla bağlantı kesilince eski talimat silinir, yerine kırmızı "Bağlantı yok" uyarısı gelir
- Ekrana dokunarak iki görünüm arasında geçiş; başka kontrol yok. Çıkış, bilekliğin kendi kaydırma hareketiyledir

## Durum

| Parça | Durum |
|---|---|
| Telefon uygulaması | Gerçek bir telefonda çalışıyor. Önceki bir sürümle gerçek GPS yolculuğu yapıldı |
| Telefon → bileklik bağlantısı | Global Xiaomi Smart Band 11'de çalışıyor (Mi Fitness üzerinden, cihaz kimliğiyle) |
| Bileklik uygulaması | Bileklikte çalışıyor: harita, Türkçe harfler ve gerçek GPS ile bir yolculuk görüldü. Bina blokları, yön oku, navigasyon işaretçisi ve büyütülmüş yazılar önizlemede doğrulandı, bileklikte henüz görülmedi |
| BandMap içinden bileklik kurulumu (1.6.0) | **Gerçek bir bileklikte henüz denenmedi.** Yalnızca otomatik testlerle sınandı. Olmazsa AstroBox ile kurun |
| Bağlantı kesilince uyarı, varış ekranı, ekranın kendiliğinden kapanması (1.6.0) | Testlerle ve önizlemede doğrulandı; bileklikte henüz görülmedi |
| Bilekliğin kaydırma hareketiyle çıkış | 1.5.2 ve 1.6.0'da bozuktu; 1.6.1'de düzeltildi, bileklikte henüz denenmedi |
| Arka planda navigasyon | Yok. Navigasyon yalnızca uygulama ekrandayken çalışıyor |
| Arama ve rota | Photon araması telefonda çalıştı. Geoapify araması (aracı üzerinden) ve Valhalla rotası canlı sunuculara karşı doğrulandı |
| Hız sınırı levhası | Gerçek telefonda görüldü |
| Akıcı ve eşzamanlı harita, iki satırlı yazılar (1.5.2) | Testlerle ve önizlemede doğrulandı; telefonda ve bileklikte henüz denenmedi |
| Arazi gölgesi | Tarayıcı sürümünde çalışıyor; telefonda henüz görülmedi |
| Kamera uyarısı | Yok. Açık kaynaklarda güvenilir kamera verisi yok |
| Sokak ağının tamamı | Yok. Haritada rota, yan sokak çıkışları ve binalar (dikdörtgen bloklar olarak) var; diğer sokaklar çizilmiyor |

## Kurulum (kullanıcı)

Gerekenler: Android telefon ve Mi Fitness ile eşleştirilmiş Xiaomi Smart Band 11.

### 1. Telefon

[`bandmap.apk`](https://github.com/brtoz/mi-bandmap/releases/latest/download/bandmap.apk) dosyasını indirip kurun.

### 2. Bileklik

> Bu kurulum 1.6.0 ile geldi ve **gerçek bir bileklikte henüz denenmedi**. Çalışmazsa aşağıdaki
> [AstroBox yolunu](#yedek-yol-astrobox) kullanın.

BandMap'te **Bileklik → Bileklik uygulamasını kur** bölümünü açın. Uygulama şu üç adımı gösterir:

1. **Günlüğü alın.** Mi Fitness'i açın ve bilekliğin bağlanmasını bekleyin. Hemen ardından **Profil → Bu uygulama
   hakkında** sayfasında, mesaj çıkana kadar logoya üst üste dokunun ve onaylayın. Dosya telefonda
   `Download/wearablelog` klasörüne, adı `log.zip` ile biterek yazılır.
2. **Günlüğü seçin.** **Günlük dosyasını seç** ile en yeni zip dosyasını gösterin. BandMap gereken anahtarı ve cihaz
   kimliğini kendisi bulur; bir şey yazmanız gerekmez.
3. **Kurun.** Bilekliği telefonun yanında tutup **Bilekliğe kur** düğmesine basın. "Yakındaki cihazlar" izni sorulursa
   kabul edin. Bitene kadar BandMap'ten çıkmayın; bu sırada Mi Fitness'in bileklikle bağlantısı kesilir.

- **Günlüğü kimseyle paylaşmayın**, hata bildirirken de eklemeyin. İçinde bilekliğinizin gizli anahtarı ve kişisel
  bilgileriniz vardır. Kurulum bitince zip dosyasını silebilirsiniz.
- **Anahtar telefonda kalır.** BandMap onu hiçbir yere göndermez ve kaydetmez; kurulum ekranından çıkınca silinir.
- **Bilekliğin eşleşmesini kaldırmayın.** Mi Fitness'ten silmek, "Yeni telefona bağlan" ya da sıfırlama gerekmez;
  bunlar bilekliğin anahtarını değiştirebilir.
- "Bilekliğe bağlanılamadı" derse büyük olasılıkla bağlantıyı Mi Fitness kullanıyordur. BandMap ne yapacağınızı sırayla gösterir: önce
  yeniden deneyin, sonra Mi Fitness'i durmaya zorlayın.

### 3. Bağlantı

1. Mi Fitness'i açın ve bilekliğe bağlanmasını bekleyin. Kurulum sırasında durdurduysanız kendiliğinden açılmaz.
2. BandMap → **Bileklik → Bilekliğe bağlan**. Global Band 11'i Mi Fitness diğer uygulamalara listelemez; BandMap bu
   yüzden günlükten aldığı cihaz kimliğini kullanır.
3. Bileklikte BandMap'i açın, telefonda bir rota başlatın.

### Yedek yol: AstroBox

[`bandmap-bileklik.rpk`](https://github.com/brtoz/mi-bandmap/releases/latest/download/bandmap-bileklik.rpk) dosyasını
AstroBox ile kurun (QuickApp → dosyayı seçin). BandMap'in bileklik uygulaması ilk kez bu yolla kuruldu ve çalıştı.

- AstroBox bilekliğin anahtarını ister: ya içinde Xiaomi hesabınıza giriş yaparsınız ya da anahtarı elle yazarsınız.
  Her bağlantıda Bluetooth eşleştirmesini yeniler. Ayrıntılar [band-app/README.md](band-app/README.md) içinde.
- Bitince AstroBox'ı kapatın ve 3. adıma geçin.
- Mi Fitness bilekliği listelemezse BandMap'e cihaz kimliği gerekir: yukarıdaki ilk iki adımı yapıp günlük dosyasını
  seçmeniz yeter. Elle yazacaksanız günlükteki `"did"` numarasıdır; `encryptKey` ve `token` gizli anahtardır, onları
  bu alana yazmayın.

İki uygulama aynı anahtarla imzalanmış olmalıdır; Mi Fitness, imzası uyuşmayan uygulamalar arasında mesaj taşımaz. Bu
yüzden ikisini de aynı yerden, bu deponun Releases bölümünden kurun.

## Geliştirme

```
android-app/   Telefon uygulaması (React Native, Expo, TypeScript)
band-app/      Bileklik uygulaması (Xiaomi Vela JS)
proxy/         Geoapify aracısı (Cloudflare Worker); API anahtarı burada durur
poc/           İlk fizibilite denemesi ve imza anahtarı betiği
docs/          Mimari, yol haritası, fizibilite raporu
```

Telefon uygulaması:

```bash
cd android-app && npm install
```

```bash
npm test && npm run typecheck && npm run lint
```

Bileklik uygulaması:

```bash
cd band-app && npm install && npx aiot build
```

```bash
cd band-app && npm test
```

Bileklik ekranının tarayıcı önizlemesi:

```bash
cd band-app && node tools/preview.mjs
```

Geoapify anahtarı uygulamada ve depoda yoktur; istekler anahtarı tutan küçük bir aracıdan geçer
([proxy/README.md](proxy/README.md)). Kendi aracınızı kullanmak için derlemeden önce `android-app/.env.local`
dosyasına adresini yazın; `none` yazarsanız uygulama Geoapify'sız çalışır.

```
EXPO_PUBLIC_GEOAPIFY_PROXY=https://bandmap-proxy.adiniz.workers.dev
```

### APK'yı GitHub'da üretmek

**Actions → "APK ve RPK üret" → Run workflow** iki uygulamayı da derler, imzalar ve
[Releases](https://github.com/brtoz/mi-bandmap/releases) sayfasında yayımlar; yukarıdaki indirme bağlantıları son
sürümü gösterir. Sürüm numarası değişip `main`'e gönderilince de kendiliğinden çalışır. Özel depoda yayımlamaz;
dosyalar çalışmanın sayfasındaki **Artifacts → bandmap** içinde kalır (14 gün).

- Sırayla üç iş çalışır: bileklik uygulaması derlenip imzalanır, telefon uygulaması onu içine alarak derlenir, son iş
  APK'yı imzalayıp yayımlar. İmza anahtarı telefon uygulamasının derlendiği makinede bulunmaz.
- Sürüm numarası üç yerde aynı olmalıdır: `android-app/app.json`, `band-app/src/manifest.json` ve
  `band-app/src/pages/index/index.ux` içindeki `VERSION`. Android ve bileklik `versionCode` değerleri de artırılmalıdır.
- Yayımlanmış bir sürümün dosyaları değiştirilmez; yeni dosya için sürüm numarasını yükseltin.
- Sertifikası, iş dosyasındaki `CERT_SHA256` değerinden farklı olan ya da içindeki bileklik uygulaması yayımlanan
  RPK'dan farklı olan bir APK yayımlanmaz. Kendi anahtarınızı kullanıyorsanız bu değeri değiştirin.

Bir kez, **Settings → Secrets and variables → Actions → New repository secret** ile ekleyin:

| Ad | Değer |
|---|---|
| `SIGNING_KEY_BASE64` | `base64 -w0 poc/signing/bandmap-poc.p12` çıktısı |
| `SIGNING_PASSWORD` | `poc/signing/keystore.properties` içindeki `storePassword` |

### Elle derlemek

Android derlemesi, imzalama ve Xiaomi SDK'sının indirilmesi için
[android-app/README.md](android-app/README.md) dosyasına bakın. İmza anahtarı depoda yoktur;
`poc/make-keys.sh` ile bir kez üretilir ve iki uygulama da onunla imzalanır.

## Nasıl çalışıyor

Bütün hesap telefonda yapılır; bileklik yalnızca gösterir ve titrer.

```
Telefon: konum → navigasyon motoru → bileklik mesajı (JSON, ~500 bayt)
            │
            └─ Xiaomi SDK → Mi Fitness → Bluetooth → Bileklik uygulaması

Yalnızca kurulumda:  BandMap → Bluetooth → Bileklik
```

- Harita ve yer verisi OpenStreetMap'ten gelir; servislerin hepsi arayüz arkasındadır ve
  değiştirilebilir. Hangi servisin ne için kullanıldığı aşağıdaki "Veri kaynakları" bölümündedir.
- Global Band 11'de Mi Fitness bilekliği üçüncü taraf uygulamalara listelemez ve bileklikten gelen
  yanıtları iletmez. Bu yüzden bağlantı cihaz kimliğiyle kurulur ve tek yönlüdür (telefon → bileklik).
- Mi Fitness bilekliğe dosyadan uygulama kuramadığı için kurulumda BandMap bilekliğe kısa süre doğrudan bağlanır. Bunun
  dışında bilekliğin Bluetooth bağlantısı hep Mi Fitness'tedir.

Ayrıntılar: [mimari](docs/ARCHITECTURE.md), [yol haritası](docs/DEVELOPMENT_ROADMAP.md),
[fizibilite raporu](docs/PHASE0_FEASIBILITY.md).

## Veri kaynakları

Geoapify dışında hiçbiri hesap ya da anahtar istemez; uygulamada **Ayarlar → Kaynaklar ve lisanslar** ekranında listelenir.

| Kaynak | Ne için | Lisans |
|---|---|---|
| © OpenStreetMap katkıcıları | Yollar, yerler, sokak adları, binalar, hız sınırları | ODbL 1.0 |
| OpenMapTiles | Harita katman şeması | BSD 3-Clause · CC BY 4.0 |
| OpenFreeMap | Temel harita karoları; bilekliğe giden bina blokları | MIT |
| Mapzen Terrain Tiles | Arazi gölgesi (AWS Open Data) | Kaynağa göre değişir; uygulamada listeli |
| MapLibre | Telefonda harita çizimi | BSD 2-Clause · MIT |
| Geoapify ([aracı](proxy/README.md) üzerinden) | Yer arama, yazarken öneri, noktadan adres; sınırı kayıtlı olmayan yollar için tahmini hız sınırı | Ücretsiz plan: günde 3000 kredi, "Powered by Geoapify" ibaresi zorunlu |
| Photon (komoot) | Aynı arama işi: Geoapify yanıt vermezse ya da günlük kredisi biterse | Apache 2.0 |
| Valhalla (FOSSGIS sunucusu) | Rota, alternatifler, hız sınırları, kavşaklardaki yan yollar | MIT |
| Nominatim, OSRM | Son yedek: Photon ya da Valhalla yanıt vermezse | GPL 3.0 · BSD 2-Clause |

## Tasarım

- **Renkler:** tek marka rengi yeşil (`#0B8043`): logo, düğmeler, talimat kartı ve bileklik paneli. Mavi yalnızca haritadaki rota ve yön oku için kullanılır.
- **Harita:** OpenFreeMap verisi üzerine BandMap'in kendi çizimi (`android-app/src/components/mapStyle.ts`): koyu lacivert zemin, açık renkli yollar, iri sokak adları, alçak 3B binalar.
- **Bileklik yazıları:** akıllı saat navigasyonlarındaki gibi az ve iri: mesafe 40 piksel, sokak adı 22, saat 23.
- **Bileklik önizlemesi:** `node band-app/tools/preview.mjs` gerçek şablonu tarayıcıda çizer; `BANDMAP_FRAMES` ile telefonun ürettiği mesajlar da oynatılabilir.

## Bilinen sınırlar

- Photon ve Valhalla'nın kullanılan sunucuları paylaşımlı topluluk sunucularıdır: az kullanım içindir,
  kesintisiz çalışma sözü yoktur (Valhalla ve OSRM için toplam en fazla saniyede bir istek). Yayın öncesi kendi sunucunuzla
  değiştirilmelidir; adresler `android-app/src/config/index.ts` içindedir.
- Arama sırası Geoapify → Photon → Nominatim. Nominatim'e düşünce öneriler kapanır ve arama, ara tuşuna basınca yapılır.
- OpenStreetMap'te hız sınırı her yolda kayıtlı değildir. Birer deneme rotasında kayıtlı sınırın payı: İstanbul %80,
  Ankara %84, İzmir %81, Antalya %58, Eskişehir %29, Gaziantep %12, Konya %0; ara sokaklarda neredeyse hiç yok.
  Boşluklar Geoapify'ın verdiği, yol türüne göre olağan sınırla doldurulur ve "tahmini" diye işaretlenir. Tahmin
  yoldaki tabeladan farklı olabilir: **her zaman tabelaya uyun.**
- Rotadan çıkınca hız sınırı gösterilmez. Bisiklet ve yaya rotalarında da yoktur.
- Bilekliği Mi Fitness'ten kaldırıp yeniden eklerseniz gizli anahtarı değişir: sonraki kurulum için yeni bir günlük alın.
- Bileklik kurulumu yalnızca Smart Band 11 içindir. Band 10 aynı ekrana sahip ama denenmedi.
- Bileklik uygulaması yalnızca açıkken mesaj alır. İki dakika mesaj gelmez ve dokunulmazsa ekranı açık tutmayı bırakır.
- Harita mesajları yaklaşık 1 KB ve saniyede en fazla bir tane; bileklikte bunun akıcılığı henüz ölçülmedi.
- Binalar dikdörtgen bloklar olarak ve en büyük 26 tanesi çizilir.

Harita verisi © OpenStreetMap katkıcıları.

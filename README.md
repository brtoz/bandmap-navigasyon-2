# BandMap

Android telefondaki navigasyonu Xiaomi Smart Band 11'e taşıyan uygulama: dönüş oku, mesafe, sokak
adı ve rota haritası bileğinizde.

> "Navigasyonunuz, doğrudan bileğinizde."

Xiaomi, Mi Fitness ve AstroBox ile bağlantılı değildir.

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
- Adım adım navigasyon: dönüş oku, mesafe, sokak adı, kalan süre, varış saati, hız
- Araba rotasında hız sınırı levhası (haritada sınır kayıtlıysa); sınır 3 km/sa'ten fazla aşılınca hız kırmızı olur
- Haritada arazi gölgesi (ayarlardan kapatılabilir)
- Rotadan çıkınca otomatik yeniden rota
- Hareket etmeden denemek için yolculuk simülasyonu
- Türkçe arayüz (cihaz İngilizce ise İngilizce), metrik birimler

**Bileklik uygulaması**

- Harita görünümü: önünüzdeki rota, çevredeki binalar, yan sokak çıkışları ve dönüşte yön oku; gidiş yönüne göre döner
- Ayrıntı görünümü: büyük dönüş oku, mesafe, sokak adı, hız, hız sınırı
- Kalan süre, kalan mesafe, varış saati ve ilerleme çubuğu
- Dönüşlere yaklaşırken titreşim
- Ekrana dokunarak (ya da yukarı/aşağı kaydırarak) iki görünüm arasında geçiş

## Durum

| Parça | Durum |
|---|---|
| Telefon uygulaması | Gerçek bir telefonda çalışıyor. Önceki bir sürümle gerçek GPS yolculuğu yapıldı |
| Telefon → bileklik bağlantısı | Global Xiaomi Smart Band 11'de çalışıyor (Mi Fitness üzerinden, cihaz kimliğiyle) |
| Bileklik uygulaması | Bileklikte çalışıyor: harita, Türkçe harfler ve gerçek GPS ile bir yolculuk görüldü. Son sürümdeki bina blokları, yön oku, navigasyon işaretçisi ve büyütülmüş yazılar önizlemede doğrulandı, bileklikte henüz görülmedi |
| Arka planda navigasyon | Yok. Navigasyon yalnızca uygulama ekrandayken çalışıyor |
| Arama, rota, hız sınırı (1.4.0) | Valhalla (rota, hız sınırı) testlerle ve tarayıcıda canlı sunucuya karşı doğrulandı. Photon yalnızca kayıtlı yanıtlarla test edildi: deneme ortamından sunucusuna ulaşılamadı, tarayıcı denemesi yedek servis Nominatim ile geçti. İkisi de telefonda ve bileklikte henüz denenmedi |
| Arazi gölgesi | Tarayıcı sürümünde çalışıyor; telefonda henüz görülmedi |
| Kamera uyarısı | Yok. Açık kaynaklarda güvenilir kamera verisi yok |
| Sokak ağının tamamı | Yok. Haritada rota, yan sokak çıkışları ve binalar (dikdörtgen bloklar olarak) var; diğer sokaklar çizilmiyor |

## Kurulum (kullanıcı)

Gerekenler: Android telefon, Mi Fitness ile eşleştirilmiş Xiaomi Smart Band 11 (Band 10 aynı ekrana
sahip ama denenmedi) ve bilekliğe uygulama kurmak için AstroBox.

1. **Telefon:** `bandmap-<sürüm>.apk` dosyasını kurun.
2. **Bileklik:** `com.bandmap.app.debug.<sürüm>.rpk` dosyasını AstroBox ile kurun
   (QuickApp → dosyayı seçin). AstroBox bilekliğin anahtarını ister ve her bağlantıda Bluetooth
   eşleştirmesini yeniler; ayrıntılar [band-app/README.md](band-app/README.md) içinde.
3. AstroBox'ı kapatın, Mi Fitness'ı açın ve bilekliğe bağlanmasını bekleyin.
4. **Bağlantı:** BandMap → bileklik satırı → **Bilekliğe bağlan**. Mi Fitness bilekliği
   listelemezse (global Band 11'de böyle) "Bileklik cihaz kimliği" alanına bilekliğin `did`
   numarasını yazın. Bu numara Mi Fitness günlüğünde bulunur; anahtar değildir.
5. Bileklikte BandMap'i açın, telefonda bir rota başlatın.

İki dosya aynı anahtarla imzalanmış olmalıdır; Mi Fitness, imzası uyuşmayan uygulamalar arasında
mesaj taşımaz.

## Geliştirme

```
android-app/   Telefon uygulaması (React Native, Expo, TypeScript)
band-app/      Bileklik uygulaması (Xiaomi Vela JS)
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

Bileklik ekranının tarayıcı önizlemesi:

```bash
cd band-app && node tools/preview.mjs
```

Android derlemesi, imzalama ve Xiaomi SDK'sının indirilmesi için
[android-app/README.md](android-app/README.md) dosyasına bakın. İmza anahtarı depoda yoktur;
`poc/make-keys.sh` ile bir kez üretilir ve iki uygulama da onunla imzalanır.

## Nasıl çalışıyor

Bütün hesap telefonda yapılır; bileklik yalnızca gösterir ve titrer.

```
Telefon: konum → navigasyon motoru → bileklik mesajı (JSON, ~500 bayt)
            │
            └─ Xiaomi SDK → Mi Fitness → Bluetooth → Bileklik uygulaması
```

- Harita ve yer verisi OpenStreetMap'ten gelir; servislerin hepsi arayüz arkasındadır ve
  değiştirilebilir. Hangi servisin ne için kullanıldığı aşağıdaki "Veri kaynakları" bölümündedir.
- Global Band 11'de Mi Fitness bilekliği üçüncü taraf uygulamalara listelemez ve bileklikten gelen
  yanıtları iletmez. Bu yüzden bağlantı cihaz kimliğiyle kurulur ve tek yönlüdür (telefon → bileklik).

Ayrıntılar: [mimari](docs/ARCHITECTURE.md), [yol haritası](docs/DEVELOPMENT_ROADMAP.md),
[fizibilite raporu](docs/PHASE0_FEASIBILITY.md).

## Veri kaynakları

Hiçbiri hesap ya da anahtar istemez; uygulamada **Ayarlar → Kaynaklar ve lisanslar** ekranında listelenir.

| Kaynak | Ne için | Lisans |
|---|---|---|
| © OpenStreetMap katkıcıları | Yollar, yerler, sokak adları, binalar, hız sınırları | ODbL 1.0 |
| OpenMapTiles | Harita katman şeması | BSD 3-Clause · CC BY 4.0 |
| OpenFreeMap | Temel harita karoları; bilekliğe giden bina blokları | MIT |
| Mapzen Terrain Tiles | Arazi gölgesi (AWS Open Data) | Kaynağa göre değişir; uygulamada listeli |
| MapLibre | Telefonda harita çizimi | BSD 2-Clause · MIT |
| Photon (komoot) | Yer arama, yazarken öneri, noktadan adres | Apache 2.0 |
| Valhalla (FOSSGIS sunucusu) | Rota, alternatifler, hız sınırları, kavşaklardaki yan yollar | MIT |
| Nominatim, OSRM | Yedek: Photon ya da Valhalla yanıt vermezse | GPL 3.0 · BSD 2-Clause |

**Bilerek kullanılmayanlar** (araştırıldı, nedenleri [mimari belgesinde](docs/ARCHITECTURE.md#data-sources)):

| Kaynak | Neden yok |
|---|---|
| Esri World Imagery (uydu) | Anahtarsız adres teknik olarak çalışıyor ama Esri'nin koşulları Esri yazılımı ya da ücretli abonelik istiyor. Lisanslı yol ArcGIS hesabı ve uygulamaya gömülü anahtar gerektirir |
| Geoapify | API anahtarı zorunlu; APK'ya gömülen anahtar korunamaz |
| Foursquare OS Places | Veri artık hesap ve belirteçle indiriliyor; sorgulanabilir açık bir servis yok |
| Overture Maps (yollar, yerler, binalar) · Microsoft Building Footprints | Yalnızca toplu indirme ve "üretimde kullanmayın" notlu deneme karoları var; sunucusuz bir telefon uygulaması için arama ya da rota servisi sunmuyor. Microsoft binaları ayrıca yalnızca toplu dosya olarak yayımlanıyor |
| MapLibre'nin saat sürümü | Bileklikte çizim alanı (canvas) yok; harita telefonda hesaplanıp kutu ve noktalarla çiziliyor |

## Tasarım

- **Renkler:** tek marka rengi yeşil (`#0B8043`): logo, düğmeler, talimat kartı ve bileklik paneli. Mavi yalnızca haritadaki rota ve konum işaretçisi için kullanılır.
- **Bileklik yazıları:** akıllı saat navigasyonlarındaki gibi az ve iri: mesafe 40 piksel, sokak adı 22, saat 23.
- **Bileklik önizlemesi:** `node band-app/tools/preview.mjs` gerçek şablonu tarayıcıda çizer; `BANDMAP_FRAMES` ile telefonun ürettiği mesajlar da oynatılabilir.

## Bilinen sınırlar

- Photon ve Valhalla'nın kullanılan sunucuları paylaşımlı topluluk sunucularıdır: az kullanım içindir,
  kesintisiz çalışma sözü yoktur (Valhalla ve OSRM için toplam en fazla saniyede bir istek). Yayın öncesi kendi sunucunuzla
  değiştirilmelidir; adresler `android-app/src/config/index.ts` içindedir.
- Photon yanıt vermezse arama Nominatim'e düşer; o sırada öneriler kapanır ve arama, ara tuşuna basınca yapılır.
- Hız sınırı yalnızca OpenStreetMap'te kayıtlı yollarda görünür (İstanbul'daki bir deneme rotasında
  yolun yaklaşık dörtte birinde). Kayıt yoksa levha gösterilmez; tahmin yapılmaz. Rotadan çıkınca da gösterilmez.
- Bilekliği Mi Fitness'tan kaldırıp yeniden eklerseniz cihaz kimliği ve AstroBox anahtarı değişir.
- Bileklik uygulaması yalnızca açıkken mesaj alır.
- Harita mesajları yaklaşık 1 KB ve saniyede en fazla bir tane; bileklikte bunun akıcılığı henüz ölçülmedi.
- Binalar dikdörtgen bloklar olarak ve en büyük 26 tanesi çizilir.

Harita verisi © OpenStreetMap katkıcıları.

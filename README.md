# BandMap

Android telefondaki navigasyonu Xiaomi Smart Band 11'e taşıyan uygulama: Rota haritası bileğinizde.

> "Navigasyonunuz, doğrudan bileğinizde."

Xiaomi, Mi Fitness ve AstroBox ile bağlantılı değildir.

## 📥 İndir

[![APK indir](https://img.shields.io/github/v/release/brtoz/bandmap-navigasyon-2?style=for-the-badge&color=red&label=APK%20indir&logo=android)](https://github.com/brtoz/bandmap-navigasyon-2/releases/latest/download/bandmap.apk)
[![Bileklik RPK indir](https://img.shields.io/github/v/release/brtoz/bandmap-navigasyon-2?style=for-the-badge&color=red&label=Bileklik%20RPK%20indir&logo=xiaomi)](https://github.com/brtoz/bandmap-navigasyon-2/releases/latest/download/bandmap-bileklik.rpk)

**[En son sürümü indir (APK)](https://github.com/brtoz/bandmap-navigasyon-2/releases/latest/download/bandmap.apk)** · [Bileklik uygulaması (RPK)](https://github.com/brtoz/bandmap-navigasyon-2/releases/latest/download/bandmap-bileklik.rpk) · [Tüm sürümler ve notları](https://github.com/brtoz/bandmap-navigasyon-2/releases)

- Android 7.0 ve üzeri, 64 bit ARM telefonlar; Mi Fitness ile eşleştirilmiş Xiaomi Smart Band 11.
- Kurulum adımları için: [Kurulum](#kurulum-kullanıcı). İki dosyayı birlikte kurun.
- Dosyaları yalnızca bu deponun Releases bölümünden indirin. Her sürümün altında dosyaların SHA-256 özeti ve imza
  sertifikasının parmak izi yazılıdır; başka yerlerden alınan kopyalara güvenmeyin.
- Bu APK'da Geoapify anahtarı yoktur: arama Photon ile yapılır, hız sınırı yalnızca haritada kayıtlı yollarda görünür.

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
- Türkçe arayüz (cihaz İngilizce ise İngilizce), metrik birimler

**Bileklik uygulaması**

- Harita görünümü: önünüzdeki rota, gidiş yönünü gösteren mavi ok, dönüşte beyaz ok, binalar ve yan sokak çıkışları; gidiş yönüne göre döner, dönüşe yaklaşınca yakınlaşır
- Altta solda hız, sağda hız sınırı (kırmızı halka: kayıtlı, gri halka: tahmini)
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
| Arama ve rota | Photon araması telefonda çalıştı. Geoapify araması ve Valhalla rotası tarayıcı sürümünde canlı sunuculara karşı doğrulandı |
| Hız sınırı, yön oku, yakın harita (1.5.0) | Testlerle ve tarayıcı sürümünde canlı verilerle doğrulandı; telefonda ve bileklikte henüz denenmedi |
| Arazi gölgesi | Tarayıcı sürümünde çalışıyor; telefonda henüz görülmedi |
| Kamera uyarısı | Yok. Açık kaynaklarda güvenilir kamera verisi yok |
| Sokak ağının tamamı | Yok. Haritada rota, yan sokak çıkışları ve binalar (dikdörtgen bloklar olarak) var; diğer sokaklar çizilmiyor |

## Kurulum (kullanıcı)

Gerekenler: Android telefon, Mi Fitness ile eşleştirilmiş Xiaomi Smart Band 11 (Band 10 aynı ekrana
sahip ama denenmedi) ve bilekliğe uygulama kurmak için AstroBox.

1. **Telefon:** [`bandmap.apk`](https://github.com/brtoz/bandmap-navigasyon-2/releases/latest/download/bandmap.apk) dosyasını indirip kurun.
2. **Bileklik:** [`bandmap-bileklik.rpk`](https://github.com/brtoz/bandmap-navigasyon-2/releases/latest/download/bandmap-bileklik.rpk) dosyasını AstroBox ile kurun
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

Geoapify anahtarı (isteğe bağlı; anahtarsız uygulama Photon ile arar ve yalnızca kayıtlı hız
sınırlarını gösterir): derlemeden önce `android-app/.env.local` dosyasına yazın. Bu dosya git'e girmez.

```
EXPO_PUBLIC_GEOAPIFY_KEY=anahtarınız
```

Anahtar APK'nın içine girer ve dosyayı alan herkes onu okuyabilir. Anahtarlı APK'yı herkese açık
paylaşmayın; paylaşacaksanız anahtarsız derleyin.

### APK'yı GitHub'da üretmek

**Actions → "APK ve RPK üret" → Run workflow** iki uygulamayı da derler, imzalar ve
[Releases](https://github.com/brtoz/bandmap-navigasyon-2/releases) sayfasında yayımlar; yukarıdaki indirme bağlantıları son
sürümü gösterir. Sürüm numarası değişip `main`'e gönderilince de kendiliğinden çalışır. Özel depoda yayımlamaz;
dosyalar çalışmanın sayfasındaki **Artifacts → bandmap** içinde kalır (14 gün).

Bir kez, **Settings → Secrets and variables → Actions → New repository secret** ile ekleyin:

| Ad | Değer |
|---|---|
| `SIGNING_KEY_BASE64` | `base64 -w0 poc/signing/bandmap-poc.p12` çıktısı |
| `SIGNING_PASSWORD` | `poc/signing/keystore.properties` içindeki `storePassword` |
| `GEOAPIFY_KEY` | İsteğe bağlı. Yalnızca depo özelse (private) kullanılır |

Herkese açık bir depoda bu çıktıları GitHub'a giriş yapan herkes indirebilir. Geoapify anahtarı bu yüzden
orada APK'ya konmaz: arama Photon ile yapılır, yalnızca kayıtlı hız sınırları gösterilir.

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
```

- Harita ve yer verisi OpenStreetMap'ten gelir; servislerin hepsi arayüz arkasındadır ve
  değiştirilebilir. Hangi servisin ne için kullanıldığı aşağıdaki "Veri kaynakları" bölümündedir.
- Global Band 11'de Mi Fitness bilekliği üçüncü taraf uygulamalara listelemez ve bileklikten gelen
  yanıtları iletmez. Bu yüzden bağlantı cihaz kimliğiyle kurulur ve tek yönlüdür (telefon → bileklik).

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
| Geoapify (anahtar varsa) | Yer arama, yazarken öneri, noktadan adres; sınırı kayıtlı olmayan yollar için tahmini hız sınırı | Ücretsiz plan: günde 3000 kredi, "Powered by Geoapify" ibaresi zorunlu |
| Photon (komoot) | Aynı arama işi: anahtar yoksa ya da Geoapify yanıt vermezse | Apache 2.0 |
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
- Bilekliği Mi Fitness'tan kaldırıp yeniden eklerseniz cihaz kimliği ve AstroBox anahtarı değişir.
- Bileklik uygulaması yalnızca açıkken mesaj alır.
- Harita mesajları yaklaşık 1 KB ve saniyede en fazla bir tane; bileklikte bunun akıcılığı henüz ölçülmedi.
- Binalar dikdörtgen bloklar olarak ve en büyük 26 tanesi çizilir.

Harita verisi © OpenStreetMap katkıcıları.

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

- Adres ve yer arama, haritadan nokta seçme, son gidilenler
- Araba, bisiklet ve yaya için rota; alternatif rotalar
- Adım adım navigasyon: dönüş oku, mesafe, sokak adı, kalan süre, varış saati, hız
- Rotadan çıkınca otomatik yeniden rota
- Hareket etmeden denemek için yolculuk simülasyonu
- Türkçe arayüz (cihaz İngilizce ise İngilizce), metrik birimler

**Bileklik uygulaması**

- Harita görünümü: önünüzdeki rota, çevredeki binalar, yan sokak çıkışları ve dönüşte yön oku; gidiş yönüne göre döner
- Ayrıntı görünümü: büyük dönüş oku, mesafe, sokak adı, hız
- Kalan süre, kalan mesafe, varış saati ve ilerleme çubuğu
- Dönüşlere yaklaşırken titreşim
- Ekrana dokunarak (ya da yukarı/aşağı kaydırarak) iki görünüm arasında geçiş

## Durum

| Parça | Durum |
|---|---|
| Telefon uygulaması | Gerçek bir telefonda çalışıyor. Gerçek GPS ile bir yolculuk henüz denenmedi; simülasyonla denendi |
| Telefon → bileklik bağlantısı | Global Xiaomi Smart Band 11'de çalışıyor (Mi Fitness üzerinden, cihaz kimliğiyle) |
| Bileklik uygulaması | Bileklikte çalışıyor: harita, Türkçe harfler ve gerçek GPS ile bir yolculuk görüldü. Son sürümdeki bina blokları, yön oku, navigasyon işaretçisi ve büyütülmüş yazılar önizlemede doğrulandı, bileklikte henüz görülmedi |
| Arka planda navigasyon | Yok. Navigasyon yalnızca uygulama ekrandayken çalışıyor |
| Hız sınırı ve kamera uyarısı | Yok. Kullanılan rota servisi bu veriyi vermiyor |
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

- Harita ve yer verisi OpenStreetMap'ten gelir: OpenFreeMap (harita), OSRM (rota), Nominatim (arama).
  Hepsi arayüz arkasındadır ve değiştirilebilir.
- Global Band 11'de Mi Fitness bilekliği üçüncü taraf uygulamalara listelemez ve bileklikten gelen
  yanıtları iletmez. Bu yüzden bağlantı cihaz kimliğiyle kurulur ve tek yönlüdür (telefon → bileklik).

Ayrıntılar: [mimari](docs/ARCHITECTURE.md), [yol haritası](docs/DEVELOPMENT_ROADMAP.md),
[fizibilite raporu](docs/PHASE0_FEASIBILITY.md).

## Tasarım

- **Renkler:** tek marka rengi yeşil (`#0B8043`): logo, düğmeler, talimat kartı ve bileklik paneli. Mavi yalnızca haritadaki rota ve konum işaretçisi için kullanılır.
- **Bileklik yazıları:** akıllı saat navigasyonlarındaki gibi az ve iri: mesafe 40 piksel, sokak adı 22, saat 23.
- **Bileklik önizlemesi:** `node band-app/tools/preview.mjs` gerçek şablonu tarayıcıda çizer; `BANDMAP_FRAMES` ile telefonun ürettiği mesajlar da oynatılabilir.

## Bilinen sınırlar

- Ücretsiz arama servisi yazarken öneri vermeye izin vermediği için arama, ara tuşuna basınca yapılır.
- Kullanılan rota sunucusu paylaşımlı bir topluluk sunucusudur; yayın öncesi değiştirilmelidir.
- Bilekliği Mi Fitness'tan kaldırıp yeniden eklerseniz cihaz kimliği ve AstroBox anahtarı değişir.
- Bileklik uygulaması yalnızca açıkken mesaj alır.
- Harita mesajları yaklaşık 1 KB ve saniyede en fazla bir tane; bileklikte bunun akıcılığı henüz ölçülmedi.
- Binalar dikdörtgen bloklar olarak ve en büyük 26 tanesi çizilir.

Harita verisi © OpenStreetMap katkıcıları.

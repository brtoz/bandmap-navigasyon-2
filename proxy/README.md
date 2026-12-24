# Geoapify aracısı

BandMap ile Geoapify arasında duran küçük bir Cloudflare Worker. Geoapify anahtarı yalnızca burada durur;
APK'da ve depoda yoktur.

```
Telefon → aracı (anahtarı ekler) → Geoapify
```

## Kurulum

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/brtoz/mi-bandmap/tree/main/proxy)

1. Düğmeye basın, Cloudflare hesabı açın ya da giriş yapın (ücretsiz plan yeterli) ve GitHub'ı bağlayın.
2. `GEOAPIFY_KEY` alanına Geoapify anahtarınızı yazın ve **Deploy** deyin.
3. Çıkan `https://….workers.dev` adresini tarayıcıda açın. `"key":"set"` görünüyorsa hazırdır.
4. Uygulamayı bu adresle derleyin: `EXPO_PUBLIC_GEOAPIFY_PROXY=https://….workers.dev`. Adres gizli değildir. (Projenin
   kendi aracısının adresi `android-app/src/config/index.ts` içinde hazırdır.)

Cloudflare bu klasörün bir kopyasını GitHub hesabınızda ayrı bir depo olarak açar; anahtar oraya yazılmaz.

## Ne yapar, ne yapmaz

- Yalnızca uygulamanın üç isteğini geçirir: arama, noktadan adres, yol eşleştirme (hız sınırı). Gerisi 404 alır.
- Bir internet adresinden dakikada yaklaşık 120 kredilik istekten fazlasını reddeder (429). IPv6'da aynı ağdaki
  (/64) adresler birlikte sayılır.
- Arama metnini ve konumu kaydetmez, arayanın adresini Geoapify'a iletmez.
- Aracının adresini bilen biri onu kullanabilir; sınır bunu yavaşlatır, tamamen engellemez. Günlük kredi biterse
  uygulama aramada Photon'a döner ve tahmini hız sınırını göstermez.

## Güncelleme

Uygulamanın yeni sürümü aracıyı güncellemez. Bu klasördeki kod değişince `npm run deploy` ile (ya da Cloudflare'in açtığı
depoya değişikliği aktararak) yeniden yayımlayın.

## Geliştirme

```bash
npm install && npm test
```

Yerelde çalıştırmak için `.dev.vars.example` dosyasını `.dev.vars` adıyla kopyalayıp anahtarı yazın, sonra:

```bash
npm run dev
```

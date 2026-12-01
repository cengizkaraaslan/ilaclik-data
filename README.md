# ilaclik-data

İlaçlık uygulamasının ilaç kataloğu. TİTCK'in herkese açık haftalık listelerinden otomatik üretilir
ve GitHub Pages üzerinden yayımlanır. Kişisel veri içermez.

## Kaynaklar

- [Ruhsatlı Beşeri Tıbbi Ürünler Listesi](https://www.titck.gov.tr/dinamikmodul/85): barkod, ad, etkin madde, ATC kodu
- [SKRS E-Reçete İlaç ve Diğer Farmasötik Ürünler Listesi](https://www.titck.gov.tr/dinamikmodul/43): piyasa durumu (aktif/pasif), reçete türü

## Yayımlanan dosyalar (`docs/`)

| Dosya | İçerik |
|---|---|
| `version.json` | `{ v, date, count, minDelta }` — uygulama her kontrolde yalnız bunu okur |
| `delta/<v>.json` | `{ v, from, up, del }` — bir önceki sürümden farklar (eklenen/değişen satırlar, silinen barkodlar) |
| `catalog.json` | `{ v, date, cols, rows }` — tam liste |

Satır sütunları: `gtin, name, ing, atc, rx, st`

- `rx`: reçete türü — `K` kırmızı, `Y` yeşil, `M` mor, `T` turuncu, boş = normal
- `st`: `a` piyasada aktif, `p` pasif, boş = SKRS listesinde yok

Uygulama geride kaldıysa yalnız aradaki `delta` dosyalarını indirir. Son 12 fark tutulur; daha
eski sürümdeki cihazlar tam listeyi indirir.

## Takviye kataloğu (`docs/takviye/`)

Gıda takviyeleri ve sporcu besinleri için barkod → ürün adı, marka, kategori listesi. Kaynak: çok
markalı bir takviye mağazasının herkese açık ürün sayfaları (yalnız "Vitamin ve Sağlık" kategorisi).
Dosya düzeni ilaç kataloğuyla aynıdır (`version.json`, `delta/<v>.json`, `catalog.json`);
satır sütunları: `gtin, name, brand, cat`.

`.github/workflows/takviye.yml` her çarşamba çalışır. Siteye yük olmaması için her ürün sayfası
bir kez açılır ve sonuç `data/takviye-state.json` dosyasında tutulur; sonraki haftalarda yalnız yeni
ürünlere ve 45 günden eski takviye kayıtlarına bakılır. İstekler arasında bekleme vardır; art arda
hata alınırsa iş durur ve yayımlamaz.

## Çalışma

`.github/workflows/katalog.yml` her salı çalışır: listeleri indirir, kataloğu üretir, değişiklik
varsa `docs/` altına işler. Liste değişmediyse hiçbir şey yapmaz. Kaynak bozuk görünürse (kayıt
sayısı yüzde 10'dan fazla düşerse ya da beklenen sütunlar bulunamazsa) iş hata verir ve
yayımlamaz; uygulamalar eldeki listeyle çalışmaya devam eder.

Elle çalıştırmak için: Actions → "İlaçlık katalog güncelleme" → Run workflow. Yerelde:

```bash
npm ci
npm test
npm run build
```

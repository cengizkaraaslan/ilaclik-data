/**
 * Takviye kataloğu ÖN DENEMESİ — hiçbir şey yayımlamaz, yalnızca rapor yazar.
 *
 * Mağazanın site haritasını okur, eşit aralıklarla N ürün sayfası açar (yavaşça) ve kaçında barkod,
 * ad ve marka okunabildiğini raporlar. Amaç: (1) bu sunucudan siteye erişilebiliyor mu,
 * (2) sayfaların ne kadarı kullanılabilir veri veriyor, (3) hangi markalar var.
 *
 * Kullanım: node scripts/takviye-probe.mjs [N=40]
 */
import { parseProductPage, parseSitemap } from './takviye-lib.mjs';

const SITEMAP = 'https://vitaminbox.com.tr/products.xml';
const N = Math.max(1, parseInt(process.argv[2] ?? '40', 10));
const DELAY_MS = 1200;
const UA = 'Mozilla/5.0 (compatible; ilaclik-katalog/1.0; haftalik urun barkod listesi)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xml' }, signal: AbortSignal.timeout(40000) });
  return { status: res.status, text: res.ok ? await res.text() : '' };
}

const sm = await get(SITEMAP);
console.log(`site haritası: HTTP ${sm.status}, ${(sm.text.length / 1e6).toFixed(2)} MB`);
if (sm.status !== 200) process.exit(1);

const urls = parseSitemap(sm.text);
const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
console.log(`ürün adresi: ${urls.length}, son 7 günde değişen: ${urls.filter((u) => u.lastmod > weekAgo).length}`);

// Adres başındaki kelimeye göre kaba marka dağılımı (sayfa açmadan).
const slugBrand = new Map();
for (const u of urls) {
  const first = new URL(u.loc).pathname.split('/')[1]?.split('-')[0] ?? '';
  slugBrand.set(first, (slugBrand.get(first) ?? 0) + 1);
}
const topSlugs = [...slugBrand].sort((a, b) => b[1] - a[1]).slice(0, 40);
console.log(`adres ön ekine göre en sık 40: ${topSlugs.map(([k, v]) => `${k}(${v})`).join(' ')}`);

const step = Math.max(1, Math.floor(urls.length / N));
const sample = urls.filter((_, i) => i % step === 0).slice(0, N);
const status = new Map();
const brands = new Map();
let withBarcode = 0;
const examples = [];
for (const u of sample) {
  let r;
  try {
    r = await get(u.loc);
  } catch (e) {
    r = { status: `hata:${e.name}`, text: '' };
  }
  status.set(r.status, (status.get(r.status) ?? 0) + 1);
  const p = r.text ? parseProductPage(r.text) : null;
  if (p) {
    withBarcode++;
    brands.set(p.brand || '(marka yok)', (brands.get(p.brand || '(marka yok)') ?? 0) + 1);
    if (examples.length < 8) examples.push(`${p.barcodes.join(',')} | ${p.brand} | ${p.name}`);
  }
  await sleep(DELAY_MS);
}
console.log(`açılan sayfa: ${sample.length}, HTTP dağılımı: ${[...status].map(([k, v]) => `${k}×${v}`).join(' ')}`);
console.log(`barkod + ad okunan: ${withBarcode}/${sample.length} (%${Math.round((100 * withBarcode) / sample.length)})`);
console.log(`örnekteki markalar: ${[...brands].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}(${v})`).join(', ')}`);
console.log('örnekler:\n' + examples.map((e) => '  ' + e).join('\n'));

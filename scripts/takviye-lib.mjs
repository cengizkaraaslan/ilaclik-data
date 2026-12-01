// Takviye mağazası ürün sayfalarından barkod/ad/marka çıkarma — saf yardımcılar (ağ yok).

/** Site haritasından { loc, lastmod } listesi. */
export function parseSitemap(xml) {
  const out = [];
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = m[1].match(/<loc>\s*([^<\s]+)\s*<\/loc>/)?.[1];
    if (!loc) continue;
    out.push({ loc, lastmod: m[1].match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/)?.[1] ?? '' });
  }
  return out;
}

const decode = (s) =>
  String(s ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

/** EAN-8/12/13/14 sağlama basamağı doğru mu? (Stok kodlarını barkod sanmamak için.) */
export function validEan(code) {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  const d = [...code].map(Number);
  const check = d.pop();
  let sum = 0;
  d.reverse().forEach((n, i) => (sum += n * (i % 2 === 0 ? 3 : 1)));
  return (10 - (sum % 10)) % 10 === check;
}

function findProductLd(html) {
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let data;
    try {
      data = JSON.parse(m[1]);
    } catch {
      continue;
    }
    const stack = Array.isArray(data) ? [...data] : [data];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      const type = node['@type'];
      if (type === 'Product' || (Array.isArray(type) && type.includes('Product'))) return node;
      if (Array.isArray(node['@graph'])) stack.push(...node['@graph']);
    }
  }
  return null;
}

/**
 * Ürün sayfasından bilgileri çıkarır. Barkod kaynakları (sırayla): sayfa verisindeki
 * "barcodeList", yapısal verideki gtin/mpn. Geçerli barkod yoksa null döner.
 * Dönüş: { barcodes: string[], name, brand }
 */
export function parseProductPage(html) {
  const ld = findProductLd(html);
  const codes = new Set();
  for (const m of html.matchAll(/"barcodeList"\s*:\s*\[([^\]]*)\]/g)) {
    for (const c of m[1].matchAll(/"(\d{8,14})"/g)) codes.add(c[1]);
  }
  if (ld) {
    for (const k of ['gtin13', 'gtin', 'gtin12', 'gtin14', 'gtin8', 'mpn']) {
      const v = typeof ld[k] === 'string' ? ld[k].replace(/\s/g, '') : '';
      if (/^\d{8,14}$/.test(v)) codes.add(v);
    }
  }
  const barcodes = [...codes].filter(validEan);
  const name = decode(ld?.name ?? html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/)?.[1] ?? '');
  if (barcodes.length === 0 || !name) return null;
  const brand = decode(typeof ld?.brand === 'object' ? ld.brand?.name : ld?.brand);
  return { barcodes, name, brand };
}

/** Sayfanın kategori yolu (yapısal verideki BreadcrumbList); yoksa boş dizi. */
export function parseBreadcrumb(html) {
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      if (j?.['@type'] === 'BreadcrumbList' && Array.isArray(j.itemListElement)) {
        return j.itemListElement.map((e) => decode(e?.name ?? e?.item?.name ?? ''));
      }
    } catch {
      // bozuk blok → sıradaki
    }
  }
  return [];
}

/** Takviye sayılan üst kategori (mağazanın kendi sınıflandırması). */
export const SUPPLEMENT_TOP = 'Vitamin ve Sağlık';

/**
 * Kategori yolundan takviye mi? Yol: [site, "Tüm Ürünler", ÜST, ALT, …, ürün adı].
 * Takviyeyse alt kategoriyi döndürür (ör. "Omega Takviyeleri"); değilse null.
 * Alt kategori yoksa (yol doğrudan ürün adına iniyorsa) boş dizge döner.
 */
export function supplementCategory(crumbs) {
  const i = crumbs.indexOf(SUPPLEMENT_TOP);
  if (i < 0) return null;
  const rest = crumbs.slice(i + 1, -1); // son öğe ürün adıdır
  return rest[0] ?? '';
}

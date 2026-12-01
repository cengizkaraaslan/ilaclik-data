import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseBreadcrumb, parseProductPage, parseSitemap, supplementCategory, validEan } from './takviye-lib.mjs';

const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

test('validEan: sağlama basamağı', () => {
  assert.equal(validEan('8697448351294'), true);
  assert.equal(validEan('8697448351295'), false);
  assert.equal(validEan('3337875597333'), true);
  assert.equal(validEan('vb1592'), false);
  assert.equal(validEan('12345'), false);
});

test('parseSitemap', () => {
  const xml = '<urlset><url><loc>https://x/a</loc><lastmod>2026-12-01T05:00:00Z</lastmod></url><url><loc>https://x/b</loc></url></urlset>';
  assert.deepEqual(parseSitemap(xml), [
    { loc: 'https://x/a', lastmod: '2026-12-01T05:00:00Z' },
    { loc: 'https://x/b', lastmod: '' },
  ]);
});

test('parseProductPage: barkodu mpn ve barcodeList alanlarından okur', () => {
  const html =
    ld({ '@type': 'Product', name: 'Hardline Omega 3 160 Kaps&#x27;ül', sku: 'vb1592', mpn: '8697448351294', brand: { '@type': 'Brand', name: 'Hardline' } }) +
    '<script>{"variants":[{"barcodeList":["8697448351294"]}]}</script>';
  assert.deepEqual(parseProductPage(html), { barcodes: ['8697448351294'], name: "Hardline Omega 3 160 Kaps'ül", brand: 'Hardline' });
});

test('parseProductPage: birden çok barkod, geçersiz olanlar elenir', () => {
  const html = ld({ '@type': 'Product', name: 'Set', brand: 'X' }) + '{"barcodeList":["8697448351294","3337875597333","1234567890123"]}';
  assert.deepEqual(parseProductPage(html)?.barcodes, ['8697448351294', '3337875597333']);
});

test('parseProductPage: barkod ya da ad yoksa null', () => {
  assert.equal(parseProductPage(ld({ '@type': 'Product', name: 'Barkodsuz', mpn: 'ABC-1' })), null);
  assert.equal(parseProductPage('<html></html>'), null);
});

test('parseBreadcrumb + supplementCategory', () => {
  const crumb = (names) => ld({ '@type': 'BreadcrumbList', itemListElement: names.map((name, i) => ({ '@type': 'ListItem', position: i + 1, name })) });
  const omega = parseBreadcrumb(crumb(['VitaminBox', 'Tüm Ürünler', 'Vitamin ve Sağlık', 'Omega Takviyeleri', 'Omega-3 Balık Yağı', 'Hardline Omega 3 160 Kapsül']));
  assert.equal(supplementCategory(omega), 'Omega Takviyeleri');
  const cilt = parseBreadcrumb(crumb(['VitaminBox', 'Tüm Ürünler', 'Cilt Bakımı', 'Yüz Bakımı', 'Caudalie Üzüm Suyu']));
  assert.equal(supplementCategory(cilt), null);
  // Alt kategorisiz: üst kategoriden doğrudan ürüne
  assert.equal(supplementCategory(['VitaminBox', 'Tüm Ürünler', 'Vitamin ve Sağlık', 'New Life GinVit 30 Tablet']), '');
  assert.equal(supplementCategory([]), null);
  assert.deepEqual(parseBreadcrumb('<p>yok</p>'), []);
});

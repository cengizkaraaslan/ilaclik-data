import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyDelta, cleanGtin, diffRows, findCol, findXlsxLink, mergeSources, rxCode, sanityCheck } from './lib.mjs';

test('cleanGtin', () => {
  assert.equal(cleanGtin(' 8699508010752 '), '8699508010752');
  assert.equal(cleanGtin('8699-5080 10752'), '8699508010752');
  assert.equal(cleanGtin(''), null);
  assert.equal(cleanGtin('123'), null);
});

test('rxCode', () => {
  assert.equal(rxCode('Normal'), '');
  assert.equal(rxCode('NORMAL'), '');
  assert.equal(rxCode('Kırmızı'), 'K');
  assert.equal(rxCode('Yeşil'), 'Y');
  assert.equal(rxCode('Mor'), 'M');
  assert.equal(rxCode('Turuncu'), 'T');
});

test('findCol başlığı Türkçe harf/boşluk farkına rağmen bulur', () => {
  const h = ['SIRA NO', 'BARKOD', 'ÜRÜN ADI', 'ETKİN MADDE ', 'ATC KODU'];
  assert.equal(findCol(h, 'barkod'), 1);
  assert.equal(findCol(h, 'etkin madde'), 3);
  assert.equal(findCol(h, 'ilaç adı', 'ürün adı'), 2);
  assert.equal(findCol(h, 'yok'), -1);
});

test('mergeSources: aktif pasifi ezer, ruhsatsız pasif alınmaz, ruhsatsız aktif alınır', () => {
  const ruhsat = [
    { gtin: '2', name: 'B', ing: 'b', atc: 'B01' },
    { gtin: '1', name: 'A', ing: 'a', atc: '' },
  ];
  const aktif = [
    { gtin: '1', name: 'A', ing: 'x', atc: 'A01', rx: 'K' },
    { gtin: '3', name: 'C', ing: 'c', atc: 'C01', rx: '' },
  ];
  const pasif = [
    { gtin: '1', name: 'A', rx: '' },
    { gtin: '2', name: 'B', rx: 'Y' },
    { gtin: '9', name: 'Z', rx: '' },
  ];
  assert.deepEqual(mergeSources(ruhsat, aktif, pasif), [
    ['1', 'A', 'a', 'A01', 'K', 'a'],
    ['2', 'B', 'b', 'B01', 'Y', 'p'],
    ['3', 'C', 'c', 'C01', '', 'a'],
  ]);
});

test('diffRows + applyDelta eski listeyi yenisine çevirir', () => {
  const a = [
    ['1', 'A', '', '', '', ''],
    ['2', 'B', '', '', '', ''],
    ['3', 'C', '', '', '', ''],
  ];
  const b = [
    ['1', 'A', '', '', '', ''],
    ['2', 'B2', '', '', '', 'a'],
    ['4', 'D', '', '', '', ''],
  ];
  const d = diffRows(a, b);
  assert.deepEqual(
    d.up.map((r) => r[0]),
    ['2', '4'],
  );
  assert.deepEqual(d.del, ['3']);
  assert.deepEqual(applyDelta(a, d), b);
  assert.deepEqual(diffRows(b, b), { up: [], del: [] });
});

test('sanityCheck', () => {
  assert.equal(sanityCheck(20000, 20100), null);
  assert.equal(sanityCheck(0, 20000), null);
  assert.match(sanityCheck(20000, 17000), /düştü/);
  assert.match(sanityCheck(0, 100), /çok az/);
});

test('findXlsxLink ilk (en yeni) eşleşen bağlantıyı seçer', () => {
  const html =
    '<a href="https://x/storage/contentFile/baska.xlsx">x</a>' +
    '<a href="https://x/storage/dynamicModulesAttachment/RuhsatlListesi27.11.2026_a.xlsx">y</a>' +
    '<a href="https://x/storage/dynamicModulesAttachment/RuhsatlListesi20.11.2026_b.xlsx">z</a>';
  assert.equal(findXlsxLink(html, /ruhsat/i), 'https://x/storage/dynamicModulesAttachment/RuhsatlListesi27.11.2026_a.xlsx');
  assert.equal(findXlsxLink('<p>yok</p>', /ruhsat/i), null);
});

// The shop-import browser extension (extensions/shop-import) reads product pages with
// extract.js; these tests feed it pages shaped like real shops'.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

type Product = {
  url: string;
  site: string;
  name: string;
  brand: string;
  price: number | null;
  currency: string | null;
  color: string;
  material: string;
  description: string;
  lang: string;
  categories: string[];
  images: string[];
};

const source = readFileSync(path.resolve(__dirname, '../../extensions/shop-import/extract.js'), 'utf8');
const loaded: { exports: { extractProduct?: (doc: Document, url: string) => Product } } = { exports: {} };
new Function('module', source)(loaded);
const extractProduct = loaded.exports.extractProduct!;

function page(head: string, body = '', url = 'https://shop.example.com/products/linen-shirt'): Product {
  const doc = new DOMParser().parseFromString(`<html><head>${head}</head><body>${body}</body></html>`, 'text/html');
  return extractProduct(doc, url);
}

function jsonLd(data: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
}

describe('shop import: extractProduct', () => {
  it('reads a schema.org Product with an offer list and a brand object', () => {
    const product = page(
      jsonLd({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Linen shirt',
        brand: { '@type': 'Brand', name: 'Acme' },
        color: 'Navy',
        material: '100% linen',
        description: 'A  light\n shirt.',
        image: ['/img/front.jpg', { '@type': 'ImageObject', url: 'https://cdn.example.com/back.jpg' }],
        offers: [{ '@type': 'Offer', price: '49.90', priceCurrency: 'EUR' }],
      }),
    );
    expect(product).toMatchObject({
      name: 'Linen shirt',
      brand: 'Acme',
      price: 49.9,
      currency: 'EUR',
      color: 'Navy',
      material: '100% linen',
      description: 'A light shirt.',
    });
    expect(product.images).toEqual([
      'https://shop.example.com/img/front.jpg',
      'https://cdn.example.com/back.jpg',
    ]);
  });

  it('finds the product inside an @graph and reads an AggregateOffer', () => {
    const product = page(
      jsonLd({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebSite', name: 'Shop' },
          { '@type': ['Product'], name: 'Wool coat', offers: { '@type': 'AggregateOffer', lowPrice: 199, priceCurrency: 'GBP' } },
        ],
      }),
    );
    expect(product.name).toBe('Wool coat');
    expect(product.price).toBe(199);
    expect(product.currency).toBe('GBP');
  });

  it("reads the shop's categories and the page's language", () => {
    const doc = new DOMParser().parseFromString(
      `<html lang="it-IT"><head>${jsonLd([
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Uomo' },
            { '@type': 'ListItem', position: 2, item: { '@id': '/camicie', name: 'Camicie' } },
          ],
        },
        { '@type': 'Product', name: 'Mod. 12', category: 'Abbigliamento' },
      ])}</head></html>`,
      'text/html',
    );
    expect(extractProduct(doc, 'https://shop.example.com/p/12')).toMatchObject({
      name: 'Mod. 12',
      lang: 'it-IT',
      categories: ['Uomo', 'Camicie', 'Abbigliamento'],
    });
  });

  it('takes the variant the URL names from a ProductGroup', () => {
    const product = page(
      jsonLd({
        '@type': 'ProductGroup',
        name: 'Canvas sneaker',
        brand: 'Acme',
        image: 'https://cdn.example.com/group.jpg',
        hasVariant: [
          { '@type': 'Product', sku: '111', color: 'White', image: 'https://cdn.example.com/white.jpg', offers: { price: '80.00', priceCurrency: 'USD' } },
          { '@type': 'Product', sku: '222', color: 'Black', image: 'https://cdn.example.com/black.jpg', offers: { price: '85.00', priceCurrency: 'USD' } },
        ],
      }),
      '',
      'https://shop.example.com/products/canvas-sneaker?variant=222',
    );
    expect(product).toMatchObject({ name: 'Canvas sneaker', color: 'Black', price: 85, currency: 'USD' });
    expect(product.images.slice(0, 2)).toEqual(['https://cdn.example.com/black.jpg', 'https://cdn.example.com/group.jpg']);
  });

  it('skips broken JSON-LD and falls back to Open Graph tags', () => {
    const product = page(`
      <title>ignored</title>
      <script type="application/ld+json">{ not json</script>
      <meta property="og:site_name" content="Example Store" />
      <meta property="og:title" content="Striped tee | Example Store" />
      <meta property="og:image" content="https://cdn.example.com/tee.jpg?w=400" />
      <meta property="og:image" content="https://cdn.example.com/tee.jpg?w=1200" />
      <meta property="product:price:amount" content="19,95" />
      <meta property="product:price:currency" content="EUR" />
    `);
    expect(product).toMatchObject({ name: 'Striped tee', site: 'Example Store', price: 19.95, currency: 'EUR' });
    // The same photo at two sizes is offered once, at the larger size.
    expect(product.images).toEqual(['https://cdn.example.com/tee.jpg?w=1200']);
  });

  it("prefers the meta tags' price, in the visitor's currency, to the JSON-LD base price", () => {
    // As on Shopify shops selling in several currencies.
    const product = page(`
      ${jsonLd({ '@type': 'Product', name: 'Runner', offers: { price: 106, priceCurrency: 'USD' } })}
      <meta property="og:price:amount" content="106,95" />
      <meta property="og:price:currency" content="EUR" />
    `);
    expect(product.price).toBe(106.95);
    expect(product.currency).toBe('EUR');
  });

  it('offers a photo listed as a thumbnail and over http once, full size and over https', () => {
    const product = page(`
      ${jsonLd({
        '@type': 'Product',
        name: 'Runner',
        image: ['https://cdn.example.com/files/left.png?v=1&width=100', 'https://cdn.example.com/files/left.png?v=1&width=900'],
      })}
      <meta property="og:image" content="http://cdn.example.com/files/left.png?v=1" />
    `);
    expect(product.images).toEqual(['https://cdn.example.com/files/left.png?v=1']);
  });

  it('reads schema.org microdata', () => {
    const product = page(
      '',
      `<div itemscope itemtype="https://schema.org/Product">
        <h1 itemprop="name">Leather belt</h1>
        <div itemprop="brand" itemscope itemtype="https://schema.org/Brand"><span itemprop="name">Acme</span></div>
        <img itemprop="image" src="/belt.jpg" />
        <div itemprop="offers" itemscope><meta itemprop="price" content="1.299,00" /><meta itemprop="priceCurrency" content="SEK" /></div>
      </div>`,
    );
    expect(product).toMatchObject({ name: 'Leather belt', brand: 'Acme', price: 1299, currency: 'SEK' });
    expect(product.images).toEqual(['https://shop.example.com/belt.jpg']);
  });

  it('offers the large photos on a page with no product data, largest first', () => {
    const product = page(
      '<title>Some page</title>',
      `<img src="/logo.png" width="120" height="40" />
       <img src="/banner.jpg" width="1600" height="400" />
       <img src="/small.jpg" width="300" height="400" />
       <img src="/big-1x.jpg" srcset="/big-1x.jpg 600w, /big-2x.jpg 1200w" width="600" height="800" />
       <img src="data:image/gif;base64,R0lGOD" width="600" height="800" />`,
    );
    expect(product.images).toEqual(['https://shop.example.com/big-2x.jpg', 'https://shop.example.com/small.jpg']);
    expect(product.price).toBeNull();
  });

  describe('a price only in the page', () => {
    const shown = (prices: string, rest = '') =>
      page(
        '<meta property="og:title" content="Hoodie" />',
        `<main><div class="info"><div><h1>Hoodie</h1><button>Save</button></div>${prices}</div>${rest}</main>`,
      );
    // As on Zara, which has no JSON-LD and no price in its meta tags.
    const zara = (kind: string, value: string) =>
      `<span class="price-${kind} price__amount"><span class="price-${kind}__amount"><span class="money-amount"><data data-currency="EUR" value="${value}"><span class="money-amount__main">${value} EUR</span></data></span></span></span>`;

    it('is read beside the title, and not from the other products', () => {
      const product = shown(
        `<div class="product-detail-info__price">${zara('current', '39.95')}</div>`,
        '<ul><li><span class="price">€ 12,95</span></li></ul>',
      );
      expect(product).toMatchObject({ price: 39.95, currency: 'EUR' });
    });

    it('is the current one when the old one is shown too', () => {
      expect(shown(`<div class="price">${zara('old', '39.95')}${zara('current', '19.95')}</div>`).price).toBe(19.95);
      expect(shown('<p class="price"><del>£50</del> <ins>£35</ins></p><b class="price-now">£35</b>')).toMatchObject({
        price: 35,
        currency: 'GBP',
      });
    });

    it('tells an old price by whole words in its class', () => {
      const prices = '<b class="oldPrice">€ 50</b><b class="price line-through">€ 45</b><b class="price font-bold">€ 20</b>';
      expect(shown(prices).price).toBe(20);
    });

    it.each([
      ['several prices are shown', '<b class="price">€ 20</b><b class="price">€ 25</b>'],
      ['its digits are split', '<b class="price">€ <i>39</i><sup>95</sup></b>'],
      ['it has no currency', '<b class="price">39</b>'],
      ['only an old one is shown', '<div class="price"><del>€ 50</del></div>'],
    ])('is left out when %s', (_case, prices) => {
      expect(shown(prices).price).toBeNull();
    });

    it("does not replace the shop's own data", () => {
      const product = page(
        '<meta property="product:price:amount" content="30" /><meta property="product:price:currency" content="EUR" />',
        '<div><h1>Hoodie</h1><b class="price">€ 99</b></div>',
      );
      expect(product.price).toBe(30);
    });
  });

  it.each<[string, number | null]>([
    ['39.95', 39.95],
    ['39,95', 39.95],
    ['€ 1.299,00', 1299],
    ['$1,299.00', 1299],
    ['1,299', 1299],
    ['1.299', 1299],
    ['12', 12],
    ['free', null],
  ])('reads the price %s as %s', (amount, expected) => {
    const product = page(`<meta property="product:price:amount" content="${amount}" /><meta property="og:image" content="https://cdn.example.com/a.jpg" />`);
    expect(product.price).toBe(expected);
  });
});

// Reads what a shop's product page says about the product: name, brand, price, colour, material,
// description and photos. Injected into the active tab by the popup (chrome.scripting), where its
// last expression is the result; also loaded by the tests, which call extractProduct directly.
//
// Sources, best first: schema.org Product data in JSON-LD (most shops publish it for search
// engines), schema.org microdata, Open Graph / product meta tags, and finally the large images on
// the page, so that even a page with no product data offers its photos to choose from. A price that
// none of them gives is read from the page itself, beside the product's title.

/* exported extractProduct */
function extractProduct(doc, pageUrl) {
  const MAX_IMAGES = 16;
  // Images smaller than this on their shorter side are icons, swatches or thumbnails.
  const MIN_IMAGE_SIDE = 250;

  function text(value) {
    if (value == null) return '';
    if (Array.isArray(value)) return text(value[0]);
    if (typeof value === 'object') return text(value.name ?? value['@value'] ?? '');
    return String(value).replace(/\s+/g, ' ').trim();
  }

  function absolute(url) {
    if (!url || typeof url !== 'string') return null;
    const trimmed = url.trim();
    if (!trimmed || trimmed.startsWith('data:')) return null;
    try {
      const resolved = new URL(trimmed, pageUrl);
      return resolved.protocol === 'http:' || resolved.protocol === 'https:' ? resolved.href : null;
    } catch {
      return null;
    }
  }

  function types(node) {
    const type = node && node['@type'];
    return (Array.isArray(type) ? type : [type]).filter(Boolean).map((t) => String(t).replace(/^.*[/#]/, ''));
  }

  // "1.299,00", "1,299.00", "39,95", "39.95", "€ 39" → number, or null. With both separators the
  // last one is the decimal point; with one, it groups thousands only in "1,299" / "1.299" form.
  function price(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    let raw = text(value).replace(/[^\d.,]/g, '');
    if (!raw) return null;
    const comma = raw.lastIndexOf(',');
    const dot = raw.lastIndexOf('.');
    if (comma !== -1 && dot !== -1) {
      raw = comma > dot ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
    } else if (comma !== -1) {
      raw = /^\d{1,3}(,\d{3})+$/.test(raw) ? raw.replace(/,/g, '') : raw.replace(/,/g, '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) {
      raw = raw.replace(/\./g, '');
    }
    const number = parseFloat(raw);
    return Number.isFinite(number) ? number : null;
  }

  function imageUrls(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value.flatMap(imageUrls);
    if (typeof value === 'object') return imageUrls(value.contentUrl || value.url || value.thumbnailUrl);
    const url = absolute(String(value));
    return url ? [url] : [];
  }

  // ---- JSON-LD ----------------------------------------------------------------------------

  function jsonLdNodes() {
    const nodes = [];
    const visit = (value) => {
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value)) return value.forEach(visit);
      nodes.push(value);
      if (value['@graph']) visit(value['@graph']);
      if (value.mainEntity) visit(value.mainEntity);
      if (value.itemListElement) visit(value.itemListElement);
      if (value.item) visit(value.item);
    };
    for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        visit(JSON.parse(script.textContent));
      } catch {
        // Some shops ship broken JSON-LD; the other sources still apply.
      }
    }
    return nodes;
  }

  function offerOf(offers) {
    const list = (Array.isArray(offers) ? offers : [offers]).filter((o) => o && typeof o === 'object');
    for (const offer of list) {
      const spec = Array.isArray(offer.priceSpecification) ? offer.priceSpecification[0] : offer.priceSpecification;
      const amount = price(offer.price ?? offer.lowPrice ?? (spec && spec.price));
      if (amount != null) {
        return { price: amount, currency: text(offer.priceCurrency ?? (spec && spec.priceCurrency)) || null };
      }
      if (offer.offers) {
        const nested = offerOf(offer.offers);
        if (nested.price != null) return nested;
      }
    }
    return { price: null, currency: null };
  }

  // A ProductGroup (Shopify and others) lists its variants; the one the URL names wins.
  function pickVariant(group) {
    const variants = (Array.isArray(group.hasVariant) ? group.hasVariant : [group.hasVariant]).filter(Boolean);
    if (!variants.length) return null;
    let wanted = null;
    try {
      wanted = new URL(pageUrl).searchParams.get('variant');
    } catch {
      wanted = null;
    }
    if (wanted) {
      const match = variants.find((v) => [v.sku, v['@id'], v.url, v.productID].some((f) => f && String(f).includes(wanted)));
      if (match) return match;
    }
    return variants[0];
  }

  // The shop's categories leading to the product, from the general to the specific.
  function breadcrumbs(nodes) {
    const list = nodes.find((n) => types(n).includes('BreadcrumbList'));
    const steps = list ? [list.itemListElement].flat().filter(Boolean) : [];
    return steps.map((step) => text(step.name) || text(step.item));
  }

  function fromJsonLd() {
    const nodes = jsonLdNodes();
    const product =
      nodes.find((n) => types(n).includes('ProductGroup')) || nodes.find((n) => types(n).includes('Product'));
    if (!product) return null;
    const variant = types(product).includes('ProductGroup') ? pickVariant(product) : null;
    const pick = (key) => (variant && variant[key] != null && variant[key] !== '' ? variant[key] : product[key]);
    let offer = offerOf(pick('offers'));
    if (offer.price == null && variant) offer = offerOf(product.offers);
    return {
      name: text(product.name) || text(variant && variant.name),
      brand: text(pick('brand') || pick('manufacturer')),
      price: offer.price,
      currency: offer.currency,
      color: text(pick('color')),
      material: text(pick('material')),
      description: text(pick('description')),
      categories: [...breadcrumbs(nodes), ...[product.category].flat().map(text)].filter(Boolean),
      images: [...imageUrls(variant && variant.image), ...imageUrls(product.image)],
    };
  }

  // ---- Microdata --------------------------------------------------------------------------

  function fromMicrodata() {
    const scope = doc.querySelector('[itemtype*="schema.org/Product"]');
    if (!scope) return null;
    const prop = (name) => {
      const el = scope.querySelector(`[itemprop="${name}"]`);
      if (!el) return '';
      return text(el.getAttribute('content') || el.getAttribute('src') || el.getAttribute('href') || el.textContent);
    };
    const images = [...scope.querySelectorAll('[itemprop="image"]')].flatMap((el) =>
      imageUrls(el.getAttribute('content') || el.getAttribute('src') || el.getAttribute('href')),
    );
    const brandEl = scope.querySelector('[itemprop="brand"]');
    const brand = brandEl
      ? text(brandEl.getAttribute('content') || (brandEl.querySelector('[itemprop="name"]') || brandEl).textContent)
      : '';
    return {
      name: prop('name'),
      brand,
      price: price(prop('price') || prop('lowPrice')),
      currency: prop('priceCurrency') || null,
      color: prop('color'),
      material: prop('material'),
      description: prop('description'),
      images,
    };
  }

  // ---- Meta tags --------------------------------------------------------------------------

  function meta(...names) {
    for (const name of names) {
      const el = doc.querySelector(`meta[property="${name}"], meta[name="${name}"], meta[itemprop="${name}"]`);
      const value = el && text(el.getAttribute('content'));
      if (value) return value;
    }
    return '';
  }

  function fromMeta() {
    const images = [
      ...doc.querySelectorAll(
        'meta[property="og:image"], meta[property="og:image:secure_url"], meta[property="og:image:url"], meta[name="twitter:image"]',
      ),
    ].flatMap((el) => imageUrls(el.getAttribute('content')));
    return {
      name: meta('og:title', 'twitter:title') || text(doc.title),
      brand: meta('product:brand', 'og:brand', 'brand'),
      price: price(meta('product:price:amount', 'og:price:amount', 'product:sale_price:amount')),
      currency: meta('product:price:currency', 'og:price:currency') || null,
      color: meta('product:color'),
      material: meta('product:material'),
      description: meta('og:description', 'description', 'twitter:description'),
      images,
      site: meta('og:site_name'),
    };
  }

  // ---- Visible price ----------------------------------------------------------------------

  // Some shops (Zara) give the price only in the page's text. It is taken from the smallest part of
  // the page that holds both the title and a price, and only if that part shows a single price once
  // struck-out ones are left aside: no price is better than a wrong one.
  function visiblePrice() {
    const none = { price: null, currency: null };
    const MAX_LEVELS = 6;
    const SYMBOLS = { '€': 'EUR', '£': 'GBP', $: null };
    const unit = '€|£|\\$|\\b(?:EUR|GBP|USD|CHF|SEK|NOK|DKK|PLN|CZK|HUF|RON|CAD|AUD)\\b';
    const amount = '\\d(?:[\\d.,]*\\d)?';
    const pattern = new RegExp(`(${unit})\\s*(${amount})|(${amount})\\s*(${unit})`, 'g');
    // Whole words only: "price-old" and "oldPrice", but not "font-bold".
    const OLD = /(?:^|[\s_-])(?:old|original|previous|compare|was|strike|striked|strikethrough|crossed|line-through)(?:$|[\s_-])/i;
    const isOld = (el) =>
      /^(?:del|s|strike)$/i.test(el.tagName) ||
      OLD.test((el.getAttribute('class') || '').replace(/([a-z])([A-Z])/g, '$1-$2'));
    const insideOld = (el, top) => {
      for (let at = el; at && at !== top; at = at.parentElement) if (isOld(at)) return true;
      return false;
    };

    const read = (el) => {
      const matches = [...text(el.textContent).matchAll(pattern)];
      if (matches.length !== 1) return null;
      const [, unitBefore, after, before, unitAfter] = matches[0];
      const digits = after || before;
      // "39" and "95" in elements of their own would read as 3995.
      const walker = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
      let whole = false;
      while (!whole && walker.nextNode()) whole = walker.currentNode.nodeValue.includes(digits);
      if (!whole) return null;
      const found = unitBefore || unitAfter;
      return { price: price(digits), currency: found in SYMBOLS ? SYMBOLS[found] : found };
    };

    let part = doc.querySelector('h1');
    for (let level = 0; part && part !== doc.body && level <= MAX_LEVELS; level += 1, part = part.parentElement) {
      const found = [...part.querySelectorAll('[class*="price" i], [data-testid*="price" i]')]
        .filter((el) => !insideOld(el, part) && ![...el.querySelectorAll('*')].some(isOld))
        .map(read)
        .filter((entry) => entry && entry.price != null);
      if (!found.length) continue;
      return found.every((entry) => entry.price === found[0].price)
        ? found.find((entry) => entry.currency) || found[0]
        : none;
    }
    return none;
  }

  // ---- Page images ------------------------------------------------------------------------

  // The largest candidate of a srcset, by its width or density descriptor.
  function largestFromSrcset(srcset) {
    let best = null;
    let bestSize = -1;
    for (const part of srcset.split(/,\s+(?=\S)/)) {
      const [url, descriptor = '1x'] = part.trim().split(/\s+/);
      const size = parseFloat(descriptor) * (descriptor.endsWith('x') ? 1000 : 1);
      if (size > bestSize) {
        best = url;
        bestSize = size;
      }
    }
    return best;
  }

  function pageImages() {
    const found = [];
    for (const img of doc.querySelectorAll('img')) {
      const width = img.naturalWidth || parseInt(img.getAttribute('width'), 10) || 0;
      const height = img.naturalHeight || parseInt(img.getAttribute('height'), 10) || 0;
      // Lazy images not yet loaded have no size: keep them only if they say they are large.
      if (Math.min(width, height) < MIN_IMAGE_SIDE) continue;
      // Banners and strips are not product photos.
      if (width / height > 2.2 || height / width > 3) continue;
      const srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset');
      const url = absolute(
        (srcset && largestFromSrcset(srcset)) || img.currentSrc || img.getAttribute('data-src') || img.getAttribute('src'),
      );
      if (url) found.push({ url, area: width * height });
    }
    return found.sort((a, b) => b.area - a.area).map((f) => f.url);
  }

  // ---- Merge ------------------------------------------------------------------------------

  const metaTags = fromMeta();
  const sources = [fromJsonLd(), fromMicrodata(), metaTags].filter(Boolean);
  const first = (key) => {
    for (const source of sources) {
      const value = source[key];
      if (value != null && value !== '') return value;
    }
    return '';
  };
  // Price and currency go together. The meta tags come first: shops selling in several
  // currencies (Shopify Markets, for one) set them to the visitor's currency, while their JSON-LD
  // keeps the shop's base currency.
  const priced = [metaTags, ...sources].find((source) => source.price != null) || visiblePrice();

  // How large a photo URL asks for, from the size parameters CDNs use; none means full size.
  function requestedSize(url) {
    try {
      const params = new URL(url).searchParams;
      const sizes = ['width', 'w', 'imwidth', 'wid', 'sw', 'size', 'height', 'h']
        .map((name) => parseInt(params.get(name), 10))
        .filter((n) => Number.isFinite(n));
      return sizes.length ? Math.max(...sizes) : Infinity;
    } catch {
      return 0;
    }
  }

  const secure = /^https:/.test(pageUrl);
  // The same photo is often listed several times, at different sizes or over http and https:
  // it is offered once, at its first position and its largest size.
  const byPhoto = new Map();
  for (let url of [...sources.flatMap((s) => s.images || []), ...pageImages()]) {
    if (secure && url.startsWith('http:')) url = `https:${url.slice(5)}`;
    let key = url;
    try {
      const parsed = new URL(url);
      key = parsed.host + parsed.pathname;
    } catch {
      // keep the full URL as key
    }
    const known = byPhoto.get(key);
    if (!known) byPhoto.set(key, url);
    else if (requestedSize(url) > requestedSize(known)) byPhoto.set(key, url);
  }
  const images = [...byPhoto.values()].slice(0, MAX_IMAGES);

  const site = sources.map((s) => s.site).find(Boolean) || '';
  let name = first('name');
  // A title taken from <title> or og:title often ends with " | Shop name".
  if (site && name.length > site.length) {
    name = name.replace(new RegExp(`\\s*[|\\-–—]\\s*${site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '');
  }

  return {
    url: pageUrl,
    site,
    name,
    brand: first('brand'),
    price: priced.price,
    currency: priced.currency || null,
    color: first('color'),
    material: first('material'),
    description: first('description'),
    lang: (doc.documentElement && doc.documentElement.lang) || '',
    categories: sources.flatMap((s) => s.categories || []),
    images,
  };
}

typeof module !== 'undefined' && module.exports
  ? (module.exports = { extractProduct })
  : extractProduct(document, location.href);

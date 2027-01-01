// The shop-import browser extension's service worker (background.js): what it sends to wardrowbe
// for a garment alone, and for a garment with a new outfit that starts from it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const BASE = 'https://wardrobe.example.com';
const ITEM = '11111111-1111-4111-8111-111111111111';

type Call = { method: string; path: string; body: unknown };
type Outcome = {
  item: { id: string; url: string; existing?: boolean };
  outfit?: { id: string; url: string };
  warning?: string;
};
type Reply = { status: number; body?: unknown };

const json = ({ status, body = {} }: Reply) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function load(replies: Record<string, Reply> = {}, granted = true) {
  const calls: Call[] = [];
  const asked: string[][] = [];
  const listener = { addListener: () => {} };
  const chrome = {
    i18n: { getMessage: (key: string, args?: string[]) => [key, ...(args ?? [])].join('|') },
    storage: { sync: { get: async () => ({ instanceUrl: BASE }) }, session: {} },
    permissions: {
      contains: async ({ origins }: { origins: string[] }) => {
        asked.push(origins);
        return granted;
      },
      onAdded: listener,
    },
    notifications: { onClicked: listener },
    runtime: { onInstalled: listener, onMessage: listener },
  };
  const known: Record<string, Reply> = {
    'POST /items': { status: 201, body: { id: ITEM } },
    [`PATCH /items/${ITEM}`]: { status: 200 },
    'POST /outfits/studio': { status: 201, body: { id: 'o1' } },
    'PUT /outfits/o1/photos/worn': { status: 200 },
    [`POST /items/${ITEM}/analyze`]: { status: 200 },
    ...replies,
  };
  const fetchStub = async (url: string, init: { method?: string; body?: unknown } = {}) => {
    if (url === `${BASE}/api/auth/session`) return json({ status: 200, body: { accessToken: 'token' } });
    if (!url.startsWith(BASE)) {
      if (url.includes('refused')) return json({ status: 403 });
      return new Response(new Blob(['photo'], { type: 'image/jpeg' }), { headers: { 'content-type': 'image/jpeg' } });
    }
    const call = { method: init.method ?? 'GET', path: url.slice(`${BASE}/api/v1`.length), body: init.body };
    calls.push(call);
    return json(known[`${call.method} ${call.path}`] ?? { status: 404 });
  };
  const scope = {};
  const source = `${read('extensions/shop-import/common.js')}\n${read('extensions/shop-import/background.js')}`;
  const importProduct = new Function('chrome', 'fetch', 'self', 'importScripts', `${source}\nreturn importProduct;`)(
    chrome,
    fetchStub,
    scope,
    () => {},
  ) as (product: unknown) => Promise<Outcome>;
  return { calls, asked, importProduct, sent: () => calls.map((c) => `${c.method} ${c.path}`) };
}

const coat = { imageUrl: 'https://shop.example/coat.jpg', name: 'Wool coat', useAi: true, outfit: null };
const withOutfit = { ...coat, outfit: { wornImageUrl: 'https://cdn.example/worn.jpg', occasion: 'casual' } };

describe('shop import: garment alone', () => {
  it('sends the item only, and leaves its analysis to wardrowbe', async () => {
    const { importProduct, calls, sent } = load();
    const result = await importProduct(coat);
    expect(sent()).toEqual(['POST /items']);
    expect((calls[0].body as FormData).get('skip_ai')).toBe('false');
    expect(result).toEqual({ item: { id: ITEM, url: `${BASE}/dashboard/wardrobe?item=${ITEM}` } });
  });

  it('sends the purchase date only when there is one', async () => {
    const { importProduct, calls } = load();
    await importProduct({ ...coat, purchaseDate: '2027-01-01' });
    await importProduct({ ...coat, purchaseDate: null });
    const dates = calls.map((call) => (call.body as FormData).get('purchase_date'));
    expect(dates).toEqual(['2027-01-01', null]);
  });

  describe('bought today', () => {
    const PREFERENCES = 'GET /users/me/preferences';
    const bought = { ...coat, purchaseDate: '2027-01-01', price: 39.9, currency: 'EUR' };
    const paid = async (product: object, reply: Reply) => {
      const { importProduct, calls } = load({ [PREFERENCES]: reply });
      await importProduct(product);
      return (calls.find((call) => call.path === '/items')!.body as FormData).get('purchase_price');
    };
    const currency = (code: string | null): Reply => ({ status: 200, body: { currency: code } });

    it("saves the price in the user's currency, or when none is chosen", async () => {
      expect(await paid(bought, currency('EUR'))).toBe('39.90');
      expect(await paid(bought, currency(null))).toBe('39.90');
    });

    it('leaves out a price in another or unknown currency', async () => {
      expect(await paid(bought, currency('GBP'))).toBeNull();
      expect(await paid({ ...bought, currency: null }, currency('USD'))).toBeNull();
    });

    it('still adds the item without a price, or when the currency cannot be read', async () => {
      expect(await paid({ ...bought, price: null }, currency('EUR'))).toBeNull();
      expect(await paid(bought, { status: 500 })).toBeNull();
    });

    it('saves no price for a garment not bought today', async () => {
      const { importProduct, sent } = load({ [PREFERENCES]: currency('EUR') });
      await importProduct({ ...bought, purchaseDate: null });
      expect(sent()).toEqual(['POST /items']);
    });
  });

  it("takes the user's own day, not the UTC one", () => {
    const localDay = new Function('self', `${read('extensions/shop-import/common.js')}\nreturn localDay;`)({});
    expect(localDay(new Date(2027, 0, 5, 0, 10))).toBe('2027-01-05');
    expect(localDay(new Date(2027, 10, 30, 23, 50))).toBe('2027-11-30');
  });

  it('refuses a photo already in the wardrobe', async () => {
    const { importProduct } = load({
      'POST /items': { status: 409, body: { error_code: 'DUPLICATE_ITEM', detail: `Duplicate (ID: ${ITEM})` } },
    });
    await expect(importProduct(coat)).rejects.toMatchObject({ code: 'duplicate' });
  });
});

describe('shop import: link to the shop page', () => {
  const sourceUrl = 'https://shop.example/wool-coat?variant=2';
  const duplicate = { status: 409, body: { error_code: 'DUPLICATE_ITEM', detail: `Duplicate (ID: ${ITEM})` } };

  it('saves it on the new item, and nothing else with it', async () => {
    const { importProduct, calls, sent } = load();
    await importProduct({ ...coat, sourceUrl });
    expect(sent()).toEqual(['POST /items', `PATCH /items/${ITEM}`]);
    expect(JSON.parse(calls[1].body as string)).toEqual({ tags: { source_url: sourceUrl } });
  });

  it('leaves out one longer than wardrowbe takes', async () => {
    const { importProduct, sent } = load();
    const ofLength = (length: number) => sourceUrl.padEnd(length, 'x');
    await importProduct({ ...coat, sourceUrl: ofLength(501) });
    expect(sent()).toEqual(['POST /items']);
    await importProduct({ ...coat, sourceUrl: ofLength(500) });
    expect(sent()).toContain(`PATCH /items/${ITEM}`);
  });

  it('still adds the item and its outfit when the link cannot be saved', async () => {
    const { importProduct } = load({ [`PATCH /items/${ITEM}`]: { status: 500 } });
    const result = await importProduct({ ...withOutfit, sourceUrl });
    expect(result.outfit?.id).toBe('o1');
    expect(result.warning).toBeUndefined();
  });

  it('does not touch the link of an item already in the wardrobe', async () => {
    const { importProduct, sent } = load({ 'POST /items': duplicate });
    await importProduct({ ...withOutfit, sourceUrl });
    expect(sent()).not.toContain(`PATCH /items/${ITEM}`);
  });
});

describe('shop import: garment and new outfit', () => {
  it('makes the outfit before asking for the analysis, as an outfit only takes ready items', async () => {
    const { importProduct, calls, asked, sent } = load();
    const result = await importProduct(withOutfit);
    expect(sent()).toEqual([
      'POST /items',
      'POST /outfits/studio',
      'PUT /outfits/o1/photos/worn',
      `POST /items/${ITEM}/analyze`,
    ]);
    expect((calls[0].body as FormData).get('skip_ai')).toBe('true');
    expect(JSON.parse(calls[1].body as string)).toEqual({ items: [ITEM], occasion: 'casual', source_item_id: ITEM });
    expect((calls[2].body as FormData).get('photo')).toBeInstanceOf(File);
    expect(asked[0]).toEqual([`${BASE}/*`, 'https://shop.example/*', 'https://cdn.example/*']);
    expect(result.outfit?.url).toBe(`${BASE}/dashboard/outfits/o1`);
    expect(result.warning).toBeUndefined();
  });

  it('asks for no analysis when the user wants none', async () => {
    const { importProduct, sent } = load();
    await importProduct({ ...withOutfit, useAi: false });
    expect(sent()).not.toContain(`POST /items/${ITEM}/analyze`);
  });

  it('starts from the item already in the wardrobe', async () => {
    const { importProduct, sent } = load({
      'POST /items': { status: 409, body: { error_code: 'DUPLICATE_ITEM', detail: `Duplicate (ID: ${ITEM})` } },
    });
    const result = await importProduct(withOutfit);
    expect(result.item).toMatchObject({ id: ITEM, existing: true });
    expect(sent()).toEqual(['POST /items', 'POST /outfits/studio', 'PUT /outfits/o1/photos/worn']);
  });

  it('adds nothing when the shop refuses the worn photo', async () => {
    const { importProduct, calls } = load();
    const outfit = { wornImageUrl: 'https://cdn.example/refused.jpg', occasion: 'casual' };
    await expect(importProduct({ ...coat, outfit })).rejects.toMatchObject({ code: 'image-download' });
    expect(calls).toEqual([]);
  });

  it('keeps the item, with a warning, when the outfit fails', async () => {
    const { importProduct } = load({ 'POST /outfits/studio': { status: 503, body: { detail: 'Studio is off' } } });
    const result = await importProduct(withOutfit);
    expect(result.item.id).toBe(ITEM);
    expect(result.outfit).toBeUndefined();
    expect(result.warning).toBe('warningNoOutfit|Studio is off');
  });

  it('explains that an item still being analysed cannot go in an outfit yet', async () => {
    const { importProduct } = load({
      'POST /outfits/studio': { status: 403, body: { error_code: 'OUTFIT_ITEM_OWNERSHIP', detail: 'Not yours' } },
    });
    expect((await importProduct(withOutfit)).warning).toBe('warningItemNotReady');
  });

  it('says when wardrowbe is too old for outfit photos', async () => {
    const { importProduct } = load({ 'PUT /outfits/o1/photos/worn': { status: 404, body: { detail: 'Not Found' } } });
    const result = await importProduct(withOutfit);
    expect(result.outfit?.id).toBe('o1');
    expect(result.warning).toBe('warningOldServer');
  });
});

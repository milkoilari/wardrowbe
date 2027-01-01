# Add to wardrowbe (Chrome extension)

Adds a garment to your wardrowbe from its page in an online shop. Open a product page, click the
extension's button, pick the photo, check the name and brand, and send it.

The extension does the work in your browser, so wardrowbe's server never has to fetch shop pages
(which shops often block or render with JavaScript). It talks to wardrowbe's existing API and
needs no server changes.

## What it reads

From the page you are on, best source first:

1. schema.org `Product` / `ProductGroup` data in JSON-LD, which most shops publish for search
   engines (on Shopify shops, the variant in the URL's `?variant=`);
2. schema.org microdata;
3. Open Graph and `product:` meta tags. A price found here wins over the JSON-LD one: shops that
   sell in several currencies set these tags to the visitor's currency;
4. the large images on the page, so a page with no product data still offers its photos;
5. for a price none of these gives (as on Zara), the one shown beside the product's title. When
   several different prices are shown there, none is taken.

You can correct everything before sending it. The page's address, price (with its currency),
colour and material go in the item's notes, which you can edit too. The address is also saved in the
item's own link field (`tags.source_url`), unless it is longer than the 500 characters wardrowbe takes.
Tick **Bought today** to set the item's purchase date to today and its purchase price to the one on
the page. If wardrowbe is set to another currency than the shop's, or the shop's is not clear, the
price stays in the notes only.
The type and main colour are preselected when the page makes them clear, from the product's name,
its address or the shop's categories (in English, Italian, Spanish, French and German). Otherwise
the menus stay on **Not set**. Set them yourself if your wardrowbe runs without AI.

With **Let AI fill in what is left empty** checked, wardrowbe's AI tagging fills in the rest, as it
does for a photo you upload. It keeps a type and colour set here: choose **Not set** to leave them
to the AI. Without AI, what is not set stays empty and can be edited in wardrowbe.

Shops often list their photos as thumbnails. When the extension downloads the photo you picked,
it first asks for it without the size parameter (`width`, `w`, `imwidth`, …), which most CDNs
answer with the original photo, and falls back to the URL as listed. Formats wardrowbe does not
take (AVIF, GIF…) are converted to JPEG.

## Item, or item and outfit

**Add as** offers two choices:

- **Item** adds the garment alone.
- **Item + new outfit** also makes an outfit that starts from the garment, with the shop's photo of
  it being worn. Pick two photos, **Item photo** and **Worn photo**, and the outfit's occasion. Then
  open the outfit in wardrowbe to add the other garments.

If the garment's photo is already in your wardrobe, the outfit starts from that item. If the
outfit or its photo cannot be saved, the item stays and the extension says what is missing.
Outfit photos need wardrowbe 1.16 or later; on an older one the outfit is made without its photo.

## Install

1. Open `chrome://extensions` and switch on **Developer mode**.
2. Click **Load unpacked** and pick this folder.
3. The extension's settings open. Enter the address you open wardrowbe at (for example
   `https://wardrobe.example.com`), then click **Save and test**. Chrome asks you to let the
   extension reach that address and, with **Allow photos from any shop** ticked (the default),
   every site, so that no shop has to ask again.

Stay signed in to wardrowbe in the same browser: the extension uses that sign-in.

## Permissions

- `activeTab` and `scripting`: to read the product page you are on, only when you click the button.
- `storage`: to remember your wardrowbe's address.
- `notifications`: to tell you how an import went when the popup has closed (see below).
- Access to your wardrowbe's address and to the host of each photo you import, asked for the first
  time each is needed (optional host permissions). Nothing runs on any page by itself.

Shops serve their photos from their own servers (`media.cos.com`, `img01.ztat.net`…), so Chrome
asks once for each shop. The first time, its prompt closes the popup: the extension keeps the item
and sends it as soon as you allow access, then tells you the outcome with a notification, a mark
on its toolbar button and, when you open the popup again, a line at its top. This only happens
if you untick **Allow photos from any shop** in the settings: it is on by default, and Chrome
grants it together with your wardrowbe's address when you first save the settings. (Chrome grants
optional permissions only on a click, so the extension cannot start with it already granted;
making it a required permission instead would show a warning about all sites at install.)

## How it signs in

Like the wardrowbe web app: it reads the API token from the sign-in session at
`<your wardrowbe>/api/auth/session` (your browser sends wardrowbe's session cookie because you
let the extension reach that address), then sends the item to `POST /api/v1/items` with that
token, and the page's address to `PATCH /api/v1/items/<id>`. An outfit then goes to `POST /api/v1/outfits/studio` and its photo to
`PUT /api/v1/outfits/<id>/photos/worn`. The token is never stored.

## Known limits

- Shop photos often show a model. Background removal helps with the background, not the person:
  pick a flat-lay or product-only photo when the shop has one.
- Some shops publish little product data. Then the photo grid and the page title are what you get.
- A CDN that refuses requests without a referrer from its own site will not let the photo be
  downloaded: pick another photo, or save it and upload it in wardrowbe.

## Tests

The page reader (`extract.js`) and the type and colour guesses (`guess.js`) are tested with the
frontend's tests: `frontend/tests/shop-import-extract.test.ts` and `shop-import-guess.test.ts`. The
latter also checks that the menus offer exactly the types, colours and occasions in
`backend/app/data/garment_vocabulary.json`. `shop-import-outfit.test.ts` covers what the service
worker (`background.js`) sends.

// The shop-import browser extension preselects a type and colour from the shop's page (guess.js).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

type Page = { name?: string; brand?: string; color?: string; url?: string; lang?: string; categories?: string[] };
type Guesser = {
  ITEM_TYPES: string[];
  ITEM_COLORS: string[];
  OCCASIONS: string[];
  DEFAULT_OCCASION: string;
  TYPE_WORDS: Record<string, Record<string, string[]>>;
  COLOR_WORDS: Record<string, string[]>;
  guessDetails: (page: Page) => { type: string; color: string };
};
const loaded = { exports: {} as Guesser };
new Function('module', read('extensions/shop-import/guess.js'))(loaded);
const { ITEM_TYPES, ITEM_COLORS, OCCASIONS, DEFAULT_OCCASION, TYPE_WORDS, COLOR_WORDS, guessDetails } = loaded.exports;

const vocabulary = JSON.parse(read('backend/app/data/garment_vocabulary.json')) as {
  types: { value: string }[];
  colors: { value: string }[];
  occasions: { value: string }[];
};

describe('shop import: vocabulary', () => {
  it("offers exactly wardrowbe's types, colours and occasions", () => {
    expect([...ITEM_TYPES].sort()).toEqual(vocabulary.types.map((x) => x.value).sort());
    expect([...ITEM_COLORS].sort()).toEqual(vocabulary.colors.map((x) => x.value).sort());
    expect([...OCCASIONS].sort()).toEqual(vocabulary.occasions.map((x) => x.value).sort());
    expect(OCCASIONS).toContain(DEFAULT_OCCASION);
  });

  it('guesses only values it offers', () => {
    const types = Object.values(TYPE_WORDS).flatMap((words) => Object.keys(words)).filter(Boolean);
    expect(types.filter((x) => !ITEM_TYPES.includes(x))).toEqual([]);
    expect(Object.keys(COLOR_WORDS).filter((x) => !ITEM_COLORS.includes(x))).toEqual([]);
  });

  it.each(['en', 'it'])('names every choice in %s', (lang) => {
    const messages = JSON.parse(read(`extensions/shop-import/_locales/${lang}/messages.json`));
    const keys = [...ITEM_TYPES.map((x) => `type_${x}`), ...ITEM_COLORS.map((x) => `color_${x}`), ...OCCASIONS.map((x) => `occasion_${x}`)];
    expect(keys.filter((key) => !messages[key.replace(/-/g, '_')]?.message)).toEqual([]);
  });
});

describe('shop import: guessDetails', () => {
  it.each<[string, string, string]>([
    ['en', 'Slim Fit Oxford Shirt', 'shirt'],
    ['en', 'Denim shirt dress with belt', 'dress'],
    ['en', 'Dress shirt', 'shirt'],
    ['en', 'Polo shirt', 'polo'],
    ['en', 'Jersey T-shirt', 't-shirt'],
    ['en', 'Tie-dye tee', 't-shirt'],
    ['en', 'Chuck Taylor High Top', 'sneakers'],
    ['en', "Men's Dasher NZ", ''],
    ['it', 'PANTALONI IN MISTO LANA A GAMBA LARGA CON PINCES', 'pants'],
    ['it', 'Jeans con cintura', 'jeans'],
    ['it-IT', 'Felpa con cappuccio e tasca', 'hoodie'],
    ['it', 'Giacca di jeans', 'jacket'],
    ['it', 'Oxford shirt', 'shirt'],
    ['it', 'Abito slim fit', ''],
    ['es', 'Camisa de lino', 'shirt'],
    ['es', 'Jersey de punto', 'sweater'],
    ['fr', 'Chemise en jean', 'shirt'],
    ['de', 'T-Shirt aus Baumwolle', 't-shirt'],
    ['de', 'Gürtel', 'belt'],
  ])('%s: reads the type of "%s" as "%s"', (lang, name, type) => {
    expect(guessDetails({ lang, name }).type).toBe(type);
  });

  it('falls back to the address, then to an unambiguous category', () => {
    const url = 'https://www.cos.com/men/product/wide-leg-trousers-navy-mlange-1353413003';
    expect(guessDetails({ name: 'Mod. 12', url })).toEqual({ type: 'pants', color: 'navy' });
    expect(guessDetails({ name: 'Mod. 12', categories: ['Men', 'Sneakers', 'Mod. 12'] }).type).toBe('sneakers');
    expect(guessDetails({ name: 'Mod. 12', categories: ['Jackets & Coats'] }).type).toBe('');
  });

  it.each([
    ['black/brown/nero', 'black'],
    ['Light Blue', 'light-blue'],
    ['Off-white', 'cream'],
    ['Blu notte', 'navy'],
    ['Weiß', 'white'],
    ['Blizzard', ''],
  ])('reads the colour %s as "%s"', (color, expected) => {
    expect(guessDetails({ color }).color).toBe(expected);
  });

  it("does not take the brand's name for a colour", () => {
    expect(guessDetails({ name: 'Red Wing Iron Ranger boots', brand: 'Red Wing' })).toEqual({ type: 'boots', color: '' });
  });
});

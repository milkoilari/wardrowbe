// Guesses a product's wardrowbe type and main colour from what the shop's page says, to preselect
// the popup's menus. wardrowbe's AI never overwrites a type or colour that is set, so a wrong guess
// would stick: words that can mean two garments (Italian "abito", "tuta") are left out, and no
// match means no guess.

// The values of backend/app/data/garment_vocabulary.json; a test keeps the two in step.
const ITEM_TYPES = [
  'shirt', 't-shirt', 'top', 'pants', 'jeans', 'shorts', 'dress', 'jumpsuit', 'skirt', 'jacket', 'coat',
  'sweater', 'hoodie', 'blazer', 'suit', 'vest', 'cardigan', 'polo', 'blouse', 'tank-top', 'shoes',
  'sneakers', 'boots', 'sandals', 'socks', 'tights', 'tie', 'hat', 'scarf', 'belt', 'bag', 'accessories',
  'leggings', 'camisole', 'bodysuit', 'overalls', 'poncho', 'flats', 'heels', 'sweatshirt', 'watch',
];
const ITEM_COLORS = [
  'black', 'white', 'gray', 'navy', 'blue', 'light-blue', 'red', 'burgundy', 'pink', 'green', 'olive',
  'yellow', 'orange', 'purple', 'brown', 'tan', 'beige', 'cream', 'gold', 'silver',
];

// An outfit needs an occasion: these are wardrowbe's, and the one it uses by default.
const OCCASIONS = [
  'casual', 'office', 'work', 'formal', 'smart-casual', 'business-casual', 'date', 'party',
  'sporty', 'sport', 'outdoor', 'travel', 'lounge', 'beach', 'interview', 'wedding', 'dinner',
  'brunch', 'gym', 'running', 'hiking', 'weekend',
];
const DEFAULT_OCCASION = 'casual';

// Words are written without accents or hyphens, as plainWords() leaves them. A type of '' marks a
// phrase that names no garment, so that the shorter word inside it is not taken for one.
const TYPE_WORDS = {
  en: {
    '': ['tie dye', 'tie dyed', 'tie waist', 'tie front', 'tie neck', 'boxer shorts', 'top handle', 'belt loop'],
    shirt: ['shirt', 'shirts', 'dress shirt', 'overshirt', 'overshirts'],
    't-shirt': ['t shirt', 't shirts', 'tshirt', 'tshirts', 'tee', 'tees'],
    top: ['top', 'tops', 'crop top'],
    pants: ['pants', 'trousers', 'chinos', 'joggers', 'sweatpants', 'slacks'],
    jeans: ['jeans'],
    shorts: ['shorts', 'bermuda', 'bermudas'],
    dress: ['dress', 'dresses', 'sundress'],
    jumpsuit: ['jumpsuit', 'jumpsuits', 'playsuit'],
    skirt: ['skirt', 'skirts'],
    jacket: ['jacket', 'jackets', 'bomber', 'parka', 'windbreaker', 'anorak'],
    coat: ['coat', 'coats', 'overcoat', 'trench', 'trench coat', 'raincoat'],
    sweater: ['sweater', 'sweaters', 'jumper', 'jumpers', 'pullover', 'turtleneck'],
    hoodie: ['hoodie', 'hoodies', 'hooded sweatshirt'],
    blazer: ['blazer', 'blazers', 'suit jacket'],
    suit: ['suit', 'suits', 'tuxedo'],
    vest: ['vest', 'vests', 'waistcoat', 'gilet'],
    cardigan: ['cardigan', 'cardigans'],
    polo: ['polo', 'polos', 'polo shirt', 'polo shirts'],
    blouse: ['blouse', 'blouses'],
    'tank-top': ['tank top', 'tank tops', 'tank'],
    shoes: ['shoe', 'shoes', 'loafer', 'loafers', 'oxfords', 'derbies', 'derby shoes', 'mules'],
    sneakers: ['sneaker', 'sneakers', 'trainers', 'running shoes', 'high top', 'low top', 'high tops', 'low tops'],
    boots: ['boot', 'boots'],
    sandals: ['sandal', 'sandals', 'flip flops', 'slides'],
    socks: ['sock', 'socks'],
    tights: ['tights', 'pantyhose'],
    tie: ['tie', 'ties', 'necktie', 'bow tie'],
    hat: ['hat', 'hats', 'cap', 'beanie', 'bucket hat'],
    scarf: ['scarf', 'scarves'],
    belt: ['belt', 'belts'],
    bag: ['bag', 'bags', 'handbag', 'backpack', 'tote', 'tote bag'],
    leggings: ['leggings'],
    camisole: ['camisole', 'cami'],
    bodysuit: ['bodysuit', 'bodysuits'],
    overalls: ['overalls', 'dungarees'],
    poncho: ['poncho'],
    flats: ['ballet flats', 'ballerinas'],
    heels: ['heels', 'pumps', 'stilettos'],
    sweatshirt: ['sweatshirt', 'sweatshirts'],
    watch: ['watch', 'watches'],
  },
  it: {
    shirt: ['camicia', 'camicie', 'sovracamicia'],
    't-shirt': ['maglietta', 'magliette'],
    pants: ['pantalone', 'pantaloni', 'chino'],
    shorts: ['pantaloncini', 'pantaloncino', 'pantaloni corti'],
    dress: ['vestito', 'vestiti', 'abito midi', 'abito lungo', 'abito corto', 'abito mini', 'abito maxi'],
    skirt: ['gonna', 'gonne'],
    jacket: ['giacca', 'giacche', 'giubbotto', 'giubbino', 'giacca a vento', 'piumino'],
    coat: ['cappotto', 'cappotti', 'impermeabile'],
    sweater: ['maglione', 'maglioni', 'dolcevita'],
    hoodie: ['felpa con cappuccio', 'felpe con cappuccio'],
    vest: ['panciotto', 'smanicato'],
    blouse: ['blusa', 'bluse'],
    'tank-top': ['canotta', 'canotte', 'canottiera'],
    shoes: ['scarpa', 'scarpe', 'mocassino', 'mocassini', 'stringate'],
    sneakers: ['scarpe da ginnastica', 'scarpe da corsa', 'scarpe da running'],
    boots: ['stivale', 'stivali', 'stivaletto', 'stivaletti', 'anfibi'],
    sandals: ['sandalo', 'sandali', 'infradito', 'ciabatte'],
    socks: ['calzino', 'calzini', 'calze'],
    tights: ['collant'],
    tie: ['cravatta', 'cravatte', 'papillon'],
    hat: ['cappello', 'cappelli', 'cappellino', 'berretto'],
    scarf: ['sciarpa', 'sciarpe', 'foulard'],
    belt: ['cintura', 'cinture'],
    bag: ['borsa', 'borse', 'zaino', 'marsupio'],
    bodysuit: ['body'],
    overalls: ['salopette'],
    flats: ['ballerina', 'ballerine'],
    heels: ['decollete'],
    sweatshirt: ['felpa', 'felpe'],
    watch: ['orologio', 'orologi'],
  },
  es: {
    shirt: ['camisa', 'camisas', 'sobrecamisa'],
    't-shirt': ['camiseta', 'camisetas'],
    pants: ['pantalon', 'pantalones', 'chino'],
    jeans: ['vaquero', 'vaqueros'],
    shorts: ['pantalon corto', 'pantalones cortos'],
    dress: ['vestido', 'vestidos'],
    skirt: ['falda', 'faldas'],
    jacket: ['chaqueta', 'chaquetas', 'cazadora', 'cazadoras'],
    coat: ['abrigo', 'abrigos', 'gabardina'],
    sweater: ['jersey', 'jerseis'],
    hoodie: ['sudadera con capucha'],
    blazer: ['americana', 'americanas'],
    suit: ['traje', 'trajes'],
    vest: ['chaleco', 'chalecos'],
    blouse: ['blusa', 'blusas'],
    'tank-top': ['camiseta de tirantes', 'camiseta sin mangas'],
    shoes: ['zapato', 'zapatos', 'mocasin', 'mocasines'],
    sneakers: ['zapatilla', 'zapatillas', 'deportivas'],
    boots: ['bota', 'botas', 'botin', 'botines'],
    sandals: ['sandalia', 'sandalias', 'chanclas'],
    socks: ['calcetin', 'calcetines'],
    tie: ['corbata', 'corbatas', 'pajarita'],
    hat: ['sombrero', 'gorra', 'gorro'],
    scarf: ['bufanda', 'panuelo'],
    belt: ['cinturon', 'cinturones'],
    bag: ['bolso', 'bolsos', 'mochila'],
    bodysuit: ['body'],
    flats: ['bailarinas'],
    sweatshirt: ['sudadera', 'sudaderas'],
    watch: ['reloj', 'relojes'],
  },
  fr: {
    shirt: ['chemise', 'chemises', 'surchemise'],
    pants: ['pantalon', 'pantalons', 'chino'],
    jeans: ['jean'],
    shorts: ['short'],
    dress: ['robe', 'robes'],
    jumpsuit: ['combinaison'],
    skirt: ['jupe', 'jupes'],
    jacket: ['veste', 'vestes', 'blouson', 'doudoune'],
    coat: ['manteau', 'manteaux', 'impermeable'],
    sweater: ['pull', 'pulls'],
    hoodie: ['sweat a capuche'],
    suit: ['costume', 'costumes'],
    blouse: ['chemisier', 'chemisiers'],
    'tank-top': ['debardeur', 'debardeurs'],
    shoes: ['chaussure', 'chaussures', 'mocassins'],
    sneakers: ['baskets'],
    boots: ['botte', 'bottes', 'bottine', 'bottines'],
    sandals: ['sandale', 'sandales', 'tongs'],
    socks: ['chaussette', 'chaussettes'],
    tights: ['collant', 'collants'],
    tie: ['cravate', 'cravates', 'noeud papillon'],
    hat: ['chapeau', 'casquette', 'bonnet'],
    scarf: ['echarpe', 'foulard'],
    belt: ['ceinture', 'ceintures'],
    bag: ['sac', 'sacs', 'sac a dos'],
    bodysuit: ['body'],
    overalls: ['salopette'],
    flats: ['ballerines'],
    heels: ['escarpins'],
    sweatshirt: ['sweat'],
    watch: ['montre', 'montres'],
  },
  de: {
    shirt: ['hemd', 'hemden', 'oxfordhemd', 'freizeithemd', 'leinenhemd'],
    't-shirt': ['shirt'],
    pants: ['hose', 'hosen', 'stoffhose', 'jogginghose', 'chino'],
    dress: ['kleid', 'kleider', 'sommerkleid', 'maxikleid', 'strickkleid'],
    skirt: ['rock', 'rocke', 'minirock'],
    jacket: ['jacke', 'jacken', 'jeansjacke', 'lederjacke', 'steppjacke', 'winterjacke', 'daunenjacke'],
    coat: ['mantel', 'wollmantel', 'regenmantel'],
    sweater: ['pulli', 'strickpullover', 'rollkragenpullover'],
    hoodie: ['kapuzenpullover'],
    blazer: ['sakko', 'sakkos'],
    suit: ['anzug', 'anzuge'],
    vest: ['weste', 'westen'],
    cardigan: ['strickjacke'],
    polo: ['poloshirt', 'poloshirts'],
    blouse: ['bluse', 'blusen'],
    shoes: ['schuh', 'schuhe', 'halbschuhe'],
    sneakers: ['turnschuhe', 'laufschuhe'],
    boots: ['stiefel', 'stiefelette', 'stiefeletten'],
    sandals: ['sandale', 'sandalen'],
    socks: ['socken'],
    tights: ['strumpfhose'],
    tie: ['krawatte', 'fliege'],
    hat: ['hut', 'mutze', 'kappe'],
    scarf: ['schal'],
    belt: ['gurtel', 'ledergurtel'],
    bag: ['tasche', 'handtasche', 'rucksack'],
    overalls: ['latzhose'],
    watch: ['uhr', 'armbanduhr'],
  },
};

// Colour names mean the same whatever the page's language, so they share one list.
const COLOR_WORDS = {
  black: ['black', 'nero', 'nera', 'neri', 'nere', 'negro', 'negra', 'noir', 'noire', 'schwarz'],
  white: ['white', 'bianco', 'bianca', 'bianchi', 'bianche', 'blanco', 'blanca', 'blanc', 'blanche', 'weiss'],
  gray: ['gray', 'grey', 'charcoal', 'anthracite', 'grigio', 'grigia', 'grigi', 'antracite', 'gris', 'antracita', 'grau', 'anthrazit'],
  navy: ['navy', 'navy blue', 'dark blue', 'midnight blue', 'blu navy', 'blu scuro', 'blu notte', 'azul marino', 'azul oscuro', 'marino', 'bleu marine', 'bleu fonce', 'marineblau', 'dunkelblau'],
  blue: ['blue', 'royal blue', 'teal', 'blu', 'azul', 'bleu', 'bleue', 'blau'],
  'light-blue': ['light blue', 'sky blue', 'baby blue', 'azzurro', 'azzurra', 'celeste', 'blu chiaro', 'azul claro', 'bleu clair', 'bleu ciel', 'hellblau'],
  red: ['red', 'rosso', 'rossa', 'rossi', 'rosse', 'rojo', 'roja', 'rouge', 'rot'],
  burgundy: ['burgundy', 'wine', 'bordeaux', 'maroon', 'oxblood', 'borgogna', 'burdeos', 'granate'],
  pink: ['pink', 'coral', 'rosa', 'rose', 'fuchsia', 'fucsia'],
  green: ['green', 'verde', 'verdi', 'vert', 'verte', 'grun', 'dunkelgrun'],
  olive: ['olive', 'army green', 'khaki green', 'oliva', 'verde oliva', 'oliv'],
  yellow: ['yellow', 'mustard', 'giallo', 'gialla', 'amarillo', 'amarilla', 'jaune', 'gelb'],
  orange: ['orange', 'rust', 'arancione', 'naranja'],
  purple: ['purple', 'mauve', 'lavender', 'violet', 'lilac', 'viola', 'lilla', 'morado', 'morada', 'violeta', 'lila', 'violett'],
  brown: ['brown', 'dark brown', 'chocolate', 'marrone', 'marroni', 'marron', 'braun', 'dunkelbraun'],
  tan: ['tan', 'khaki', 'camel', 'cognac', 'light brown', 'cammello', 'hellbraun'],
  beige: ['beige', 'sand', 'sabbia'],
  cream: ['cream', 'off white', 'ivory', 'ecru', 'crema', 'avorio', 'panna', 'creme', 'ivoire', 'marfil', 'elfenbein'],
  gold: ['gold', 'rose gold', 'oro', 'dorato', 'dorado'],
  silver: ['silver', 'argento', 'plateado', 'argente', 'silber'],
};

function plainWords(value) {
  return String(value || '')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Every listed word or phrase in the text, in order; a phrase hides the shorter ones inside it.
function findWords(text, lists) {
  const padded = ` ${text} `;
  const hits = [];
  for (const list of lists) {
    for (const [value, words] of Object.entries(list)) {
      for (const word of words) {
        for (let at = padded.indexOf(` ${word} `); at !== -1; at = padded.indexOf(` ${word} `, at + 1)) {
          hits.push({ value, at, end: at + word.length });
        }
      }
    }
  }
  return hits
    .filter((h) => !hits.some((o) => o !== h && o.at <= h.at && o.end >= h.end && o.end - o.at > h.end - h.at))
    .sort((a, b) => a.at - b.at);
}

// The garment comes first in Italian, Spanish and French ("pantaloni con cintura") and last in
// English and German, up to a "with…" ("denim shirt dress with belt").
function typeIn(value, lang) {
  const text = plainWords(value);
  const own = lang !== 'en' && TYPE_WORDS[lang];
  if (own && findWords(text, [own]).length) {
    // The page's own language first: a word it shares with English means what it means there.
    const shared = Object.values(own).flat();
    const english = Object.fromEntries(
      Object.entries(TYPE_WORDS.en).map(([type, words]) => [type, words.filter((w) => !shared.includes(w))]),
    );
    if (lang !== 'de') return (findWords(text, [own, english]).find((h) => h.value) || {}).value || '';
    return lastType(text, [own, english]);
  }
  return lastType(text, [TYPE_WORDS.en]);
}

function lastType(text, lists) {
  const head = text.split(/ (?:with|in|for|by|from|mit|aus|fur|von) /)[0];
  const hits = findWords(head, lists).filter((h) => h.value);
  return hits.length ? hits[hits.length - 1].value : '';
}

function slugOf(url) {
  try {
    const parts = decodeURIComponent(new URL(url).pathname).split('/').filter(Boolean);
    return parts.length ? parts[parts.length - 1].replace(/\.html?$/, '') : '';
  } catch {
    return '';
  }
}

function withoutBrand(value, brand) {
  const name = plainWords(brand);
  const text = ` ${plainWords(value)} `;
  return name ? text.replace(` ${name} `, ' ').trim() : text.trim();
}

// { type, color }: values of wardrowbe's vocabulary, or '' where the page does not say.
function guessDetails(product) {
  const lang = String(product.lang || 'en').slice(0, 2).toLowerCase();
  const name = withoutBrand(product.name, product.brand);
  const slug = withoutBrand(slugOf(product.url), product.brand);

  let type = typeIn(name, lang) || typeIn(slug, lang);
  if (!type) {
    // Shop categories, the most specific last. "Jackets & Coats" says nothing certain.
    for (const category of [...(product.categories || [])].reverse()) {
      const lists = lang !== 'en' && TYPE_WORDS[lang] ? [TYPE_WORDS[lang], TYPE_WORDS.en] : [TYPE_WORDS.en];
      const found = new Set(findWords(plainWords(category), lists).map((h) => h.value).filter(Boolean));
      if (found.size === 1) [type] = found;
      if (found.size) break;
    }
  }

  let color = '';
  for (const source of [plainWords(product.color), name, slug]) {
    const [hit] = findWords(source, [COLOR_WORDS]);
    if (hit) {
      color = hit.value;
      break;
    }
  }
  return { type, color };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ITEM_TYPES, ITEM_COLORS, OCCASIONS, DEFAULT_OCCASION, TYPE_WORDS, COLOR_WORDS, guessDetails };
}

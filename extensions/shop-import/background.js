// Service worker: sends a product the popup confirmed to the user's wardrowbe.
//
// It runs here rather than in the popup so that closing the popup does not cut the upload short.
// It signs in the way the wardrowbe web app does: it reads the API token from the NextAuth session
// of the browser's own wardrowbe tab (the session cookie goes along because the user granted this
// extension access to their wardrowbe address), and holds it only for the request.
importScripts('common.js');

// The formats wardrowbe accepts as is; anything else (AVIF, GIF, …) is converted to JPEG here.
const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
const JPEG_QUALITY = 0.92;

class ImportError extends Error {
  constructor(code, detail) {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

async function accessToken(base) {
  let response;
  try {
    response = await fetch(`${base}/api/auth/session`, { credentials: 'include', cache: 'no-store' });
  } catch {
    throw new ImportError('unreachable');
  }
  if (!response.ok) throw new ImportError('unreachable', `HTTP ${response.status}`);
  const session = await response.json().catch(() => ({}));
  if (!session || !session.accessToken) throw new ImportError('not-signed-in');
  return session.accessToken;
}

function extensionFor(type) {
  return { 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' }[type] || 'jpg';
}

// Shops often list their photos as thumbnails (Zalando's JSON-LD asks for 200 px, Shopify's for
// 100 px). Without the size parameter their CDNs serve the original photo.
const SIZE_PARAMS = ['width', 'w', 'imwidth', 'wid', 'sw', 'height', 'h'];

function fullSize(url) {
  try {
    const parsed = new URL(url);
    let changed = false;
    for (const name of SIZE_PARAMS) {
      if (parsed.searchParams.has(name)) {
        parsed.searchParams.delete(name);
        changed = true;
      }
    }
    return changed ? parsed.href : null;
  } catch {
    return null;
  }
}

async function fetchImage(url) {
  try {
    const response = await fetch(url, { credentials: 'omit', cache: 'force-cache' });
    if (!response.ok) return { error: `HTTP ${response.status}` };
    const blob = await response.blob();
    const type = (blob.type || response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    // Some CDNs answer a URL they do not understand with an HTML error page.
    if (type && !type.startsWith('image/') && type !== 'application/octet-stream') return { error: type };
    return { blob, type };
  } catch (error) {
    return { error: String(error) };
  }
}

async function downloadImage(url) {
  const original = fullSize(url);
  let fetched = original ? await fetchImage(original) : null;
  if (!fetched || fetched.error) fetched = await fetchImage(url);
  if (fetched.error) throw new ImportError('image-download', fetched.error);
  let { blob } = fetched;
  const { type } = fetched;
  if (ACCEPTED_TYPES.has(type)) return { blob, type };
  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    // Transparent areas become white, as wardrowbe's own background removal leaves them.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, bitmap.width, bitmap.height);
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
    return { blob, type: 'image/jpeg' };
  } catch {
    throw new ImportError('image-format', type || 'unknown');
  }
}

function fileName(product, type) {
  const stem =
    String(product.name || 'item')
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 60)
      .toLowerCase() || 'item';
  return `${stem}.${extensionFor(type)}`;
}

async function readError(response) {
  const body = await response.json().catch(() => ({}));
  const detail = body && body.detail;
  return {
    code: (body && body.error_code) || null,
    message: typeof detail === 'string' ? detail : detail && detail.message ? detail.message : `HTTP ${response.status}`,
  };
}

async function importProduct(product) {
  const base = await getInstanceUrl();
  if (!base) throw new ImportError('not-configured');

  const granted = await chrome.permissions.contains({ origins: [originPattern(base), originPattern(product.imageUrl)] });
  if (!granted) throw new ImportError('no-permission');

  const token = await accessToken(base);
  const { blob, type } = await downloadImage(product.imageUrl);

  const form = new FormData();
  form.append('image', new File([blob], fileName(product, type), { type }));
  if (product.name) form.append('name', product.name);
  if (product.brand) form.append('brand', product.brand);
  if (product.notes) form.append('notes', product.notes);
  // wardrowbe's AI fills in only what is not set here.
  if (product.itemType) form.append('type', product.itemType);
  if (product.color) {
    form.append('primary_color', product.color);
    form.append('colors', product.color);
  }
  form.append('skip_ai', product.useAi ? 'false' : 'true');

  let response;
  try {
    response = await fetch(`${base}/api/v1/items`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      credentials: 'omit',
    });
  } catch {
    throw new ImportError('unreachable');
  }

  if (response.status === 201) {
    const item = await response.json();
    return { id: item.id, url: `${base}/dashboard/wardrobe?item=${encodeURIComponent(item.id)}` };
  }
  const error = await readError(response);
  if (response.status === 401) throw new ImportError('not-signed-in');
  if (response.status === 409 || error.code === 'DUPLICATE_ITEM') throw new ImportError('duplicate', error.message);
  if (response.status === 413 || error.code === 'IMAGE_TOO_LARGE') throw new ImportError('too-large', error.message);
  if (error.code === 'INVALID_IMAGE') throw new ImportError('image-format', error.message);
  throw new ImportError('server', error.message);
}

// ---- Running an import -------------------------------------------------------------------
//
// The popup sends the product here first and then asks Chrome for the hosts it needs. The first
// time, Chrome's permission prompt takes the focus and the popup closes, so the import cannot
// wait in the popup: it is kept here (in session storage, as the service worker may be stopped
// while the prompt is open) and runs as soon as the permission is granted. Its outcome is shown
// as a notification and on the toolbar button, and the popup shows it when it is opened again.

const PENDING_KEY = 'pendingImport';
const RESULT_KEY = 'lastResult';
// An import still waiting after this long was refused or forgotten.
const PENDING_TTL_MS = 5 * 60 * 1000;

const replies = new Map(); // pending id → sendResponse of a popup still open
let running = null;

function originsFor(base, product) {
  return [originPattern(base), originPattern(product.imageUrl)];
}

async function notify(result) {
  const title = result.ok ? t('added') : t('notAdded');
  const message = result.ok ? result.name || t('openItem') : result.message;
  try {
    await chrome.notifications.create(result.ok ? `item:${result.item.url}` : `error:${Date.now()}`, {
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title,
      message,
      priority: 0,
    });
  } catch {
    // Notifications turned off: the toolbar button and the popup still tell.
  }
  await chrome.action.setBadgeBackgroundColor({ color: result.ok ? '#067647' : '#b42318' });
  await chrome.action.setBadgeText({ text: result.ok ? '✓' : '!' });
}

async function popupOpen() {
  try {
    return (await chrome.runtime.getContexts({ contextTypes: ['POPUP'] })).length > 0;
  } catch {
    return false;
  }
}

async function finish(id, result) {
  const stored = { ...result, id, at: Date.now() };
  await chrome.storage.session.remove(PENDING_KEY);
  const reply = replies.get(id);
  replies.delete(id);
  if (reply && (await popupOpen())) {
    // The popup that sent it is still open and shows the outcome itself.
    reply(stored);
    await chrome.action.setBadgeText({ text: '' });
    return;
  }
  await chrome.storage.session.set({ [RESULT_KEY]: stored });
  await notify(stored);
}

// Runs the pending import if it is fresh and Chrome now grants what it needs.
async function runPending() {
  if (running) return running;
  running = (async () => {
    const { [PENDING_KEY]: pending } = await chrome.storage.session.get(PENDING_KEY);
    if (!pending) return;
    if (Date.now() - pending.at > PENDING_TTL_MS) {
      await chrome.storage.session.remove(PENDING_KEY);
      return;
    }
    const base = await getInstanceUrl();
    if (!base) {
      await finish(pending.id, { ok: false, code: 'not-configured', message: errorMessage('not-configured') });
      return;
    }
    if (!(await chrome.permissions.contains({ origins: originsFor(base, pending.product) }))) return;
    try {
      const item = await importProduct(pending.product);
      await finish(pending.id, { ok: true, item, name: pending.product.name });
    } catch (error) {
      const code = error.code || 'unexpected';
      const detail = error.detail || String(error.message || error);
      await finish(pending.id, { ok: false, code, detail, message: errorMessage(code, detail) });
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

// On a fresh install the settings come first: nothing works until wardrowbe's address is set.
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.permissions.onAdded.addListener(() => {
  runPending();
});

chrome.notifications.onClicked.addListener((notificationId) => {
  if (notificationId.startsWith('item:')) chrome.tabs.create({ url: notificationId.slice(5) });
  chrome.notifications.clear(notificationId);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return false;
  if (message.type === 'wardrowbe-import') {
    const id = crypto.randomUUID();
    replies.set(id, sendResponse);
    chrome.action.setBadgeText({ text: '…' });
    chrome.storage.session
      .set({ [PENDING_KEY]: { id, product: message.product, at: Date.now() } })
      .then(runPending);
    return true; // the reply comes once the import has run
  }
  if (message.type === 'wardrowbe-cancel') {
    // The user refused the permission.
    replies.clear();
    chrome.storage.session.remove(PENDING_KEY);
    chrome.action.setBadgeText({ text: '' });
    return false;
  }
  return false;
});

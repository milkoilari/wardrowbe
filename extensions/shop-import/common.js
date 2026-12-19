// Shared by the popup, the options page and the service worker.

const STORAGE_KEY = 'instanceUrl';

// "wardrobe.example.com/dashboard" → "https://wardrobe.example.com"; null if it is not a web address.
function normaliseInstanceUrl(input) {
  let value = String(input || '').trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    // Keep a path prefix if wardrowbe is served under one, but drop the page the user copied.
    const path = url.pathname.replace(/\/(dashboard|login|onboarding)(\/.*)?$/, '').replace(/\/+$/, '');
    return url.origin + path;
  } catch {
    return null;
  }
}

function originPattern(url) {
  return `${new URL(url).origin}/*`;
}

async function getInstanceUrl() {
  return (await chrome.storage.sync.get(STORAGE_KEY))[STORAGE_KEY] || null;
}

// Fills every [data-i18n] element's text, and [data-i18n-placeholder] placeholders, from _locales.
function localise(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    const message = chrome.i18n.getMessage(el.dataset.i18n);
    if (message) el.textContent = message;
  }
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) {
    const message = chrome.i18n.getMessage(el.dataset.i18nPlaceholder);
    if (message) el.placeholder = message;
  }
}

function t(key, substitutions) {
  return chrome.i18n.getMessage(key, substitutions) || key;
}

// Every http(s) site, for users who would rather allow photos from any shop once.
const ALL_SITES = ['https://*/*', 'http://*/*'];

const ERROR_MESSAGES = {
  'not-configured': 'errorNotConfigured',
  'no-permission': 'errorNoPermission',
  'not-signed-in': 'errorNotSignedIn',
  unreachable: 'errorUnreachable',
  'image-download': 'errorImageDownload',
  'image-format': 'errorImageFormat',
  duplicate: 'errorDuplicate',
  'too-large': 'errorTooLarge',
};

function errorMessage(code, detail) {
  const key = ERROR_MESSAGES[code];
  return key ? t(key) : t('errorServer', [detail || code || '']);
}

if (typeof self !== 'undefined') {
  Object.assign(self, {
    STORAGE_KEY,
    ALL_SITES,
    normaliseInstanceUrl,
    originPattern,
    getInstanceUrl,
    localise,
    t,
    errorMessage,
  });
}

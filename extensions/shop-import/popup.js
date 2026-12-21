// The popup: reads the product on the active tab, lets the user pick the photo and correct the
// details, then hands the result to the service worker to send to wardrowbe.

const $ = (id) => document.getElementById(id);

let product = null;
let selectedImage = null;
// Read once at start: the permission request below must come before any await in the click.
let instance = null;

function show(id) {
  for (const section of ['setup', 'loading', 'nothing', 'form']) $(section).hidden = section !== id;
}

function formatPrice(value) {
  return value == null ? '' : String(Math.round(value * 100) / 100);
}

function defaultNotes(p) {
  const lines = [p.url];
  if (p.price != null) lines.push(`${t('price')}: ${formatPrice(p.price)}${p.currency ? ` ${p.currency}` : ''}`);
  if (p.color) lines.push(`${t('shopColour')}: ${p.color}`);
  if (p.material) lines.push(`${t('material')}: ${p.material}`);
  return lines.join('\n');
}

function renderImages(urls) {
  const container = $('images');
  container.replaceChildren(
    ...urls.map((url, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'image';
      button.setAttribute('role', 'radio');
      button.title = url;
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      // A photo that does not load cannot be imported either.
      img.addEventListener('error', () => {
        button.remove();
        if (selectedImage === url) {
          const next = container.querySelector('.image');
          if (next) next.click();
          else selectedImage = null;
        }
      });
      button.append(img);
      button.addEventListener('click', () => {
        selectedImage = url;
        for (const other of container.querySelectorAll('.image')) {
          other.setAttribute('aria-checked', String(other === button));
        }
      });
      if (index === 0) {
        selectedImage = url;
        button.setAttribute('aria-checked', 'true');
      } else {
        button.setAttribute('aria-checked', 'false');
      }
      return button;
    }),
  );
}

// A menu of wardrowbe's own values, by their translated names, after an empty "not set" choice.
function fillMenu(id, prefix, values, selected) {
  const options = values
    .map((value) => new Option(t(`${prefix}_${value.replace(/-/g, '_')}`), value))
    .sort((a, b) => a.text.localeCompare(b.text));
  $(id).replaceChildren(new Option(t('notSet'), ''), ...options);
  $(id).value = selected;
}

function render(p) {
  product = p;
  let host = '';
  try {
    host = new URL(p.url).hostname.replace(/^www\./, '');
  } catch {
    host = '';
  }
  $('source').textContent = p.site && host ? `${p.site} · ${host}` : p.site || host;
  renderImages(p.images);
  $('name').value = p.name || '';
  $('brand').value = p.brand || p.site || '';
  const guess = guessDetails(p);
  fillMenu('type', 'type', ITEM_TYPES, guess.type);
  fillMenu('color', 'color', ITEM_COLORS, guess.color);
  $('notes').value = defaultNotes(p);
  show('form');
}

function setStatus(message, kind, target = 'status') {
  const status = $(target);
  status.className = kind || '';
  status.hidden = false;
  status.replaceChildren(...(Array.isArray(message) ? message : [message]));
}

function link(href, label) {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.textContent = label;
  return a;
}

// An import's outcome, as the service worker reports it.
function showResult(result, target = 'status') {
  if (result.ok) {
    // Under the form the item is the one on screen; the banner above it may be another.
    // Cut to keep the banner on one line, and the popup under Chrome's height limit.
    const short = (result.name || '').length > 18 ? `${result.name.slice(0, 17).trim()}…` : result.name;
    const text = target === 'last' && short ? `✓ ${short}: ` : `${t('added')} `;
    setStatus([text, link(result.item.url, t('openItem'))], 'success', target);
  } else if (result.code === 'not-signed-in') {
    setStatus([`${errorMessage(result.code)} `, link(instance, t('signIn'))], 'error', target);
  } else {
    setStatus(result.message || errorMessage(result.code, result.detail), 'error', target);
  }
}

function submit(event) {
  event.preventDefault();
  if (!product || !selectedImage) {
    setStatus(t('errorNoPhoto'), 'error');
    return;
  }

  // Both calls start in the click itself. The service worker keeps the item and sends it as soon
  // as Chrome grants access to wardrowbe and to the photo's host: the first time a host is asked
  // for, Chrome's prompt closes this popup, and the result then arrives as a notification.
  const asked = chrome.permissions
    .request({ origins: [originPattern(instance), originPattern(selectedImage)] })
    .catch(() => false);
  const sent = chrome.runtime
    .sendMessage({
      type: 'wardrowbe-import',
      product: {
        imageUrl: selectedImage,
        name: $('name').value.trim(),
        brand: $('brand').value.trim(),
        itemType: $('type').value,
        color: $('color').value,
        notes: $('notes').value.trim(),
        useAi: $('use-ai').checked,
      },
    })
    .catch((error) => ({ ok: false, code: 'unexpected', detail: String(error) }));

  $('last').hidden = true; // about an earlier item
  $('submit').disabled = true;
  setStatus(t('sending'));

  let refused = false;
  asked.then((granted) => {
    if (granted) return;
    refused = true;
    chrome.runtime.sendMessage({ type: 'wardrowbe-cancel' }).catch(() => {});
    $('submit').disabled = false;
    setStatus(t('errorNoPermission'), 'error');
  });
  sent.then((reply) => {
    // A refused permission drops the waiting import, and with it this reply.
    if (!reply || refused) return;
    showResult(reply);
    $('submit').disabled = !!reply.ok;
  });
}

// The outcome of an import this popup did not see through (it closed for the permission prompt).
async function showLastResult() {
  const { lastResult } = await chrome.storage.session.get('lastResult');
  chrome.action.setBadgeText({ text: '' });
  if (!lastResult || Date.now() - lastResult.at > 30 * 60 * 1000) return;
  await chrome.storage.session.remove('lastResult');
  showResult(lastResult, 'last');
}

async function start() {
  localise();
  // The photos sit in one row: a mouse wheel, which only scrolls up and down, scrolls it sideways.
  $('images').addEventListener(
    'wheel',
    (event) => {
      const row = event.currentTarget;
      if (row.scrollWidth <= row.clientWidth || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      row.scrollLeft += event.deltaY;
    },
    { passive: false },
  );
  $('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('open-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('form').addEventListener('submit', submit);

  instance = await getInstanceUrl();
  if (!instance) {
    show('setup');
    return;
  }
  await showLastResult();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let result = null;
  try {
    const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['extract.js'] });
    result = injection && injection.result;
  } catch {
    // chrome:// pages, the Web Store and PDFs cannot be read.
    result = null;
  }
  if (!result || !result.images || !result.images.length) {
    show('nothing');
    return;
  }
  render(result);
}

start();

// Settings: the address of the user's wardrowbe, checked by reading its sign-in session.

const urlInput = document.getElementById('url');
const status = document.getElementById('status');
const allSites = document.getElementById('all-sites');
const allSitesStatus = document.getElementById('all-sites-status');

// Until a wardrowbe address is saved, "Allow photos from any shop" starts ticked, and saving asks
// Chrome for it together with the address: one prompt, after which no shop asks again. Chrome
// grants optional permissions only on a click, so it cannot simply start granted.
let configured = false;
let touched = false;

function setStatus(message, kind) {
  status.className = kind || '';
  status.textContent = message;
}

async function test(base) {
  try {
    const response = await fetch(`${base}/api/auth/session`, { credentials: 'include', cache: 'no-store' });
    if (!response.ok) return { ok: false, message: t('errorUnreachable') };
    const session = await response.json().catch(() => null);
    if (session === null) return { ok: false, message: t('errorNotWardrowbe') };
    if (!session.accessToken) return { ok: false, message: t('errorNotSignedIn') };
    const who = (session.user && (session.user.email || session.user.name)) || '';
    return { ok: true, message: t('connectedAs', [who]) };
  } catch {
    return { ok: false, message: t('errorUnreachable') };
  }
}

document.getElementById('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const base = normaliseInstanceUrl(urlInput.value);
  if (!base) {
    setStatus(t('errorBadUrl'), 'error');
    return;
  }
  // Asked before anything else, while the click still counts as the user's gesture.
  const origins = [originPattern(base), ...(allSites.checked ? ALL_SITES : [])];
  const granted = await chrome.permissions.request({ origins }).catch(() => false);
  if (!granted) {
    setStatus(t('errorNoPermission'), 'error');
    return;
  }
  urlInput.value = base;
  await chrome.storage.sync.set({ [STORAGE_KEY]: base });
  configured = true;
  await refreshAllSites();
  setStatus(t('testing'));
  const result = await test(base);
  setStatus(`${t('saved')} ${result.message}`, result.ok ? 'success' : 'error');
});

// Allowing every site once spares the user Chrome's prompt for each shop's photo server.
async function refreshAllSites() {
  const granted = await chrome.permissions.contains({ origins: ALL_SITES });
  allSites.checked = granted || (!configured && !touched);
}

allSites.addEventListener('change', async () => {
  touched = true;
  allSitesStatus.className = '';
  allSitesStatus.textContent = '';
  // Before the first save, the box only says what saving will ask for.
  if (!configured) return;
  if (allSites.checked) {
    const granted = await chrome.permissions.request({ origins: ALL_SITES }).catch(() => false);
    if (!granted) {
      allSitesStatus.className = 'error';
      allSitesStatus.textContent = t('errorNoPermission');
    }
  } else {
    await chrome.permissions.remove({ origins: ALL_SITES }).catch(() => false);
  }
  await refreshAllSites();
});

chrome.permissions.onAdded.addListener(refreshAllSites);
chrome.permissions.onRemoved.addListener(refreshAllSites);

localise();
getInstanceUrl().then((base) => {
  if (base) urlInput.value = base;
  configured = !!base;
  refreshAllSites();
});

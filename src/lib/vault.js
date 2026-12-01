// Passwords the extension creates when it registers on a company career site.
// - AES-GCM key is generated once and kept in IndexedDB as a NON-extractable CryptoKey.
// - chrome.storage.local holds only ciphertext, keyed by site (registrable domain).
// - Passwords are never sent to Claude; they are only typed into the site they belong to.
// Job boards the user signs in to themselves (Bayt, LinkedIn, Jadarat) keep their own
// browser session; nothing is stored here for them.

const DB = 'sja-vault';
const STORE = 'keys';
const KEY_ID = 'main';
const STORAGE_KEY = 'vault';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idb(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getKey() {
  const db = await openDb();
  let key = await idb(db, 'readonly', (s) => s.get(KEY_ID));
  if (!key) {
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await idb(db, 'readwrite', (s) => s.put(key, KEY_ID));
  }
  db.close();
  return key;
}

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function encrypt(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await getKey(), new TextEncoder().encode(JSON.stringify(obj)));
  return { iv: b64(iv), data: b64(data) };
}

async function decrypt({ iv, data }) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await getKey(), unb64(data));
  return JSON.parse(new TextDecoder().decode(plain));
}

// "careers.aramco.com" -> "aramco.com"; "jobs.stc.com.sa" -> "stc.com.sa"
export function siteKey(hostname) {
  const parts = hostname.toLowerCase().split('.');
  const twoLevelTld = parts.length >= 3 && ['com', 'net', 'org', 'gov', 'edu', 'co'].includes(parts[parts.length - 2]);
  return parts.slice(twoLevelTld ? -3 : -2).join('.');
}

// 16 chars with upper, lower, digit and symbol — satisfies common password rules.
export function generatePassword() {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%*?'];
  const all = sets.join('');
  const rand = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const chars = sets.map((s) => s[rand(s.length)]);
  while (chars.length < 16) chars.push(all[rand(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = rand(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

export async function saveCredential(site, cred) {
  const { [STORAGE_KEY]: vault = {} } = await chrome.storage.local.get(STORAGE_KEY);
  vault[site] = { ...(await encrypt(cred)), savedAt: new Date().toISOString() };
  await chrome.storage.local.set({ [STORAGE_KEY]: vault });
}

export async function getCredential(site) {
  const { [STORAGE_KEY]: vault = {} } = await chrome.storage.local.get(STORAGE_KEY);
  if (!vault[site]) return null;
  try { return await decrypt(vault[site]); } catch { return null; }
}

export async function listCredentialSites() {
  const { [STORAGE_KEY]: vault = {} } = await chrome.storage.local.get(STORAGE_KEY);
  return Object.entries(vault).map(([site, v]) => ({ site, savedAt: v.savedAt }));
}

export async function deleteCredential(site) {
  const { [STORAGE_KEY]: vault = {} } = await chrome.storage.local.get(STORAGE_KEY);
  delete vault[site];
  await chrome.storage.local.set({ [STORAGE_KEY]: vault });
}

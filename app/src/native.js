/* What the iPhone and Android app needs on top of the website. Built into www/phone/native.js and loaded before friends/strava.js.
   1. Strava: requests go to the friends' site, and signing in happens in the phone's own browser.
   2. Ticks are also kept in the phone's app settings, because a phone short of space may clear a web view's storage. */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Preferences } from '@capacitor/preferences';

if (Capacitor.isNativePlatform()) {
  const SITE = 'https://pds-ski-guide.lovable.app';
  const API = '/api/strava/';
  const HEADER = 'x-pistachio-session';
  const SESSION = 'pds-app-session';
  const SECRET = 'pds-app-secret';
  const TICKS = ['pds-ticks', 'pds-summer-ticks'];
  /* The website's hint about opening it in Safari or Chrome makes no sense here. */
  document.head.insertAdjacentHTML('beforeend', '<style>.sync.st:has(.stc)+p.small{display:none}</style>');
  const pageFetch = window.fetch.bind(window);
  const url64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  /* The session is encrypted by the site; the app can only hand it back. */
  async function ask(path, { method = 'GET', headers = {}, body } = {}) {
    const session = localStorage.getItem(SESSION);
    const r = await CapacitorHttp.request({
      url: SITE + path,
      method,
      headers: { ...headers, ...(session && { [HEADER]: session }), ...(body && { 'content-type': 'application/json' }) },
      ...(body && { data: body }),
      connectTimeout: 20000,
      readTimeout: 60000,
    });
    const renewed = Object.entries(r.headers || {}).find(([k]) => k.toLowerCase() === HEADER)?.[1];
    if (renewed) localStorage.setItem(SESSION, renewed);
    return new Response(typeof r.data === 'string' ? r.data : JSON.stringify(r.data), { status: r.status, headers: { 'content-type': 'application/json' } });
  }
  window.fetch = async (input, options) => {
    const path = typeof input === 'string' ? input : input.url;
    if (!path.startsWith(API)) return pageFetch(input, options);
    const r = await ask(path, options);
    if (path === `${API}disconnect` && r.ok) localStorage.removeItem(SESSION);
    return r;
  };

  document.addEventListener('click', async (e) => {
    const link = e.target.closest?.('a');
    if (!link?.getAttribute('href')?.startsWith(`${API}connect`)) return;
    e.preventDefault();
    const secret = url64(crypto.getRandomValues(new Uint8Array(32)));
    localStorage.setItem(SECRET, secret);
    const proof = url64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))));
    await Browser.open({ url: `${SITE}${API}connect?app=${proof}` });
  });

  /* Strava's answer: pistachiooutdoor://strava?result=ok&code=... The page then does what it does on the website. */
  async function answer(link) {
    if (!link?.startsWith('pistachiooutdoor://strava')) return;
    const key = localStorage.getItem(SECRET);
    if (!key) return;
    localStorage.removeItem(SECRET);
    Browser.close().catch(() => {});
    const q = new URLSearchParams(link.split('?')[1]);
    let result = q.get('result') || 'failed';
    if (result === 'ok') {
      const r = await ask(`${API}claim`, { method: 'POST', body: { code: q.get('code'), key } }).catch(() => null);
      if (!r?.ok) result = 'failed';
    }
    location.replace(`index.html?strava=${encodeURIComponent(result)}`);
  }
  App.addListener('appUrlOpen', ({ url }) => answer(url));
  App.getLaunchUrl().then((x) => answer(x?.url));

  /* Back closes an open window first, then goes back a page, then leaves the app. */
  App.addListener('backButton', ({ canGoBack }) => {
    const open = [...document.querySelectorAll('dialog[open]')].pop();
    if (open) open.close();
    else if (canGoBack) history.back();
    else App.minimizeApp();
  });

  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    setItem.call(this, key, value);
    if (this === localStorage && TICKS.includes(key)) Preferences.set({ key, value: String(value) });
  };
  Promise.all(TICKS.map(async (key) => {
    if (localStorage.getItem(key) !== null) return false;
    const { value } = await Preferences.get({ key });
    if (value === null) return false;
    setItem.call(localStorage, key, value);
    return true;
  })).then((restored) => restored.some(Boolean) && location.reload());
}

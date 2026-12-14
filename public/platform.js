// Show Up standalone platform layer (Netlify storage).
// Provides the same small API the app used inside Claude (db, user, sample, assets, downloads).
(function () {
  const $ = s => document.querySelector(s);
  const TK = 'showup.token';
  let token = null, cfg = {};
  try { token = localStorage.getItem(TK) } catch (e) {}

  const api = async (path, opts = {}) => {
    const r = await fetch(path, { ...opts, headers: { ...(opts.body && !(opts.body instanceof Blob) ? { 'content-type': 'application/json' } : {}), ...(opts.headers || {}), authorization: 'Bearer ' + (token || '') } });
    if (r.status === 401 && token) { try { localStorage.removeItem(TK) } catch (e) {} location.reload(); throw new Error('signed out') }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Request failed'), { status: r.status, code: d.error });
    return d;
  };

  // ---------- sign-in UI ----------
  const st = document.createElement('style'); st.textContent = `
  #auth{position:fixed;inset:0;z-index:40;background:var(--bg);display:none;align-items:center;justify-content:center;padding:24px}
  #auth.on{display:flex}#auth form{width:100%;max-width:380px;display:grid;gap:10px}
  #auth h1{font:700 40px/1 "Barlow Condensed",sans-serif;margin:0 0 4px}#auth h1 b{color:var(--hot)}
  #auth p{margin:0;color:var(--mute)}#auth .err{color:#d6301a;min-height:1.2em}
  #auth .sw{border:0;background:none;color:var(--mute);text-decoration:underline}`;
  document.head.appendChild(st);
  const wrap = document.createElement('div'); wrap.id = 'auth'; wrap.innerHTML = `<form autocomplete="on" method="post" action="/">
    <h1>Show <b>Up</b></h1><p id="aMsg">Sign in.</p>
    <input id="aName" name="username" autocomplete="username" placeholder="Name your crew will see" maxlength="30" required>
    <input id="aPw" name="password" type="password" autocomplete="current-password" placeholder="Password" minlength="6" required>
    <button class="pri" id="aGo" type="submit">Sign in</button>
    <button class="sw" id="aSw" type="button">New here? Create an account</button>
    <p class="err" id="aErr"></p></form>`;
  let mode = 'login';
  const setMode = m => { mode = m; $('#aMsg').textContent = m === 'signup' ? 'Create your account.' : 'Sign in.'; $('#aGo').textContent = m === 'signup' ? 'Create account' : 'Sign in'; $('#aSw').textContent = m === 'signup' ? 'I already have an account' : 'New here? Create an account'; $('#aPw').autocomplete = m === 'signup' ? 'new-password' : 'current-password'; $('#aErr').textContent = '' };

  // ---------- adapters ----------
  const snap = (id, data) => ({ id, exists: data != null, data: () => (data == null ? undefined : data) });
  const watchers = new Set();
  const poll = () => watchers.forEach(f => f());
  setInterval(() => { if (document.visibilityState === 'visible') poll() }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poll() });
  function makeDb() {
    const docRef = path => ({
      set: async v => { await api('/api/kv', { method: 'PUT', body: JSON.stringify({ path, data: v }) }); poll() },
      get: async () => snap(path.split('/').pop(), (await api('/api/kv?path=' + encodeURIComponent(path))).data),
      delete: async () => { await api('/api/kv?path=' + encodeURIComponent(path), { method: 'DELETE' }) },
      onSnapshot: (cb, onErr) => { const f = async () => { try { cb(await docRef(path).get()) } catch (e) { onErr && onErr(e) } }; watchers.add(f); f() }
    });
    const col = path => ({
      doc: id => docRef(path + '/' + id),
      get: async () => { const d = await api('/api/kv?coll=' + encodeURIComponent(path)); return { docs: d.docs.map(x => snap(x.id, x.data)), metadata: { fromCache: false } } },
      onSnapshot: (cb, onErr) => { let last = ''; const f = async () => { try { const s = await col(path).get(); const j = JSON.stringify(s.docs.map(d => [d.id, d.data()])); if (j !== last) { last = j; cb(s) } } catch (e) { onErr && onErr(e) } }; watchers.add(f); f() }
    });
    return Object.freeze({ collection: col, doc: docRef });
  }
  function makeUser(uid, myName) {
    const cache = { [uid]: { id: uid, name: myName } };
    return Object.freeze({
      id: async () => uid, isOwner: async () => true, canEdit: async () => true,
      me: async () => cache[uid],
      profiles: async ids => {
        const need = ids.filter(i => !cache[i]?.name);
        if (need.length) Object.assign(cache, await api('/api/profiles?ids=' + need.join(',')));
        const o = {}; ids.forEach(i => o[i] = cache[i] || { id: i, name: '' }); return o;
      }
    });
  }
  const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b) });
  async function smallJpeg(file, max = 1280) {
    try {
      const bmp = await createImageBitmap(file), r = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.round(bmp.width * r); c.height = Math.round(bmp.height * r); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise(res => c.toBlob(res, 'image/jpeg', .82));
    } catch (e) { return file }
  }
  const parseJSON = t => { const s = String(t || '').replace(/^```(?:json)?\s*|\s*```$/g, '').trim(); try { return JSON.parse(s) } catch (e) { const m = s.match(/[\[{][\s\S]*[\]}]/); if (m) return JSON.parse(m[0]); throw { code: 'bad_json', text: s } } };
  function makeSample() {
    const call = async (input, opts = {}, json = false) => {
      const images = await Promise.all((opts.images || []).slice(0, 3).map(async b => blobToDataURL(await smallJpeg(b))));
      let d;
      try { d = await api('/api/claude', { method: 'POST', body: JSON.stringify({ input, images, tier: opts.modelTier || 'default', json }), signal: opts.signal }) }
      catch (e) { throw { code: e.code === 'rate_limited' ? 'rate_limited' : 'error', message: e.message } }
      if (opts.onText) opts.onText({ text: d.text, delta: d.text });
      return d;
    };
    const f = async (input, opts) => { const d = await call(input, opts); return { text: d.text, truncated: false } };
    f.json = async (input, opts) => parseJSON((await call(input, opts, true)).text);
    f.limits = async () => ({ images: true });
    return Object.freeze(f);
  }
  const assets = Object.freeze({
    upload: async blob => { const small = await smallJpeg(blob, 1600); return api('/api/photo', { method: 'POST', body: small, headers: { 'content-type': small.type || 'image/jpeg' } }) },
    delete: async id => { await api('/api/photo/' + id, { method: 'DELETE' }) },
    list: async () => ({ assets: [], usage: {} })
  });
  const downloads = Object.freeze({
    save: async ({ filename, data }) => { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); const a = document.createElement('a'); a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000) }
  });

  window.blobUrl = id => (id ? '/api/photo/' + id : '');

  // ---------- push ----------
  window.showupPush = {
    supported: () => 'serviceWorker' in navigator && 'PushManager' in window && !!cfg.vapidPublicKey,
    enable: async times => {
      const perm = await Notification.requestPermission(); if (perm !== 'granted') throw new Error('Notifications are off for this app in iPhone Settings.');
      const reg = await navigator.serviceWorker.ready, k = cfg.vapidPublicKey;
      const key = Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - k.length % 4) % 4)), c => c.charCodeAt(0));
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await api('/api/pushsub', { method: 'POST', body: JSON.stringify({ action: 'save', sub: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, times }) });
    },
    disable: async () => { const reg = await navigator.serviceWorker.ready, s = await reg.pushManager.getSubscription(); if (s) { await api('/api/pushsub', { method: 'POST', body: JSON.stringify({ action: 'delete', endpoint: s.endpoint }) }); await s.unsubscribe() } }
  };
  window.showupSignOut = async () => { try { await api('/api/auth', { method: 'POST', body: JSON.stringify({ action: 'logout' }) }) } catch (e) {} try { localStorage.removeItem(TK) } catch (e) {} location.reload() };

  // ---------- boot ----------
  window.bootStandalone = async (startCloud, onLocal) => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    try { cfg = await (await fetch('/api/config', { cache: 'no-store' })).json() } catch (e) { cfg = {} }
    if (cfg.storage !== 'netlify') { onLocal && onLocal('Saved on this phone (server not reachable)'); return }
    const start = (uid, name) => {
      // Taking the sign-in form out of the page (not just hiding it) is what makes iPhone offer to save the password.
      wrap.classList.remove('on'); wrap.remove();
      const a = { db: makeDb(), user: makeUser(uid, name), sample: makeSample(), assets, downloads };
      window.claude = Object.freeze({ use: async n => a[n] ?? null });
      startCloud();
    };
    if (token) { try { const me = await api('/api/auth', { method: 'POST', body: JSON.stringify({ action: 'me' }) }); return start(me.uid, me.name) } catch (e) { if (e.status !== 401) { onLocal && onLocal('Offline, saved on this phone'); return } } }
    document.body.appendChild(wrap); wrap.classList.add('on');
    if (/^#join-/.test(location.hash)) $('#aMsg').textContent = 'Sign in, or create an account, to join the challenge.';
    $('#aSw').onclick = () => setMode(mode === 'signup' ? 'login' : 'signup');
    wrap.querySelector('form').onsubmit = async e => {
      e.preventDefault(); $('#aErr').textContent = ''; $('#aGo').disabled = true;
      try {
        const d = await api('/api/auth', { method: 'POST', body: JSON.stringify({ action: mode, name: $('#aName').value, password: $('#aPw').value }) });
        token = d.token; try { localStorage.setItem(TK, token) } catch (x) {}
        start(d.uid, d.name);
      } catch (x) { $('#aErr').textContent = x.message } finally { $('#aGo').disabled = false }
    };
  };
})();

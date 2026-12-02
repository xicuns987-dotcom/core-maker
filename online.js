// Firebase (Authentication 匿名ログイン + Realtime Database) を、ゲーム本体が使う
// window.claude.use('db' | 'room' | 'user') と同じ形で包むアダプタ。
import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {getAuth, signInAnonymously} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {getDatabase, ref, get, set, update, remove, onValue, onDisconnect} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
import {firebaseConfig} from './firebase-config.js';

const configured = !String(firebaseConfig.apiKey || '').startsWith('YOUR_');
const tab = Math.random().toString(36).slice(2, 10);
let ctxP = null;
function init() {
  if (!ctxP) ctxP = (async () => {
    const app = initializeApp(firebaseConfig);
    const cred = await signInAnonymously(getAuth(app));
    return {rdb: getDatabase(app), uid: cred.user.uid};
  })();
  return ctxP;
}
const wrap = s => ({id: s.key, exists: s.exists(), data: () => s.val()});

async function dbApi() {
  const c = await init();
  return {doc: path => {
    const r = ref(c.rdb, path);
    return {
      get: async () => wrap(await get(r)),
      set: d => set(r, d),
      update: d => update(r, d),
      onSnapshot: (f, e) => onValue(r, s => f(wrap(s)), e)
    };
  }};
}

async function roomApi() {
  const c = await init();
  return {join: async name => {
    const code = String(name).replace(/^core-/, '');
    const base = ref(c.rdb, 'presence/' + code), me = ref(c.rdb, 'presence/' + code + '/' + tab);
    let list = [], mine = {}; const cbs = new Set();
    await set(me, {uid: c.uid, t: Date.now()});
    onDisconnect(me).remove();
    const un = onValue(base, s => {
      const v = s.val() || {};
      list = Object.entries(v).map(([k, o]) => ({peer: k, isMe: k === tab, by: o.uid, presence: o.p || {}, updatedAt: o.t || 0}));
      cbs.forEach(f => f({peers: list}));
    });
    return {
      emit() { return Promise.resolve(); },
      on() { return () => {}; },
      presence: async patch => {
        mine = {...mine, ...patch};
        for (const k of Object.keys(mine)) if (mine[k] === null) delete mine[k];
        await update(me, {p: Object.keys(mine).length ? mine : null, t: Date.now()});
      },
      peers: () => list,
      onPeers: f => { cbs.add(f); return () => cbs.delete(f); },
      leave: async () => { un(); cbs.clear(); try { await remove(me); } catch (e) {} }
    };
  }};
}

window.claude = {
  use: async name => {
    if (!configured) return null;
    try {
      if (name === 'db') return await dbApi();
      if (name === 'room') return await roomApi();
      if (name === 'user') { const c = await init(); return {id: async () => c.uid}; }
    } catch (e) { console.warn('Firebase に つなげませんでした', e); }
    return null;
  }
};

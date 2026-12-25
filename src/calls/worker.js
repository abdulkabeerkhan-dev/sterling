'use strict';
// Runs calls in a plain Node process of its own. The call engine uses Node's own encryption code, which Electron
// doesn't have, and a crash in it can't take the app down.
const { TelegramClient, Api } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { Raw } = require('telegram/events');
const { Caller } = require('./caller');

const tell = (type, x = {}) => { if (process.connected) process.send?.({ type, ...x }); };
let client = null, caller = null, login = null, owner = null, peer = null;

const plain = (e) => {
  const m = String(e?.errorMessage || e?.message || e);
  if (/PHONE_CODE_(INVALID|EMPTY)/.test(m)) return "That code isn't right. Check it and try again.";
  if (/PHONE_CODE_EXPIRED/.test(m)) return 'That code ran out. Send a new one.';
  if (/PASSWORD_HASH_INVALID/.test(m)) return "That password isn't right.";
  if (/PHONE_NUMBER_INVALID/.test(m)) return "That number doesn't look right. Start with + and the country code.";
  if (/PHONE_NUMBER_(BANNED|UNOCCUPIED)|SIGN_UP/.test(m)) return 'That number has no Telegram account I can use. Open one in the Telegram app first.';
  if (/API_ID_(INVALID|PUBLISHED)/.test(m)) return "Telegram didn't accept that API ID and hash. Copy both again.";
  if (/FLOOD/.test(m)) return `Telegram wants us to wait${e.seconds ? ` ${Math.ceil(e.seconds / 60)} minutes` : ' a while'} before trying again.`;
  if (/AUTH_KEY|SESSION_REVOKED|USER_DEACTIVATED/.test(m)) return "Telegram signed Sterling's account out. Sign in again.";
  if (/USER_PRIVACY_RESTRICTED/.test(m)) return "Telegram won't let me call you. Save Sterling's number in your contacts.";
  console.error('Calls:', m);
  return "I can't reach Telegram for calls right now.";
};

const make = (session, apiId, apiHash) => { const c = new TelegramClient(new StringSession(session), Number(apiId), apiHash, { connectionRetries: 5, deviceModel: 'Sterling', systemVersion: 'Windows', appVersion: '1.0', floodSleepThreshold: 5 }); c.setLogLevel(/** @type {any} */ ('none')); return c; };

function know(user) {
  if (!user || String(user.id) !== owner || !user.accessHash || user.min) return;
  const next = { id: String(user.id), accessHash: String(user.accessHash) };
  if (peer?.accessHash !== next.accessHash) { peer = next; tell('met', { peer }); }
}

async function start({ session, apiId, apiHash, ownerId, known }) {
  owner = String(ownerId); peer = known || null;
  client = make(session, apiId, apiHash);
  caller = new Caller({ invoke: (r) => client.invoke(r), owner, on: {
    ringing: () => tell('ringing'), connected: (x) => tell('connected', x),
    sound: (pcm) => tell('sound', { pcm: Buffer.from(pcm).toString('base64') }), ended: (why, ms) => tell('ended', { why, ms }) } });
  client.addEventHandler((u) => { for (const e of u._entities?.values?.() || []) know(e); caller.update(u).catch((e) => console.error('Call:', e.message)); }, new Raw({}));
  if (!(await client.connect()) || !(await client.checkAuthorization())) throw new Error('AUTH_KEY_UNREGISTERED');
  const me = await client.getMe();
  if (String(me.id) === owner) throw new Error('OWN');
  // Reading the chat list turns on live updates, and finds the owner if they've said hello.
  for (const d of await client.getDialogs({ limit: 30 })) know(d.entity);
  tell('ready', { name: [me.firstName, me.lastName].filter(Boolean).join(' '), phone: me.phone ? `+${me.phone}` : '', username: me.username || '', met: !!peer });
}

const jobs = {
  start,
  async code({ apiId, apiHash, phone }) {
    await login?.client.disconnect();
    login = { client: make('', apiId, apiHash), apiId: Number(apiId), apiHash, phone };
    await login.client.connect();
    const r = await login.client.sendCode({ apiId: login.apiId, apiHash }, phone);
    login.hash = r.phoneCodeHash; tell('code-sent', { inApp: r.isCodeViaApp });
  },
  async signIn({ code, password }) {
    if (!login) throw new Error('PHONE_CODE_EXPIRED');
    if (!login.half) try {
      const r = await login.client.invoke(new Api.auth.SignIn({ phoneNumber: login.phone, phoneCodeHash: login.hash, phoneCode: code }));
      if (r.className === 'auth.AuthorizationSignUpRequired') throw new Error('SIGN_UP');
    } catch (e) { if (e.errorMessage !== 'SESSION_PASSWORD_NEEDED') throw e; login.half = true; }
    if (login.half) {
      if (!password) return tell('need-password');
      await login.client.signInWithPassword({ apiId: login.apiId, apiHash: login.apiHash }, { password: async () => password, onError: async (e) => { throw e; } });
    }
    const me = await login.client.getMe();
    if (String(me.id) === String(login.ownerId)) { await login.client.invoke(new Api.auth.LogOut()); throw new Error('OWN'); }
    tell('signed-in', { session: login.client.session.save() });
    await login.client.disconnect(); login = null;
  },
  async dial() { if (!peer) throw new Error('NOT_MET'); await caller.dial(peer); },
  async play({ pcm }) { caller?.play(Buffer.from(pcm, 'base64')); },
  async hush() { caller?.hush(); },
  async hangUp() { caller?.hangUp(); },
  async logout() { await client?.invoke(new Api.auth.LogOut()); process.exit(0); },
};
process.on('disconnect', () => process.exit(0));
process.on('message', async (/** @type {any} */ data) => {
  try { if (data.type === 'signIn' && login) login.ownerId = data.ownerId; await jobs[data.type](data); } catch (e) {
    const m = String(e.message);
    tell('problem', { during: data.type, words: m === 'OWN' ? "That's your own account. Use Sterling's spare one, so you don't risk yours." : m === 'NOT_MET' ? 'I need to meet you first. Send any message to my calling account in Telegram.' : plain(e), dead: /AUTH_KEY|SESSION_REVOKED|USER_DEACTIVATED|^OWN$/.test(String(e.errorMessage || m)) });
  }
});
process.on('unhandledRejection', (e) => console.error('Calls:', /** @type {any} */ (e)?.message));

'use strict';
// Reads the inbox over IMAP. It opens the mailbox read-only, so it can't send, delete or mark anything.
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { FriendlyError } = require('../brain/providers');

const HOSTS = { 'gmail.com': 'imap.gmail.com', 'googlemail.com': 'imap.gmail.com', 'yahoo.com': 'imap.mail.yahoo.com', 'yahoo.co.uk': 'imap.mail.yahoo.com', 'icloud.com': 'imap.mail.me.com', 'me.com': 'imap.mail.me.com', 'aol.com': 'imap.aol.com' };
const hostFor = (address) => HOSTS[String(address).split('@')[1]?.toLowerCase()] || '';

async function withInbox({ address, password, host, port = 993, tls }, work) {
  const h = host || hostFor(address);
  if (!h) throw new FriendlyError("I don't know that email service. Add its IMAP server in Settings.");
  const client = new ImapFlow({ host: h, port, secure: true, auth: { user: address, pass: h === 'imap.gmail.com' ? password.replace(/\s/g, '') : password }, logger: false, greetingTimeout: 12e3, connectionTimeout: 15e3, socketTimeout: 40e3, ...(tls ? { tls } : {}) });
  client.on('error', () => { /* reported by the call that fails */ });
  try { await client.connect(); } catch (e) {
    client.close();
    if (e.authenticationFailed) throw new FriendlyError(h === 'imap.gmail.com' ? "Google didn't accept that. Use a 16-letter app password, not your normal password." : "Your email service didn't accept that address and password. It may want an app password.");
    throw new FriendlyError("I can't reach your email. Check your internet.");
  }
  try { await client.mailboxOpen('INBOX', { readOnly: true }); return await work(client); } finally { await client.logout().catch(() => client.close()); }
}

const who = (a) => a?.[0]?.name || a?.[0]?.address || 'Unknown';
const DAY = 864e5;

async function list(account, { unread = true, search = '', limit = 8, days = 3 } = {}) {
  return withInbox(account, async (c) => {
    const query = search ? { or: [{ from: search }, { subject: search }], since: new Date(Date.now() - 90 * DAY) } : { ...(unread ? { seen: false } : {}), since: new Date(Date.now() - days * DAY) };
    const uids = (await c.search(query, { uid: true })) || [];
    const pick = uids.slice(-limit);
    const out = [];
    if (pick.length) for await (const m of c.fetch(pick, { uid: true, envelope: true, flags: true }, { uid: true })) out.push({ id: m.uid, from: who(m.envelope.from), address: m.envelope.from?.[0]?.address || '', subject: (m.envelope.subject || '(no subject)').slice(0, 160), date: m.envelope.date, unread: !m.flags.has('\\Seen') });
    return { total: uids.length, mails: out.sort((a, b) => +b.date - +a.date) };
  });
}

async function read(account, id) {
  return withInbox(account, async (c) => {
    // The first 200 KB hold the words. Attachments come later and stay on the server.
    const m = await c.fetchOne(String(id), { uid: true, source: { start: 0, maxLength: 200 * 1024 } }, { uid: true });
    if (!m) throw new FriendlyError("I can't find that email any more.");
    const p = await simpleParser(m.source, { skipImageLinks: true });
    return { id, from: p.from?.value?.[0]?.name || p.from?.text || '', address: p.from?.value?.[0]?.address || '', subject: p.subject || '', date: p.date, text: (p.text || '').replace(/\[?https?:\/\/\S{60,}\]?/g, '[link]').replace(/\n{3,}/g, '\n\n').trim().slice(0, 5000) };
  });
}

module.exports = { list, read, hostFor };

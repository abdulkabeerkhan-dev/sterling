'use strict';
// Reads the words out of a document.
const fs = require('fs');
const path = require('path');
const { FriendlyError } = require('../brain/providers');
const PLAIN = /\.(txt|md|csv|tsv|json|log|srt|html?|xml|ya?ml|ini|js|ts|py|css)$/i;
async function readFile(file, most = 9000) {
  const s = await fs.promises.stat(file); if (s.size > 40e6) throw new FriendlyError('That file is too big for me to read.');
  const ext = path.extname(file).toLowerCase(); let text = '';
  if (PLAIN.test(file)) text = (await fs.promises.readFile(file, 'utf8')).replace(/^\uFEFF/, '');
  else if (ext === '.docx') text = (await require('mammoth').extractRawText({ path: file })).value;
  else if (ext === '.pdf') { const { extractText, getDocumentProxy } = await import('unpdf'); text = String((await extractText(await getDocumentProxy(new Uint8Array(await fs.promises.readFile(file))), { mergePages: true })).text); if (!text.trim()) throw new FriendlyError('That PDF is only pictures of pages, so I can\'t read its words.'); }
  else throw new FriendlyError(`I can't read ${ext || 'that kind of'} files yet. I can read PDF, Word and text files.`);
  text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return { text: text.slice(0, most), cut: text.length > most };
}
module.exports = { readFile };

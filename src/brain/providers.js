'use strict';
// One small interface over several AI services:
//   chat({ system, messages, tools, maxTokens, signal }) -> { text, calls, raw, usage }
// messages: { role:'user', text } | { role:'assistant', raw, text, calls } | { role:'tool', results:[{ id, name, text, error }] }

const PROVIDERS = {
  groq: { label: 'Groq', keyUrl: 'https://console.groq.com/keys', env: 'GROQ_API_KEY', base: 'https://api.groq.com/openai/v1', small: true, maxOut: 2600,
    models: [['openai/gpt-oss-120b', 'GPT-OSS 120B, best quality'], ['qwen/qwen3.8-27b', 'Qwen 3.8 27B'], ['openai/gpt-oss-20b', 'GPT-OSS 20B, fastest']] },
  claude: { label: 'Claude', keyUrl: 'https://platform.claude.com/settings/keys', env: 'ANTHROPIC_API_KEY', maxOut: 24000, parallel: 3,
    models: [['claude-opus-5-6', 'Claude Opus 5.6, best quality'], ['claude-sonnet-5-6', 'Claude Sonnet 5.6'], ['claude-haiku-5-5', 'Claude Haiku 5.5, cheapest']] },
  xai: { label: 'Grok (xAI)', keyUrl: 'https://console.x.ai', env: 'XAI_API_KEY', base: 'https://api.x.ai/v1', maxOut: 12000, parallel: 3, models: [['grok-4.7', 'Grok 4.7']] },
};

class FriendlyError extends Error {}

const wait = (ms, signal) => /** @type {Promise<void>} */ (new Promise((/** @type {(v?: any) => void} */ ok, no) => {
  if (signal?.aborted) return no(new Error('stopped'));
  const t = setTimeout(done, ms);
  function done() { signal?.removeEventListener('abort', stop); ok(); }
  function stop() { clearTimeout(t); no(new Error('stopped')); }
  signal?.addEventListener('abort', stop, { once: true });
}));

/** "7m12.5s" or "830ms" or "12" (seconds) to milliseconds. */
function duration(s) {
  if (!s) return 0;
  if (/^[\d.]+$/.test(s)) return Number(s) * 1000;
  let ms = 0;
  for (const m of String(s).matchAll(/([\d.]+)(ms|h|m|s)/g)) ms += Number(m[1]) * { h: 36e5, m: 6e4, s: 1e3, ms: 1 }[m[2]];
  return ms;
}

const clock = (ms) => (ms >= 90e3 ? `${Math.round(ms / 6e4)} minutes` : `${Math.max(1, Math.ceil(ms / 1000))} seconds`);

function openAiStyle({ id, key, model, base, fetchFn = fetch, onWait }) {
  const P = PROVIDERS[id];
  let left = Infinity, refillAt = 0;
  const ask = async ({ system, messages, tools, maxTokens, signal }) => {
    const body = {
      model, max_completion_tokens: Math.min(maxTokens || P.maxOut, P.maxOut),
      messages: [{ role: 'system', content: system }, ...messages.flatMap((m) => {
        if (m.role === 'user') return [{ role: 'user', content: m.text }];
        if (m.role === 'assistant') return [m.raw];
        return m.results.map((r) => ({ role: 'tool', tool_call_id: r.id, content: r.error ? `Error: ${r.text}` : r.text }));
      })],
    };
    if (tools?.length) { body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })); body.tool_choice = 'auto'; }
    if (id === 'groq') body.reasoning_effort = 'low';
    const need = JSON.stringify(body).length / 4 + body.max_completion_tokens;
    if (need > left && refillAt > Date.now()) { const ms = refillAt - Date.now() + 400; onWait?.(ms, `${P.label}'s per-minute limit`); await wait(ms, signal); }

    let failures = 0, waits = 0;
    for (;;) {
      let res;
      try {
        res = await fetchFn(`${base.replace(/\/+$/, '')}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal: AbortSignal.any([AbortSignal.timeout(240e3), ...(signal ? [signal] : [])]) });
      } catch (e) {
        if (signal?.aborted) throw new Error('stopped');
        if (++failures > 2) throw new FriendlyError(`I can't reach ${P.label}. Check your internet, then try again.`);
        await wait(1500 * failures, signal); continue;
      }
      const h = (n) => res.headers.get(n);
      if (h('x-ratelimit-remaining-tokens') !== null) { left = Number(h('x-ratelimit-remaining-tokens')); refillAt = Date.now() + duration(h('x-ratelimit-reset-tokens')); }
      const data = await res.json().catch(() => ({}));
      const why = String(data.error?.message || data.error || '');
      if (res.ok) {
        const m = data.choices?.[0]?.message;
        if (!m) { if (++failures > 2) throw new FriendlyError(`${P.label} sent back an empty answer.`); continue; }
        const cutOff = data.choices[0].finish_reason === 'length';
        const calls = (m.tool_calls || []).map((c) => { let args = null; try { args = JSON.parse(c.function.arguments || '{}'); } catch { /* reported to the model */ } return { id: c.id, name: c.function.name, args: cutOff ? null : args }; });
        // Send back only the standard fields. Some services reject their own extras.
        const raw = { role: 'assistant', content: m.content || '', ...(m.tool_calls?.length ? { tool_calls: m.tool_calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.function.name, arguments: c.function.arguments } })) } : {}) };
        return { text: m.content || '', calls, raw, cutOff, usage: { in: data.usage?.prompt_tokens || 0, out: data.usage?.completion_tokens || 0 } };
      }
      if (res.status === 401 || res.status === 403) throw new FriendlyError(`${P.label} didn't accept your key. Open Settings and paste it again.`);
      if (res.status === 429) {
        const ms = duration(h('retry-after')) || refillAt - Date.now() || 20e3;
        if (ms > 10 * 6e4 || /per day|\bTPD\b|\bRPD\b/i.test(why)) throw new FriendlyError(`You've used today's ${P.label} limit. ${ms > 6e4 ? `Try again in about ${clock(ms)}` : 'Try again later'}, or pick another model in Settings.`);
        if (++waits > 8) throw new FriendlyError(`${P.label} is still busy. Give it a few minutes and try again.`);
        onWait?.(ms + 500, `${P.label}'s per-minute limit`);
        await wait(ms + 500, signal); continue;
      }
      if (res.status === 413 || /too large|context_length|maximum context/i.test(why)) throw new FriendlyError(`That was too much for one ${P.label} request. Try a shorter question.`);
      if (res.status === 404) throw new FriendlyError(`${P.label} doesn't have the model "${model}". Pick another one in Settings.`);
      if (++failures > 2) throw new FriendlyError(`${P.label} had a problem (${res.status}). ${why.slice(0, 180)}`);
      await wait(1200 * failures, signal);
    }
  };
  return ask;
}

function claude({ key, model, baseURL }) {
  const Anthropic = require('@anthropic-ai/sdk').default;
  const client = new Anthropic({ apiKey: key, maxRetries: 4, ...(baseURL ? { baseURL } : {}) });
  return async ({ system, messages, tools, maxTokens, signal }) => {
    /** @type {any[]} */
    const list = messages.map((m) => {
      if (m.role === 'user') return { role: 'user', content: m.text };
      if (m.role === 'assistant') return { role: 'assistant', content: m.raw };
      return { role: 'user', content: m.results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.text, ...(r.error ? { is_error: true } : {}) })) };
    });
    const haiku = model.includes('haiku');
    for (let tries = 0; ; tries++) {
      try {
        const stream = client.beta.messages.stream({
          model, system, messages: list, max_tokens: Math.max(maxTokens || 0, 16000),
          cache_control: { type: 'ephemeral' },
          ...(haiku ? {} : { output_config: { effort: 'low' } }),
          ...(tools?.length ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema, eager_input_streaming: true })) } : {}),
          // If a safety check declines a request, let the service try its recommended other model.
          ...(haiku ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
        }, { signal });
        const m = await stream.finalMessage();
        if (m.stop_reason === 'refusal') throw new FriendlyError("Claude won't help with this one. Try asking another way.");
        const ok = m.stop_reason === 'tool_use';
        return {
          text: m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n'),
          calls: m.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, args: ok ? b.input : null })),
          raw: m.content, cutOff: m.stop_reason === 'max_tokens',
          usage: { in: m.usage.input_tokens + (m.usage.cache_read_input_tokens || 0) + (m.usage.cache_creation_input_tokens || 0), out: m.usage.output_tokens },
        };
      } catch (e) {
        if (signal?.aborted) throw new Error('stopped');
        if (e instanceof FriendlyError) throw e;
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new FriendlyError("Claude didn't accept your key. Open Settings and paste it again.");
        if (e instanceof Anthropic.RateLimitError) throw new FriendlyError('You hit your Claude limit. Wait a minute and try again.');
        if (e instanceof Anthropic.NotFoundError) throw new FriendlyError(`Claude doesn't have the model "${model}". Pick another one in Settings.`);
        if (e instanceof Anthropic.APIConnectionError) throw new FriendlyError("I can't reach Claude. Check your internet, then try again.");
        if (e instanceof Anthropic.APIError) throw new FriendlyError(`Claude had a problem. ${String(e.message).slice(0, 200)}`);
        if (tries >= 2) throw e; // half-written tool input: ask again
      }
    }
  };
}

/** Limits how many requests run at once. */
function lanes(ask, n) {
  let busy = 0;
  const queue = [];
  return async (req) => {
    if (busy >= n) await new Promise((r) => queue.push(r)); else busy++;
    try {
      if (req.signal?.aborted) throw new Error('stopped');
      return await ask(req);
    } finally { const next = queue.shift(); if (next) next(); else busy--; }
  };
}

function connect(opts) {
  const P = PROVIDERS[opts.id];
  const ask = opts.id === 'claude' ? claude(opts) : openAiStyle({ ...opts, base: opts.base || P.base });
  const said = (text) => (opts.id === 'claude' ? [{ type: 'text', text }] : { role: 'assistant', content: text });
  return { chat: lanes(ask, P.parallel || 1), said, small: !!P.small, maxOut: P.maxOut, label: P.label };
}

module.exports = { PROVIDERS, connect, FriendlyError, duration };

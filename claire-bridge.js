/* Lets Claire (the CARE Lab assistant) drive a lab dashboard.
 *
 * Load this file, then a file that calls ClaireBridge.start({...}). Nothing
 * happens unless the page was opened with ?claire=1 in its address, and then
 * only the page that opened it (the window around it, or its opener) is heard.
 *
 *   ClaireBridge.start({
 *     app: 'Poincare Explorer',
 *     ready: () => true,                      // has the page finished starting?
 *     commands: {
 *       'jacobi.set': {
 *         about: 'Set the Jacobi constant.',
 *         say: ['set C to 3.12'],             // example requests
 *         args: { C: { type: 'number', min: 2.9, max: 3.4, required: true, about: 'Jacobi constant' } },
 *         run: ({ C }) => { setC(C); return { C }; } },
 *     } });
 *
 * Argument types: number, integer, boolean, string, enum (with values), list.
 * `run` may be async. Throw new Error('plain sentence') when it cannot be done.
 * In the browser console: await Claire.run('jacobi.set', { C: 3.12 }), Claire.tools()
 */
const ClaireBridge = (() => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function until(test, seconds, what) {
    const end = Date.now() + seconds * 1000;
    while (Date.now() < end) { const v = test(); if (v) return v; await sleep(100); }
    throw new Error(`${what} did not finish within ${seconds} s.`);
  }

  function clean(command, given) {
    const out = {}, specs = command.args || {};
    for (const k of Object.keys(given || {})) if (!Object.hasOwn(specs, k)) throw new Error(`There is no option "${k}". Options: ${Object.keys(specs).join(', ') || 'none'}.`);
    for (const [k, s] of Object.entries(specs)) {
      let v = given ? given[k] : undefined;
      if (v === undefined || v === null) {
        if (s.required) throw new Error(`"${k}" is needed.`);
        if (s.default !== undefined) out[k] = s.default;
        continue;
      }
      if (s.type === 'number' || s.type === 'integer') {
        v = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
        if (!Number.isFinite(v) || (s.type === 'integer' && !Number.isInteger(v))) throw new Error(`"${k}" must be ${s.type === 'integer' ? 'a whole number' : 'a number'}.`);
        if ((s.min !== undefined && v < s.min) || (s.max !== undefined && v > s.max)) throw new Error(`"${k}" must be between ${s.min ?? 'any'} and ${s.max ?? 'any'}.`);
      } else if (s.type === 'boolean') {
        if (typeof v !== 'boolean') throw new Error(`"${k}" must be true or false.`);
      } else if (s.type === 'enum') {
        if (!s.values.includes(v)) throw new Error(`"${k}" must be one of: ${s.values.join(', ')}.`);
      } else if (s.type === 'list') {
        if (!Array.isArray(v)) throw new Error(`"${k}" must be a list.`);
      } else v = String(v);
      out[k] = v;
    }
    return out;
  }

  function start({ app, ready = () => true, commands }) {
    const all = {
      help: { about: 'List the commands.', run: () => Object.entries(commands).map(([n, c]) => ({ name: n, about: c.about })) },
      'app.ready': { about: 'Wait until the page has started.', args: { timeout_s: { type: 'number', min: 1, max: 300, default: 60 } },
                     run: async ({ timeout_s }) => { await until(ready, timeout_s, 'Starting'); return { app, ready: true }; } },
      ...commands };
    /* One command at a time: they share the page's settings and its calculations. */
    let last = Promise.resolve();
    function run(name, args) {
      const mine = last.then(() => runNow(name, args));
      last = mine;
      return mine;
    }
    async function runNow(name, args) {
      const key = Object.hasOwn(all, name) ? name : String(name).replace('_', '.');
      const c = Object.hasOwn(all, key) ? all[key] : null;
      if (!c) return { ok: false, command: name, error: `Unknown command "${name}". Call help for the list.` };
      try { return { ok: true, command: key, result: (await c.run(clean(c, args))) ?? null }; }
      catch (e) { return { ok: false, command: key, error: e.message, details: e.details || null }; }
    }
    /* the command list in the form language models take; tools.json is a copy of it */
    function tools() {
      const kinds = { enum: 'string', list: 'array' };
      return Object.entries(all).map(([n, c]) => ({
        name: n.replace(/\./g, '_'),
        description: c.about + (c.say ? ' Example requests: ' + c.say.map(s => `"${s}"`).join(', ') + '.' : ''),
        input_schema: { type: 'object',
          properties: Object.fromEntries(Object.entries(c.args || {}).map(([k, s]) => [k, {
            type: s.type === 'enum' && typeof s.values[0] === 'number' ? 'number' : kinds[s.type] || s.type,
            ...(s.values ? { enum: s.values } : {}),
            description: [s.about, s.min !== undefined || s.max !== undefined ? `Range ${s.min ?? 'any'} to ${s.max ?? 'any'}.` : '',
                          s.default !== undefined ? `Default ${JSON.stringify(s.default)}.` : ''].filter(Boolean).join(' ') }])),
          required: Object.entries(c.args || {}).filter(([, s]) => s.required).map(([k]) => k) } }));
    }
    if (new URLSearchParams(location.search).has('claire')) {
      addEventListener('message', async e => {
        const m = e.data;
        if (!m || m.claire !== 'run') return;
        if (!e.source || (e.source !== window.opener && (window.parent === window || e.source !== window.parent))) return;
        const r = await run(m.command, m.args);
        e.source.postMessage({ claire: 'result', id: m.id, ...r }, e.origin === 'null' ? '*' : e.origin);
      });
      until(ready, 300, 'Starting').then(() => {
        for (const w of [window.parent !== window && window.parent, window.opener]) if (w) w.postMessage({ claire: 'event', event: { type: 'ready' } }, '*');
      }).catch(() => {});
    }
    return window.Claire = { app, run, tools, until };
  }
  return { start, until };
})();

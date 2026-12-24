/* What Claire can do on the Poincare Explorer. These call the same functions
 * as the buttons, so what she reports is what is on the screen. */
(() => {
  const { until } = ClaireBridge;
  const num = (v, d = 6) => Number.isFinite(v) ? +v.toFixed(d) : null;
  const COLORS = { trajectory: 'traj', jacobi_error: 'dC', megno: 'megno', ftle: 'ftle', zdot: 'vz' };
  const nameOf = v => Object.keys(COLORS).find(k => COLORS[k] === v);
  const labels = PRESETS.map(p => p.label);

  function state() {
    const c = cfg();
    return {
      model: c.model, dimension: c.dim, jacobi_constant: c.C, energy_region: cRegionText(c.C)[0],
      section: isStrobo() ? 'stroboscopic' : { y0: 'y=0', peri: 'perilune', apo: 'apolune' }[c.secType],
      axes: axesXY() ? ['x', 'y'] : ['x', 'xdot'], color: nameOf(c.colorBy), indicator_days: c.indDays,
      grid: c.grid, crossings: c.nCross, start_box: { x_min: c.box.x0, x_max: c.box.x1, xdot_min: c.box.v0, xdot_max: c.box.v1 },
      epoch_utc: new Date(msFromJd(c.jd)).toISOString().slice(0, 16) + 'Z', epoch_used: c.model === 'hfem' || (c.model !== 'cr3bp' && S.link),
      ...(c.model !== 'cr3bp' && c.model !== 'hfem' && !S.link ? { manual_phases_deg: { moon_true_anomaly: num(c.f0, 1), sun_angle: num(c.th0, 1) } } : {}),
      ...(c.dim === 'spatial' ? { z0: c.z0, zdot0: c.vz0 } : {}),
      frame: S.frame === 'rot' ? 'rotating' : 'inertial', mu: MU, length_unit_km: LU, time_unit_s: num(TU, 3),
      computing: S.running, points: S.npts, trajectories: S.ics.length / 3,
      selected: S.sel ? { x0: S.sel.anchor[0], xdot0: S.sel.anchor[1] } : null };
  }

  // run the section as it is set and wait for it
  async function compute(seconds) {
    runSection();
    const started = S.running || S.sectionDone;
    if (!started) throw new Error($('stats').textContent);
    await until(() => !S.running, seconds, 'The section');
    if (!S.sectionDone) throw new Error($('stats').textContent || 'The calculation was stopped.');
    return summary();
  }

  function summary() {
    const scored = [];
    if (S.colorBy === 'megno') for (let i = 0; i < S.npts; i++) if (Number.isFinite(S.pts[i * 8 + 6])) scored.push(S.pts[i * 8 + 6]);
    return { ...state(), starts_not_allowed_or_skipped: S.skipped.length / 2 || 0,
      ...(scored.length ? { megno: { points_scored: scored.length, percent_chaotic: num(100 * scored.filter(v => v > 3).length / scored.length, 1),
                                     rule: 'chaotic means MEGNO above 3' } } : {}) };
  }

  const boxArgs = { x_min: 'x0', x_max: 'x1', xdot_min: 'v0', xdot_max: 'v1' };
  const wait = { type: 'number', min: 1, max: 600, default: 120, about: 'Longest wait in seconds.' };

  ClaireBridge.start({
    app: 'CARE Lab Poincare Explorer',
    ready: () => S.sectionDone || !S.running,
    commands: {
      state: { about: 'Every setting on screen now, with units and how many points are shown.', say: ['what is on the screen', 'current settings'], run: state },
      'section.compute': {
        about: 'Change any settings given, compute the Poincare section, wait for it, and return a summary. Settings left out stay as they are.',
        say: ['show the Poincare section at C = 3.12', 'use the BCR4BP', 'show the perilune map', 'color by chaos', 'finer grid', 'MEGNO map'],
        args: {
          C: { type: 'number', min: 2.9, max: 3.4, about: 'Jacobi constant.' },
          model: { type: 'enum', values: MODEL_KEYS, about: 'Dynamical model. The date matters for all but cr3bp.' },
          section: { type: 'enum', values: ['y0', 'perilune', 'apolune', 'stroboscopic'], about: 'Surface: y = 0, closest or farthest from the Moon, or once per forcing period.' },
          color: { type: 'enum', values: Object.keys(COLORS), about: 'Point color. megno and ftle measure chaos and take longer. zdot is for spatial only.' },
          indicator_days: { type: 'enum', values: [...$('indDays').options].map(o => +o.value), about: 'Days used for megno and ftle.' },
          grid: { type: 'enum', values: [...$('icGrid').options].map(o => +o.value), about: 'Starting points along each side of the box.' },
          crossings: { type: 'enum', values: [...$('nCross').options].map(o => +o.value), about: 'Returns kept for each trajectory.' },
          x_min: { type: 'number', about: 'Box of starting points, nondimensional rotating frame.' }, x_max: { type: 'number' },
          xdot_min: { type: 'number' }, xdot_max: { type: 'number' },
          epoch_utc: { type: 'string', about: 'Date and time such as 2026-03-01T12:00, 2024 to 2035.' },
          timeout_s: wait },
        run: async a => {
          let epoch = null;
          if (a.epoch_utc !== undefined) {
            const ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(a.epoch_utc) || a.epoch_utc.length <= 10 ? a.epoch_utc : a.epoch_utc + 'Z');
            epoch = jdFromMs(ms) - JD_2024;
            if (!(epoch >= 0 && epoch <= COARSE_MAX)) throw new Error('The epoch must be a date from 2024 to 2035, such as 2026-03-01T12:00.');
          }
          const box = { ...S.box };
          for (const [k, v] of Object.entries(boxArgs)) if (a[k] !== undefined) box[v] = a[k];
          if (box.x0 >= box.x1 || box.v0 >= box.v1) throw new Error('Each minimum of the box must be below its maximum.');
          const model = a.model || S.model;
          if (a.section === 'stroboscopic' && !MODELS[model].period) throw new Error(`${MODELS[model].label} has no single forcing period, so it has no stroboscopic map.`);
          const colors = S.dim === 'spatial' ? ['zdot', 'megno', 'ftle'] : ['trajectory', 'jacobi_error', 'megno', 'ftle'];
          if (a.color && !colors.includes(a.color)) throw new Error(`"color" must be one of: ${colors.join(', ')} in ${S.dim} mode.`);

          stopSweep();
          if (epoch !== null) { S.day = Math.floor(epoch); S.hour = Math.round((epoch - S.day) * 24); S.link = true; }
          if (a.model) setModel(a.model, false);
          if (a.section) {
            if (a.section === 'stroboscopic') setSecMode('strobo', false);
            else { S.secType = { y0: 'y0', perilune: 'peri', apolune: 'apo' }[a.section]; setSecMode('geom', false); }
          }
          S.box = box;
          for (const [k, key, id] of [['grid', 'grid', 'icGrid'], ['crossings', 'nCross', 'nCross'], ['indicator_days', 'indDays', 'indDays']])
            if (a[k] !== undefined) { S[key] = a[k]; $(id).value = String(a[k]); }
          if (a.color) { S.colorBy = COLORS[a.color]; buildColorOptions(); }
          if (a.C !== undefined) setC(a.C, false);
          updateIcVal(); updateEpochUI(); updateSecTitle(); drawTrajBg(); saveHash();
          return compute(a.timeout_s);
        } },
      'preset.show': {
        about: 'Show a ready-made region in the planar problem: sets C, the box and the view, then computes.', say: ['show the lunar realm', 'distant retrograde region'],
        args: { preset: { type: 'enum', values: labels, required: true }, timeout_s: wait },
        run: ({ preset, timeout_s }) => { stopSweep(); $('preset').value = String(labels.indexOf(preset)); $('preset').onchange({ target: $('preset') }); return compute(timeout_s); } },
      'section.points': {
        about: 'The section points on screen as rows, evenly thinned to at most `limit`. Nondimensional rotating frame.',
        say: ['give me the section data'], args: { limit: { type: 'integer', min: 1, max: 20000, default: 500 } },
        run: ({ limit }) => {
          if (!S.npts) throw new Error('There are no section points yet.');
          const n = Math.min(limit, S.npts), rows = [];
          for (let k = 0; k < n; k++) { const o = Math.floor(k * S.npts / n) * 8, P = S.pts; rows.push([num(P[o], 9), num(P[o + 1], 9), P[o + 4], num(P[o + 6], 4)]); }
          return { columns: ['x', axesXY() ? 'y' : 'xdot', 'trajectory', 'megno'], total: S.npts, returned: n, rows };
        } },
      'trajectory.select': {
        about: 'Trace the trajectory that starts on y = 0 at (x, xdot) with ydot > 0 at the present C, and show it. In cr3bp the state is exact.',
        say: ['trace the trajectory at x = 0.85', 'pick this point'],
        args: { x: { type: 'number', required: true }, xdot: { type: 'number', default: 0 }, timeout_s: { ...wait, default: 60 } },
        run: async ({ x, xdot, timeout_s }) => {
          const mine = S.sel = { anchor: [x, xdot], src: srcCfg() }; requestTrace(); saveHash();
          await until(() => S.sel !== mine || S.trace || !traceWorker, timeout_s, 'The trace');
          if (S.sel !== mine) throw new Error('The selection was changed on the page before the trace finished.');
          if (!S.trace) throw new Error($('trajInfo').textContent);
          const d = S.trace;
          return { state0: Array.from(d.rho0), jacobi_constant: num(d.C0, 9), returns: d.nEv, days: num(d.days, 3), outcome: d.reason };
        } },
      'orbit.find_periodic': {
        about: 'Find the periodic orbit nearest a point (x, xdot) on y = 0, or nearest the selected trajectory. Planar cr3bp only. Returns its start state, period, and stability.',
        say: ['find the periodic orbit near here', 'is there a periodic orbit near x = 0.8'],
        args: { x: { type: 'number' }, xdot: { type: 'number' }, timeout_s: wait },
        run: async ({ x, xdot, timeout_s }) => {
          if (S.model !== 'cr3bp' || S.dim !== 'planar') throw new Error('The periodic-orbit search works in the planar CR3BP only. Set model to cr3bp first.');
          if (x === undefined && !S.sel) throw new Error('Give x (and xdot), or select a trajectory first.');
          if (x !== undefined) { S.sel = { anchor: [x, xdot ?? 0], src: srcCfg() }; requestTrace(); saveHash(); }
          runAnalysis('periodic', true);
          await until(() => !S.ana || S.ana.data || !anaWorker, timeout_s, 'The search');
          if (!S.ana) throw new Error('The search was cancelled on the page before it finished.');
          const d = S.ana.data;
          if (!d) throw new Error($('anaSummary').textContent);
          if (!d.converged) throw new Error(d.message);
          const ydot = Math.sqrt(2 * omega(d.x0, 0) - d.vx0 * d.vx0 - d.C);
          return { state0: [d.x0, 0, 0, d.vx0, ydot, 0], jacobi_constant: d.C, period_days: d.periodDays, period_tu: d.periodDays * 86400 / TU, mu: MU,
            returns_to_section: d.returns, symmetric: d.symmetric, closure: d.closure,
            stability: { in_plane_nu: d.nu, out_of_plane_nu: d.nuZ, stable_in_plane: Math.abs(d.nu) < 1, largest_eigenvalue: d.lambda } };
        } },
      'selection.clear': { about: 'Clear the selected trajectory and close the orbit panel.', run: () => { clearSelection(); return state(); } },
      'view.frame': { about: 'Trajectory plot frame.', say: ['show it in the inertial frame'], args: { frame: { type: 'enum', values: ['rotating', 'inertial'], required: true } },
                      run: ({ frame }) => { setFrame(frame === 'rotating' ? 'rot' : 'inert'); return { frame }; } },
      'view.dimension': { about: 'Planar sections, or the spatial 3-D problem with a start height z0 and rate zdot0; recomputes.', say: ['show it in 3D', 'back to planar'],
        args: { dimension: { type: 'enum', values: ['planar', 'spatial'], required: true }, z0: { type: 'number' }, zdot0: { type: 'number' }, timeout_s: wait },
        run: ({ dimension, z0, zdot0, timeout_s }) => {
          if (z0 !== undefined) { S.z0 = z0; $('z0In').value = z0; }
          if (zdot0 !== undefined) { S.vz0 = zdot0; $('vz0In').value = zdot0; }
          setDim(dimension, false);
          if (S.dim !== dimension) throw new Error('The 3-D view needs WebGL, which this browser does not have.');
          saveHash();
          return compute(timeout_s);
        } },
      'view.zoom': { about: 'Set the range of the section plot, or put it back to normal with no options.', say: ['zoom in on the island', 'reset the view'],
        args: { x_min: { type: 'number' }, x_max: { type: 'number' }, vertical_min: { type: 'number', about: 'xdot, or y on perilune and apolune maps.' }, vertical_max: { type: 'number' } },
        run: a => {
          const v = Object.keys(a).length ? { x0: a.x_min ?? S.view.x0, x1: a.x_max ?? S.view.x1, v0: a.vertical_min ?? S.view.v0, v1: a.vertical_max ?? S.view.v1 } : { ...S.view0 };
          if (v.x1 - v.x0 < 1e-5 || v.v1 - v.v0 < 1e-5) throw new Error('Each minimum must be below its maximum.');
          S.view = v; redrawSection(); saveHash(); return v;
        } },
      'share.link': { about: 'A web address that opens the explorer with these settings.', say: ['give me a link to this'],
                      run: () => { saveHash(); return { url: location.origin + location.pathname + location.hash }; } },
    },
  });
})();

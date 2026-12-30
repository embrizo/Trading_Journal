// The left rail: a click-to-select state machine over its `data-tool` buttons.
//
// One tool is active at a time, `cursor` being the resting state the page returns
// to once a drawing is finished. The rail only reports which tool is chosen; what
// a tool does with the pointer is main.js' business, and whether a tool is saved
// at all is the store's: every tool here maps to a storable `kind` in drawings.js'
// KINDS registry. The one exception is `measure`, a transient ruler: it lives on
// the rail but is never written to the drawings table (its CHECK rejects the kind),
// so main.js attaches it straight to the series and drops it on the next click.
//
// Tools are organised into category groups (`.rgroup`): a category button opens a
// flyout of related tools and then shows the icon of whichever one is active, the
// way TradingView's rail works. Standalone buttons (cursor, rect, text, measure)
// sit directly on the rail. The public contract is unchanged: `set(kind)` picks a
// tool, `active()` reports it, and `onTool(kind)` fires on every change.

const READ_ONLY_TITLE = 'read-only — set web.write_token to draw';
// What still works with writes off: looking, selecting, the transient ruler, and zoom.
const ALWAYS = new Set(['cursor', 'measure', 'zoom']);

export function attachToolbar(el, { onTool, canWrite = true } = {}) {
  let tool = 'cursor';
  const usable = (name) => canWrite || ALWAYS.has(name);
  const groups = [...el.querySelectorAll('.rgroup')];

  // Writes off: every tool that would save a drawing is disabled, visibly and
  // with a title saying why, so no gesture can ever start a request.
  if (!canWrite) {
    for (const b of el.querySelectorAll('[data-tool]')) {
      if (usable(b.dataset.tool)) continue;
      b.disabled = true;
      b.title = READ_ONLY_TITLE;
    }
    // A category whose every tool is disabled is itself disabled, so its flyout
    // never opens onto a row of dead buttons.
    for (const g of groups) {
      const tools = [...g.querySelectorAll('[data-tool]')];
      const gb = g.querySelector('[data-group-btn]');
      if (gb && tools.length && tools.every(b => b.disabled)) {
        gb.disabled = true;
        gb.title = READ_ONLY_TITLE;
      }
    }
  }

  const closeFlyouts = (except) => {
    for (const g of groups) if (g !== except) g.classList.remove('open');
  };

  /** Mirror a tool button's icon onto its category button, so the group shows the
   *  tool last chosen from it — TradingView's behaviour. */
  function reflectGroupIcon(toolBtn) {
    const g = toolBtn && toolBtn.closest('.rgroup');
    if (!g) return;
    const slot = g.querySelector('.rgicon');
    const svg = toolBtn.querySelector('svg');
    if (slot && svg) slot.innerHTML = svg.outerHTML;
  }

  function paint() {
    for (const b of el.querySelectorAll('[data-tool]')) {
      b.classList.toggle('on', b.dataset.tool === tool);
    }
    // A category button lights up while one of its tools is the active one.
    for (const g of groups) {
      const gb = g.querySelector('[data-group-btn]');
      if (gb) gb.classList.toggle('on', !!g.querySelector(`[data-tool="${tool}"].on`));
    }
  }

  /** Select a tool. Re-selecting the active one is a no-op, so a stray click on
   *  the rail never cancels work in progress. A tool that would write is refused
   *  when writes are off. */
  function set(next) {
    const want = next || 'cursor';
    if (want === tool || !usable(want)) return tool;
    tool = want;
    reflectGroupIcon(el.querySelector(`[data-tool="${tool}"]`));
    paint();
    if (onTool) onTool(tool);
    return tool;
  }

  el.addEventListener('click', (e) => {
    const gb = e.target.closest('[data-group-btn]');
    if (gb) {
      if (gb.disabled) return;
      const g = gb.closest('.rgroup');
      const wasOpen = g.classList.contains('open');
      closeFlyouts();
      g.classList.toggle('open', !wasOpen);
      return;
    }
    const b = e.target.closest('[data-tool]');
    if (b && !b.disabled) { set(b.dataset.tool); closeFlyouts(); }
  });

  // A click anywhere off the rail closes an open flyout.
  document.addEventListener('click', (e) => { if (!el.contains(e.target)) closeFlyouts(); });

  // Each category button starts showing its first tool's icon.
  for (const g of groups) reflectGroupIcon(g.querySelector('[data-tool]'));
  paint();
  return { active: () => tool, set };
}

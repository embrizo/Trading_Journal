// The left rail: a click-to-select state machine over its `data-tool` buttons.
//
// One tool is active at a time, `cursor` being the resting state the page returns
// to once a drawing is finished. The rail only reports which tool is chosen; what
// a tool does with the pointer is main.js' business, and whether a tool is saved
// at all is the store's: every tool here maps to a storable `kind` in drawings.js'
// KINDS registry. The one exception is `measure`, a transient ruler: it lives on
// the rail but is never written to the drawings table (its CHECK rejects the kind),
// so main.js attaches it straight to the series and drops it on the next click.

export function attachToolbar(el, { onTool } = {}) {
  let tool = 'cursor';

  function paint() {
    for (const b of el.querySelectorAll('[data-tool]')) {
      b.classList.toggle('on', b.dataset.tool === tool);
    }
  }

  /** Select a tool. Re-selecting the active one is a no-op, so a stray click on
   *  the rail never cancels work in progress. */
  function set(next) {
    const want = next || 'cursor';
    if (want === tool) return tool;
    tool = want;
    paint();
    if (onTool) onTool(tool);
    return tool;
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tool]');
    if (b) set(b.dataset.tool);
  });

  paint();
  return { active: () => tool, set };
}

// Undo / redo for drawings: a bounded command stack over the DrawingStore.
//
// Each user action the UI records here is a command that knows how to replay
// itself forward (redo) and backward (undo) through the store's ordinary write
// path — so an undone add re-POSTs on redo, and the table always matches the
// canvas. Recording happens only at the UI call sites (commit / drag / style /
// delete); replay calls the store directly, so it never re-records.
//
// Re-creating a removed drawing gives it a NEW row id. `_remap` rewrites that id
// across both stacks, so a command pushed before the re-add still points at the
// live drawing. Clear-all is a hard reset (reset()), never an undo step.

const MAX = 100;

export class History {
  constructor(store) {
    this.store = store;
    this.undoStack = [];
    this.redoStack = [];
  }

  reset() {
    this.undoStack = [];
    this.redoStack = [];
  }

  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }

  /** Record a just-performed command. A new action invalidates the redo branch. */
  record(cmd) {
    this.undoStack.push(cmd);
    if (this.undoStack.length > MAX) this.undoStack.shift();
    this.redoStack = [];
  }

  _remap(oldId, newId) {
    if (oldId === newId || oldId == null || newId == null) return;
    for (const st of [this.undoStack, this.redoStack])
      for (const c of st) if (c.id === oldId) c.id = newId;
  }

  async undo() {
    const c = this.undoStack.pop();
    if (!c) return false;
    await this._run(c, 'undo');
    this.redoStack.push(c);
    return true;
  }

  async redo() {
    const c = this.redoStack.pop();
    if (!c) return false;
    await this._run(c, 'redo');
    this.undoStack.push(c);
    return true;
  }

  /** Re-create a drawing from a command's snapshot and remap its id everywhere. */
  async _recreate(c) {
    const p = await this.store.add(c.kind, c.points, c.style);
    if (p && p.id != null) { this._remap(c.id, p.id); c.id = p.id; }
  }

  async _run(c, dir) {
    const store = this.store;
    if (c.type === 'add') {
      if (dir === 'undo') await store.remove(c.id);
      else await this._recreate(c);
    } else if (c.type === 'remove') {
      if (dir === 'undo') await this._recreate(c);
      else await store.remove(c.id);
    } else if (c.type === 'update') {
      const s = dir === 'undo' ? c.before : c.after;
      if (s.points) store.setPoints(c.id, s.points);
      await store.update(c.id, s.points || null, s.style || null);
    }
  }
}

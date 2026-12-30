// The drawing store: owns the id → primitive map for the instrument on screen,
// attaches primitives to the candlestick series, and persists every change
// through /api/drawings (reads are open, writes carry the token).
//
// Anchors are stored and sent as `{ts, price}` with ts in epoch milliseconds, the
// same unit as signals.candle_ts; the primitives convert to the chart's seconds.

import { getJSON, postJSON } from './api.js';
import { pixelsToPoint } from './primitives/base.js';
import { Trendline } from './primitives/trendline.js';
import { HLine } from './primitives/hline.js';
import { VLine } from './primitives/vline.js';
import { Ray } from './primitives/ray.js';
import { Arrow } from './primitives/arrow.js';
import { Rect } from './primitives/rect.js';
import { Channel } from './primitives/channel.js';
import { Fib } from './primitives/fib.js';
import { FibExt } from './primitives/fibext.js';
import { FibTime } from './primitives/fibtime.js';
import { Pitchfork } from './primitives/pitchfork.js';
import { GannFan } from './primitives/gannfan.js';
import { GannBox } from './primitives/gannbox.js';
import { TextNote } from './primitives/text.js';
import { Extended } from './primitives/extended.js';
import { HRay } from './primitives/hray.js';
import { CrossLine } from './primitives/crossline.js';
import { InfoLine } from './primitives/infoline.js';
import { TrendAngle } from './primitives/trendangle.js';
import { DatePriceRange } from './primitives/datepricerange.js';
import { LongPosition } from './primitives/longpos.js';
import { ShortPosition } from './primitives/shortpos.js';
import { PriceRange } from './primitives/pricerange.js';
import { Ellipse } from './primitives/ellipse.js';
import { Triangle } from './primitives/triangle.js';
import { Brush } from './primitives/brush.js';
import { Highlighter } from './primitives/highlighter.js';
import { Path } from './primitives/path.js';
import { Callout } from './primitives/callout.js';
import { PriceLabel } from './primitives/pricelabel.js';
import { ArrowUp } from './primitives/arrowup.js';
import { ArrowDown } from './primitives/arrowdown.js';
import { Sticker } from './primitives/sticker.js';
import { FibChannel } from './primitives/fibchannel.js';
import { XABCD } from './primitives/xabcd.js';
import { ABCD } from './primitives/abcd.js';
import { HeadShoulders } from './primitives/headshoulders.js';
import { Elliott } from './primitives/elliott.js';
import { CycleLines } from './primitives/cyclelines.js';
import { DateRange } from './primitives/daterange.js';
import { Forecast } from './primitives/forecast.js';
import { Circle } from './primitives/circle.js';
import { Arc } from './primitives/arc.js';
import { RotatedRect } from './primitives/rotatedrect.js';
import { Flag } from './primitives/flag.js';

const API = '/api/drawings';

/** Deep-equal two `{ts, price}` anchor lists — the points equivalent of the
 *  reference check the style rollback uses. */
const samePoints = (a, b) => !!a && !!b && a.length === b.length
  && a.every((q, i) => q.ts === b[i].ts && q.price === b[i].price);

/** kind → primitive class: the storable kinds this build draws. Later tools
 *  register their own shape here and the store itself needs no change. */
export const KINDS = {
  trendline: Trendline, hline: HLine, vline: VLine, ray: Ray, arrow: Arrow,
  rect: Rect, channel: Channel, fib: Fib, text: TextNote,
  fibext: FibExt, fibtime: FibTime, pitchfork: Pitchfork, gannfan: GannFan, gannbox: GannBox,
  extended: Extended, hray: HRay, crossline: CrossLine, infoline: InfoLine, trendangle: TrendAngle,
  datepricerange: DatePriceRange, longpos: LongPosition, shortpos: ShortPosition, pricerange: PriceRange,
  ellipse: Ellipse, triangle: Triangle, brush: Brush, highlighter: Highlighter, path: Path,
  callout: Callout, pricelabel: PriceLabel, arrowup: ArrowUp, arrowdown: ArrowDown, sticker: Sticker,
  fibchannel: FibChannel, xabcd: XABCD, abcd: ABCD, headshoulders: HeadShoulders,
  elliott: Elliott, cyclelines: CycleLines, daterange: DateRange, forecast: Forecast,
  circle: Circle, arc: Arc, rotatedrect: RotatedRect, flag: Flag,
};

export class DrawingStore {
  constructor({ chart, series, readOnly = false, getCandles = null }) {
    this.chart = chart;
    this.series = series;
    this.getCandles = getCandles;
    this.items = new Map();     // row id, or a draft key until saved → primitive
    this.selected = null;
    // Writes are off (no web.write_token): add/update/remove become no-ops that
    // return false, so no request is ever attempted. Reads (load) are unaffected.
    this.readOnly = !!readOnly;
    this.symbol = '';
    this.tf = '';
    this._drafts = 0;
    // Bumped by every load. Anything that awaits captures it and checks it
    // afterwards, so work started for one instrument can never land on another.
    this._gen = 0;
  }

  /** Detach every primitive from the series and forget it.
   *
   * Review Focus 3: load() calls this first, so a symbol or timeframe change can
   * never leave the previous instrument's drawings attached — and therefore can
   * never write them back against the new one.
   */
  detachAll() {
    for (const p of this.items.values()) {
      p._detached = true;
      this.series.detachPrimitive(p);
    }
    this.items.clear();
    this.selected = null;
  }

  /** Replace what is on the chart with all stored drawings for `symbol` across
   *  every timeframe (TradingView behaviour: drawings follow the instrument, not
   *  a single bar size). `tf` is still kept on the store so new drawings record
   *  which timeframe they were created on. */
  async load(symbol, tf) {
    const mine = ++this._gen;
    this.detachAll();
    this.symbol = symbol || '';
    this.tf = tf || '';
    if (!this.symbol) return 0;
    const q = new URLSearchParams({ symbol: this.symbol });
    const d = await getJSON(`${API}?${q}`);
    // A later load started while this fetch was in flight — two timeframe clicks
    // in a row, say. Its detachAll already cleared the chart and its rows are the
    // ones on screen, so adopting these would hang a second instrument's drawings
    // beside them, which is the invariant detachAll exists to hold.
    if (this._gen !== mine) return 0;
    for (const row of d.drawings || []) this._adopt(row);
    return this.items.size;
  }

  /** Attach one stored row. A kind this build does not draw is skipped rather
   *  than fatal, so an older page stays usable against a newer table. */
  _adopt(row) {
    const Cls = KINDS[row.kind];
    if (!Cls) return null;
    const p = new Cls({ points: row.points, style: row.style, getCandles: this.getCandles });
    p.id = row.id;
    p._savedPoints = p.toJSON().points;   // the table's committed anchors, for a failed-write rollback
    this.items.set(row.id, p);
    this.series.attachPrimitive(p);
    return p;
  }

  byId(id) {
    for (const p of this.items.values()) if (p.id === id) return p;
    return null;
  }

  /** The primitives in draw order, oldest first. */
  all() { return [...this.items.values()]; }

  /** A primitive on the chart but not yet in the table: the live preview while
   *  the pointer is still placing it. commit() saves it, discard() drops it. */
  draft(kind, points, style) {
    const Cls = KINDS[kind];
    if (!Cls) throw new Error(`unknown drawing kind: ${kind}`);
    const p = new Cls({ points, style, getCandles: this.getCandles });
    this._drafts += 1;
    p.draftKey = `draft-${this._drafts}`;
    this.items.set(p.draftKey, p);
    this.series.attachPrimitive(p);
    return p;
  }

  /** Take a primitive off the chart (and out of the map) without a write. */
  discard(p) {
    if (!p) return;
    this.items.delete(p.id == null ? p.draftKey : p.id);
    if (this.selected === p) this.selected = null;
    // detachAll may already have taken this one off the series — commit()'s
    // stale-generation path lands exactly there — and detachPrimitive twice on
    // one primitive is not a documented no-op in v5.3.0.
    if (p._detached) return;
    p._detached = true;
    this.series.detachPrimitive(p);
  }

  /** Persist a draft and re-key it under its row id. On failure the draft leaves
   *  the chart, so nothing stays visible that the table does not hold. */
  async commit(p) {
    if (this.readOnly) { this.discard(p); return false; }
    const mine = this._gen;
    let d;
    try {
      d = await postJSON(API, { action: 'add', symbol: this.symbol, tf: this.tf, ...p.toJSON() });
    } catch (e) {
      this.discard(p);
      throw e;
    }
    // The instrument changed while the row was being written. detachAll has
    // already dropped this draft; re-keying it would leave a detached orphan of
    // the old symbol in the new one's map, which all() would keep reporting. The
    // row itself is right — the body was built before the await, off the old
    // symbol — so it is simply left for that instrument's next load to adopt.
    if (this._gen !== mine) {
      this.discard(p);
      return p;
    }
    this.items.delete(p.draftKey);
    p.id = d.id;
    p._savedPoints = p.toJSON().points;   // now persisted: the rollback baseline for later drags
    this.items.set(p.id, p);
    return p;
  }

  /** Draw and save in one step — a one-anchor drawing is finished on the press. */
  async add(kind, points, style) {
    if (this.readOnly) return false;
    return this.commit(this.draft(kind, points, style));
  }

  /** Write a moved drawing back. Called once on pointer release, never per move:
   *  a drag must not be one POST per pixel. `points` defaults to where the
   *  primitive now is. */
  async update(id, points, style) {
    if (this.readOnly) return false;
    const p = this.byId(id);
    if (!p) return null;
    const body = { action: 'update', id: p.id, points: points || p.toJSON().points };
    if (!p._pending) { p._pending = 0; p._saved = p.style; }   // style the table last confirmed
    // The table replaces `style` wholesale, so send the merged object — a colour
    // change must not drop a note's text. Applied locally at once, so quick
    // changes merge onto each other.
    if (style) {
      body.style = { ...p.style, ...style };
      p.style = body.style;
      p.requestUpdate();
    }
    p._pending += 1;
    // One drawing's writes are serialised: each POST starts after the previous one
    // settled, so they reach the table in call order and a later (superset) style
    // can never be overwritten by an earlier one landing last.
    const run = async () => {
      try {
        await postJSON(API, body);
        if (body.style) p._saved = body.style;
        p._savedPoints = body.points;
        return p;
      } finally {
        p._pending -= 1;
        // Once the queue drains the canvas shows exactly what the table holds,
        // whichever of the overlapping writes failed — anchors as well as style.
        if (p._pending === 0) {
          if (p.style !== p._saved) {
            p.style = p._saved;
            p.requestUpdate();
          }
          if (p._savedPoints && !samePoints(p.points, p._savedPoints)) {
            this.setPoints(p.id, p._savedPoints);   // setPoints re-projects and repaints
          }
        }
      }
    };
    const next = (p._chain || Promise.resolve()).then(run);
    p._chain = next.catch(() => {});
    return next;
  }

  async remove(id) {
    if (this.readOnly) return false;
    const p = this.byId(id);
    if (!p) return false;
    await (p._chain || Promise.resolve());   // after any in-flight update of this row
    await postJSON(API, { action: 'remove', id: p.id });
    this.discard(p);
    return true;
  }

  /** Drop every drawing on the instrument currently loaded (across all timeframes). */
  async clear() {
    if (this.readOnly) return false;
    if (!this.symbol) return false;
    await postJSON(API, { action: 'clear', symbol: this.symbol });
    this.detachAll();
  }

  /** Replace a drawing's anchors in place, then it repaints — used by undo/redo
   *  to move a drawing back before the write that persists the change. */
  setPoints(id, points) {
    const p = this.byId(id);
    if (!p || !Array.isArray(points)) return;
    p.points = points.map(q => ({ ts: Number(q.ts), price: Number(q.price) }));
    p.updateAllViews();
    p.requestUpdate();
  }

  /** Make `p` the selection (null deselects); both sides repaint their handles. */
  select(p) {
    if (this.selected === p) return this.selected;
    if (this.selected) this.selected.setSelected(false);
    this.selected = p || null;
    if (this.selected) this.selected.setSelected(true);
    return this.selected;
  }

  /** The topmost drawing under (x, y) in pane pixels, newest first. */
  at(x, y) {
    const all = this.all();
    for (let i = all.length - 1; i >= 0; i--) if (all[i].hitTest(x, y)) return all[i];
    return null;
  }

  /** Pane pixels to a `{ts, price}` anchor, for the pointer handlers. */
  pointAt(x, y) {
    return pixelsToPoint({ chart: this.chart, series: this.series }, x, y);
  }

  /** How many anchors a kind needs before it is finished. */
  anchors(kind) {
    const Cls = KINDS[kind];
    return Cls ? Cls.POINTS : 0;
  }

  isFreehand(kind) {
    const Cls = KINDS[kind];
    return !!(Cls && Cls.FREEHAND);
  }

  isPolyline(kind) {
    const Cls = KINDS[kind];
    return !!(Cls && Cls.POLYLINE);
  }
}

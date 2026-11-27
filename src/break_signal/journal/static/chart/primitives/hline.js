// A single-anchor horizontal level: drawn across the whole pane, labelled with
// its price on the right-hand axis. Its `ts` is kept only so the drawing has a
// point in data space; it never affects where the line is drawn.

import { DrawingPrimitive, HIT_PX, strokeSegment, strokeHandle } from './base.js';
import { priceDecimals, fmt } from '../format.js';

const LEVEL_COLOR = '#4cc9f0';
const LABEL_TEXT = '#0f1115';

/** The price-axis tag, the same shape of object the chart's own price lines use. */
class LevelAxisView {
  constructor(source) {
    this._source = source;
  }

  coordinate() { return this._source.levelY() ?? -1; }
  text() { return this._source.levelText(); }
  textColor() { return LABEL_TEXT; }
  backColor() { return this._source.color(); }
  visible() { return this._source.levelY() !== null; }
  tickVisible() { return true; }
}

export class HLine extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'hline', points, style });
    this._axisViews = [new LevelAxisView(this)];
    this._size = null;               // pane size in media pixels, remembered from render()
  }

  static get POINTS() { return 1; }

  color() { return this.style.color || LEVEL_COLOR; }

  priceAxisViews() { return this._axisViews; }

  /** Pane y of the level, or null while it is off scale. */
  levelY() {
    const px = this.pixels();
    return px ? px[0].y : null;
  }

  levelText() {
    const p = this.points[0];
    return p ? fmt(p.price, priceDecimals(p.price)) : '';
  }

  /** Full pane width, so the pointer grabs the level anywhere along its row —
   *  but no further than the line is actually drawn.
   *
   * The price axis renders inside `#chart`, so without the x bound a press on it
   * within 6px of a level selected the line, took pointer capture and suppressed
   * the axis's own vertical-rescale gesture. `_size` is remembered from render()
   * the way Ray does it, so the grabbable region and the visible shape agree.
   */
  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (this._size && x > this._size.width) return false;
    return Math.abs(y - px[0].y) <= HIT_PX;
  }

  /** A level only ever moves in price; the anchor's ts stays put. */
  moveBy(dTs, dPrice) {
    super.moveBy(0, dPrice);
  }

  render(scope, px) {
    this._size = scope.mediaSize;
    const y = px[0].y;
    strokeSegment(scope, { x: 0, y }, { x: scope.mediaSize.width, y },
                  { color: this.color(), width: this.lineWidth() });
    if (this.selected) strokeHandle(scope, px[0], this.color());
  }
}

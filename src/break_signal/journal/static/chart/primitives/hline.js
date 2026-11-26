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

  /** Full width, so the pointer grabs the level anywhere along its row. */
  hitTest(x, y) {
    const px = this.pixels();
    return !!px && Math.abs(y - px[0].y) <= HIT_PX;
  }

  /** A level only ever moves in price; the anchor's ts stays put. */
  moveBy(dTs, dPrice) {
    super.moveBy(0, dPrice);
  }

  render(scope, px) {
    const y = px[0].y;
    strokeSegment(scope, { x: 0, y }, { x: scope.mediaSize.width, y },
                  { color: this.color(), width: this.lineWidth() });
    if (this.selected) strokeHandle(scope, px[0], this.color());
  }
}

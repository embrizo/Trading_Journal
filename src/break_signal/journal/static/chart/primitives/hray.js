// A horizontal ray: a level that starts at the anchor and runs right to the pane
// edge, labelled with its price on the axis. Unlike HLine it has a real start in
// time (the anchor's ts), so it can move in both time and price.

import { DrawingPrimitive, HIT_PX, strokeSegment, strokeHandle } from './base.js';
import { priceDecimals, fmt } from '../format.js';

const RAY_COLOR = '#4cc9f0';
const LABEL_TEXT = '#0f1115';

/** The price-axis tag, the same shape of object the chart's own price lines use. */
class LevelAxisView {
  constructor(source) { this._source = source; }
  coordinate() { return this._source.levelY() ?? -1; }
  text() { return this._source.levelText(); }
  textColor() { return LABEL_TEXT; }
  backColor() { return this._source.color(); }
  visible() { return this._source.levelY() !== null; }
  tickVisible() { return true; }
}

export class HRay extends DrawingPrimitive {
  constructor({ points, style } = {}) {
    super({ kind: 'hray', points, style });
    this._axisViews = [new LevelAxisView(this)];
    this._size = null;               // pane size in media pixels, remembered from render()
  }

  static get POINTS() { return 1; }

  color() { return this.style.color || RAY_COLOR; }

  priceAxisViews() { return this._axisViews; }

  levelY() {
    const px = this.pixels();
    return px ? px[0].y : null;
  }

  levelText() {
    const p = this.points[0];
    return p ? fmt(p.price, priceDecimals(p.price)) : '';
  }

  /** Grabbable along the drawn row only: right of the anchor, inside the pane. */
  hitTest(x, y) {
    const px = this.pixels();
    if (!px) return false;
    if (x < px[0].x - HIT_PX) return false;
    if (this._size && x > this._size.width) return false;
    return Math.abs(y - px[0].y) <= HIT_PX;
  }

  render(scope, px) {
    this._size = scope.mediaSize;
    const { x, y } = px[0];
    strokeSegment(scope, { x, y }, { x: scope.mediaSize.width, y },
                  { color: this.color(), width: this.lineWidth() });
    if (this.selected) strokeHandle(scope, px[0], this.color());
  }
}

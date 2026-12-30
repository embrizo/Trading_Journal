// Short Position: 3 anchors [Entry, Target (below), Stop (above)].
// Shares the renderer and geometry with LongPosition.

import { LongPosition, renderPositionBox } from './longpos.js';

export class ShortPosition extends LongPosition {
  constructor({ points, style } = {}) {
    super({ points, style });
    this.kind = 'shortpos';
  }

  render(scope, px) {
    renderPositionBox(this, scope, px, false);
  }
}

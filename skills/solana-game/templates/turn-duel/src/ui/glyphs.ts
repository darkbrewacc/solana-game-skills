// The piece shapes and the game's mark as small SVGs for the page, drawn with the same geometry
// as the canvas (src/game/pieces.ts), so a ring in the players list is the ring on the board.

import type { PieceShape } from '../config/game-config';
import { SHAPE_GEOMETRY } from '../game/pieces';
import { svg } from './dom';

/** One piece in a 100 x 100 box, painted with `fill` (currentColor, set by the ink-x / ink-o classes). */
function shapeNodes(shape: PieceShape, fill: string): SVGElement[] {
  const s = 100;
  const c = 50;
  switch (shape) {
    case 'ring': {
      const { radius, stroke } = SHAPE_GEOMETRY.ring;
      return [svg('circle', { cx: c, cy: c, r: s * radius, fill: 'none', stroke: fill, 'stroke-width': s * stroke })];
    }
    case 'diamond': {
      const h = s * SHAPE_GEOMETRY.diamond.half;
      return [svg('polygon', { points: `${c},${c - h} ${c + h},${c} ${c},${c + h} ${c - h},${c}`, fill })];
    }
    case 'square': {
      const h = s * SHAPE_GEOMETRY.square.half;
      return [svg('rect', { x: c - h, y: c - h, width: 2 * h, height: 2 * h, rx: s * 0.06, fill })];
    }
    case 'triangle': {
      const { top, bottom, half } = SHAPE_GEOMETRY.triangle;
      return [svg('polygon', { points: `${c},${c + s * top} ${c + s * half},${c + s * bottom} ${c - s * half},${c + s * bottom}`, fill })];
    }
    case 'cross': {
      const { half, stroke } = SHAPE_GEOMETRY.cross;
      const h = s * half;
      return [
        svg('line', { x1: c - h, y1: c - h, x2: c + h, y2: c + h, stroke: fill, 'stroke-width': s * stroke, 'stroke-linecap': 'round' }),
        svg('line', { x1: c + h, y1: c - h, x2: c - h, y2: c + h, stroke: fill, 'stroke-width': s * stroke, 'stroke-linecap': 'round' }),
      ];
    }
  }
}

/** A decorative piece glyph in the piece's colour (hidden from screen readers; the text beside it names the piece). */
export function pieceGlyph(shape: PieceShape, piece: 'X' | 'O', className = 'glyph'): SVGSVGElement {
  return svg(
    'svg',
    { viewBox: '0 0 100 100', class: `${className} ink-${piece.toLowerCase()}`, 'aria-hidden': 'true', focusable: 'false' },
    ...shapeNodes(shape, 'currentColor'),
  );
}

/** The game's mark: the two pieces overlapping, in the players' colours. */
export function gameMark(xShape: PieceShape, oShape: PieceShape): SVGSVGElement {
  const left = svg('g', { transform: 'translate(-14 0)', class: 'ink-x' }, ...shapeNodes(xShape, 'currentColor'));
  const right = svg('g', { transform: 'translate(14 0)', class: 'ink-o' }, ...shapeNodes(oShape, 'currentColor'));
  return svg('svg', { viewBox: '-10 0 120 100', class: 'mark', 'aria-hidden': 'true', focusable: 'false' }, left, right);
}

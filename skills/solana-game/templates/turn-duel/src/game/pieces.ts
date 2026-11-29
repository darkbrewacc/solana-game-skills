// The piece shapes, drawn in code (no image files). Sizes are fractions of one square, centred on
// (0, 0), so a piece can be scaled around its middle. Hollow shapes (ring, cross) and solid shapes
// (diamond, square, triangle) also differ in how much of the square they fill, so the two players
// read apart in greyscale too. src/ui/glyphs.ts draws the same shapes as SVG for the page.

import type Phaser from 'phaser';

import type { PieceShape } from '../config/game-config';

export const SHAPE_GEOMETRY = {
  ring: { radius: 0.3, stroke: 0.13 },
  diamond: { half: 0.36 },
  square: { half: 0.28 },
  triangle: { top: -0.34, bottom: 0.28, half: 0.34 },
  cross: { half: 0.27, stroke: 0.13 },
} as const;

/** Draws one piece into `g` (already cleared), `size` pixels per square, at (0, 0). */
export function drawPiece(g: Phaser.GameObjects.Graphics, shape: PieceShape, color: number, size: number, alpha = 1): void {
  switch (shape) {
    case 'ring': {
      const { radius, stroke } = SHAPE_GEOMETRY.ring;
      g.lineStyle(size * stroke, color, alpha);
      g.strokeCircle(0, 0, size * radius);
      return;
    }
    case 'diamond': {
      const h = size * SHAPE_GEOMETRY.diamond.half;
      g.fillStyle(color, alpha);
      g.beginPath();
      g.moveTo(0, -h);
      g.lineTo(h, 0);
      g.lineTo(0, h);
      g.lineTo(-h, 0);
      g.closePath();
      g.fillPath();
      return;
    }
    case 'square': {
      const h = size * SHAPE_GEOMETRY.square.half;
      g.fillStyle(color, alpha);
      g.fillRoundedRect(-h, -h, 2 * h, 2 * h, size * 0.06);
      return;
    }
    case 'triangle': {
      const { top, bottom, half } = SHAPE_GEOMETRY.triangle;
      g.fillStyle(color, alpha);
      g.fillTriangle(0, size * top, size * half, size * bottom, -size * half, size * bottom);
      return;
    }
    case 'cross': {
      const { half, stroke } = SHAPE_GEOMETRY.cross;
      const h = size * half;
      g.lineStyle(size * stroke, color, alpha);
      g.lineBetween(-h, -h, h, h);
      g.lineBetween(h, -h, -h, h);
      return;
    }
  }
}

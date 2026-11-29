// The Phaser scene: draws the squares, the pieces, the focus cursor and the winning line. It
// takes no input (src/game/board-view.ts handles pointer and keyboard in the DOM) and it holds no
// rules: it draws whatever board it is given.
//
// The loop sleeps whenever nothing is moving (SPEC.md section 5): after a change it renders a
// couple of frames, lets any placement tween finish, then calls game.loop.sleep(). BoardView
// wakes it on input, a resize or a new board from the session.

import Phaser from 'phaser';

import { cellCentre, cellOrigin, type BoardLayout } from './board-layout';
import { drawPiece } from './pieces';
import type { BoardTheme } from './theme';

export interface BoardPicture {
  readonly layout: BoardLayout;
  /** Device pixels per CSS pixel. */
  readonly dpr: number;
  /** Row by row: 0 empty, 1 X, 2 O. */
  readonly board: readonly number[];
  readonly lastMove: { x: number; y: number } | null;
  readonly winLine: readonly { x: number; y: number }[] | null;
  /** The keyboard cursor, when the board has focus (or a square was tapped on a small board). */
  readonly cursor: { x: number; y: number } | null;
  /** A faint preview of the piece under the mouse. */
  readonly ghost: { x: number; y: number; piece: 1 | 2 } | null;
}

const PLACE_TWEEN_MS = 160;

export class BoardScene extends Phaser.Scene {
  private theme: BoardTheme | null = null;
  private picture: BoardPicture | null = null;
  private drawn: BoardPicture | null = null;
  private squares: Phaser.GameObjects.Graphics | null = null;
  private overlay: Phaser.GameObjects.Graphics | null = null;
  private readonly pieces = new Map<number, { g: Phaser.GameObjects.Graphics; piece: number }>();
  private framesLeft = 0;
  private reducedMotion = false;
  private created = false;

  constructor() {
    super({ key: 'board' });
  }

  /** Called once by BoardView before the first picture. */
  configure(theme: BoardTheme, reducedMotion: boolean): void {
    this.theme = theme;
    this.reducedMotion = reducedMotion;
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  create(): void {
    this.squares = this.add.graphics();
    this.overlay = this.add.graphics();
    this.created = true;
    if (this.picture) this.redraw(false);
  }

  /** Shows a new picture. `animate` lets newly placed pieces grow in (never with reduced motion). */
  show(picture: BoardPicture, animate: boolean): void {
    this.picture = picture;
    if (this.created) this.redraw(animate);
    this.wake();
  }

  override update(): void {
    if (this.framesLeft > 0) {
      this.framesLeft -= 1;
      return;
    }
    if (this.tweens.getTweens().length === 0) this.game.loop.sleep();
  }

  /** Renders a few frames from now, then sleeps again. */
  wake(): void {
    this.framesLeft = 2;
    // Before Phaser has booted the scene there is no game yet; create() draws the first picture.
    const game = this.game as Phaser.Game | undefined;
    if (!game) return;
    const loop = game.loop;
    if (!loop.running) {
      // A long sleep would otherwise look like one huge frame and skip any tween.
      loop.resetDelta();
      loop.wake();
    }
  }

  private redraw(animate: boolean): void {
    const picture = this.picture;
    const theme = this.theme;
    if (!picture || !theme || !this.squares || !this.overlay) return;
    const { layout, dpr } = picture;
    const previous = this.drawn;
    const geometryChanged =
      !previous ||
      previous.dpr !== dpr ||
      previous.layout.width !== layout.width ||
      previous.layout.cols !== layout.cols ||
      previous.layout.rows !== layout.rows;
    const cell = layout.cell * dpr;
    const radius = Math.max(2, cell * 0.16);

    // Squares.
    const squares = this.squares;
    squares.clear();
    for (let y = 0; y < layout.rows; y += 1) {
      for (let x = 0; x < layout.cols; x += 1) {
        const { left, top } = cellOrigin(layout, x, y);
        const isLast = picture.lastMove?.x === x && picture.lastMove?.y === y;
        squares.fillStyle(isLast ? theme.cellLast : theme.cell, 1);
        squares.fillRoundedRect(left * dpr, top * dpr, cell, cell, radius);
      }
    }

    // Pieces: keep the ones already drawn, add new ones, remove cleared squares (a new game).
    const total = layout.cols * layout.rows;
    for (const [index, entry] of this.pieces) {
      if (index >= total || picture.board[index] !== entry.piece || geometryChanged) {
        entry.g.destroy();
        this.pieces.delete(index);
      }
    }
    for (let index = 0; index < total; index += 1) {
      const piece = picture.board[index] ?? 0;
      if (piece !== 1 && piece !== 2) continue;
      if (this.pieces.has(index)) continue;
      const x = index % layout.cols;
      const y = Math.floor(index / layout.cols);
      const { cx, cy } = cellCentre(layout, x, y);
      const g = this.add.graphics({ x: cx * dpr, y: cy * dpr });
      if (piece === 1) drawPiece(g, theme.x.shape, theme.xColor, cell);
      else drawPiece(g, theme.o.shape, theme.oColor, cell);
      this.pieces.set(index, { g, piece });
      if (animate && !geometryChanged && !this.reducedMotion && previous && (previous.board[index] ?? 0) === 0) {
        g.setScale(0.6);
        g.setAlpha(0);
        this.tweens.add({ targets: g, scale: 1, alpha: 1, duration: PLACE_TWEEN_MS, ease: 'Cubic.easeOut' });
      }
    }

    // Overlay: ghost, winning line, cursor (drawn last, on top).
    const overlay = this.overlay;
    overlay.clear();
    this.children.bringToTop(overlay);
    if (picture.ghost && (picture.board[picture.ghost.y * layout.cols + picture.ghost.x] ?? 0) === 0) {
      const { cx, cy } = cellCentre(layout, picture.ghost.x, picture.ghost.y);
      overlay.save();
      overlay.translateCanvas(cx * dpr, cy * dpr);
      if (picture.ghost.piece === 1) drawPiece(overlay, theme.x.shape, theme.xColor, cell, 0.35);
      else drawPiece(overlay, theme.o.shape, theme.oColor, cell, 0.35);
      overlay.restore();
    }
    if (picture.winLine && picture.winLine.length > 1) {
      overlay.lineStyle(Math.max(2, 2 * dpr), theme.ink, 1);
      for (const { x, y } of picture.winLine) {
        const { left, top } = cellOrigin(layout, x, y);
        overlay.strokeRoundedRect(left * dpr + dpr, top * dpr + dpr, cell - 2 * dpr, cell - 2 * dpr, radius);
      }
      const first = picture.winLine[0];
      const last = picture.winLine[picture.winLine.length - 1];
      if (first && last) {
        const a = cellCentre(layout, first.x, first.y);
        const b = cellCentre(layout, last.x, last.y);
        overlay.lineStyle(Math.max(3, 4 * dpr), theme.ink, 0.9);
        overlay.lineBetween(a.cx * dpr, a.cy * dpr, b.cx * dpr, b.cy * dpr);
      }
    }
    if (picture.cursor) {
      const { left, top } = cellOrigin(layout, picture.cursor.x, picture.cursor.y);
      const inset = 1.5 * dpr;
      // A dark edge outside a light one, so the cursor shows on any square and any piece colour.
      overlay.lineStyle(Math.max(3, 4 * dpr), theme.surface, 1);
      overlay.strokeRoundedRect(left * dpr - inset, top * dpr - inset, cell + 2 * inset, cell + 2 * inset, radius + inset);
      overlay.lineStyle(Math.max(2, 3 * dpr), theme.ink, 1);
      overlay.strokeRoundedRect(left * dpr + inset, top * dpr + inset, cell - 2 * inset, cell - 2 * inset, Math.max(1, radius - inset));
    }

    this.drawn = picture;
  }
}

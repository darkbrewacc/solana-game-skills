// The board on the page: a focusable element that holds the Phaser canvas, with pointer and
// keyboard input handled here in the DOM (Phaser's own input is switched off).
//
//   - Arrow keys move a visible cursor; Home and End jump along the row; Enter or Space places.
//   - A click or tap places directly, unless the squares are smaller than 44 CSS pixels: then a
//     tap selects the square and the "Place here" button places (SPEC.md section 5).
//   - Every cursor move is described in words through `announce`, so the board works with a
//     screen reader even though a canvas has no text of its own.

import Phaser from 'phaser';

import { BOARD_GAP, BOARD_PAD, MIN_TAP_CELL, cellAt, cellCentre, layoutFor, type BoardLayout } from './board-layout';
import { BoardScene, type BoardPicture } from './board-scene';
import type { BoardTheme } from './theme';

export interface BoardState {
  readonly cols: number;
  readonly rows: number;
  readonly board: readonly number[];
  readonly lastMove: { x: number; y: number } | null;
  readonly winLine: readonly { x: number; y: number }[] | null;
  readonly canPlace: boolean;
  /** 1 for X, 2 for O, null when only watching. Used for the hover preview. */
  readonly yourPiece: 1 | 2 | null;
}

export interface BoardViewOptions {
  /** The focusable element that holds the canvas. */
  readonly host: HTMLElement;
  readonly colLabels: HTMLElement;
  readonly rowLabels: HTMLElement;
  readonly theme: BoardTheme;
  /** Largest board width in CSS pixels. */
  readonly maxWidth?: number;
  readonly onPlace: (x: number, y: number) => void;
  /** Says a sentence to screen readers (the cursor square, for example). */
  readonly announce: (text: string) => void;
  /** Called when small squares switch tap-to-select (and the "Place here" button) on or off. */
  readonly onSelectMode: (selectMode: boolean) => void;
  readonly describe: (x: number, y: number, value: number) => string;
}

function reducedMotionQuery(): MediaQueryList | null {
  return typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
}

export class BoardView {
  private readonly options: BoardViewOptions;
  private readonly scene = new BoardScene();
  private readonly game: Phaser.Game;
  private readonly resizeObserver: ResizeObserver;
  private readonly motion = reducedMotionQuery();
  private state: BoardState | null = null;
  private layout: BoardLayout | null = null;
  private dpr = 1;
  private cursor = { x: 0, y: 0 };
  private cursorVisible = false;
  private ghost: { x: number; y: number } | null = null;
  private selectMode = false;
  private readonly cleanups: Array<() => void> = [];

  constructor(options: BoardViewOptions) {
    this.options = options;
    const host = options.host;
    const width = Math.max(200, Math.min(host.clientWidth || 320, options.maxWidth ?? 560));
    this.dpr = window.devicePixelRatio || 1;
    this.scene.configure(options.theme, this.motion?.matches ?? false);

    this.game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: host,
      width: Math.round(width * this.dpr),
      height: Math.round(width * this.dpr),
      backgroundColor: options.theme.surface,
      transparent: false,
      banner: false,
      autoFocus: false,
      disableContextMenu: false,
      input: { keyboard: false, mouse: false, touch: false, gamepad: false },
      audio: { noAudio: true },
      scale: { mode: Phaser.Scale.NONE, expandParent: false, autoRound: true },
      render: { antialias: true, roundPixels: false, powerPreference: 'low-power' },
      scene: this.scene,
    });

    const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      target.addEventListener(type, fn as EventListener);
      this.cleanups.push(() => target.removeEventListener(type, fn as EventListener));
    };
    on(host, 'keydown', (e) => this.onKey(e));
    on(host, 'click', (e) => this.onClick(e));
    on(host, 'pointermove', (e) => this.onPointerMove(e));
    on(host, 'pointerleave', () => this.setGhost(null));
    on(host, 'focus', () => {
      // Show the cursor for keyboard focus only; a mouse click shows the hover preview instead.
      if (host.matches(':focus-visible')) this.showCursor(true);
    });
    on(host, 'blur', () => {
      if (!this.selectMode) this.showCursor(false);
    });

    const onMotion = () => this.scene.setReducedMotion(this.motion?.matches ?? false);
    this.motion?.addEventListener('change', onMotion);
    this.cleanups.push(() => this.motion?.removeEventListener('change', onMotion));

    // Watch the slot the board sits in (sized by CSS), not the board (sized here).
    this.resizeObserver = new ResizeObserver(() => this.relayout());
    this.resizeObserver.observe(host.parentElement ?? host);
    const onWindowResize = () => this.relayout();
    window.addEventListener('resize', onWindowResize);
    this.cleanups.push(() => window.removeEventListener('resize', onWindowResize));
  }

  /** Shows a new board. `animate` lets a newly placed piece grow in (skipped with reduced motion). */
  update(state: BoardState, animate: boolean): void {
    const sizeChanged = !this.state || this.state.cols !== state.cols || this.state.rows !== state.rows;
    this.state = state;
    if (sizeChanged) {
      this.cursor = { x: Math.floor((state.cols - 1) / 2), y: Math.floor((state.rows - 1) / 2) };
      this.relayout(true);
    }
    if (!state.canPlace) this.ghost = null;
    this.draw(animate && !sizeChanged);
  }

  /** Places at the cursor (the "Place here" button). */
  placeAtCursor(): void {
    this.options.onPlace(this.cursor.x, this.cursor.y);
  }

  focus(): void {
    this.options.host.focus();
  }

  destroy(): void {
    this.resizeObserver.disconnect();
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.game.destroy(true);
  }

  // ---------------------------------------------------------------------------------------------

  private relayout(force = false): void {
    const state = this.state;
    if (!state) return;
    const host = this.options.host;
    const available = host.parentElement?.clientWidth ?? host.clientWidth;
    const width = Math.max(160, Math.min(available || 320, this.options.maxWidth ?? 560));
    const dpr = window.devicePixelRatio || 1;
    if (!force && this.layout && Math.abs(this.layout.width - width) < 0.5 && dpr === this.dpr && this.layout.cols === state.cols && this.layout.rows === state.rows) {
      return;
    }
    this.dpr = dpr;
    const layout = layoutFor(state.cols, state.rows, width);
    this.layout = layout;
    host.style.setProperty('width', `${layout.width}px`);
    host.style.setProperty('height', `${Math.round(layout.height)}px`);
    this.game.scale.resize(Math.round(layout.width * dpr), Math.round(layout.height * dpr));
    this.placeLabels(layout);
    const selectMode = layout.cell < MIN_TAP_CELL;
    if (selectMode !== this.selectMode) {
      this.selectMode = selectMode;
      this.options.onSelectMode(selectMode);
    }
    this.draw(false);
  }

  /** Column letters above and row numbers beside the board, centred on each square. */
  private placeLabels(layout: BoardLayout): void {
    const { colLabels, rowLabels } = this.options;
    colLabels.replaceChildren();
    rowLabels.replaceChildren();
    colLabels.style.setProperty('width', `${layout.width}px`);
    rowLabels.style.setProperty('height', `${Math.round(layout.height)}px`);
    for (let x = 0; x < layout.cols; x += 1) {
      const label = document.createElement('span');
      label.textContent = String.fromCharCode(65 + x);
      label.style.setProperty('left', `${cellCentre(layout, x, 0).cx}px`);
      colLabels.append(label);
    }
    for (let y = 0; y < layout.rows; y += 1) {
      const label = document.createElement('span');
      label.textContent = String(y + 1);
      label.style.setProperty('top', `${cellCentre(layout, 0, y).cy}px`);
      rowLabels.append(label);
    }
  }

  private picture(): BoardPicture | null {
    const state = this.state;
    const layout = this.layout;
    if (!state || !layout) return null;
    const ghostPiece = state.yourPiece;
    return {
      layout,
      dpr: this.dpr,
      board: state.board,
      lastMove: state.lastMove,
      winLine: state.winLine,
      cursor: this.cursorVisible ? this.cursor : null,
      ghost: this.ghost && state.canPlace && ghostPiece ? { ...this.ghost, piece: ghostPiece } : null,
    };
  }

  private draw(animate: boolean): void {
    const picture = this.picture();
    if (picture) this.scene.show(picture, animate);
  }

  private showCursor(visible: boolean): void {
    if (this.cursorVisible === visible) return;
    this.cursorVisible = visible;
    if (visible) this.announceCursor();
    this.draw(false);
  }

  private setGhost(square: { x: number; y: number } | null): void {
    if (this.ghost?.x === square?.x && this.ghost?.y === square?.y) return;
    this.ghost = square;
    this.draw(false);
  }

  private announceCursor(): void {
    const state = this.state;
    if (!state) return;
    const value = state.board[this.cursor.y * state.cols + this.cursor.x] ?? 0;
    this.options.announce(this.options.describe(this.cursor.x, this.cursor.y, value));
  }

  private moveCursor(dx: number, dy: number, absolute?: { x?: number; y?: number }): void {
    const state = this.state;
    if (!state) return;
    const x = absolute?.x ?? Math.min(state.cols - 1, Math.max(0, this.cursor.x + dx));
    const y = absolute?.y ?? Math.min(state.rows - 1, Math.max(0, this.cursor.y + dy));
    this.cursor = { x, y };
    this.cursorVisible = true;
    this.announceCursor();
    this.draw(false);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const state = this.state;
    if (!state) return;
    switch (e.key) {
      case 'ArrowLeft':
        this.moveCursor(-1, 0);
        break;
      case 'ArrowRight':
        this.moveCursor(1, 0);
        break;
      case 'ArrowUp':
        this.moveCursor(0, -1);
        break;
      case 'ArrowDown':
        this.moveCursor(0, 1);
        break;
      case 'Home':
        this.moveCursor(0, 0, { x: 0 });
        break;
      case 'End':
        this.moveCursor(0, 0, { x: state.cols - 1 });
        break;
      case 'Enter':
      case ' ':
      case 'Spacebar':
        if (e.repeat) break;
        if (!this.cursorVisible) {
          this.showCursor(true);
          break;
        }
        this.options.onPlace(this.cursor.x, this.cursor.y);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  private squareAt(e: MouseEvent): { x: number; y: number } | null {
    const layout = this.layout;
    if (!layout) return null;
    const rect = this.options.host.getBoundingClientRect();
    return cellAt(layout, e.clientX - rect.left, e.clientY - rect.top);
  }

  private onClick(e: MouseEvent): void {
    const square = this.squareAt(e);
    if (!square) return;
    this.cursor = square;
    if (this.selectMode) {
      this.cursorVisible = true;
      this.announceCursor();
      this.draw(false);
      return;
    }
    this.options.onPlace(square.x, square.y);
  }

  private onPointerMove(e: PointerEvent): void {
    if (e.pointerType !== 'mouse' || this.selectMode) return;
    this.setGhost(this.state?.canPlace ? this.squareAt(e) : null);
  }
}

/** For the CSS: the board's padding and gap, so labels and focus rings line up with the canvas. */
export const BOARD_SPACING = { pad: BOARD_PAD, gap: BOARD_GAP } as const;

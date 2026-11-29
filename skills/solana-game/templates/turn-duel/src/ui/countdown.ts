// The turn clock: time left as a figure and as a bar at its true ratio, with one warning before
// time runs out (on screen and spoken). It ticks once a second only while a timer runs, and
// changes no CSS transitions or animations, so the page is still at rest between ticks.

import { durationWords, formatClock } from './format';

export interface ClockTarget {
  /** Changes whenever a new turn starts (match key, move count and phase), so each turn warns once. */
  readonly turnKey: string;
  /** Unix seconds on the session clock, or null when no timer runs. */
  readonly deadline: number | null;
  readonly turnSeconds: number;
  /** "your turn", "the bot's turn", "the other player's turn". */
  readonly whose: string;
  readonly yours: boolean;
}

export interface CountdownElements {
  readonly figure: HTMLElement;
  readonly label: HTMLElement;
  readonly bar: HTMLElement;
  readonly fill: HTMLElement;
  readonly root: HTMLElement;
}

/** Seconds of warning before a timer runs out: a quarter of the turn, at most 30 seconds. */
export function warningSeconds(turnSeconds: number): number {
  return Math.max(5, Math.min(30, Math.ceil(turnSeconds / 4)));
}

export class Countdown {
  private readonly el: CountdownElements;
  private readonly now: () => number;
  private readonly announce: (text: string) => void;
  private readonly onExpire: () => void;
  private target: ClockTarget | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private warned = '';
  private expiredKey = '';

  constructor(el: CountdownElements, now: () => number, announce: (text: string) => void, onExpire: () => void) {
    this.el = el;
    this.now = now;
    this.announce = announce;
    this.onExpire = onExpire;
  }

  set(target: ClockTarget | null): void {
    this.target = target;
    if (target?.deadline != null) {
      if (!this.timer) this.timer = setInterval(() => this.render(), 1000);
    } else if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.render();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private render(): void {
    const t = this.target;
    const { figure, label, fill, root, bar } = this.el;
    const idle = !t || t.deadline === null;
    root.classList.toggle('is-idle', idle);
    bar.classList.toggle('is-idle', idle);
    if (!t || t.deadline === null) return;
    const left = Math.max(0, t.deadline - this.now());
    const warnAt = warningSeconds(t.turnSeconds);
    const warning = left <= warnAt;
    figure.textContent = formatClock(left);
    label.textContent = left <= 0 ? 'Time is up' : warning ? (t.yours ? 'Hurry: your time' : 'Their time is nearly up') : t.yours ? 'Your time' : 'Their time';
    root.classList.toggle('is-warning', warning);
    bar.classList.toggle('is-warning', warning);
    const ratio = t.turnSeconds > 0 ? Math.min(1, left / t.turnSeconds) : 0;
    fill.style.setProperty('transform', `scaleX(${ratio.toFixed(4)})`);
    root.setAttribute('aria-label', `${formatClock(left)} left on ${t.whose}`);
    if (warning && left > 0 && this.warned !== t.turnKey) {
      this.warned = t.turnKey;
      this.announce(`${durationWords(left)} left on ${t.whose}.`);
    }
    if (left <= 0 && this.expiredKey !== t.turnKey) {
      this.expiredKey = t.turnKey;
      this.onExpire();
    }
  }
}

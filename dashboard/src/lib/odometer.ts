import { money } from './format';

// The rolling taxi-meter counter. Each digit is a drum that rolls the short
// way to its new value; cents roll last and fastest.

interface Place {
  pos: number;
  from: number;
  to: number;
  t0: number;
  dur: number;
  started: boolean;
  strip?: HTMLElement;
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Odometer {
  value: number | null = null;
  private places: Place[] = [];
  private layout = '';
  private raf = 0;

  constructor(
    private readonly el: HTMLElement,
    /** true: the value is in cents and shows them; false: whole dollars */
    private readonly cents: boolean,
    private readonly label: (shown: string) => string,
  ) {}

  /** v is cents when `cents`, else dollars × 100 too (rounded to the dollar). */
  set(v: number, animate = true) {
    const minor = Math.round(Math.abs(v) / (this.cents ? 1 : 100));
    const n = Math.max(String(minor).length, this.cents ? 3 : 1);
    const neg = v < 0 && minor > 0;
    const key = n + (neg ? '-' : '+');
    if (key !== this.layout) this.build(n, neg, key);
    const up = this.value === null || Math.abs(v) >= Math.abs(this.value);
    const now = performance.now();
    for (let p = 0; p < n; p++) {
      const d = Math.floor(minor / 10 ** p) % 10;
      const s = this.places[p];
      const cur = ((s.to % 10) + 10) % 10;
      if (d === cur && s.started) continue;
      const to = s.to + (up ? (d - cur + 10) % 10 : -((cur - d + 10) % 10));
      s.from = s.pos;
      s.to = to;
      s.started = true;
      s.t0 = now + p * 45;
      s.dur = !animate || reduced() ? 0 : 640 + p * 55;
      if (!s.dur) {
        s.pos = to;
        this.draw(s);
      }
    }
    this.value = v;
    const shown = money(v / 100, this.cents);
    this.el.setAttribute('aria-label', this.label(shown));
    this.el.dataset.value = String(v);
    if (!this.raf) this.raf = requestAnimationFrame((t) => this.tick(t));
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private build(n: number, neg: boolean, key: string) {
    const old = this.places;
    this.layout = key;
    this.places = [];
    this.el.textContent = '';
    this.el.classList.toggle('neg', neg);
    this.el.style.setProperty('--n', String(n + (neg ? 1 : 0)));
    const sym = (t: string, sep = false) => {
      const e = document.createElement('span');
      e.className = 'drum sym' + (sep ? ' sep' : '');
      e.textContent = t;
      e.setAttribute('aria-hidden', 'true');
      this.el.append(e);
    };
    if (neg) sym('\u2212');
    sym('$');
    const off = this.cents ? 2 : 0;
    for (let p = n - 1; p >= 0; p--) {
      const e = document.createElement('span');
      e.className = 'drum' + (p < off ? ' cent' : '');
      e.setAttribute('aria-hidden', 'true');
      e.innerHTML = '<span class="strip"><span></span><span></span></span>';
      this.el.append(e);
      const s = old[p] ?? { pos: 0, from: 0, to: 0, t0: 0, dur: 0, started: false };
      s.strip = e.firstChild as HTMLElement;
      this.places[p] = s;
      this.draw(s);
      if (this.cents && p === 2) sym('.', true);
      else if (p > off && (p - off) % 3 === 0) sym(',', true);
    }
  }

  private draw(s: Place) {
    const base = Math.floor(s.pos);
    const f = s.pos - base;
    const m = (x: number) => String(((x % 10) + 10) % 10);
    const [a, b] = Array.from(s.strip!.children) as HTMLElement[];
    a.textContent = m(base);
    b.textContent = m(base + 1);
    s.strip!.style.transform = `translateY(${-f * 100}%)`;
  }

  private tick(t: number) {
    let busy = false;
    for (const s of this.places) {
      if (s.pos === s.to) continue;
      const k = s.dur ? (t - s.t0) / s.dur : 1;
      if (k < 0) {
        busy = true;
        continue;
      }
      if (k >= 1) s.pos = s.to;
      else {
        // ease out with a small overshoot, like a drum settling
        const c = 1.15;
        const x = k - 1;
        s.pos = s.from + (s.to - s.from) * (1 + (c + 1) * x ** 3 + c * x ** 2);
        busy = true;
      }
      this.draw(s);
    }
    this.raf = busy ? requestAnimationFrame((tt) => this.tick(tt)) : 0;
  }
}

import { estimate } from 'meter-core';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { KINDS } from '../lib/kinds';
import { Icon, Sprite } from '../ui/icons';
import { Odo } from '../ui/Odo';

// The public page. It is rendered to HTML at build time, so a reader that runs
// no JavaScript gets every word; React then takes over the same markup.
// Motion starts only after that, and only for readers who allow it.

const motion = () => typeof window !== 'undefined' && !matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window;

/** 'wait' until the element is on screen, then 'play' once. Rendered as '' so the HTML shows the end state. */
function useArrival(threshold: number, on = 'play') {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState('');
  useEffect(() => {
    if (!motion() || !ref.current) return;
    setState('wait');
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      setState(on);
    }, { threshold });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [threshold, on]);
  return [ref, state] as const;
}

export function Landing() {
  const [receiptRef, receipt] = useArrival(0.35, 'print');
  const [fourRef, four] = useArrival(0.12);
  return (
    <>
      <Sprite />
      <header className="wrap top">
        <a className="brand" href="/" id="top"><svg className="droid" viewBox="0 0 40 40" aria-hidden="true">
          <rect x="18.400" y="8" width="3.200" height="6" fill="#1B1915"/>
          <rect x="11.500" y="0.500" width="17" height="10" rx="4.800" fill="#1B1915"/>
          <rect x="14.300" y="2.900" width="11.400" height="5.200" rx="2.600" fill="#FFC524"/>
          <rect x="1.800" y="20.500" width="6" height="10" rx="3" fill="#1B1915"/>
          <rect x="32.200" y="20.500" width="6" height="10" rx="3" fill="#1B1915"/>
          <circle cx="20" cy="25.500" r="14.500" fill="#FFC524"/>
          <rect x="8.500" y="18" width="23" height="14" rx="7" fill="#1B1915"/>
          <circle className="eye" cx="15.300" cy="25" r="3.100" fill="#FFFDF8"/>
          <circle className="eye" cx="24.700" cy="25" r="3.100" fill="#FFFDF8"/>
        </svg>Meter</a>
        <a className="btn" href="https://github.com/saashangar/meter">GitHub</a>
      </header>

      <main>
        <section className="wrap hero">
          <div>
            <h1>Know which customer is costing you money.</h1>
            <p className="lede">You sell an AI agent for a flat price and pay for every call it takes. Meter shows you what each customer earns you, what they cost you, and what to do about the ones losing you money.</p>
            <div className="ctas">
              <a className="btn dark big" href="/demo/#center">Try the demo</a>
              <a className="btn big" href="https://github.com/saashangar/meter">GitHub</a>
            </div>
          </div>
          <HeroCalc />
        </section>

        <section className="wrap doug">
          <div>
            <h2 className="title">Doug the dentist loves you.</h2>
            <p>He bought your AI receptionist. His patients call it all day, and then all night.</p>
            <p className="punch">You paid $41 to work for Doug.</p>
          </div>
          <div className={`receipt ${receipt}`} id="receipt" ref={receiptRef}>
            <div className="roll"><div className="paper">
              <h3 style={{ '--k': 0 } as CSSProperties}>Doug's Dental<small>{__BUILD_MONTH__}</small></h3>
              <ul>
                <li style={{ '--k': 1 } as CSSProperties}><span>Calls answered</span><b>312</b></li>
                <li style={{ '--k': 2 } as CSSProperties}><span>Appointments booked</span><b>41</b></li>
                <li style={{ '--k': 3 } as CSSProperties}><span>Calls after he closed</span><b>19</b></li>
                <li className="in" style={{ '--k': 4 } as CSSProperties}><span>Doug pays you</span><b>$149</b></li>
                <li className="out" style={{ '--k': 5 } as CSSProperties}><span>His calls cost you</span><b>$190</b></li>
                <li className="sum" style={{ '--k': 7 } as CSSProperties}><span>You keep</span><b>−$41</b></li>
              </ul>
            </div></div>
            <div className="slot" aria-hidden="true"></div>
          </div>
        </section>

        <section className="wrap does">
          <h2 className="title">So Meter does four things.</h2>
          <div className={`four ${four}`} id="four" ref={fourRef}>
            <article className="thing">
              <svg className="act look" viewBox="0 -26 190 166" aria-hidden="true"><ellipse cx="95" cy="132" rx="84" ry="6.5" fill="#F2EDE2"/><path d="M55 114 28 103 34 123" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><path d="M87 114 112 110 108 124" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><rect x="-7" y="-11" width="14" height="22" rx="7" fill="#FFC524" transform="translate(36 123) rotate(78)"/><rect x="-7" y="-11" width="14" height="22" rx="7" fill="#FFC524" transform="translate(108 123) rotate(-78)"/><g transform="translate(71 102) rotate(8)"><rect x="-20" y="-22" width="40" height="45" rx="18.5" fill="#FFC524"/><rect x="-11.5" y="-7" width="23" height="12" rx="6" fill="#1B1915"/><g fill="#5E584C"><circle cx="-5" cy="-1" r="2.4"/><circle cx="0" cy="-1" r="2.4"/><circle cx="5" cy="-1" r="2.4"/></g></g><path d="M55 98 37 108 44 123" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><g transform="translate(72 58) rotate(9)">
      <rect x="-3" y="-33" width="6" height="11" fill="#1B1915"/><rect x="-16" y="-46" width="32" height="18" rx="8.8" fill="#1B1915"/><rect className="lamp" x="-11" y="-41.5" width="22" height="9" rx="4.5" fill="#CFC5AE"/>
      <rect x="-31" y="-8" width="11" height="19" rx="5.5" fill="#1B1915"/><rect x="20" y="-8" width="11" height="19" rx="5.5" fill="#1B1915"/>
      <circle r="26" fill="#FFC524"/><rect x="-20.5" y="-13" width="41" height="25" rx="12.5" fill="#1B1915"/><circle className="eye" cx="-9" cy="0" r="5.4" fill="#FFFDF8"/></g><g className="glass"><path d="M116 85 135 110" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><circle cx="103" cy="62" r="31" fill="#FFFDF8" stroke="#1B1915" strokeWidth="7"/><circle cx="103" cy="62" r="23" fill="#1B1915"/><circle className="bigeye" cx="103" cy="62" r="16" fill="#FFFDF8"/><circle cx="109" cy="56" r="4.5" fill="#E9E2D3"/></g><path d="M88 98 112 112 130 103" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><circle cx="131" cy="103" r="7.5" fill="#FFC524"/></svg>
              <div className="copy"><h3>It shows you who is losing you money.</h3><p>The worst one is on top, in red.</p></div>
              <div className="moment">
                <div className="m-row"><span className="face"><svg className="i" aria-hidden="true"><use href="#i-phone"/></svg></span><b>Doug's Dental</b><span className="amt"><span className="sr">losing </span>−$41</span></div>
              </div>
            </article>
            <article className="thing">
              <svg className="act press" viewBox="0 -26 190 166" aria-hidden="true"><ellipse cx="95" cy="132" rx="84" ry="6.5" fill="#F2EDE2"/><rect x="38" y="111" width="124" height="21" rx="10.5" fill="#1B1915"/>
      <g className="cap"><path d="M51 113V104a49 33 0 0 1 98 0v9Z" fill="#17603B"/></g>
      <g className="flop"><path d="M128 58 154 38 148 12" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><path d="M134 68 169 63 177 38" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><rect x="-7" y="-11" width="14" height="22" rx="7" fill="#FFC524" transform="translate(147 7) rotate(-12)"/><rect x="-7" y="-11" width="14" height="22" rx="7" fill="#FFC524" transform="translate(178 33) rotate(14)"/><g transform="translate(108 62) rotate(82)"><rect x="-20" y="-22" width="40" height="45" rx="18.5" fill="#FFC524"/><rect x="-11.5" y="-7" width="23" height="12" rx="6" fill="#1B1915"/><g fill="#5E584C"><circle cx="-5" cy="-1" r="2.4"/><circle cx="0" cy="-1" r="2.4"/><circle cx="5" cy="-1" r="2.4"/></g></g><path d="M90 75 75 101 89 112" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><g transform="translate(55 47) rotate(-20)">
      <rect x="-3" y="-33" width="6" height="11" fill="#1B1915"/><rect x="-16" y="-46" width="32" height="18" rx="8.8" fill="#1B1915"/><rect className="lamp" x="-11" y="-41.5" width="22" height="9" rx="4.5" fill="#CFC5AE"/>
      <rect x="-31" y="-8" width="11" height="19" rx="5.5" fill="#1B1915"/><rect x="20" y="-8" width="11" height="19" rx="5.5" fill="#1B1915"/>
      <circle r="26" fill="#FFC524"/><rect x="-20.5" y="-13" width="41" height="25" rx="12.5" fill="#1B1915"/><g fill="none" stroke="#FFFDF8" strokeWidth="3.6" strokeLinecap="round"><path d="M-14.5 2.5q5.5-9 11 0"/><path d="M3.5 2.5q5.5-9 11 0"/></g></g><path d="M77 71 43 88 39 110" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><circle cx="39" cy="111" r="7.5" fill="#FFC524"/></g></svg>
              <div className="copy"><h3>You fix it from the same screen.</h3><p>One click with Undo when it only saves you money. A question first when your customer would feel it.</p></div>
              <div className="moment">
                <Fix />
              </div>
            </article>
            <article className="thing">
              <svg className="act spy" viewBox="0 -26 190 166" aria-hidden="true"><ellipse cx="95" cy="132" rx="84" ry="6.5" fill="#F2EDE2"/><path d="M46 114 40 126" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><path d="M69 114 77 126" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><rect x="-7" y="-11" width="14" height="22" rx="7" fill="#FFC524" transform="translate(35 126) rotate(84)"/><rect x="-7" y="-11" width="14" height="22" rx="7" fill="#FFC524" transform="translate(84 126) rotate(-84)"/><g transform="translate(57 99) rotate(-6)"><rect x="-20" y="-22" width="40" height="45" rx="18.5" fill="#FFC524"/><rect x="-11.5" y="-7" width="23" height="12" rx="6" fill="#1B1915"/><g fill="#5E584C"><circle cx="-5" cy="-1" r="2.4"/><circle cx="0" cy="-1" r="2.4"/><circle cx="5" cy="-1" r="2.4"/></g></g><path d="M38 93 20 104 30 118" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><g transform="translate(53 52) rotate(-22)"><circle className="glow" cx="0" cy="-37" r="21" fill="#FFC524" opacity=".28"/>
      <rect x="-3" y="-33" width="6" height="11" fill="#1B1915"/><rect x="-16" y="-46" width="32" height="18" rx="8.8" fill="#1B1915"/><rect className="lamp" x="-11" y="-41.5" width="22" height="9" rx="4.5" fill="#FFC524"/>
      <rect x="-31" y="-8" width="11" height="19" rx="5.5" fill="#1B1915"/><rect x="20" y="-8" width="11" height="19" rx="5.5" fill="#1B1915"/>
      <circle r="26" fill="#FFC524"/><rect x="-20.5" y="-13" width="41" height="25" rx="12.5" fill="#1B1915"/><circle className="eye" cx="-9" cy="0" r="5.4" fill="#FFFDF8"/><circle className="eye" cx="9" cy="0" r="5.4" fill="#FFFDF8"/></g><g className="scope"><g transform="translate(73 45) rotate(-24)"><rect x="-6" y="-10" width="47" height="20" rx="8" fill="#1B1915"/><rect x="34" y="-13.5" width="43" height="27" rx="10" fill="#1B1915"/><rect x="69" y="-18" width="38" height="36" rx="13" fill="#1B1915"/><rect x="34" y="-13.5" width="8" height="27" rx="4" fill="#5E584C"/><rect x="69" y="-18" width="8" height="36" rx="4" fill="#5E584C"/><rect x="98" y="-12" width="7" height="24" rx="3.5" fill="#FFFDF8"/></g><path d="M71 87 100 75 111 39" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><circle cx="112" cy="35" r="7.5" fill="#FFC524"/></g></svg>
              <div className="copy"><h3>It warns you before it happens.</h3><p>You hear about a bad month while it's still cheap to fix.</p></div>
              <div className="moment">
                <div className="m-line" role="img" aria-label="A dotted line rising past what she pays, $99, to $400.">
                  <i className="pays"></i><span className="label">she pays $99</span>
                  <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M1 93C22 90 34 80 42 63S52 24 56 8" fill="none" stroke="#1B1915" strokeWidth="6" strokeLinecap="round" strokeDasharray=".1 15" vectorEffect="non-scaling-stroke"/></svg>
                  <i className="dot"></i><b className="end">$400</b>
                </div>
              </div>
            </article>
            <article className="thing">
              <svg className="act brag" viewBox="0 -26 190 166" aria-hidden="true"><ellipse cx="95" cy="132" rx="84" ry="6.5" fill="#F2EDE2"/><path d="M51 116 46 126" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><path d="M75 116 82 126" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><rect x="-7" y="-11" width="14" height="22" rx="7" fill="#FFC524" transform="translate(41 126) rotate(84)"/><rect x="-7" y="-11" width="14" height="22" rx="7" fill="#FFC524" transform="translate(89 126) rotate(-84)"/><g transform="translate(63 101) rotate(-5)"><rect x="-20" y="-22" width="40" height="45" rx="18.5" fill="#FFC524"/><rect x="-11.5" y="-7" width="23" height="12" rx="6" fill="#1B1915"/><g fill="#5E584C"><circle cx="-5" cy="-1" r="2.4"/><circle cx="0" cy="-1" r="2.4"/><circle cx="5" cy="-1" r="2.4"/></g></g><path d="M45 95 26 106 39 116" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><g transform="translate(58 53) rotate(-10)">
      <rect x="-3" y="-33" width="6" height="11" fill="#1B1915"/><rect x="-16" y="-46" width="32" height="18" rx="8.8" fill="#1B1915"/><rect className="lamp" x="-11" y="-41.5" width="22" height="9" rx="4.5" fill="#CFC5AE"/>
      <rect x="-31" y="-8" width="11" height="19" rx="5.5" fill="#1B1915"/><rect x="20" y="-8" width="11" height="19" rx="5.5" fill="#1B1915"/>
      <circle r="26" fill="#FFC524"/><rect x="-20.5" y="-13" width="41" height="25" rx="12.5" fill="#1B1915"/><g fill="none" stroke="#FFFDF8" strokeWidth="3.6" strokeLinecap="round"><path d="M-14.5 2.5q5.5-9 11 0"/><path d="M3.5 2.5q5.5-9 11 0"/></g></g><g className="phone-up"><g transform="translate(139 45) rotate(9)"><rect x="-31" y="-55" width="62" height="110" rx="17" fill="#1B1915"/><rect x="-25" y="-49" width="50" height="98" rx="12" fill="#FFFFFF"/><rect x="-19" y="-39" width="38" height="48" rx="12" fill="#0E5966"/><path d="M-9-15 -2-8 10-22" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/><rect x="-19" y="17" width="38" height="9" rx="4.5" fill="#E4F0F0"/><rect x="-19" y="31" width="26" height="9" rx="4.5" fill="#E4F0F0"/></g><path d="M80 87 98 66 111 49" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><path d="M80 103 111 119 147 107" fill="none" stroke="#1B1915" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/><circle cx="111" cy="47" r="7.5" fill="#FFC524"/><circle cx="150" cy="103" r="7.5" fill="#FFC524"/></g></svg>
              <div className="copy"><h3>Your customer sees what it did for them.</h3><p>Your name, their results. Never your margin.</p></div>
              <div className="moment page">
                <div className="m-page">
                  <div className="logo"><svg viewBox="0 0 42 42" aria-hidden="true"><rect width="42" height="42" rx="15" fill="#0E5966"/><path d="M10 24q5.500-13 11 0t11 0" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round"/></svg>Brightline Voice</div>
                  <div className="won"><b>41</b><span>appointments booked</span></div>
                </div>
              </div>
            </article>
          </div>
        </section>

        <section className="wrap how">
          <h2 className="title">How it works</h2>
          <ol className="steps">
            <li>
              <span className="n" aria-hidden="true">1</span>
              <h3>Run it</h3>
              <p>Meter lives on your own computer or server. Nobody else sees your numbers.</p>
              <div className="show run" aria-hidden="true"><svg className="droid" viewBox="0 0 40 40" aria-hidden="true">
          <rect x="18.400" y="8" width="3.200" height="6" fill="#1B1915"/>
          <rect x="11.500" y="0.500" width="17" height="10" rx="4.800" fill="#1B1915"/>
          <rect x="14.300" y="2.900" width="11.400" height="5.200" rx="2.600" fill="#FFC524"/>
          <rect x="1.800" y="20.500" width="6" height="10" rx="3" fill="#1B1915"/>
          <rect x="32.200" y="20.500" width="6" height="10" rx="3" fill="#1B1915"/>
          <circle cx="20" cy="25.500" r="14.500" fill="#FFC524"/>
          <rect x="8.500" y="18" width="23" height="14" rx="7" fill="#1B1915"/>
          <circle className="eye" cx="15.300" cy="25" r="3.100" fill="#FFFDF8"/>
          <circle className="eye" cx="24.700" cy="25" r="3.100" fill="#FFFDF8"/>
        </svg></div>
            </li>
            <li>
              <span className="n" aria-hidden="true">2</span>
              <h3>Add three lines to your agent</h3>
              <p>After each call, your agent tells Meter who it was for and what it cost.</p>
              <div className="show send">
                <div><span>Who it was for</span><b>Doug's Dental</b></div>
                <div><span>How long it took</span><b>4 min 12 sec</b></div>
                <div><span>What it cost</span><b>$0.61</b></div>
              </div>
            </li>
            <li>
              <span className="n" aria-hidden="true">3</span>
              <h3>Watch the meter</h3>
              <p>Every call moves the number. When a customer goes red, you know.</p>
              <div className="show tick">
                <div><span>Booked a cleaning</span><b>+$3.77</b></div>
                <div><span>Took a call for Oak Street</span><b>+$2.19</b></div>
                <div><span>A call dropped halfway</span><b className="loss">−$0.94</b></div>
              </div>
            </li>
          </ol>
        </section>

        <section className="wrap">
          <div className="dev">
            <div>
              <h2 className="title">For developers</h2>
              <a className="btn" href="https://github.com/saashangar/meter">Read the code on GitHub</a>
            </div>
            <ul>
              <li><b>Open source, MIT</b>Read it, fork it, ship it.</li>
              <li><b>Self-hosted</b>It runs on your server, on Postgres and Redis.</li>
              <li><b>Numbers, never conversations</b>It stores counts, durations, costs and outcome labels. No prompts, transcripts, recordings or message text.</li>
              <li><b>A Go collector you run</b>A small program on your side that sends your numbers to Meter, and keeps them on disk if Meter is away.</li>
              <li><b>Forecast model</b>The early warning above. It had to beat a plain if-statement to ship, and on held-out synthetic customers it did.</li>
            </ul>
          </div>
        </section>

        <section className="wrap close">
          <div className="box">
            <svg className="offduty" viewBox="0 -28 240 172" aria-hidden="true">
                <ellipse cx="124" cy="134" rx="108" ry="8" fill="#F2EDE2"/>
                <g fill="none" stroke="#1B1915" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M112 116 156 100 198 124"/>
                  <path d="M108 124 154 124 196 107"/>
                </g>
                <rect x="189" y="106" width="19" height="31" rx="9.500" fill="#FFC524" transform="rotate(12 198 122)"/>
                <rect x="188" y="84" width="19" height="31" rx="9.500" fill="#FFC524" transform="rotate(27 197 100)"/>
                <g transform="rotate(-19 100 120)">
                  <g fill="none" stroke="#1B1915" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M82 84 46 57 72 29"/>
                    <path d="M118 84 154 57 128 29"/>
                  </g>
                  <rect x="72" y="66" width="56" height="64" rx="26" fill="#FFC524"/>
                  <rect x="84" y="87" width="32" height="17" rx="8.500" fill="#1B1915"/>
                  <circle cx="93" cy="95.500" r="3.400" fill="#5E584C"/>
                  <circle cx="100" cy="95.500" r="3.400" fill="#5E584C"/>
                  <circle cx="107" cy="95.500" r="3.400" fill="#5E584C"/>
                  <rect x="96" y="0" width="8" height="15" fill="#1B1915"/>
                  <rect x="78" y="-19" width="44" height="25" rx="12" fill="#1B1915"/>
                  <rect x="85" y="-12.500" width="30" height="12" rx="6" fill="#CFC5AE"/>
                  <rect x="57" y="32" width="15" height="26" rx="7.500" fill="#1B1915"/>
                  <rect x="128" y="32" width="15" height="26" rx="7.500" fill="#1B1915"/>
                  <circle cx="100" cy="43" r="36" fill="#FFC524"/>
                  <rect x="72" y="25" width="56" height="34" rx="17" fill="#1B1915"/>
                  <path className="eye" d="M80.500 40h15a7.500 7.500 0 0 1-15 0Z" fill="#FFFDF8"/>
                  <path className="eye" d="M104.500 40h15a7.500 7.500 0 0 1-15 0Z" fill="#FFFDF8"/>
                </g>
              </svg>
            <h2 className="title">Go find your Doug.</h2>
            <div className="ctas">
              <a className="btn dark big" href="/demo/#center">Try the demo</a>
              <a className="btn big" href="https://github.com/saashangar/meter">GitHub</a>
            </div>
            <p className="host">Want us to host it? <a href="https://github.com/saashangar/meter/issues/new">Open an issue.</a></p>
          </div>
        </section>
      </main>

      <p className="fine">Every customer and number on this page is demo data.</p>
    </>
  );
}

const ORDER = Object.keys(KINDS);
const whole = (n: number) => Math.max(0, Math.floor(n)).toLocaleString('en-US');
const pct = (v: number, min: number, max: number) => `${((v - min) / (max - min)) * 100}%`;

/** The hero: what would you keep, and where does one customer start costing you. */
function HeroCalc() {
  const [kind, setKind] = useState('voice');
  const [customers, setCustomers] = useState(40);
  const [picked, setPicked] = useState<Record<string, { price: number; usage: number }>>({});
  const k = KINDS[kind];
  const s = picked[kind] ?? { price: k.price[2], usage: k.usage[3] };
  const set = (part: Partial<typeof s>) => setPicked((p) => ({ ...p, [kind]: { ...s, ...part } }));
  const e = useMemo(
    () => estimate({ customers, how: 'month', price: s.price, included: 0, rate: 0, usage: s.usage, costs: k.costs }),
    [customers, s.price, s.usage, k.costs],
  );
  const keep = Math.round(e.keep);
  const be = (s.price - e.fixed) / e.perUnit;
  const bad = s.usage > be;
  const kinds = useRef<HTMLDivElement>(null);

  const arrows = (ev: KeyboardEvent) => {
    const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[ev.key];
    if (!step) return;
    ev.preventDefault();
    const next = ORDER[(ORDER.indexOf(kind) + step + ORDER.length) % ORDER.length];
    setKind(next);
    kinds.current?.querySelector<HTMLElement>(`[data-kind="${next}"]`)?.focus();
  };

  return (
    <div className="calc" aria-label="Try it: what would you keep?">
      <div className="meter">
        <div className="meter-head"><h2 id="keepLabel">{keep < 0 ? 'You lose' : 'You keep'}</h2><span>every month</span></div>
        <Odo id="odo" cents={keep * 100} showCents={false} label={(shown) => `${keep < 0 ? 'You lose' : 'You keep'} ${shown.replace('−', '')} every month`} />
      </div>
      <div className="kinds" id="kinds" role="radiogroup" aria-label="What do you sell?" ref={kinds} onKeyDown={arrows}>
        {ORDER.map((key) => (
          <button key={key} type="button" className="kind" role="radio" data-kind={key} aria-checked={key === kind} tabIndex={key === kind ? 0 : -1} onClick={() => setKind(key)}>
            <Icon name={KINDS[key].icon} /><span>{KINDS[key].short}</span>
          </button>
        ))}
      </div>
      <div className="sliders">
        <label className="sl"><span className="row"><span>Customers</span><output>{customers}</output></span>
          <input type="range" min={1} max={300} step={1} value={customers} onChange={(ev) => setCustomers(+ev.target.value)} style={{ '--p': pct(customers, 1, 300) } as CSSProperties} /></label>
        <label className="sl"><span className="row"><span>Each pays you, a month</span><output>${s.price}</output></span>
          <input type="range" min={k.price[0]} max={k.price[1]} step={1} value={s.price} onChange={(ev) => set({ price: +ev.target.value })} style={{ '--p': pct(s.price, k.price[0], k.price[1]) } as CSSProperties} /></label>
        <label className="sl"><span className="row"><span>{k.usageLabel}</span><output>{s.usage.toLocaleString('en-US')}</output></span>
          <input type="range" className={`risk${bad ? ' over' : ''}`} min={k.usage[0]} max={k.usage[1]} step={k.usage[2]} value={s.usage} onChange={(ev) => set({ usage: +ev.target.value })}
            style={{ '--p': pct(s.usage, k.usage[0], k.usage[1]), '--b': `${Math.min(100, Math.max(0, ((be - k.usage[0]) / (k.usage[1] - k.usage[0])) * 100))}%` } as CSSProperties} /></label>
      </div>
      <div className={`edge${bad ? ' bad' : ''}`} id="edge" aria-live="polite">
        <span className="ic"><Icon name={bad ? 'alert' : 'check'} /></span>
        <p>
          {be <= 0 ? <>At ${s.price}, a customer <b>loses you money before their first {k.one}</b>.</>
            : bad ? <>A customer starts losing you money at <b>{whole(be)} {k.unit} a month</b>. Yours are already past it.</>
            : <>A customer starts losing you money at <b>{whole(be)} {k.unit} a month</b>. Drag the {k.unit} and see.</>}
        </p>
      </div>
    </div>
  );
}

/** Card two's moment: press it, and Undo. Presses itself once if you only look. */
function Fix() {
  const [done, setDone] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  useEffect(() => {
    const fix = ref.current;
    if (!motion() || !fix) return;
    setDone(false);
    let t = 0;
    const press = () => !touched.current && setDone(true);
    const card = fix.closest('.thing');
    card?.addEventListener('pointerenter', press);
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      t = window.setTimeout(press, 1500);
    }, { threshold: 0.9 });
    io.observe(fix);
    return () => {
      io.disconnect();
      clearTimeout(t);
      card?.removeEventListener('pointerenter', press);
    };
  }, []);
  const choose = (to: boolean) => {
    touched.current = true;
    setDone(to);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>(to ? '.did button' : '.ask')?.focus({ preventScroll: true }));
  };
  return (
    <div className={`m-fix${done ? ' done' : ''}`} id="fix" ref={ref}>
      <button type="button" className="ask" onClick={() => choose(true)}><svg className="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.500-3.500M4 13a8 8 0 0 0 14.500 3.500"/><path d="M5 3v5h5M19 21v-5h-5"/></svg>Re-read weekly</button>
      <div className="did" role="status"><Icon name="check" /><b>You keep $22 more</b><span aria-hidden="true">·</span><button type="button" onClick={() => choose(false)}>Undo</button></div>
    </div>
  );
}

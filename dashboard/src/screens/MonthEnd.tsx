import { useEffect, useState, type FormEvent } from 'react';
import type { BillCheckView } from '../api/generated/models';
import { useSource } from '../data/context';
import { money, monthTitle, shiftMonth, thisMonth } from '../lib/format';
import { go } from '../lib/route';
import { Icon } from '../ui/icons';
import { TextLink } from '../ui/TextLink';

const MONTHS_BACK = 3;

/** Check Meter's cost total against what the providers actually billed. */
export function MonthEnd() {
  const source = useSource();
  const months = Array.from({ length: MONTHS_BACK }, (_, i) => shiftMonth(thisMonth(), -(i + 1)));
  const [month, setMonth] = useState(months[0]);
  const [amount, setAmount] = useState('');
  const [check, setCheck] = useState<BillCheckView | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setCheck(null);
    source.billCheck(month).then((c) => {
      if (!live) return;
      setCheck(c);
      setAmount(c.bill === null ? '' : String(c.bill));
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [source, month]);

  const compare = async (e: FormEvent) => {
    e.preventDefault();
    const bill = /^\s*\$?\s*[\d,]*\.?\d{0,2}\s*$/.test(amount) ? parseFloat(amount.replace(/[$,\s]/g, '')) : NaN;
    if (!(bill > 0)) {
      setError("Type the total from your provider's bill, like 3230.");
      return;
    }
    setError('');
    try {
      setCheck(await source.enterBill(month, bill));
    } catch {
      setError('That did not save. Try again.');
    }
  };

  return (
    <main className="page narrow" id="v-month">
      <button className="btn back-btn" onClick={() => go('center')}><Icon name="back" />Command center</button>
      <div className="page-head">
        <div>
          <h1>Month end</h1>
          <p className="sub">Type what your providers actually charged you, and see how far Meter's total is from it.</p>
        </div>
      </div>
      <div className="card">
        <form className="bill-check" id="billForm" noValidate onSubmit={compare}>
          <label className="f">Month
            <span className="field">
              <select name="month" value={month} onChange={(e) => setMonth(e.target.value)}>
                {months.map((m) => <option key={m} value={m}>{monthTitle(m)}</option>)}
              </select>
            </span>
          </label>
          <label className="f">Your bill
            <span className="field"><span aria-hidden="true">$</span><input name="amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="3230" /></span>
          </label>
          <button className="btn dark"><Icon name="check" />Compare</button>
        </form>
        <div id="verdict" aria-live="polite">
          {error ? <div className="verdict"><p className="err2">{error}</p></div> : check && <Verdict c={check} />}
        </div>
      </div>
      <p className="note"><Icon name="lock" /><span>Your bill is kept as one number per month, so the check is still here next time.</span></p>
    </main>
  );
}

function Verdict({ c }: { c: BillCheckView }) {
  if (c.bill === null || c.gap === null || c.gapShare === null) {
    return (
      <div className="verdict">
        <b className="big">Meter counted {money(c.meter)}</b>
        <p>That's every cost line in {monthTitle(c.month)}. Type your bill to see the gap.</p>
      </div>
    );
  }
  const pct = (c.gapShare * 100).toFixed(1);
  const under = c.gap < 0;
  const top = Math.max(c.bill, c.meter) || 1;
  return (
    <div className="verdict">
      <b className="big">{c.match ? "That's a match" : `Meter is ${money(Math.abs(c.gap))} ${under ? 'under' : 'over'} your bill`}</b>
      <p>
        {c.match
          ? `Within ${pct}%. You can trust the numbers for ${monthTitle(c.month)}.`
          : under
            ? <>That's {pct}% off. Usually it's a price that changed and isn't in <TextLink to="prices">Prices</TextLink>, or work that never sent an event.</>
            : <>That's {pct}% off. Usually it's an old price still in <TextLink to="prices">Prices</TextLink>, or a credit your provider gave you.</>}
      </p>
      <div className="bars">
        <div><span>Your bill</span><span><i style={{ display: 'block', width: `${(c.bill / top) * 100}%` }} /></span><span>{money(c.bill)}</span></div>
        <div><span>Meter</span><span><i style={{ display: 'block', width: `${(c.meter / top) * 100}%` }} /></span><span>{money(c.meter)}</span></div>
      </div>
    </div>
  );
}

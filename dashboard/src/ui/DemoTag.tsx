import { useSource } from '../data/context';
import { DialogHead, useOverlay } from './overlay';
import { Icon } from './icons';

/** Says the numbers are made up, and starts the demo over after asking. */
export function DemoTag() {
  const source = useSource();
  const overlay = useOverlay();
  const ask = () =>
    overlay.open('Reset the demo', (close) => (
      <>
        <DialogHead title="Start the demo over?" close={close} />
        <div className="felt">
          <div><Icon name="undo" /><span>Everything you changed here goes: plan changes, customers you left for now, bills you typed in.</span></div>
          <div><Icon name="lock" /><span>It only lives in this browser. Nothing was sent anywhere.</span></div>
        </div>
        <div className="acts">
          <button className="btn" onClick={close} data-autofocus>Keep my changes</button>
          <button
            className="btn dark"
            id="ok"
            onClick={() => {
              source.demo!.reset();
              close();
              location.hash = 'center';
              location.reload();
            }}
          >
            <Icon name="refresh" />Reset
          </button>
        </div>
      </>
    ));
  return (
    <div className="demo-tag">
      <span>Demo data</span>
      <i aria-hidden="true">·</i>
      <button type="button" id="resetBtn" aria-haspopup="dialog" onClick={ask}>Reset</button>
    </div>
  );
}

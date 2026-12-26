import { useState, type FormEvent } from 'react';
import { useSource } from '../data/context';
import { ApiError } from '../lib/fetcher';
import { go } from '../lib/route';
import { session } from '../lib/session';
import { DroidReady } from '../ui/droid';
import { Icon } from '../ui/icons';

/** One secret, the server's ADMIN_API_KEY. No accounts. */
export function SignIn() {
  const source = useSource();
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!key.trim()) return setError('Type the admin key.');
    setBusy(true);
    try {
      await source.signIn(key.trim());
      session.signIn(key.trim());
      // a link may have asked for a screen behind the key: stay on it
      if (['', 'signin', 'calc'].includes(location.hash.slice(1).split('/')[0])) go('center');
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? "That key doesn't open this Meter." : "Can't reach the Meter API.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="signin" id="v-signin">
      <div className="box">
        <DroidReady />
        <h1>Welcome back</h1>
        <p className="lede">Sign in to see who is making you money.</p>
        <form className="form" onSubmit={submit} noValidate>
          <label className="f">Admin key
            <span className="field"><input type="password" name="key" autoComplete="current-password" value={key} onChange={(e) => setKey(e.target.value)} autoFocus /></span>
            <small>The ADMIN_API_KEY your Meter server runs with.</small>
          </label>
          {error && <p className="err" role="alert">{error}</p>}
          <div className="acts"><button className="btn dark big" disabled={busy}><Icon name="lock" />Sign in</button></div>
        </form>
        <div className="alt"><button className="btn quiet" onClick={() => go('calc')}>Try the calculator first</button><a className="btn quiet" href="/demo/">See the demo</a></div>
      </div>
    </main>
  );
}

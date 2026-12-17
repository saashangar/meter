// The admin key the founder signed in with. Kept for this tab only and never
// built into the bundle: the server's ADMIN_API_KEY is typed in, not shipped.
const KEY = 'meter-admin-key';

const changed = () => dispatchEvent(new Event('meter-session'));

export const session = {
  key: (): string | null => sessionStorage.getItem(KEY),
  signIn: (key: string) => {
    sessionStorage.setItem(KEY, key);
    changed();
  },
  signOut: () => {
    sessionStorage.removeItem(KEY);
    changed();
  },
};

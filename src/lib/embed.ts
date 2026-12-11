import { supabase } from './supabase';

// Inside HomeDash's Budget section the app runs in an iframe with ?embed=homedash:
// HomeDash's look and light/dark, and no sign-in. HomeDash hands over a session
// (from its own sync code) when this device has none.
const params = new URLSearchParams(location.search);
export const EMBED = params.get('embed') === 'homedash' && window.parent !== window;

const FN = 'https://kuwuqcctqcldbwblbnfs.supabase.co/functions/v1/et-homedash';

function applyTheme(t: unknown) {
  document.documentElement.classList.toggle('dark', t === 'dark');
}

/** Tell HomeDash how we're doing. Only states, never secrets, so any parent may hear it. */
export function tellHomeDash(et: 'ready' | 'need-session' | 'linked' | 'link-failed') {
  if (EMBED) window.parent.postMessage({ from: 'expense-tracker', et }, '*');
}

export function initEmbed() {
  if (!EMBED) return;
  document.documentElement.classList.add('hd');
  applyTheme(params.get('theme'));
  window.addEventListener('message', async (e) => {
    if (e.source !== window.parent || !e.data || typeof e.data !== 'object') return;
    const m = e.data as Record<string, string>;
    if (m.hd === 'theme') applyTheme(m.theme);
    // A session from HomeDash: the website (same site) or the phone app (a local page, origin "null")
    if (m.hd === 'session' && (e.origin === location.origin || e.origin === 'null') && m.access_token && m.refresh_token) {
      await supabase.auth.setSession({ access_token: m.access_token, refresh_token: m.refresh_token });
    }
    // Linking lets every HomeDash device sign in without a password, so only HomeDash on this same
    // site may ask, and only while this browser is already signed in.
    if (m.hd === 'link' && e.origin === location.origin && /^[0-9a-f]{64}$/.test(m.token || '')) {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return;
      try {
        const r = await fetch(FN, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` },
          body: JSON.stringify({ action: 'link', token: m.token }),
        });
        tellHomeDash(r.ok ? 'linked' : 'link-failed');
      } catch {
        tellHomeDash('link-failed');
      }
    }
  });
}

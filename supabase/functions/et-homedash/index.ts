// HomeDash ↔ Expense Tracker without a sign-in.
//   POST { action: "session", token }  → a fresh session for the user that token is linked to
//   POST { action: "link", token } + Authorization: Bearer <user access token>
//                                      → links the token to that signed-in user
// The token is derived on each HomeDash device from its secret sync code; only its SHA-256 is stored.
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let body: { action?: string; token?: string };
  try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const token = String(body.token || '');
  if (!/^[0-9a-f]{64}$/.test(token)) return json({ error: 'bad token' }, 400);
  const hash = await sha256(token);
  const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

  if (body.action === 'link') {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data, error } = await admin.auth.getUser(jwt);
    if (error || !data.user) return json({ error: 'not signed in' }, 401);
    const { error: e2 } = await admin.from('et_homedash_links').upsert({ token_hash: hash, user_id: data.user.id });
    if (e2) return json({ error: 'could not link' }, 500);
    return json({ ok: true });
  }

  if (body.action === 'session') {
    const { data: link } = await admin.from('et_homedash_links').select('user_id').eq('token_hash', hash).maybeSingle();
    if (!link) return json({ linked: false }, 404);
    const { data: u, error: e1 } = await admin.auth.admin.getUserById(link.user_id);
    if (e1 || !u.user?.email) return json({ error: 'user missing' }, 500);
    const { data: gl, error: e2 } = await admin.auth.admin.generateLink({ type: 'magiclink', email: u.user.email });
    if (e2 || !gl.properties?.hashed_token) return json({ error: 'could not start session' }, 500);
    const anon = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: v, error: e3 } = await anon.auth.verifyOtp({ token_hash: gl.properties.hashed_token, type: 'magiclink' });
    if (e3 || !v.session) return json({ error: 'could not start session' }, 500);
    await admin.from('et_homedash_links').update({ last_used_at: new Date().toISOString() }).eq('token_hash', hash);
    const s = v.session;
    return json({ access_token: s.access_token, refresh_token: s.refresh_token, expires_in: s.expires_in, expires_at: s.expires_at });
  }

  return json({ error: 'unknown action' }, 400);
});

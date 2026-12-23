import {withUser} from './user-context.js';
import {seedDemo} from './demo-account.js';
import { createHash, randomBytes } from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const lifetime = 180 * 86400000;
const cookieValue = (name, value, maxAge, secure) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(part => part.trim().split('=').slice(0, 2)).filter(part => part.length === 2));
const originFor = req => process.env.APP_ORIGIN || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : `${process.env.VERCEL === '1' ? 'https' : 'http'}://${req.headers.host}`);
const configured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

async function session(db, raw, kind) {
  if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
  return await db.prepare('SELECT user_id FROM auth_sessions WHERE token_hash=? AND expires_at>? AND kind=?').get(hash(raw), Date.now(), kind);
}
async function newSession(db, userId, kind) {
  const raw = token();
  await db.prepare('INSERT INTO auth_sessions(token_hash,user_id,expires_at,kind) VALUES (?,?,?,?)').run(hash(raw), userId, Date.now() + lifetime,kind);
  return raw;
}
export async function resolveIdentity(db, req, res) {
  const jar = cookies(req);
  const authenticated = await session(db, jar.miteoko_auth,'google');
  let guest = await session(db, jar.miteoko_guest,'guest');
  if (!guest) {
    const created = await db.prepare('INSERT INTO users(name) VALUES (?)').run('Khách');
    guest = { user_id: Number(created.lastInsertRowid) };
    const raw = await newSession(db, guest.user_id,'guest');
    res.setHeader('Set-Cookie', cookieValue('miteoko_guest', raw, 180 * 86400, originFor(req).startsWith('https:')));
  }
  return { userId: authenticated?.user_id ?? guest.user_id, guestId: guest.user_id, authenticated: Boolean(authenticated) };
}
export async function authStatus(db, identity) {
  const row = identity.authenticated ? await db.prepare('SELECT name FROM users WHERE id=?').get(identity.userId) : null;
  return { authenticated: identity.authenticated, name: row?.name ?? null, google_available: configured() };
}
export async function startGoogle(db, req, identity) {
  if (!configured()) return { status: 503, body: { error: 'Đăng nhập Google chưa được cấu hình.' } };
  const state = token(), verifier = token();
  await db.prepare('INSERT INTO oauth_states(state_hash,user_id,verifier,expires_at) VALUES (?,?,?,?)').run(hash(state), identity.guestId, verifier, Date.now() + 600000);
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: originFor(req) + '/api/auth/callback',
    response_type: 'code', scope: 'openid email profile', state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    prompt: 'select_account'
  });
  return { status: 302, location: 'https://accounts.google.com/o/oauth2/v2/auth?' + params };
}
export async function completeGoogle(db, req, res, identity, url) {
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (!state || !code || !/^[A-Za-z0-9_-]{43}$/.test(state)) return false;
  const row = await db.prepare('SELECT user_id,verifier,expires_at FROM oauth_states WHERE state_hash=?').get(hash(state));
  if (!row || row.user_id !== identity.guestId || row.expires_at < Date.now()) return false;
  await db.prepare('DELETE FROM oauth_states WHERE state_hash=?').run(hash(state));
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: {'Content-Type':'application/x-www-form-urlencoded'},
    body: new URLSearchParams({code, client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: originFor(req) + '/api/auth/callback',
      grant_type:'authorization_code', code_verifier: row.verifier})
  });
  if (!response.ok) return false;
  const tokens = await response.json();
  if (!tokens.access_token) return false;
  const infoResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: {Authorization: `Bearer ${tokens.access_token}`}
  });
  if (!infoResponse.ok) return false;
  const info = await infoResponse.json();
  if (!info.sub || !info.email_verified) return false;
  let account = await db.prepare('SELECT user_id FROM google_accounts WHERE subject=?').get(info.sub);
  if (!account) {
    // The first Google sign-in claims this guest's existing data.
    await db.prepare('INSERT INTO google_accounts(subject,user_id) VALUES (?,?)').run(info.sub, identity.guestId);
    account = {user_id: identity.guestId};
    const fresh = await db.prepare('INSERT INTO users(name) VALUES (?)').run('Khách');
    const freshToken = await newSession(db, Number(fresh.lastInsertRowid),'guest');
    const previousGuest = cookies(req).miteoko_guest;
    if (previousGuest) await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(hash(previousGuest));
    res.setHeader('Set-Cookie', [
      cookieValue('miteoko_guest', freshToken, 180 * 86400, originFor(req).startsWith('https:'))
    ]);
  }
  await db.prepare('UPDATE users SET name=? WHERE id=?').run(String(info.name || info.email || 'Google').slice(0, 120), account.user_id);
  const raw = await newSession(db, account.user_id,'google');
  const old = cookies(req).miteoko_auth;
  if (old) await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(hash(old));
  const prior = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [...(Array.isArray(prior) ? prior : prior ? [prior] : []),
    cookieValue('miteoko_auth', raw, 180 * 86400, originFor(req).startsWith('https:'))]);
  return true;
}
export async function logout(db, req, res) {
  const old = cookies(req).miteoko_auth;
  if (old) await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(hash(old));
  res.setHeader('Set-Cookie', cookieValue('miteoko_auth', '', 0, originFor(req).startsWith('https:')));
}

// Domain-separate demo tokens from ordinary guest and Google cookies.
export async function demoIdentity(db,req,res,create){
  const raw=cookies(req).miteoko_demo;
  const key=raw&&hash('demo:'+raw);
  const existing=key&&await db.prepare("SELECT user_id FROM auth_sessions WHERE token_hash=? AND kind='guest' AND expires_at>?").get(key,Date.now());
  if(existing)return {userId:existing.user_id,authenticated:true};
  if(!create)return null;
  const value=token();
  const userId=await db.transaction(async tx=>{
    const result=await tx.prepare('INSERT INTO users(name) VALUES (?)').run('Minh Anh');
    const id=Number(result.lastInsertRowid);
    await withUser(id,()=>seedDemo(tx));
    await tx.prepare("INSERT INTO auth_sessions(token_hash,user_id,expires_at,kind) VALUES(?,?,?,'guest')")
      .run(hash('demo:'+value),id,Date.now()+lifetime);
    return id;
  });
  res.setHeader('Set-Cookie',cookieValue('miteoko_demo',value,lifetime/1000,originFor(req).startsWith('https:')));
  return {userId,authenticated:true};
}

export async function logoutDemo(db,req,res){
  const raw=cookies(req).miteoko_demo;
  if(raw)await db.transaction(async tx=>{
    const key=hash('demo:'+raw);
    const demo=await tx.prepare("SELECT user_id FROM auth_sessions WHERE token_hash=? AND kind='guest'").get(key);
    if(!demo)return;
    await tx.prepare('DELETE FROM push_devices WHERE user_id=?').run(demo.user_id);
    // Retired demo accounts must not keep generating notifications.
    await tx.prepare('DELETE FROM reminders WHERE user_id=?').run(demo.user_id);
    await tx.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(key);
  });
  res.setHeader('Set-Cookie',cookieValue('miteoko_demo','',0,originFor(req).startsWith('https:')));
}

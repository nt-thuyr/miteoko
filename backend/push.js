import {database} from './database.js';
import webpush from 'web-push';
import { InputError, currentMinute } from './store.js';
import { currentUser } from './user-context.js';

export async function pushKey(db) {
  db=database(db);
  let keys=await db.prepare('SELECT public_key,private_key FROM push_identity WHERE id=1').get();
  if (!keys) {
    const pair=webpush.generateVAPIDKeys();
    await db.prepare('INSERT OR IGNORE INTO push_identity VALUES (1,?,?)').run(pair.publicKey,pair.privateKey);
    keys=await db.prepare('SELECT public_key,private_key FROM push_identity WHERE id=1').get();
  }
  return keys;
}

export async function registerDevice(db, body) {
  db=database(db);
  const {endpoint,keys}=body?.subscription ?? {};
  let url;
  try {url=new URL(endpoint);} catch {throw new InputError('Invalid subscription');}
  const providers=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'];
  const allowed=providers.includes(url.hostname) || url.hostname.endsWith('.notify.windows.com') ||
    url.hostname.endsWith('.push.apple.com') || url.hostname.endsWith('.push.services.mozilla.com');
  if (!allowed || url.protocol!=='https:' || url.port || url.username || url.password ||
      typeof keys?.p256dh!=='string' || Buffer.from(keys.p256dh,'base64url').length!==65 ||
      typeof keys?.auth!=='string' || Buffer.from(keys.auth,'base64url').length!==16)
    throw new InputError('Invalid subscription');
  await db.prepare(`INSERT INTO push_devices(endpoint,user_id,subscription,lang,last_id)
    VALUES (?,?,?,?,(SELECT COALESCE(MAX(id),0) FROM notifications WHERE user_id=?))
    ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription,lang=excluded.lang,user_id=excluded.user_id,
      last_id=CASE WHEN push_devices.user_id=excluded.user_id THEN push_devices.last_id ELSE excluded.last_id END`)
    .run(endpoint,currentUser(),JSON.stringify({endpoint,keys}),body.lang==='ja'?'ja':'vi',currentUser());
}

export async function deliverPush(db, send=webpush.sendNotification.bind(webpush), lookbackMinutes=5) {
  db=database(db);
  for (const device of await db.prepare('SELECT * FROM push_devices WHERE retry_at<=?').all(Date.now())) {
    const pending=await db.prepare('SELECT * FROM notifications WHERE id>? AND user_id=? AND due_minute>=? ORDER BY id LIMIT 20')
      .all(device.last_id,device.user_id,currentMinute()-lookbackMinutes);
    for (const item of pending) {
      try {
        const keys=await pushKey(db);
        const productionHost=process.env.VERCEL_PROJECT_PRODUCTION_URL;
        const subject=process.env.VAPID_SUBJECT || (productionHost ? `https://${productionHost}` : 'mailto:developer@localhost.localdomain');
        await send(JSON.parse(device.subscription),JSON.stringify({id:item.id,message:item.message,lang:device.lang}),{
          TTL:300,timeout:10000,topic:'reminder-'+item.id,
          vapidDetails:{subject,publicKey:keys.public_key,privateKey:keys.private_key}
        });
        await db.prepare('UPDATE push_devices SET last_id=? WHERE endpoint=?').run(item.id,device.endpoint);
      } catch(error) {
        if ([404,410].includes(error.statusCode)) await db.prepare('DELETE FROM push_devices WHERE endpoint=?').run(device.endpoint);
        else await db.prepare('UPDATE push_devices SET retry_at=? WHERE endpoint=?').run(Date.now()+30000,device.endpoint);
        break;
      }
    }
  }
}

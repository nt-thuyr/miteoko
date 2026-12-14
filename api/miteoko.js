import { timingSafeEqual } from 'node:crypto';
import {serveDemo} from '../backend/demo-growth.js';
import { getRemoteStore } from '../backend/remote-store.js';
import { createRequestHandler } from '../backend/server.js';
import { runReminderJob } from '../backend/reminder-job.js';

let handler;

export default async function api(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const route = url.searchParams.get('__miteoko_route');
  if (url.pathname === '/api/miteoko' && route) {
    url.searchParams.delete('__miteoko_route');
    req.url = `/api/${route}${url.search}`;
  }
  const pathname=new URL(req.url, 'http://localhost').pathname;
  if(pathname==='/api/dev/levels')return serveDemo(req,res);
  if(pathname==='/api/reminder-tick')return reminderTick(req,res);

  try {
    handler ??= createRequestHandler(await getRemoteStore(), {auth:true});
  } catch (error) {
    console.error('Unable to open the MiteOko database', error.code);
    res.writeHead(503, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
    res.end(JSON.stringify({error: 'Cơ sở dữ liệu tạm thời không khả dụng.'}));
    return;
  }

  await handler(req, res);
}

async function reminderTick(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.writeHead(405);
    return res.end();
  }
  const secret = process.env.REMINDER_TICK_SECRET;
  const expected = Buffer.from(`Bearer ${secret ?? ''}`);
  const supplied = Buffer.from(req.headers.authorization ?? '');
  const fromWorker = req.headers['user-agent'] === 'MiteOko-Reminder-Worker';
  if (!secret || expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    if (fromWorker) console.warn('Reminder Worker request failed authentication');
    res.writeHead(401);
    return res.end();
  }
  try {
    await runReminderJob();
    if (fromWorker) console.info('Reminder Worker request completed');
    res.writeHead(204);
  } catch (error) {
    console.error('Reminder job failed', error.code ?? error.name);
    res.writeHead(503);
  }
  res.end();
}

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import { createClient } from '@libsql/client';
import api from '../api/miteoko.js';
import worker from '../cloudflare/reminders/worker.js';
import { initializeRemoteDatabase } from '../backend/remote-store.js';
import { makeServer } from '../backend/server.js';
import { request } from './helpers/request.js';

function tick(method, authorization) {
  return new Promise((resolve, reject) => {
    const req = {method, url: '/api/miteoko?__miteoko_route=reminder-tick', headers: {authorization}};
    let status;
    const res = {
      setHeader() {},
      writeHead(value) { status = value; },
      end() { resolve(status); }
    };
    api(req, res).catch(reject);
  });
}

test('reminder tick accepts only authenticated POST requests and runs the shared job', async () => {
  process.env.TURSO_DATABASE_URL = 'file::memory:';
  delete process.env.REMINDER_TICK_SECRET;
  assert.equal(await tick('POST', 'Bearer '), 401);
  process.env.REMINDER_TICK_SECRET = 'test-only-secret';
  assert.equal(await tick('GET', 'Bearer test-only-secret'), 405);
  assert.equal(await tick('POST', 'Bearer test-only-wrong!'), 401);
  assert.equal(await tick('POST', 'Bearer test-only-secret'), 204);
});

test('minute trigger authenticates its request and reports unsuccessful runs', async t => {
  const env = {REMINDER_TICK_URL: 'https://miteoko.example/api/reminder-tick', REMINDER_TICK_SECRET: 'test-only-secret'};
  const send = t.mock.method(globalThis, 'fetch', async () => new Response(null, {status: 204}));
  await worker.scheduled({}, env);
  const [url, options] = send.mock.calls[0].arguments;
  assert.equal(url, env.REMINDER_TICK_URL);
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.Authorization, 'Bearer test-only-secret');
  send.mock.mockImplementation(async () => new Response(null, {status: 503}));
  await assert.rejects(worker.scheduled({}, env), /HTTP 503/);
});

test('Turso adds missing reminder columns without losing existing reminders', async t => {
  const client = createClient({url: 'file::memory:'});
  t.after(() => client.close());
  await client.executeMultiple(`CREATE TABLE reminders (
    id INTEGER PRIMARY KEY, user_id INTEGER, kind TEXT, time TEXT,
    days INTEGER, course_id INTEGER, effective_minute INTEGER
  ); INSERT INTO reminders VALUES (1,1,'daily','09:00',0,NULL,0);`);
  await initializeRemoteDatabase(client);
  const server = makeServer(await initializeRemoteDatabase(client));
  const response = await request(server, '/api/reminders');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [{id: 1, label: 'Teams/Slack', kind: 'daily', time: '09:00', days: [], course_id: null}]);
});

test('Turso preserves weekly courses when adding term weeks',async t=>{
  const client=createClient({url:'file::memory:'});t.after(()=>client.close());
  const oldSchema=readFileSync(new URL('../backend/schema.sql',import.meta.url),'utf8').replace(/^  week_starts TEXT,\r?\n/m,'');
  await client.executeMultiple(oldSchema+`
    INSERT INTO users VALUES(1,'Existing');
    INSERT INTO courses(id,user_id,name,weekday,starts,ends) VALUES(1,1,'Weekly',1,'09:00','10:00');
  `);
  const server=makeServer(await initializeRemoteDatabase(client));
  const imported=await request(server,'/api/courses/import','POST',{courses:[
    {name:'Term only',weekday:1,starts:'13:00',ends:'14:00',week_starts:['2026-09-14','2026-09-28']}
  ]});
  assert.equal(imported.status,201);
  await initializeRemoteDatabase(client);
  const [weekly,term]=await (await request(server,'/api/courses')).json();
  assert.equal(weekly.name,'Weekly');
  assert.ok(!('week_starts' in weekly));
  assert.deepEqual(term.week_starts,['2026-09-14','2026-09-28']);
});

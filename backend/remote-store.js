import { readFileSync } from 'node:fs';
import { createClient } from '@libsql/client';
import { remoteDatabase } from './database.js';
import { currentMinute, demoCourses, demoUser } from './store.js';

let store;

export function getRemoteStore() {
  store ??= initialize().catch(error => {
    store = undefined;
    throw error;
  });
  return store;
}

async function initialize() {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!url || (process.env.VERCEL === '1' && (!authToken || !/^(libsql:|https:)/.test(url)))) {
    throw new Error('Configure TURSO_DATABASE_URL and TURSO_AUTH_TOKEN');
  }
  const client = createClient({url, authToken});
  try {
    return await initializeRemoteDatabase(client);
  } catch (error) {
    client.close();
    throw error;
  }
}

export async function initializeRemoteDatabase(client) {
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  await client.executeMultiple(schema);
  const db = remoteDatabase(client);
  await db.transaction(async tx => {
    // Earlier Vercel deploys created this table before local-only migrations ran.
    const columns = new Set((await tx.prepare('PRAGMA table_info(reminders)').all()).map(column => column.name));
    if (!columns.has('label')) await tx.prepare("ALTER TABLE reminders ADD COLUMN label TEXT NOT NULL DEFAULT 'Teams/Slack'").run();
    if (!columns.has('minutes_before')) {
      await tx.prepare('ALTER TABLE reminders ADD COLUMN minutes_before INTEGER').run();
    }
    if (!columns.has('group_id')) {
      await tx.prepare("ALTER TABLE reminders ADD COLUMN group_id TEXT NOT NULL DEFAULT 'legacy'").run();
    }
    if (!(await tx.prepare('PRAGMA table_info(courses)').all()).some(column=>column.name==='week_starts')) {
      await tx.prepare('ALTER TABLE courses ADD COLUMN week_starts TEXT').run();
    }
    if (!(await tx.prepare('PRAGMA table_info(courses)').all()).some(column=>column.name==='start_date')) {
      await tx.prepare('ALTER TABLE courses ADD COLUMN start_date TEXT').run();
    }
    if (!(await tx.prepare('PRAGMA table_info(courses)').all()).some(column=>column.name==='end_date')) {
      await tx.prepare('ALTER TABLE courses ADD COLUMN end_date TEXT').run();
    }
    const created = await tx.prepare('INSERT OR IGNORE INTO users VALUES (?,?)').run(demoUser, 'Sinh viên mẫu');
    if (created.changes) {
      const insert = tx.prepare('INSERT INTO courses(user_id,name,weekday,starts,ends) VALUES (?,?,?,?,?)');
      for (const row of demoCourses) await insert.run(demoUser, ...row);
    }
    await tx.prepare('INSERT OR IGNORE INTO scheduler VALUES (1,?)').run(currentMinute()-1);
  });
  return db;
}

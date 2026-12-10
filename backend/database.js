const localAdapters = new WeakMap();
const adapter = Symbol('database adapter');

export function database(db) {
  if (db[adapter]) return db;
  if (localAdapters.has(db)) return localAdapters.get(db);

  let pending = Promise.resolve();
  const queue = action => {
    const result = pending.then(action);
    pending = result.catch(() => {});
    return result;
  };
  const local = {
    [adapter]: true,
    prepare: sql => ({
      get: (...args) => queue(() => db.prepare(sql).get(...args)),
      all: (...args) => queue(() => db.prepare(sql).all(...args)),
      run: (...args) => queue(() => db.prepare(sql).run(...args))
    }),
    transaction: action => queue(async () => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await action({[adapter]: true, prepare: db.prepare.bind(db)});
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    })
  };
  localAdapters.set(db, local);
  return local;
}

export function remoteDatabase(client) {
  function prepare(executor, sql) {
    return {
      async get(...args) { return (await executor.execute({sql, args})).rows[0]; },
      async all(...args) { return (await executor.execute({sql, args})).rows; },
      async run(...args) {
        const {rowsAffected, lastInsertRowid} = await executor.execute({sql, args});
        return {changes: rowsAffected, lastInsertRowid};
      }
    };
  }
  return {
    [adapter]: true,
    prepare: sql => prepare(client, sql),
    async transaction(action) {
      const transaction = await client.transaction('write');
      try {
        const result = await action({[adapter]: true, prepare: sql => prepare(transaction, sql)});
        await transaction.commit();
        return result;
      } finally {
        transaction.close();
      }
    }
  };
}

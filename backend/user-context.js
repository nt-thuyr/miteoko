import { AsyncLocalStorage } from 'node:async_hooks';

const users = new AsyncLocalStorage();
export const currentUser = () => users.getStore() ?? 1;
export const withUser = (id, action) => users.run(id, action);

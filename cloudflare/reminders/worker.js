export default {
  async scheduled(_controller, env) {
    if (!env.REMINDER_TICK_SECRET) throw new Error('Reminder job secret is missing');
    const response = await fetch(env.REMINDER_TICK_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.REMINDER_TICK_SECRET}`,
        'User-Agent': 'MiteOko-Reminder-Worker'
      },
      redirect: 'manual'
    });
    if (response.status !== 204) throw new Error(`Reminder job returned HTTP ${response.status}`);
  }
};

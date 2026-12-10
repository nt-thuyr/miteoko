import { handleSchedule } from '@vercel/schedules';
import { runReminderJob } from '../backend/reminder-job.js';

export const POST = handleSchedule(runReminderJob);

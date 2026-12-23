PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS push_identity (
  id INTEGER PRIMARY KEY CHECK(id=1), public_key TEXT NOT NULL, private_key TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS push_devices (
  endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  subscription TEXT NOT NULL, lang TEXT NOT NULL, last_id INTEGER NOT NULL,
  retry_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  expires_at INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('guest','google'))
);
CREATE TABLE IF NOT EXISTS google_accounts (
  subject TEXT PRIMARY KEY, user_id INTEGER NOT NULL UNIQUE REFERENCES users
);
CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  verifier TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users,
  name TEXT NOT NULL, weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
  starts TEXT NOT NULL, ends TEXT NOT NULL CHECK(ends > starts),
  week_starts TEXT,
  start_date TEXT, end_date TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  UNIQUE(user_id,id)
);
CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users,
  kind TEXT NOT NULL CHECK(kind IN ('daily','weekly','course')),
  time TEXT NOT NULL, days INTEGER NOT NULL CHECK(days BETWEEN 0 AND 127),
  course_id INTEGER, effective_minute INTEGER NOT NULL,
  label TEXT NOT NULL DEFAULT '', minutes_before INTEGER, group_id TEXT NOT NULL DEFAULT 'legacy',
  FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id) ON DELETE CASCADE,
  CHECK((kind='course') = (course_id IS NOT NULL)),
  CHECK(kind!='weekly' OR days>0)
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  reminder_key INTEGER NOT NULL, due_minute INTEGER NOT NULL,
  message TEXT NOT NULL, checked_at TEXT, archived_at TEXT,
  UNIQUE(reminder_key,due_minute)
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  title TEXT NOT NULL, deadline TEXT NOT NULL, course_id INTEGER, note TEXT,
  completed_at TEXT, archived_at TEXT, FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id)
);
CREATE TABLE IF NOT EXISTS exp_events (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  points INTEGER NOT NULL CHECK(points>0), earned_at TEXT NOT NULL,
  task_id INTEGER UNIQUE REFERENCES tasks, notification_id INTEGER UNIQUE REFERENCES notifications,
  CHECK((task_id IS NULL) != (notification_id IS NULL))
);
CREATE TABLE IF NOT EXISTS badges (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_badges (
  user_id INTEGER REFERENCES users, badge_id INTEGER REFERENCES badges,
  earned_at TEXT NOT NULL, PRIMARY KEY(user_id,badge_id)
);
CREATE TABLE IF NOT EXISTS badge_task_completions (
  task_id INTEGER PRIMARY KEY REFERENCES tasks,
  user_id INTEGER NOT NULL REFERENCES users,
  completed_at TEXT NOT NULL, deadline TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS badge_task_completions_user ON badge_task_completions(user_id);
CREATE TRIGGER IF NOT EXISTS remember_first_task_completion
AFTER UPDATE OF completed_at ON tasks
WHEN OLD.completed_at IS NULL AND NEW.completed_at IS NOT NULL BEGIN
  INSERT INTO badge_task_completions(task_id,user_id,completed_at,deadline)
  VALUES (NEW.id,NEW.user_id,NEW.completed_at,NEW.deadline)
  ON CONFLICT(task_id) DO NOTHING;
END;
INSERT INTO badge_task_completions(task_id,user_id,completed_at,deadline)
SELECT id,user_id,completed_at,deadline FROM tasks WHERE completed_at IS NOT NULL
ON CONFLICT(task_id) DO NOTHING;
CREATE TABLE IF NOT EXISTS scheduler (
  id INTEGER PRIMARY KEY CHECK(id=1), last_minute INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reminder_job_lease (
  id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS weekly_levels (
  user_id INTEGER NOT NULL REFERENCES users,
  week_start TEXT NOT NULL, total_exp INTEGER NOT NULL, level INTEGER NOT NULL,
  PRIMARY KEY(user_id,week_start)
);
CREATE TRIGGER IF NOT EXISTS exp_level_history AFTER INSERT ON exp_events BEGIN
  INSERT INTO weekly_levels(user_id,week_start,total_exp,level)
  SELECT NEW.user_id,
    date(NEW.earned_at,'+7 hours','-6 days','weekday 1'),
    COALESCE(SUM(points),0),1+CAST(COALESCE(SUM(points),0)/100 AS INTEGER)
  FROM exp_events WHERE user_id=NEW.user_id
  ON CONFLICT(user_id,week_start) DO UPDATE SET total_exp=excluded.total_exp,level=excluded.level;
END;

CREATE TRIGGER IF NOT EXISTS award_checked_notification
AFTER UPDATE OF checked_at ON notifications
WHEN OLD.checked_at IS NULL AND NEW.checked_at IS NOT NULL BEGIN
  INSERT INTO exp_events(user_id, notification_id, points, earned_at)
  VALUES (NEW.user_id, NEW.id, 10, NEW.checked_at)
  ON CONFLICT(notification_id) DO NOTHING;
END;

DROP TRIGGER IF EXISTS award_completed_task;
CREATE TRIGGER IF NOT EXISTS award_completed_task_v2
AFTER UPDATE OF completed_at ON tasks
WHEN OLD.completed_at IS NULL AND NEW.completed_at IS NOT NULL BEGIN
  INSERT INTO exp_events(user_id, task_id, points, earned_at)
  VALUES (NEW.user_id, NEW.id, CASE WHEN julianday(NEW.completed_at)>julianday(NEW.deadline) THEN 5 ELSE 10 END, NEW.completed_at)
  ON CONFLICT(task_id) DO NOTHING;
END;

CREATE TRIGGER IF NOT EXISTS revoke_reopened_task
AFTER UPDATE OF completed_at ON tasks
WHEN OLD.completed_at IS NOT NULL AND NEW.completed_at IS NULL BEGIN
  DELETE FROM exp_events WHERE task_id=NEW.id AND user_id=NEW.user_id;
END;

CREATE TRIGGER IF NOT EXISTS revise_week_after_revoke
AFTER DELETE ON exp_events BEGIN
  UPDATE weekly_levels SET total_exp=total_exp-OLD.points,
    level=1+CAST((total_exp-OLD.points)/100 AS INTEGER)
  WHERE user_id=OLD.user_id AND week_start>=date(OLD.earned_at,'+7 hours','-6 days','weekday 1');
END;

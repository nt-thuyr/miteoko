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
CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users,
  name TEXT NOT NULL, weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
  starts TEXT NOT NULL, ends TEXT NOT NULL CHECK(ends > starts),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  UNIQUE(user_id,id)
);
CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users,
  kind TEXT NOT NULL CHECK(kind IN ('daily','weekly','course')),
  time TEXT NOT NULL, days INTEGER NOT NULL CHECK(days BETWEEN 0 AND 127),
  course_id INTEGER, effective_minute INTEGER NOT NULL,
  FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id) ON DELETE CASCADE,
  CHECK((kind='course') = (course_id IS NOT NULL)),
  CHECK(kind!='weekly' OR days>0)
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  reminder_key INTEGER NOT NULL, due_minute INTEGER NOT NULL,
  message TEXT NOT NULL, checked_at TEXT,
  UNIQUE(reminder_key,due_minute)
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  title TEXT NOT NULL, deadline TEXT NOT NULL, course_id INTEGER, note TEXT,
  completed_at TEXT, FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id)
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
CREATE TABLE IF NOT EXISTS scheduler (
  id INTEGER PRIMARY KEY CHECK(id=1), last_minute INTEGER NOT NULL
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

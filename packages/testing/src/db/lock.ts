/** The lock every agent and CI job holds while it resets or tests the shared local stack (37 §13, §15). */
export const DB_LOCK_PATH = '/tmp/supabase-db.lock';

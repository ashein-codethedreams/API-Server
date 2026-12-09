CREATE TABLE IF NOT EXISTS "users" (
  "id" serial PRIMARY KEY,
  "email" text NOT NULL UNIQUE,
  "password_hash" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);

-- Verify the legacy table before adopting it into Drizzle's migration history.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM (VALUES ('id', 'integer'), ('email', 'text'), ('password_hash', 'text'),
                 ('created_at', 'timestamp with time zone')) AS expected(name, type)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_attribute a
      WHERE a.attrelid = 'users'::regclass AND a.attname = expected.name
        AND a.atttypid = expected.type::regtype AND a.attnotnull AND NOT a.attisdropped
    )
  ) OR EXISTS (
    SELECT 1 FROM (VALUES ('id', 'p'), ('email', 'u')) AS expected(name, kind)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND c.conkey = ARRAY[a.attnum]
      WHERE c.conrelid = 'users'::regclass AND c.contype::text = expected.kind
        AND a.attname = expected.name
    )
  ) OR pg_get_serial_sequence('users', 'id') IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_attrdef d
    JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
    WHERE d.adrelid = 'users'::regclass AND a.attname = 'created_at'
      AND pg_get_expr(d.adbin, d.adrelid) = 'now()'
  ) THEN
    RAISE EXCEPTION 'Existing users table does not match the expected authentication schema';
  END IF;
END $$;

ALTER TABLE "todos" ADD COLUMN IF NOT EXISTS "user_id" integer;

DO $$
DECLARE
  owner_column smallint;
  user_key smallint;
BEGIN
  SELECT attnum INTO owner_column FROM pg_attribute
  WHERE attrelid = 'todos'::regclass AND attname = 'user_id'
    AND atttypid = 'integer'::regtype AND NOT attnotnull AND NOT attisdropped;
  IF owner_column IS NULL THEN
    RAISE EXCEPTION 'Expected todos.user_id to be a nullable integer';
  END IF;
  SELECT attnum INTO user_key FROM pg_attribute
  WHERE attrelid = 'users'::regclass AND attname = 'id';

  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'todos'::regclass
      AND contype = 'f' AND owner_column = ANY(conkey)
      AND NOT (conkey = ARRAY[owner_column] AND confrelid = 'users'::regclass
               AND confkey = ARRAY[user_key] AND confdeltype = 'c' AND convalidated)
  ) THEN
    RAISE EXCEPTION 'Existing todos.user_id foreign key does not match users(id) ON DELETE CASCADE';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'todos'::regclass
      AND contype = 'f' AND conkey = ARRAY[owner_column]
  ) THEN
    ALTER TABLE todos ADD FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "todos_user_id_idx" ON "todos" ("user_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    JOIN pg_class idx ON idx.oid = i.indexrelid
    JOIN pg_am am ON am.oid = idx.relam
    WHERE i.indexrelid = 'todos_user_id_idx'::regclass AND i.indrelid = 'todos'::regclass
      AND a.attname = 'user_id' AND i.indnatts = 1 AND i.indpred IS NULL
      AND i.indisvalid AND NOT i.indisunique AND am.amname = 'btree'
  ) THEN
    RAISE EXCEPTION 'Existing todos_user_id_idx does not match the expected owner index';
  END IF;
END $$;

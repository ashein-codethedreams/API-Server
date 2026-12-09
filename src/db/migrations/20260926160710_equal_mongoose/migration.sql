CREATE TABLE IF NOT EXISTS "todos" (
  "id" serial PRIMARY KEY,
  "title" text NOT NULL
);

-- Older installations created this table before migration tracking existed.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'todos'::regclass AND attname = 'title'
      AND atttypid = 'text'::regtype AND attnotnull AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND c.conkey = ARRAY[a.attnum]
    WHERE c.conrelid = 'todos'::regclass AND c.contype = 'p'
      AND a.attname = 'id' AND a.atttypid = 'integer'::regtype
      AND pg_get_serial_sequence('todos', 'id') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Existing todos table does not match the expected todo schema';
  END IF;
END $$;

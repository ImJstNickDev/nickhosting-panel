CREATE TABLE satisfactory_world_annotations (
  server_id uuid NOT NULL REFERENCES managed_servers(id) ON DELETE CASCADE,
  session_name text NOT NULL CHECK (char_length(session_name) BETWEEN 1 AND 4096),
  save_name text NOT NULL CHECK (char_length(save_name) BETWEEN 1 AND 4096),
  session_key text NOT NULL CHECK (session_key = encode(sha256(convert_to(session_name, 'UTF8')), 'hex')),
  save_key text NOT NULL CHECK (save_key = encode(sha256(convert_to(save_name, 'UTF8')), 'hex')),
  pinned boolean NOT NULL,
  note text NOT NULL CHECK (char_length(note) <= 500),
  revision uuid NOT NULL,
  PRIMARY KEY (server_id,session_key,save_key)
);

CREATE TABLE satisfactory_world_mod_snapshots (
  server_id uuid NOT NULL REFERENCES managed_servers(id) ON DELETE CASCADE,
  session_name text NOT NULL CHECK (char_length(session_name) BETWEEN 1 AND 4096),
  session_key text NOT NULL CHECK (session_key = encode(sha256(convert_to(session_name, 'UTF8')), 'hex')),
  profile jsonb NOT NULL,
  revision uuid NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (server_id,session_key)
);

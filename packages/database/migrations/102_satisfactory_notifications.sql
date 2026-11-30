-- A row opts this user and server into Activity notifications. Removing it also clears the cursor.
CREATE TABLE satisfactory_notification_preferences (
  server_id uuid NOT NULL REFERENCES managed_servers(id) ON DELETE CASCADE,
  actor_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  subject_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  support_scope text NOT NULL,
  last_event_id bigint NOT NULL CHECK (last_event_id >= 0),
  PRIMARY KEY (server_id, actor_id, subject_id, support_scope)
);

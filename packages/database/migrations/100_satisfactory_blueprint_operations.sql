-- Metadata-only receipts for bounded, two-member Fileman operations. No binary game files are stored here.
CREATE TABLE satisfactory_blueprint_operations (
  server_id uuid NOT NULL REFERENCES managed_servers(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  actor_scope text NOT NULL CHECK (length(actor_scope) = 64),
  command jsonb NOT NULL CHECK (jsonb_typeof(command) = 'object'),
  binding text NOT NULL CHECK (length(binding) = 64),
  journal jsonb NOT NULL CHECK (jsonb_typeof(journal) = 'object'),
  state text NOT NULL CHECK (state IN ('running','reverting','committed','completed','reverted')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(server_id, operation_id)
);
CREATE INDEX satisfactory_blueprint_operations_pending ON satisfactory_blueprint_operations(server_id)
  WHERE state IN ('running','reverting','committed');

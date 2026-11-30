import type { ColumnType, Generated } from 'kysely';

type Json = ColumnType<unknown, string, string>;
export interface SatisfactoryModTables {
  satisfactory_notification_preferences: {
    server_id: string;
    actor_id: string;
    subject_id: string;
    support_scope: string;
    last_event_id: string;
  };
  satisfactory_blueprint_operations: {
    server_id: string;
    operation_id: string;
    actor_scope: string;
    command: Json;
    binding: string;
    journal: Json;
    state: 'running' | 'reverting' | 'committed' | 'completed' | 'reverted';
    updated_at: Generated<Date>;
  };
  satisfactory_world_mod_snapshots: {
    server_id: string;
    session_name: string;
    session_key: string;
    profile: Json;
    revision: string;
    observed_at: Generated<Date>;
  };
  satisfactory_world_annotations: {
    server_id: string;
    session_name: string;
    save_name: string;
    session_key: string;
    save_key: string;
    pinned: boolean;
    note: string;
    revision: string;
  };
  satisfactory_save_retention: {
    server_id: string;
    session_name: string;
    session_key: string;
    keep_count: number;
    updated_at: Generated<Date>;
  };
  satisfactory_safety_saves: {
    server_id: string;
    save_name: string;
    session_name: string;
    job_id: string;
    path: string;
    sha256: string;
    size: ColumnType<string, number, number>;
    modified_at: string;
    created_at: Generated<Date>;
    deleted_at: Date | null;
  };
  satisfactory_mod_states: {
    server_id: string;
    selection: Json;
    files: Json;
    lock: Json;
    updated_at: Generated<Date>;
    revision: Generated<number>;
    vanilla: Generated<boolean>;
    active_profile_id: string | null;
    external_mode: Generated<boolean>;
    external_previous_intent: string | null;
    inventory_fingerprint: string | null;
    recovery: Json | null;
  };
  satisfactory_mod_profiles: {
    id: string;
    server_id: string;
    name: string;
    selection: Json;
    vanilla: Generated<boolean>;
    required_targets: Json;
    created_at: Generated<Date>;
    updated_at: Generated<Date>;
  };
  satisfactory_mod_plans: {
    id: string;
    server_id: string;
    job_id: string | null;
    revision: number;
    status: Generated<'pending' | 'ready' | 'applied' | 'failed'>;
    selection: Json;
    vanilla: Generated<boolean>;
    profile_id: string | null;
    lock: Json | null;
    files: Json | null;
    changes: Json | null;
    inventory_fingerprint: string | null;
    game_version: number | null;
    created_at: Generated<Date>;
    expires_at: Generated<Date>;
  };
}

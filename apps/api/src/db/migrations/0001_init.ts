// First schema. Written by hand for MariaDB 10.6+ (Hostinger shared hosting) and MySQL 8:
// no JSON column type, no expression defaults, utf8mb4, InnoDB with foreign keys.
// Each statement ends with ";" at the end of a line (the migrator splits on that).
export default `
CREATE TABLE IF NOT EXISTS users (
  id varchar(32) NOT NULL,
  email varchar(254) NOT NULL,
  pw_hash varchar(255) NULL,
  plan varchar(16) NOT NULL DEFAULT 'free',
  is_guest tinyint(1) NOT NULL DEFAULT 0,
  role varchar(16) NOT NULL DEFAULT 'user',
  name varchar(80) NULL,
  goal varchar(16) NULL,
  email_verified tinyint(1) NOT NULL DEFAULT 0,
  verify_hash char(64) NULL,
  verify_expires datetime(3) NULL,
  verify_sent_at datetime(3) NULL,
  reset_hash char(64) NULL,
  reset_expires datetime(3) NULL,
  reset_sent_at datetime(3) NULL,
  created_at datetime(3) NOT NULL,
  onboarded_at datetime(3) NULL,
  last_login_at datetime(3) NULL,
  created_ip varchar(64) NULL,
  last_ip varchar(64) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY users_email (email),
  KEY users_verify_hash (verify_hash),
  KEY users_reset_hash (reset_hash),
  KEY users_guest_ip (is_guest, created_ip, created_at),
  KEY users_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash char(64) NOT NULL,
  user_id varchar(32) NOT NULL,
  created_at datetime(3) NOT NULL,
  expires_at datetime(3) NOT NULL,
  PRIMARY KEY (token_hash),
  KEY sessions_user (user_id),
  CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS missions (
  id varchar(32) NOT NULL,
  owner varchar(32) NOT NULL,
  type varchar(32) NOT NULL,
  status varchar(32) NOT NULL,
  input longtext NOT NULL,
  failure_reason text NULL,
  question longtext NULL,
  created_at datetime(3) NOT NULL,
  updated_at datetime(3) NOT NULL,
  started_at datetime(3) NULL,
  PRIMARY KEY (id),
  KEY missions_owner_created (owner, created_at),
  KEY missions_owner_started (owner, started_at),
  KEY missions_status (status),
  CONSTRAINT missions_owner_fk FOREIGN KEY (owner) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS events (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  mission_id varchar(32) NOT NULL,
  type varchar(64) NOT NULL,
  at datetime(3) NOT NULL,
  payload longtext NOT NULL,
  PRIMARY KEY (id),
  KEY events_mission (mission_id, id),
  CONSTRAINT events_mission_fk FOREIGN KEY (mission_id) REFERENCES missions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS evidence (
  seq bigint unsigned NOT NULL AUTO_INCREMENT,
  mission_id varchar(32) NOT NULL,
  id varchar(64) NOT NULL,
  data longtext NOT NULL,
  PRIMARY KEY (seq),
  UNIQUE KEY evidence_mission_id (mission_id, id),
  CONSTRAINT evidence_mission_fk FOREIGN KEY (mission_id) REFERENCES missions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reports (
  mission_id varchar(32) NOT NULL,
  content longtext NOT NULL,
  validation longtext NOT NULL,
  created_at datetime(3) NOT NULL,
  PRIMARY KEY (mission_id),
  CONSTRAINT reports_mission_fk FOREIGN KEY (mission_id) REFERENCES missions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_log (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  at datetime(3) NOT NULL,
  actor_id varchar(32) NULL,
  actor_email varchar(254) NULL,
  action varchar(64) NOT NULL,
  target_id varchar(32) NULL,
  target_email varchar(254) NULL,
  detail longtext NULL,
  ip varchar(64) NULL,
  PRIMARY KEY (id),
  KEY audit_action (action),
  KEY audit_at (at),
  KEY audit_actor (actor_id),
  KEY audit_target (target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS error_log (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  at datetime(3) NOT NULL,
  source varchar(32) NOT NULL,
  mission_id varchar(32) NULL,
  user_id varchar(32) NULL,
  message varchar(500) NOT NULL,
  PRIMARY KEY (id),
  KEY error_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ip_blocks (
  ip varchar(64) NOT NULL,
  reason varchar(200) NULL,
  created_at datetime(3) NOT NULL,
  created_by varchar(254) NULL,
  PRIMARY KEY (ip)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS uploads (
  id varchar(32) NOT NULL,
  owner varchar(32) NOT NULL,
  path varchar(512) NOT NULL,
  mime varchar(32) NOT NULL,
  bytes int unsigned NOT NULL,
  sha256 char(64) NOT NULL,
  created_at datetime(3) NOT NULL,
  expires_at datetime(3) NOT NULL,
  PRIMARY KEY (id),
  KEY uploads_owner (owner),
  KEY uploads_expires (expires_at),
  CONSTRAINT uploads_owner_fk FOREIGN KEY (owner) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

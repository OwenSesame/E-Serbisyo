CREATE TABLE IF NOT EXISTS auth_sessions (
    session_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    account_role ENUM('Resident','Staff','Admin') NOT NULL,
    account_id INT NOT NULL,
    last_activity DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    expires_at DATETIME(3) NOT NULL,
    INDEX account_sessions (account_role, account_id),
    INDEX expired_sessions (expires_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS auth_limits (
    key_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    state_json TEXT NOT NULL,
    expires_ms BIGINT NOT NULL,
    INDEX expired_limits (expires_ms)
) ENGINE=InnoDB;

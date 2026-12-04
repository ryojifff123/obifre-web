CREATE TABLE IF NOT EXISTS briefing_scripts (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    plan_source_id VARCHAR(191) NOT NULL,
    team_snapshot VARCHAR(255) NOT NULL,
    payload JSON NOT NULL,
    saved_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX briefing_plan_history (plan_source_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

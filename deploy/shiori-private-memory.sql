CREATE TABLE IF NOT EXISTS shiori_private_memory (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    member_id VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    question TEXT NOT NULL,
    reply TEXT NOT NULL,
    correction TINYINT(1) NOT NULL DEFAULT 0,
    category VARCHAR(32) CHARACTER SET ascii NOT NULL DEFAULT 'chat',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY shiori_private_member_time (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

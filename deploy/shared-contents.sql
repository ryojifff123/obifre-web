CREATE TABLE IF NOT EXISTS obifre_contents (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  kind ENUM('pdf','image','url') NOT NULL,
  title VARCHAR(180) NOT NULL,
  author VARCHAR(120) NOT NULL,
  genre VARCHAR(100) NOT NULL,
  description TEXT NOT NULL,
  external_url VARCHAR(2048) NULL,
  mime VARCHAR(32) NULL,
  file_data MEDIUMBLOB NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX contents_created (created_at, id)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS obifre_content_links (
  content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  target_type ENUM('reflection','sharing','mtg') NOT NULL,
  target_id VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (content_id, target_type, target_id),
  INDEX content_links_target (target_type, target_id),
  CONSTRAINT content_links_content_fk FOREIGN KEY (content_id) REFERENCES obifre_contents(id) ON DELETE CASCADE
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4;

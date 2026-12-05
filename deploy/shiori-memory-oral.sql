CREATE TABLE IF NOT EXISTS shiori_documents (
 id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 title VARCHAR(200) NOT NULL, category VARCHAR(100) NOT NULL,
 filename VARCHAR(255) NOT NULL, kind VARCHAR(10) NOT NULL,
 original MEDIUMBLOB NOT NULL, digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 pages_expected INT UNSIGNED NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY shiori_document_digest (digest)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shiori_document_pages (
 document_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 page_number INT UNSIGNED NOT NULL, extracted MEDIUMTEXT NOT NULL,
 checked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (document_id,page_number),
 CONSTRAINT shiori_document_page_owner FOREIGN KEY(document_id) REFERENCES shiori_documents(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shiori_oral_results (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 document_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 page_number INT UNSIGNED NOT NULL, category VARCHAR(100) NOT NULL,
 feedback TEXT NOT NULL, outcome ENUM('review','recorded') NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 KEY shiori_oral_reviews(outcome,document_id,page_number,id),
 CONSTRAINT shiori_oral_document_owner FOREIGN KEY(document_id) REFERENCES shiori_documents(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shiori_synced_pages (
 source_type ENUM('library','share') NOT NULL,
 source_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 page_number INT UNSIGNED NOT NULL,
 title VARCHAR(200) NOT NULL,
 digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 extracted MEDIUMTEXT NOT NULL,
 checked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (source_type,source_id,page_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

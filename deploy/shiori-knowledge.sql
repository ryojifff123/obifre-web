CREATE TABLE IF NOT EXISTS shiori_knowledge_pages (
    content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    page_number INT UNSIGNED NOT NULL,
    source_sha CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (content_id,page_number),
    CONSTRAINT shiori_pdf_content_fk FOREIGN KEY (content_id) REFERENCES obifre_contents(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shiori_ai_usage (
    usage_date DATE NOT NULL,
    scope_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    requests INT UNSIGNED NOT NULL DEFAULT 0,
    reserved_tokens BIGINT UNSIGNED NOT NULL DEFAULT 0,
    prompt_tokens BIGINT UNSIGNED NOT NULL DEFAULT 0,
    completion_tokens BIGINT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (usage_date,scope_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

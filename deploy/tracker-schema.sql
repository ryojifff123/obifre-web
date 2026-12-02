CREATE TABLE IF NOT EXISTS tracker_positions (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 registration VARCHAR(12) NOT NULL,
 observed_at DATETIME(3) NOT NULL,
 latitude DOUBLE NOT NULL,
 longitude DOUBLE NOT NULL,
 altitude_ft DOUBLE NULL,
 ground_speed_kt DOUBLE NULL,
 UNIQUE KEY tracker_observation (registration, observed_at),
 KEY tracker_time (observed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

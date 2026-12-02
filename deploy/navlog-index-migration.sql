-- OBIFRE NAV LOG sync index migration
-- Confirm there are no duplicate source IDs before applying:
-- SELECT source_id, COUNT(*) AS copies
-- FROM navlog_plans
-- GROUP BY source_id
-- HAVING COUNT(*) > 1;
--
-- If the query above returns no rows, apply these indexes once.
-- The current exported database snapshot contains zero navlog_plans rows.
ALTER TABLE navlog_plans
  ADD UNIQUE KEY uq_navlog_plans_source_id (source_id(191)),
  ADD KEY idx_navlog_status_date (status(32), training_date);

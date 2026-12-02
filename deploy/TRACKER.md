# Tracker cutover
1. Back up the existing Supabase flight_positions table as CSV and the production MySQL database. Identify and retain the existing collection scheduler until cutover.
2. Apply tracker-schema.sql to the target MySQL database. Import CSV rows by matching registration, observed_at (convert to UTC), latitude, longitude, altitude_ft, ground_speed_kt. Preserve the source backup and compare counts and per-day coverage before retiring the old store.
3. Add flyitaly_api_key to the private OBIFRE PHP config; never place the key in the public directory.
4. Deploy tracker/index.html and api/tracker*.php to the test web root. Test authentication, live, history, multiple-aircraft playback and date boundaries.
5. Keep tracker-collect.php outside the public root. Configure a one-minute cron using the installed PHP CLI and environment variables OBIFRE_CONFIG_PATH and OBIFRE_PUBLIC_ROOT pointing to the appropriate private config and web root. Verify new observations and compare with old collector.
6. After test approval, deploy the same files and updated index.html to production, verify web and app compatibility, and confirm no other clients or jobs depend on Netlify/Supabase before removing them.

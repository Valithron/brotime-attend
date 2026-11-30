-- Cache Gemini turnout forecasts by attendance-state fingerprint + proposed setup,
-- and enforce a server-side daily cap on fresh Gemini API calls.

CREATE TABLE IF NOT EXISTS forecast_cache (
  cache_key TEXT PRIMARY KEY,
  proposal_day TEXT NOT NULL,
  proposal_activity TEXT NOT NULL,
  proposal_location TEXT NOT NULL,
  state_fingerprint TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS ai_daily_usage (
  usage_date TEXT PRIMARY KEY,
  call_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

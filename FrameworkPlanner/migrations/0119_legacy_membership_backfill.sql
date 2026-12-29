-- Item 1 (Dec 29, 2026): legacy membership backfill. Fail-closed switcher
-- must not empty legacy non-admins. Evidence-based only: program creators
-- own their program; users with NO memberships get 'wholesaling' (the
-- legacy default every pre-program record carries) — never all programs.
-- Idempotent.
INSERT INTO program_members (program_slug, user_id, team_id, role)
SELECT slug, created_by, team_id, 'owner' FROM programs WHERE created_by IS NOT NULL
ON CONFLICT (program_slug, user_id) DO NOTHING;
INSERT INTO program_members (program_slug, user_id, role)
SELECT 'wholesaling', u.id, 'member' FROM users u
WHERE NOT EXISTS (SELECT 1 FROM program_members pm WHERE pm.user_id = u.id)
ON CONFLICT (program_slug, user_id) DO NOTHING;

-- SPACE_OWN_VAULTS now gives every Space its own vault in code, so the trigger that added an
-- override row for each new membership goes. Rows it and the backfill added stay: each only
-- marks a Space vault the member already uses.
DROP TRIGGER IF EXISTS space_member_own_vault ON "space_members";
DROP FUNCTION IF EXISTS space_member_own_vault();

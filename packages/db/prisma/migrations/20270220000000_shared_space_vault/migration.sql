-- One vault per Space shared by its members (SHARED_SPACE_VAULTS). Its items are the vault rows
-- of the Space's keeper, so every member of the Space may read and write those rows, their
-- limits and their chosen bots. A Space without a keeper shares nothing.
ALTER TABLE "spaces" ADD COLUMN "vaultKeeperId" TEXT;

CREATE FUNCTION app_shared_space_vault(owner_id text, space_id text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT space_id = NULLIF(current_setting('app.space_id', true), '')
      AND EXISTS (
        SELECT 1 FROM public.spaces s
        WHERE s.id = space_id AND s."vaultKeeperId" = owner_id
      )
      AND EXISTS (
        SELECT 1 FROM public.space_members m
        WHERE m."spaceId" = space_id
          AND m."userId" = NULLIF(current_setting('app.user_id', true), '')
      )
  $$;
REVOKE EXECUTE ON FUNCTION app_shared_space_vault(text, text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakazo_app') THEN
    GRANT EXECUTE ON FUNCTION app_shared_space_vault(text, text) TO rakazo_app;
  END IF;
END $$;

CREATE POLICY vault_credentials_shared_space ON "vault_credentials"
  USING ("spaceId" IS NOT NULL AND app_shared_space_vault("userId", "spaceId"));
CREATE POLICY vault_credential_limits_shared_space ON "vault_credential_limits"
  USING (app_shared_space_vault("userId", "spaceId"));
CREATE POLICY vault_credential_bots_shared_space ON "vault_credential_bots"
  USING (app_shared_space_vault("userId", "spaceId"));

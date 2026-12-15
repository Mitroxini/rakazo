-- Every Space keeps its own vault for each member, so credentials saved for one Space never
-- reach bots in another. An override row with setting 'credentials' makes the Space use its own
-- (initially empty) vault; this adds one for every membership now and for every new one.
INSERT INTO "space_setting_overrides" ("spaceId", "userId", "setting")
SELECT "spaceId", "userId", 'credentials' FROM "space_members"
ON CONFLICT DO NOTHING;

CREATE FUNCTION space_member_own_vault() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.space_setting_overrides ("spaceId", "userId", "setting")
  VALUES (NEW."spaceId", NEW."userId", 'credentials')
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER space_member_own_vault AFTER INSERT ON "space_members"
  FOR EACH ROW EXECUTE FUNCTION space_member_own_vault();

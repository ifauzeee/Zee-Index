-- Nothing reads the Google sign-in tokens, and new sign-ins no longer store
-- them (auth.ts). Remove the ones saved before that.
UPDATE "Account"
SET "access_token" = NULL, "refresh_token" = NULL, "id_token" = NULL
WHERE "provider" = 'google';

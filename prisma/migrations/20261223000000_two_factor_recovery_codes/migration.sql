-- AlterTable: one-time 2FA recovery codes, stored as SHA-256 hashes
ALTER TABLE "User" ADD COLUMN "twoFactorRecoveryCodes" TEXT[] DEFAULT ARRAY[]::TEXT[];

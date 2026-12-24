-- Citizen role & private profile fields + SOS ownership column
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'CITIZEN';

ALTER TABLE incidents ADD COLUMN IF NOT EXISTS "citizenUserId" TEXT;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS "fullName" TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS "bloodGroup" TEXT,
  ADD COLUMN IF NOT EXISTS "emergencyContact" TEXT,
  ADD COLUMN IF NOT EXISTS "abhaId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_incidents_citizen_user ON incidents ("citizenUserId") WHERE "citizenUserId" IS NOT NULL;

-- Add alsRequired column to emergencyIncident table (Stage 2A)
ALTER TABLE "incidents"
ADD COLUMN IF NOT EXISTS "alsRequired" BOOLEAN NOT NULL DEFAULT false;

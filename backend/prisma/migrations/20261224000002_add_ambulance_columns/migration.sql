-- Create AmbulanceFleetTier enum if missing (fresh cloud deployments)
DO $$
BEGIN
    CREATE TYPE "AmbulanceFleetTier" AS ENUM ('ALS', 'BLS');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- Add missing columns to ambulances table (Stage 2A: fleet tier and equipment flags)
ALTER TABLE "ambulances"
ADD COLUMN IF NOT EXISTS "fleetTier" "AmbulanceFleetTier" NOT NULL DEFAULT 'BLS';

ALTER TABLE "ambulances"
ADD COLUMN IF NOT EXISTS "hasVentilator" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ambulances"
ADD COLUMN IF NOT EXISTS "hasDefibrillator" BOOLEAN NOT NULL DEFAULT false;

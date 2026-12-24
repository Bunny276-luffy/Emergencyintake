-- Stage 2A: deduplication anchors, atomic bed holds, clinical observations, media,
-- offline sync queue, SBAR handoffs and pre-authorizations.

-- ---------------------------------------------------------------------------
-- SOSAnchor: spatio-temporal dedup anchors (200m / 10-min window)
-- ---------------------------------------------------------------------------
CREATE TABLE "sos_anchors" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "incidentId" TEXT NOT NULL REFERENCES "incidents"("id") ON DELETE CASCADE,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "cellKey" TEXT NOT NULL,
    "anchoredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "duplicateOfId" TEXT,
    "witnessCount" INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX "idx_sos_anchors_cell" ON "sos_anchors" ("cellKey");
CREATE INDEX "idx_sos_anchors_anchored" ON "sos_anchors" ("anchoredAt");
CREATE INDEX "idx_sos_anchors_incident" ON "sos_anchors" ("incidentId");

-- ---------------------------------------------------------------------------
-- BedHold: 20-minute TTL atomic bed locks
-- ---------------------------------------------------------------------------
CREATE TABLE "bed_holds" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "incidentId" TEXT NOT NULL REFERENCES "incidents"("id") ON DELETE CASCADE,
    "hospitalId" TEXT NOT NULL REFERENCES "hospitals"("id") ON DELETE CASCADE,
    "bedType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "idx_bed_holds_hospital_status" ON "bed_holds" ("hospitalId", "status", "expiresAt");
CREATE INDEX "idx_bed_holds_incident" ON "bed_holds" ("incidentId");
CREATE INDEX "idx_bed_holds_expires" ON "bed_holds" ("expiresAt");

-- ---------------------------------------------------------------------------
-- ClinicalVitalsObservation: deterministic NEWS2 / shock index safety floor
-- ---------------------------------------------------------------------------
CREATE TABLE "clinical_vitals" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "incidentId" TEXT NOT NULL REFERENCES "incidents"("id") ON DELETE CASCADE,
    "source" TEXT NOT NULL,
    "vitals" JSONB NOT NULL,
    "news2" INTEGER,
    "shockIndex" DOUBLE PRECISION,
    "floorTier" TEXT,
    "alsRequired" BOOLEAN NOT NULL DEFAULT false,
    "modelVersion" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "idx_clinical_vitals_incident" ON "clinical_vitals" ("incidentId", "observedAt");

-- ---------------------------------------------------------------------------
-- MediaAsset
-- ---------------------------------------------------------------------------
CREATE TABLE "media_assets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "incidentId" TEXT NOT NULL REFERENCES "incidents"("id") ON DELETE CASCADE,
    "kind" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "blurScore" DOUBLE PRECISION,
    "urgencyBoost" INTEGER NOT NULL DEFAULT 0,
    "findingsJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "idx_media_assets_incident" ON "media_assets" ("incidentId");

-- ---------------------------------------------------------------------------
-- OfflineSyncQueue
-- ---------------------------------------------------------------------------
CREATE TABLE "offline_sync_queue" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "deviceId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL UNIQUE,
    "entity" TEXT NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "checksum" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "syncedAt" TIMESTAMP(3)
);

CREATE INDEX "idx_offline_sync_queue_status" ON "offline_sync_queue" ("status", "createdAt");

-- ---------------------------------------------------------------------------
-- SBARHandoff: hash-chained structured handoff
-- ---------------------------------------------------------------------------
CREATE TABLE "sbar_handoffs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "incidentId" TEXT NOT NULL REFERENCES "incidents"("id") ON DELETE CASCADE,
    "paramedicId" TEXT NOT NULL REFERENCES "paramedics"("id") ON DELETE CASCADE,
    "hospitalId" TEXT NOT NULL REFERENCES "hospitals"("id") ON DELETE CASCADE,
    "contentJson" JSONB NOT NULL,
    "sha256" TEXT NOT NULL,
    "prevHash" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "idx_sbar_handoffs_incident" ON "sbar_handoffs" ("incidentId");

-- ---------------------------------------------------------------------------
-- PreAuthorization
-- ---------------------------------------------------------------------------
CREATE TABLE "pre_authorizations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "incidentId" TEXT NOT NULL REFERENCES "incidents"("id") ON DELETE CASCADE,
    "scheme" TEXT NOT NULL,
    "referenceNumber" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "idx_pre_authorizations_incident" ON "pre_authorizations" ("incidentId");
CREATE TABLE "SamlTransientState" (
    "key" VARCHAR(200) NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SamlTransientState_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "SamlTransientState_expiresAt_idx" ON "SamlTransientState"("expiresAt");

CREATE TABLE "client_invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "therapist_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "redeemed_at" TIMESTAMPTZ(6),
    "redeemed_by_id" TEXT,
    CONSTRAINT "client_invitations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "client_invitations_therapist_id_fkey" FOREIGN KEY ("therapist_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "client_invitations_redeemed_by_id_fkey" FOREIGN KEY ("redeemed_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "client_invitations_redemption_check" CHECK (("redeemed_at" IS NULL) = ("redeemed_by_id" IS NULL) AND ("redeemed_at" IS NULL OR "revoked_at" IS NULL))
);

CREATE UNIQUE INDEX "client_invitations_code_hash_key" ON "client_invitations"("code_hash");
CREATE INDEX "client_invitations_therapist_created_idx" ON "client_invitations"("therapist_id", "created_at");

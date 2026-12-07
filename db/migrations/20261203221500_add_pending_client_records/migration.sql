ALTER TABLE "client_invitations"
    ALTER COLUMN "code_hash" DROP NOT NULL,
    ALTER COLUMN "expires_at" DROP NOT NULL,
    ADD CONSTRAINT "client_invitations_issuance_check" CHECK (
        ("code_hash" IS NULL) = ("expires_at" IS NULL)
        AND ("redeemed_at" IS NULL OR "code_hash" IS NOT NULL)
    );

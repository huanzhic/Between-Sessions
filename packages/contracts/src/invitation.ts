import { z } from "zod";
import { Id, Instant, PersonRef } from "./common.js";

export const InvitationCode = z.string().max(64)
  .transform((value) => value.replace(/[\s-]/g, "").toUpperCase())
  .pipe(z.string().regex(/^[2-9A-HJ-NP-Z]{16}$/));

export const CreateInvitationRequest = z.strictObject({ label: z.string().trim().min(1).max(100) });
export const UseInvitationRequest = z.strictObject({ code: InvitationCode });

export const InvitationView = z.strictObject({
  id: Id,
  label: z.string(),
  status: z.enum(["draft", "pending", "connected", "disconnected", "expired", "revoked"]),
  expiresAt: Instant.nullable(),
  client: PersonRef.nullable(),
});

export const IssuedInvitation = z.strictObject({
  invitation: InvitationView.extend({ expiresAt: Instant }), code: InvitationCode,
});
export const InvitationList = z.strictObject({ items: z.array(InvitationView) });
export const InvitationPreview = z.strictObject({ therapist: PersonRef });
export const ClientConnections = z.strictObject({ therapists: z.array(PersonRef) });

export type InvitationView = z.infer<typeof InvitationView>;
export type IssuedInvitation = z.infer<typeof IssuedInvitation>;

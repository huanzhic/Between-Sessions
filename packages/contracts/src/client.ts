import { z } from "zod";
import { PersonRef, page } from "./common.js";

// A therapist's linked clients: IDs and display names only, no reflection aggregates.
export const ClientPage = page(PersonRef);

export type ClientPage = z.infer<typeof ClientPage>;

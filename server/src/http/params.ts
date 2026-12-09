import { z } from "zod";

/** Path param that must be a positive safe integer; parsed to a number. */
export const positiveId = z
  .string()
  .regex(/^[1-9]\d*$/, "must be a positive integer")
  .transform(Number)
  .refine(Number.isSafeInteger, "must be a positive integer");

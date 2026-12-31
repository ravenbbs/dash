import { z } from "zod";

export const MAX_MESSAGE = 2000;

export const SendMessageValidator = z.object({
  fileId: z.string().min(1).max(64),
  message: z.string().trim().min(1).max(MAX_MESSAGE),
});

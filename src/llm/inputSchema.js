import { z } from "zod";

export const inputSchema = z.object({
  candidate: z.string().min(1).max(5000),
});
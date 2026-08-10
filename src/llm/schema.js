import { z } from "zod";

export const outputSchema = z.object({
    candidate_summary: z.string(),
    skills: z.array(z.string()),
    production_experience: z.array(z.string()),
    role_fit: z.string(),
    confidence: z.number().min(0).max(1),

})
import express from "express";
import { inputSchema } from "./src/llm/inputSchema.js";
import { outputSchema } from "./src/llm/schema.js";

const app = express();

app.use(express.json());

app.post("/evaluate", (req, res) => {
  const result = inputSchema.safeParse(req.body);

  if (!result.success) {
    const issue = result.error.issues[0];

    return res.status(400).json({
      message: `${issue.path[0]}: ${issue.message}`,
    });
  }

 if (process.env.LLM_STUB === "1") {
  const stubOutput = {
    candidate_summary:
      "Software developer with web and Android development experience.",
    relevant_skills: ["Web Development", "Android Development"],
    production_experience: [
      "Has built and shipped production-level work."
    ],
    role_fit:
      "The candidate matches the main web and Android development requirements.",
    confidence: 0.85,
  };

  const validatedOutput = outputSchema.parse(stubOutput);

  return res.json(validatedOutput);
}
});

app.listen(3000, () => {
  console.log("Server running on port 3000");
});
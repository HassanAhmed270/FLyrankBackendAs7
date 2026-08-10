import express from "express";
import { inputSchema } from "./src/llm/inputSchema.js";
import { outputSchema } from "./src/llm/schema.js";
import { systemPrompt } from "./src/llm/prompt.js";
import { client } from "./src/llm/client.js";
import { parseModelOutput } from "./src/llm/parseOutput.js";
import { quarantineFailure } from "./src/llm/qurantine.js"

const app = express();

app.use(express.json());

app.post("/evaluate", async (req, res) => {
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
        "The candidate matches the web and Android development requirements.",
      confidence: 0.85,
    };

    const validatedOutput = outputSchema.safeParse(stubOutput);

    if (!validatedOutput.success) {
      return res.status(500).json({
        message: "Internal stub output does not match the schema.",
      });
    }

    return res.json(validatedOutput.data);
  }

  let rawOutput = "";

  try {
    console.log("Calling model...");

    const response = await client.chat.completions.create(
      {
        model: process.env.LLM_MODEL,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content: systemPrompt,
          },
          {
            role: "user",
            content: JSON.stringify(result.data),
          },
        ],
      },
      {
        timeout: 30000,
      }
    );

    rawOutput = response.choices[0].message.content ?? "";

    console.log("Model responded.");
  } catch (error) {
    console.error("Model call failed:", error.message);

    return res.status(502).json({
      message: "LLM provider request failed.",
    });
  }

  // First attempt: parse and validate
  try {
    const parsedOutput = parseModelOutput(rawOutput);
    const validation = outputSchema.safeParse(parsedOutput);

    if (validation.success) {
      return res.json(validation.data);
    }

    throw new Error(validation.error.message);
  } catch (firstError) {
    console.log("First model output rejected. Attempting repair...");

    // Repair attempt
    try {
      const repairResponse = await client.chat.completions.create(
        {
          model: process.env.LLM_MODEL,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content: systemPrompt,
            },
            {
              role: "user",
              content: JSON.stringify(result.data),
            },
            {
              role: "assistant",
              content: rawOutput,
            },
            {
              role: "user",
              content:
                `Your previous answer was rejected for this reason: ${firstError.message}. ` +
                "Return only corrected JSON matching the schema.",
            },
          ],
        },
        {
          timeout: 30000,
        }
      );

      const repairedRawOutput =
        repairResponse.choices[0].message.content ?? "";

      const repairedParsedOutput =
        parseModelOutput(repairedRawOutput);

      const repairedValidation =
        outputSchema.safeParse(repairedParsedOutput);

      if (repairedValidation.success) {
        return res.json(repairedValidation.data);
      }

      const secondError = repairedValidation.error.message;

      quarantineFailure({
        input: result.data,
        error: secondError,
        rawOutput: repairedRawOutput,
        promptVersion: "v1",
      });

      return res.status(422).json({
        message: "Model output failed schema validation after repair.",
        error: secondError,
      });
    } catch (secondError) {
      quarantineFailure({
        input: result.data,
        error: secondError.message,
        rawOutput,
        promptVersion: "v1",
      });

      return res.status(422).json({
        message: "Model output could not be parsed or validated after repair.",
        error: secondError.message,
      });
    }
  }
});

app.listen(3000, () => {
  console.log("Server running on port 3000");
});
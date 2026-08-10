import express from "express";
import { inputSchema } from "./src/llm/inputSchema.js";
import { outputSchema } from "./src/llm/schema.js";
import { systemPrompt } from "./src/llm/prompt.js";
import { parseModelOutput } from "./src/llm/parseOutput.js";
import { quarantineFailure } from "./src/llm/quarantine.js";
import { callLLM } from "./src/llm/llmCall.js";
import { logLLMCall } from "./src/llm/callLog.js";

const app = express();

app.use(express.json());

const SAFE_FALLBACK = {
  candidate_summary: "Evaluation is currently unavailable.",
  relevant_skills: [],
  production_experience: [],
  role_fit: "Evaluation is currently unavailable.",
  confidence: 0,
};

app.post("/evaluate", async (req, res) => {
  const result = inputSchema.safeParse(req.body);

  if (!result.success) {
    const issue = result.error.issues[0];

    return res.status(400).json({
      message: `${issue.path[0]}: ${issue.message}`,
    });
  }

  /*
   * Kill switch
   */
  if (process.env.LLM_ENABLED === "false") {
    console.log(
      JSON.stringify({
        type: "llm_disabled",
        model_calls: 0,
      })
    );

    return res.json(SAFE_FALLBACK);
  }

  /*
   * Stub mode
   */
  if (process.env.LLM_STUB === "1") {
    const stubOutput = {
      candidate_summary:
        "Software developer with web and Android development experience.",
      relevant_skills: [
        "Web Development",
        "Android Development",
      ],
      production_experience: [
        "Has built and shipped production-level work.",
      ],
      role_fit:
        "The candidate matches the web and Android development requirements.",
      confidence: 0.85,
    };

    const validatedOutput =
      outputSchema.safeParse(stubOutput);

    if (!validatedOutput.success) {
      return res.status(500).json({
        message:
          "Internal stub output does not match the schema.",
      });
    }

    return res.json(validatedOutput.data);
  }

  const messages = [
    {
      role: "system",
      content: systemPrompt,
    },
    {
      role: "user",
      content: JSON.stringify(result.data),
    },
  ];

  let rawOutput = "";
  let callInfo;

  /*
   * Initial LLM call + retry policy
   */
  try {
    callInfo = await callLLM(messages);

    rawOutput =
      callInfo.response.choices[0].message.content ?? "";

    const usage = callInfo.response.usage;

    logLLMCall({
      promptVersion: "v1",
      model: process.env.LLM_MODEL,
      inputTokens: usage?.prompt_tokens,
      outputTokens: usage?.completion_tokens,
      durationMs: callInfo.durationMs,
      repaired: false,
    });
  } catch (error) {
    const status =
      error?.status ||
      error?.response?.status ||
      null;

    if (
      error?.name === "APIConnectionTimeoutError" ||
      error?.code === "ETIMEDOUT" ||
      error?.code === "ECONNABORTED"
    ) {
      return res.status(504).json({
        message: "LLM request timed out after 30 seconds.",
      });
    }

    if (status === 401) {
      return res.status(401).json({
        message: "LLM authentication failed.",
      });
    }

    if (status === 403) {
      return res.status(403).json({
        message: "LLM request was forbidden.",
      });
    }

    if (status === 400) {
      return res.status(400).json({
        message: "LLM rejected the request.",
      });
    }

    return res.status(502).json({
      message: "LLM provider request failed.",
    });
  }

  /*
   * Parse and validate first response
   */
  try {
    const parsedOutput =
      parseModelOutput(rawOutput);

    const validation =
      outputSchema.safeParse(parsedOutput);

    if (validation.success) {
      return res.json(validation.data);
    }

    /*
     * Repair once
     */
    const repairMessages = [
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
          `Your previous answer was rejected for this reason: ` +
          `${validation.error.message}. ` +
          `Your previous answer was: ${rawOutput}. ` +
          `Return only corrected JSON matching the schema.`,
      },
    ];

    let repairInfo;

    try {
      repairInfo = await callLLM(repairMessages);

      const repairedRawOutput =
        repairInfo.response.choices[0].message.content ?? "";

      const repairUsage = repairInfo.response.usage;

      logLLMCall({
        promptVersion: "v1",
        model: process.env.LLM_MODEL,
        inputTokens: repairUsage?.prompt_tokens,
        outputTokens: repairUsage?.completion_tokens,
        durationMs: repairInfo.durationMs,
        repaired: true,
      });

      const repairedParsedOutput =
        parseModelOutput(repairedRawOutput);

      const repairedValidation =
        outputSchema.safeParse(
          repairedParsedOutput
        );

      if (repairedValidation.success) {
        return res.json(repairedValidation.data);
      }

      quarantineFailure({
        input: result.data,
        error: repairedValidation.error.message,
        rawOutput: repairedRawOutput,
        promptVersion: "v1",
      });

      return res.status(422).json({
        message:
          "Model output failed schema validation after repair.",
        error: repairedValidation.error.message,
      });
    } catch (repairError) {
      quarantineFailure({
        input: result.data,
        error: repairError.message,
        rawOutput,
        promptVersion: "v1",
      });

      return res.status(422).json({
        message:
          "Model output could not be repaired.",
        error: repairError.message,
      });
    }
  } catch (error) {
    /*
     * First parsing failure → repair
     */
    const repairMessages = [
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
          `Your previous answer was rejected for this reason: ` +
          `${error.message}. ` +
          `Your previous answer was: ${rawOutput}. ` +
          `Return only corrected JSON matching the schema.`,
      },
    ];

    try {
      const repairInfo =
        await callLLM(repairMessages);

      const repairedRawOutput =
        repairInfo.response.choices[0].message.content ?? "";

      const repairUsage = repairInfo.response.usage;

      logLLMCall({
        promptVersion: "v1",
        model: process.env.LLM_MODEL,
        inputTokens: repairUsage?.prompt_tokens,
        outputTokens: repairUsage?.completion_tokens,
        durationMs: repairInfo.durationMs,
        repaired: true,
      });

      const repairedParsedOutput =
        parseModelOutput(repairedRawOutput);

      const repairedValidation =
        outputSchema.safeParse(
          repairedParsedOutput
        );

      if (repairedValidation.success) {
        return res.json(repairedValidation.data);
      }

      quarantineFailure({
        input: result.data,
        error: repairedValidation.error.message,
        rawOutput: repairedRawOutput,
        promptVersion: "v1",
      });

      return res.status(422).json({
        message:
          "Model output failed schema validation after repair.",
        error: repairedValidation.error.message,
      });
    } catch (repairError) {
      quarantineFailure({
        input: result.data,
        error: repairError.message,
        rawOutput,
        promptVersion: "v1",
      });

      return res.status(422).json({
        message:
          "Model output could not be parsed or validated after repair.",
        error: repairError.message,
      });
    }
  }
});

app.listen(3000, () => {
  console.log("Server running on port 3000");
});
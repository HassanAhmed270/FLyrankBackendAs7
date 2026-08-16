import { outputSchema } from "./llm/schema.js";
import { systemPrompt } from "./llm/prompt.js";
import { parseModelOutput } from "./llm/parseOutput.js";
import { quarantineFailure } from "./llm/quarantine.js";
import { callLLM } from "./llm/llmCall.js";
import { logLLMCall } from "./llm/callLog.js";

const SAFE_FALLBACK = {
  candidate_summary: "Evaluation is currently unavailable.",
  relevant_skills: [],
  production_experience: [],
  role_fit: "Evaluation is currently unavailable.",
  confidence: 0,
};

export async function evaluateJob(input) {
  if (process.env.TEST_JOB_FAILURE === "1") {
  throw new Error("Simulated job failure for retry testing.");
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

    return SAFE_FALLBACK;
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
      throw new Error(
        "Internal stub output does not match the schema."
      );
    }

    return validatedOutput.data;
  }

  const messages = [
    {
      role: "system",
      content: systemPrompt,
    },
    {
      role: "user",
      content: JSON.stringify(input),
    },
  ];

  let rawOutput = "";
  let callInfo;

  /*
   * Initial LLM call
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
      throw new Error(
        "LLM request timed out after 30 seconds."
      );
    }

    if (status === 401) {
      throw new Error(
        "LLM authentication failed."
      );
    }

    if (status === 403) {
      throw new Error(
        "LLM request was forbidden."
      );
    }

    if (status === 400) {
      throw new Error(
        "LLM rejected the request."
      );
    }

    throw new Error(
      "LLM provider request failed."
    );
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
      return validation.data;
    }

    /*
     * First validation failure → repair once
     */
    return await repairOutput({
      input,
      rawOutput,
      reason: validation.error.message,
    });
  } catch (error) {
    /*
     * First parsing failure → repair once
     */
    return await repairOutput({
      input,
      rawOutput,
      reason: error.message,
    });
  }
}

async function repairOutput({
  input,
  rawOutput,
  reason,
}) {
  const repairMessages = [
    {
      role: "system",
      content: systemPrompt,
    },
    {
      role: "user",
      content: JSON.stringify(input),
    },
    {
      role: "assistant",
      content: rawOutput,
    },
    {
      role: "user",
      content:
        `Your previous answer was rejected for this reason: ` +
        `${reason}. ` +
        `Your previous answer was: ${rawOutput}. ` +
        `Return only corrected JSON matching the schema.`,
    },
  ];

  try {
    const repairInfo =
      await callLLM(repairMessages);

    const repairedRawOutput =
      repairInfo.response.choices[0].message.content ?? "";

    const repairUsage =
      repairInfo.response.usage;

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
      return repairedValidation.data;
    }

    quarantineFailure({
      input,
      error: repairedValidation.error.message,
      rawOutput: repairedRawOutput,
      promptVersion: "v1",
    });

    throw new Error(
      "Model output failed schema validation after repair."
    );
  } catch (repairError) {
    quarantineFailure({
      input,
      error: repairError.message,
      rawOutput,
      promptVersion: "v1",
    });

    throw new Error(
      "Model output could not be parsed or validated after repair."
    );
  }
}
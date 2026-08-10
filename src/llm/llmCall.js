import { client } from "./client.js";

const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const REQUEST_TIMEOUT_MS = 30000;

function getStatusCode(error) {
  return (
    error?.status ||
    error?.response?.status ||
    error?.statusCode ||
    null
  );
}

function isTimeout(error) {
  return (
    error?.name === "APIConnectionTimeoutError" ||
    error?.code === "ETIMEDOUT" ||
    error?.code === "ECONNABORTED"
  );
}

function isRetryable(error) {
  const status = getStatusCode(error);

  if (isTimeout(error)) {
    return true;
  }

  return status === 429 || (status >= 500 && status <= 599);
}

function getRetryAfterMs(error) {
  const retryAfter =
    error?.headers?.get?.("retry-after") ||
    error?.headers?.["retry-after"] ||
    error?.response?.headers?.["retry-after"];

  if (!retryAfter) {
    return null;
  }

  const seconds = Number(retryAfter);

  if (!Number.isNaN(seconds)) {
    return seconds * 1000;
  }

  const retryDate = Date.parse(retryAfter);

  if (!Number.isNaN(retryDate)) {
    return Math.max(0, retryDate - Date.now());
  }

  return null;
}

function getBackoffDelay(attempt) {
  const exponentialDelay =
    BASE_DELAY_MS * Math.pow(2, attempt);

  const jitter = Math.floor(Math.random() * 250);

  return exponentialDelay + jitter;
}

export async function callLLM(messages) {
  let attempt = 0;

  while (true) {
    const startedAt = Date.now();

    try {
      const response = await client.chat.completions.create(
        {
          model: process.env.LLM_MODEL,
          temperature: 0.2,
          messages,
        },
        {
          timeout: REQUEST_TIMEOUT_MS,
          maxRetries: 0,
        }
      );

      const durationMs = Date.now() - startedAt;

      return {
        response,
        durationMs,
        attempt,
        retried: attempt > 0,
      };
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const status = getStatusCode(error);

      console.log(
        JSON.stringify({
          type: "llm_error",
          attempt,
          status,
          duration_ms: durationMs,
          retryable: isRetryable(error),
        })
      );

      if (!isRetryable(error) || attempt >= MAX_RETRIES) {
        throw error;
      }

      const retryAfterMs = getRetryAfterMs(error);

      const delayMs =
        retryAfterMs !== null
          ? retryAfterMs
          : getBackoffDelay(attempt);

      console.log(
        `Retrying LLM call in ${delayMs}ms...`
      );

      await new Promise((resolve) =>
        setTimeout(resolve, delayMs)
      );

      attempt++;
    }
  }
}
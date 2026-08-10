import fs from "fs";
import path from "path";

const logDirectory = path.resolve("logs");
const logFile = path.join(logDirectory, "llm-calls.jsonl");

export function logLLMCall({
  promptVersion,
  model,
  inputTokens,
  outputTokens,
  durationMs,
  repaired,
}) {
  fs.mkdirSync(logDirectory, { recursive: true });

  const entry = {
    timestamp: new Date().toISOString(),
    prompt_version: promptVersion,
    model,
    input_tokens: inputTokens ?? null,
    output_tokens: outputTokens ?? null,
    duration_ms: durationMs,
    repaired,
  };

  fs.appendFileSync(
    logFile,
    JSON.stringify(entry) + "\n",
    "utf-8"
  );
}
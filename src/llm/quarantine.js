import fs from "fs";
import path from "path";

const logDirectory = path.resolve("logs");
const logFile = path.join(logDirectory, "quarantine.jsonl");

export function quarantineFailure({
  input,
  error,
  rawOutput,
  promptVersion,
}) {
  fs.mkdirSync(logDirectory, { recursive: true });

  const entry = {
    timestamp: new Date().toISOString(),
    input,
    error,
    rawOutput,
    promptVersion,
  };

  fs.appendFileSync(
    logFile,
    JSON.stringify(entry) + "\n",
    "utf-8"
  );
}
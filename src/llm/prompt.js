import fs from "fs";
import path from "path";

const promptPath = path.resolve("prompts/v1.md");

export const systemPrompt = fs.readFileSync(promptPath, "utf-8");
console.log(systemPrompt);
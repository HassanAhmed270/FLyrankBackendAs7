import { outputSchema } from "./schema.js";

export function validateModelOutput(parsedOutput) {
  const result = outputSchema.safeParse(parsedOutput);

  if (!result.success) {
    return {
      success: false,
      error: result.error,
    };
  }

  return {
    success: true,
    data: result.data,
  };
}
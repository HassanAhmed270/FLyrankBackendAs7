# Assignment 6

## API Endpoint

### Valid Request

**POST** `/evaluate`

Request body:

```json
{
  "candidate": "I am a software developer with web and Android development experience."
}
```

### Invalid Request

**POST** `/evaluate`

Request body:

```json
{}
```

Expected response:

```json
{
  "message": "candidate: Required"
}
```

## Testing with curl

### Valid request

```bash
curl -X POST http://localhost:3000/evaluate \
  -H "Content-Type: application/json" \
  -d '{"candidate":"I am a software developer with web and Android development experience."}'
```

### Invalid request

```bash
curl -X POST http://localhost:3000/evaluate \
  -H "Content-Type: application/json" \
  -d '{}'
```

## Running the API

Start the server with:

```bash
node --env-file=.env index.js
```

When `LLM_STUB=1`, the endpoint skips the model and returns a hard-coded response.

When `LLM_STUB` is unset or set to `0`, the endpoint sends the request to the configured LLM provider.

## Stage 2 Observations

Three real inputs were tested against the v1 prompt.

### Observations

* The model consistently returned the requested five-field JSON structure across all three inputs.
* It correctly identified relevant skills when they were explicitly provided, such as Web Development, Android Development, and Java.
* It did not invent production-level experience when the candidate information did not clearly provide it.
* For ambiguous or incomplete candidate information, the model used a lower confidence value of `0.3` and stated that there was not enough information to determine a strong role fit.
* The model followed the instruction to avoid guessing when important information was missing.
* The model's JSON was returned as text inside the `result` field rather than as a directly parsed JSON object. This is acceptable for the current Stage 2 requirement because the instructions say to return whatever text comes back from the model. The output can be parsed and validated in a later stage.

### LLM Retry Policy

The OpenAI SDK automatic retries are disabled (`maxRetries: 0`). The application uses its own retry policy for timeouts, HTTP 429, and HTTP 5xx errors, with exponential backoff and jitter. HTTP 400, 401, and 403 errors are never retried.

## Stage 4 Reliability

### Timeout

LLM requests use a 30-second timeout. A timeout returns HTTP 504 instead of leaving the HTTP connection open indefinitely.

### Retry Policy

The OpenAI SDK automatic retries are disabled (`maxRetries: 0`). The application uses its own retry policy for timeouts, HTTP 429, and HTTP 5xx errors, with exponential backoff and jitter. HTTP 400, 401, and 403 errors are never retried.

### LLM Call Logging

Each model call is logged as a structured JSON line containing:

- prompt version
- model
- input tokens
- output tokens
- duration in milliseconds
- whether the call was a repair attempt

The call log is stored locally in `logs/llm-calls.jsonl` and is excluded from Git.

### Kill Switch

Setting:

```env
LLM_ENABLED=false
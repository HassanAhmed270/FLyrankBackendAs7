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

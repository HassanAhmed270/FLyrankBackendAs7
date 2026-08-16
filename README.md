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

---

# Stage 2 Observations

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

---

# Stage 4 Reliability

## Timeout

LLM requests use a 30-second timeout. A timeout returns HTTP 504 instead of leaving the HTTP connection open indefinitely.

## Retry Policy

The OpenAI SDK automatic retries are disabled (`maxRetries: 0`). The application uses its own retry policy for timeouts, HTTP 429, and HTTP 5xx errors, with exponential backoff and jitter. HTTP 400, 401, and 403 errors are never retried.

## LLM Call Logging

Each model call is logged as a structured JSON line containing:

- prompt version
- model
- input tokens
- output tokens
- duration in milliseconds
- whether the call was a repair attempt

The call log is stored locally in `logs/llm-calls.jsonl` and is excluded from Git.

## Kill Switch

Setting:

```env
LLM_ENABLED=false
```

disables LLM calls and returns the safe fallback response.

---

# Background Job Processing

## Goal

The slow A6 LLM operation was moved out of the HTTP request lifecycle and into a background worker.

The API now accepts the request quickly, creates a job, and returns:

```http
202 Accepted
```

The worker performs the slow LLM operation in the background.

The client can then use the job ID to check the result.

## Architecture

```text
Client
   |
   | POST /evaluate
   v
Express API
   |
   | Create job
   v
Shared Job Store
   |
   | 202 + jobId
   v
Client

Worker
   |
   | Get pending job
   v
Shared Job Store
   |
   | Claim job
   v
A6 LLM Evaluation
   |
   +---------> completed
   |
   +---------> retry
   |
   +---------> permanently failed + alert
```

## Job Lifecycle

Jobs use the following states:

```text
pending
   |
   v
processing
   |
   +-----------> completed
   |
   +-----------> pending (retry)
                     |
                     v
                  processing
                     |
                     v
                   failed
```

A job can be retried up to three attempts.

---

# Background Job Endpoint

## Create Evaluation Job

**POST** `/evaluate`

Example request:

```json
{
  "candidate": "I am a software developer with web and Android development experience."
}
```

The API does not wait for the LLM evaluation to finish.

Instead, it returns:

```json
{
  "jobId": "d6745e21-5171-4304-a6da-5c6e819ebdb6",
  "status": "pending"
}
```

The response uses:

```http
HTTP 202 Accepted
```

This confirms that the request has been accepted for background processing.

---

# Job Status Endpoint

## Get Job Status

**GET** `/jobs/:id`

Example:

```bash
curl http://localhost:3000/jobs/d6745e21-5171-4304-a6da-5c6e819ebdb6
```

A job being processed can return:

```json
{
  "jobId": "d6745e21-5171-4304-a6da-5c6e819ebdb6",
  "status": "processing",
  "result": null,
  "error": null,
  "attempts": 1
}
```

A completed job returns:

```json
{
  "jobId": "d6745e21-5171-4304-a6da-5c6e819ebdb6",
  "status": "completed",
  "result": {
    "candidate_summary": "...",
    "relevant_skills": [],
    "production_experience": [],
    "role_fit": "...",
    "confidence": 0.9
  },
  "error": null,
  "attempts": 1
}
```

If the job does not exist:

```http
404 Not Found
```

Example:

```json
{
  "message": "Job not found."
}
```

---

# Worker

The worker is responsible for processing pending jobs.

Start the worker separately from the API:

```bash
node src/jobs/worker.js
```

Expected output:

```text
Worker started
```

When a job is available:

```text
Processing job <job-id> - attempt 1/3
```

After successful processing:

```text
Job completed: <job-id>
```

The worker checks for pending jobs periodically.

---

# Multiple Jobs and Concurrency

Multiple users can submit evaluation requests at the same time.

Each request receives its own unique job ID.

For example:

```text
User A -> Job A
User B -> Job B
User C -> Job C
```

The worker can process multiple independent jobs concurrently.

The worker uses:

```js
await Promise.all(
  pendingJobs.map((job) => processJob(job))
);
```

This allows independent jobs to be processed without unnecessarily waiting for another job to finish.

---

# Job Claiming and Idempotency

A job must be claimed before the worker performs the slow operation.

The job state changes from:

```text
pending
```

to:

```text
processing
```

Once a job has been claimed, another worker should not process the same job again.

The `claimJob()` operation checks that the job is still pending before changing its state.

This protects against duplicate processing when multiple workers see the same pending job.

Example:

```text
Worker A                  Worker B
   |                         |
   | claim Job 1             |
   v                         |
processing                   |
                             | claim Job 1
                             v
                         already processing
                             |
                         no duplicate work
```

### Important distinction

Two users submitting the same type of work is not necessarily a duplicate job:

```text
User A -> Job A
User B -> Job B
```

These are separate jobs.

The idempotency problem occurs when the same job is accidentally processed more than once.

---

# Shared Job Store

The API server and worker use a shared job store so that separate Node.js processes can see the same jobs.

An in-memory structure such as:

```js
const jobs = new Map();
```

would create separate memory spaces:

```text
API process -> Map A

Worker process -> Map B
```

The worker would therefore not see jobs created by the API.

The assignment uses a shared job-store approach so the API and worker can coordinate job state.

```text
API
 |
 +----> Shared Job Store <----+
                              |
                           Worker
```

### Production consideration

The assignment implementation uses a simple local shared store.

For a production distributed system, a database or dedicated job queue should be used, such as Redis or PostgreSQL, with an atomic job-claim operation.

---

# Retry Handling

Jobs can fail.

The worker does not immediately mark a failed job as permanently failed.

The current retry policy allows up to three attempts:

```text
Attempt 1
   |
   v
Failure
   |
   v
Attempt 2
   |
   v
Failure
   |
   v
Attempt 3
   |
   +----> Success
   |
   +----> Permanent failure
```

Example worker output:

```text
Processing job <job-id> - attempt 1/3
Job <job-id> failed on attempt 1
Job <job-id> will be retried.

Processing job <job-id> - attempt 2/3
Job <job-id> failed on attempt 2
Job <job-id> will be retried.

Processing job <job-id> - attempt 3/3
Job <job-id> permanently failed after 3 attempts.
```

---

# Permanent Failure Alerts

If a job fails after the maximum number of attempts, it is marked as:

```text
failed
```

An alert is then generated.

Example:

```text
🚨 JOB FAILURE ALERT
```

Structured alert example:

```json
{
  "type": "job_permanently_failed",
  "jobId": "869c941a-1fed-4eca-bcfd-0a0ba6326782",
  "attempts": 3,
  "error": "Model output could not be parsed or validated after repair.",
  "timestamp": "2026-08-16T12:33:25.263Z"
}
```

This ensures permanent failures are visible instead of silently disappearing.

---

# Testing Background Jobs

## 1. Start the API

Use the actual server entry file in the project, for example:

```bash
node index.js
```

Expected:

```text
Server running on port 3000
```

## 2. Start the worker

In another terminal:

```bash
node src/jobs/worker.js
```

Expected:

```text
Worker started
```

## 3. Create a job

PowerShell:

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/evaluate" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{"candidate":"John Doe","job":"Software Engineer"}'
```

Expected:

```text
jobId                                status
------                                ------
<unique-job-id>                      pending
```

## 4. Check the job

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/jobs/<job-id>"
```

The status may progress through:

```text
pending
processing
completed
```

## 5. Test multiple jobs

Submit multiple requests quickly.

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/evaluate" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{"candidate":"John Doe","job":"Software Engineer"}'
```

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/evaluate" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{"candidate":"Ahmed","job":"Backend Developer"}'
```

Each request should receive a different `jobId`.

The worker should process both jobs independently.

---

# Invalid Job Test

Requesting an unknown job:

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/jobs/does-not-exist" `
  -Method GET
```

Expected:

```json
{
  "message": "Job not found."
}
```

HTTP status:

```http
404 Not Found
```

---

# Assignment 6 Reliability Summary

| Requirement | Implementation |
|---|---|
| Fast request acceptance | `202 Accepted` |
| Background processing | Worker process |
| Job tracking | Shared job store |
| Status reporting | `GET /jobs/:id` |
| Multiple jobs | Concurrent worker processing |
| Job claiming | `claimJob()` |
| Duplicate processing protection | Job state / idempotency |
| Failed jobs | Retry mechanism |
| Maximum attempts | 3 attempts |
| Permanent failure | `failed` status |
| Failure visibility | Job failure alert |
| LLM timeout | 30 seconds |
| LLM retry policy | Application-controlled retry |
| LLM call logging | `logs/llm-calls.jsonl` |
| LLM kill switch | `LLM_ENABLED=false` |
| Safe fallback | Defined fallback response |

---

# Future Application: Login and Session Refresh

The background-job pattern should not automatically be applied to every route.

For example, a login request normally needs an immediate response because the client needs authentication information immediately.

A typical login flow remains synchronous:

```text
POST /login
    |
    v
Validate credentials
    |
    v
Create/refresh session
    |
    v
Return session/token
```

However, the concurrency lessons still apply.

If the same login request is accidentally submitted twice, the application should safely handle duplicate session creation or use an idempotency mechanism where appropriate.

The key questions remain:

- Can the request be repeated?
- Can two requests update the same state?
- Can the operation create duplicate records?
- Does the state transition need protection?

---

# Future Application: Cart and Ordering

Cart ordering is a stronger example for background processing.

A possible design is:

```text
POST /orders
      |
      v
Validate cart
      |
      v
Create pending order
      |
      v
202 + orderId
      |
      v
Background worker
      |
      +--> Reserve inventory
      |
      +--> Process payment
      |
      +--> Create/confirm order
      |
      +--> Send notification
      |
      v
completed / failed
```

The client can check:

```http
GET /orders/:orderId
```

### Idempotency Key

The client can send a unique:

```text
Idempotency-Key
```

with an order request.

If the same request is accidentally submitted twice:

```text
Request 1
   |
   +--> creates Order #1001

Request 2 with same idempotency key
   |
   +--> returns Order #1001
```

instead of creating:

```text
Order #1001
Order #1002
```

This is especially important for payment and ordering systems because duplicate processing could result in duplicate charges or duplicate orders.

---

# General Backend Checklist

When designing a future Node.js/Express route, ask:

1. Is the operation slow?
2. Does the client need an immediate response?
3. Should this become a background job?
4. Can the same request arrive twice?
5. Can two workers process the same job?
6. How is the job claimed?
7. What happens if the worker crashes?
8. Which failures are retryable?
9. What is the maximum retry count?
10. What happens after permanent failure?
11. How will the client check the result?
12. How will the system alert someone about permanent failure?
13. Does the state change need an idempotency key?
14. Is the job store safe for multiple processes?

---

# Key Takeaway

The main lesson from Assignment 6 is not just how to create a worker.

The professional backend pattern is:

```text
Accept fast
   ↓
Create durable job
   ↓
Return 202
   ↓
Claim safely
   ↓
Process in background
   ↓
Retry temporary failures
   ↓
Prevent duplicate effects
   ↓
Alert on permanent failure
   ↓
Expose job status
```

These same concepts can later be applied to:

- Order processing
- Payment workflows
- Email sending
- File processing
- Report generation
- Notifications
- Data imports
- AI/LLM processing
- Inventory operations

The exact implementation may change, but the reliability principles remain the same.

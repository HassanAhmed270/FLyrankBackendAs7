import { createJob,getJob } from "./src/jobs/jobstore.js";
import { inputSchema } from "./src/llm/inputSchema.js";
import express from "express"
const app = express();

app.use(express.json());
app.post("/evaluate", async (req, res) => {
  const result = inputSchema.safeParse(req.body);

  if (!result.success) {
    const issue = result.error.issues[0];

    return res.status(400).json({
      message: `${issue.path[0]}: ${issue.message}`,
    });
  }

  const job = createJob(result.data);


  return res.status(202).json({
    jobId: job.id,
    status: job.status,
  });
});
app.get("/jobs/:jobId", (req, res) => {
  const job = getJob(req.params.jobId);

  if (!job) {
    return res.status(404).json({
      message: "Job not found.",
    });
  }

  return res.json({
    jobId: job.id,
    status: job.status,
    result: job.result,
    error: job.error,
    attempts: job.attempts,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
  });
});

app.listen(3000, () => {
  console.log("Server running on port 3000");
});
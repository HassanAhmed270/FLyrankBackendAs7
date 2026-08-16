export function alertJobFailure(job, error) {
  const alert = {
    type: "job_permanently_failed",
    jobId: job.id,
    attempts: job.attempts,
    error: error.message,
    timestamp: new Date().toISOString(),
  };

  console.error(
    "🚨 JOB FAILURE ALERT",
    JSON.stringify(alert)
  );
}
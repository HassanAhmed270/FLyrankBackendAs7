import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const JOBS_FILE = path.join(__dirname, "jobs.json");

function ensureJobsFile() {
  if (!fs.existsSync(JOBS_FILE)) {
    fs.writeFileSync(
      JOBS_FILE,
      JSON.stringify([], null, 2)
    );
  }
}

function readJobs() {
  ensureJobsFile();

  const data = fs.readFileSync(
    JOBS_FILE,
    "utf-8"
  );

  return JSON.parse(data);
}

function writeJobs(jobs) {
  fs.writeFileSync(
    JOBS_FILE,
    JSON.stringify(jobs, null, 2)
  );
}

export function createJob(input) {
  const jobs = readJobs();

  const id = crypto.randomUUID();

  const job = {
    id,
    status: "pending",
    input,
    result: null,
    error: null,

    attempts: 0,
    maxAttempts: 3,

    createdAt: new Date().toISOString(),
    startedAt: null,
    claimedAt: null,
    completedAt: null,
  };

  jobs.push(job);

  writeJobs(jobs);

  return job;
}

export function getJob(id) {
  const jobs = readJobs();

  return jobs.find(
    (job) => job.id === id
  );
}

export function updateJob(id, updates) {
  const jobs = readJobs();

  const index = jobs.findIndex(
    (job) => job.id === id
  );

  if (index === -1) {
    return null;
  }

  jobs[index] = {
    ...jobs[index],
    ...updates,
  };

  writeJobs(jobs);

  return jobs[index];
}

export function getPendingJobs() {
  const jobs = readJobs();

  return jobs.filter(
    (job) => job.status === "pending"
  );
}

export function claimJob(id) {
  const jobs = readJobs();

  const index = jobs.findIndex(
    (job) => job.id === id
  );

  if (index === -1) {
    return null;
  }

  const job = jobs[index];

  // Job has already been claimed
  if (job.status !== "pending") {
    return null;
  }

  const now = new Date().toISOString();

  jobs[index] = {
    ...job,
    status: "processing",
    claimedAt: now,
    startedAt: now,
  };

  writeJobs(jobs);

  return jobs[index];
}
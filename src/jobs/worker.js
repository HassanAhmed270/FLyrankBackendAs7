import "dotenv/config";
import { alertJobFailure } from "./alert.js";
import {
    getPendingJobs,
    updateJob,
    claimJob
} from "./jobstore.js";

import { evaluateJob } from "../evaluateJob.js";

async function processJob(job) {
    const claimedJob = claimJob(job.id);

    if (!claimedJob) {
        console.log(
            `Job ${job.id} was already claimed.`
        );

        return;
    }

    const currentAttempt =
        claimedJob.attempts + 1;

    console.log(
        `Processing job ${claimedJob.id} - attempt ${currentAttempt}/${claimedJob.maxAttempts}`
    );

    updateJob(claimedJob.id, {
        attempts: currentAttempt,
        error: null,
    });

    try {
        const result =
            await evaluateJob(claimedJob.input);

        updateJob(claimedJob.id, {
            status: "completed",
            result,
            completedAt: new Date().toISOString(),
        });

        console.log(
            `Job completed: ${claimedJob.id}`
        );
    } catch (error) {
        console.error(
            `Job ${claimedJob.id} failed on attempt ${currentAttempt}:`,
            error.message
        );

        if (
            currentAttempt <
            claimedJob.maxAttempts
        ) {
            updateJob(claimedJob.id, {
                status: "pending",
                error: error.message,
            });

            console.log(
                `Job ${claimedJob.id} will be retried.`
            );
        } else {
            const failedJob = updateJob(claimedJob.id, {
                status: "failed",
                error: error.message,
                completedAt: new Date().toISOString(),
            });

            console.error(
                `Job ${claimedJob.id} permanently failed after ${currentAttempt} attempts.`
            );

            alertJobFailure(
                failedJob,
                error
            );
        }
    }
}

async function processPendingJobs() {
    const pendingJobs = getPendingJobs();

    await Promise.all(
  pendingJobs.map((job) => processJob(job))
);
}

setInterval(processPendingJobs, 1000);

console.log("Worker started");
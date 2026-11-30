/**
 * Split src/lib/jobs.json into a bundled listing index and on-demand detail chunks.
 * Runs before `dev`, `build`, `typecheck`, and `test`; outputs are gitignored.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { getAllJobs } from '../src/shared/data';
import { toSummary } from '../src/shared/jobs';
import {
  JOB_DETAILS_CHUNK_SIZE,
  JOB_DETAILS_DIR,
  JOB_INDEX_FILE,
  type JobIndex,
} from '../src/shared/job-files';

async function main() {
  const jobs = getAllJobs();
  const index: JobIndex = {
    generatedAt: new Date().toISOString(),
    jobs: jobs.map((job, detail) => ({
      ...toSummary(job),
      allowSyndication: job.allowSyndication,
      ...(job.validThrough ? { validThrough: job.validThrough } : {}),
      detail,
    })),
  };

  await rm(JOB_DETAILS_DIR, { recursive: true, force: true });
  await mkdir(JOB_DETAILS_DIR, { recursive: true });
  await writeFile(JOB_INDEX_FILE, JSON.stringify(index));
  const chunks = Math.ceil(jobs.length / JOB_DETAILS_CHUNK_SIZE);
  await Promise.all(
    Array.from({ length: chunks }, (_, chunk) =>
      writeFile(
        `${JOB_DETAILS_DIR}/${chunk}.json`,
        JSON.stringify(
          jobs.slice(chunk * JOB_DETAILS_CHUNK_SIZE, (chunk + 1) * JOB_DETAILS_CHUNK_SIZE),
        ),
      ),
    ),
  );
  console.log(`Job data: ${jobs.length} jobs → ${JOB_INDEX_FILE} + ${chunks} detail chunks`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

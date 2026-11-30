/**
 * Copy generated job detail chunks into the Worker's static assets after `opennextjs-cloudflare
 * build`. Assets under `cdn-cgi/` are readable through the ASSETS binding but never served publicly.
 */
import { cp, readdir } from 'node:fs/promises';
import { JOB_DETAILS_ASSET_PATH, JOB_DETAILS_DIR } from '../src/shared/job-files';

async function main() {
  const target = `.open-next/assets${JOB_DETAILS_ASSET_PATH}`;
  await cp(JOB_DETAILS_DIR, target, { recursive: true });
  console.log(`Staged ${(await readdir(target)).length} job detail chunks in ${target}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

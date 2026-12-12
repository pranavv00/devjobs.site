/**
 * CLI entry: `npm run seo:notify -- [--dry-run] [--expect-sha <sha>] ...`
 * See docs/SEO-AUTOPILOT.md and scripts/seo/run.ts (exit codes, options).
 */
import { main } from './run';

main(process.argv.slice(2), process.env).then(
  (code) => {
    // exitCode (not exit()) lets piped stdout and the summary file flush completely.
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);

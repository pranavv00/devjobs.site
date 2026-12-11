/**
 * CLI entry: `npm run seo:audit -- [--base-url <url> | --port <n>] [--full] [--strict]`.
 * See scripts/seo/audit-run.ts (options, exit codes) and docs/SEO-AUTOPILOT.md.
 */
import { main } from './audit-run';

main(process.argv.slice(2), process.env).then(
  (code) => {
    // exitCode (not exit()) lets piped stdout and the summary file flush completely.
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error);
    process.exitCode = 2;
  },
);

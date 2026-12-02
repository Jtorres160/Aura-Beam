// Read-only staging configuration shape check. Pass the expected HTTPS origin.
// Run with staging environment loaded, never with a production target.
import { releaseConfigProblems } from "@/lib/release/config-preflight";

const expectedOrigin = process.argv[2] ?? "";
const problems = releaseConfigProblems(process.env, expectedOrigin);
if (problems.length) {
  for (const problem of problems) console.error(`FAIL ${problem}`);
  process.exitCode = 1;
} else {
  console.log("Staging configuration shape passed. Credential validity, database contents and deployment behavior remain unverified.");
}

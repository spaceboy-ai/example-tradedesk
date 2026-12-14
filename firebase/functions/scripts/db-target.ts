// Shell entry to the database guard: prints the target (never the password) and exits 1 with the
// variables to set when the target would come from a built-in default without an opt-in.
//   npx tsx scripts/db-target.ts [--default-port 5432] [--use-default-db] [--print-url]
// --print-url writes the full URL (with password) to stdout for a caller to capture; the line goes to stderr.
import { DbTargetRefusal, guardDbTarget } from "../src/Utils/DbTarget.js"

const index = process.argv.indexOf("--default-port")
const port = index === -1 ? "5432" : (process.argv[index + 1] ?? "5432")
try {
    const target = guardDbTarget({
        env: process.env,
        argv: process.argv,
        urlVars: ["MIGRATE_DATABASE_URL", "DATABASE_URL"],
        defaultUrl: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`,
        log: process.argv.includes("--print-url") ? console.error : console.log,
    })
    if (process.argv.includes("--print-url")) process.stdout.write(target.url)
} catch (error) {
    if (!(error instanceof DbTargetRefusal)) throw error
    console.error(error.message)
    process.exit(1)
}

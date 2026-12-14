// Guards the starter's Claude Code permission defaults (.claude/settings.json).
//
// The matcher below follows the documented Bash rule semantics
// (code.claude.com/docs/en/permissions, "Wildcard patterns" and "Compound
// commands"): a rule matches the whole command text, `*` stands for any
// text, a trailing ` *` also matches the bare command, ask beats allow, and
// a compound command (&&, ||, ;, |, &, newline) is approved only when every
// part is. It is a model of Claude Code's matcher for review purposes, not
// the matcher itself, so it errs on the side of "would this rule be too
// broad": every command an agent must not run unasked has to be left to ask.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const settings = JSON.parse(readFileSync(path.join(repoRoot, ".claude", "settings.json"), "utf8"))

function patternOf(rule) {
    const match = /^Bash\((.*)\)$/.exec(rule)
    assert.ok(match, `not a Bash rule: ${rule}`)
    return match[1]
}

function matches(rule, command) {
    const pattern = patternOf(rule)
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")
    const trailing = pattern.endsWith(" *") && pattern.indexOf("*") === pattern.length - 1
    const regex = trailing
        ? new RegExp(`^${escaped.slice(0, -" .*".length)}( .*)?$`, "s")
        : new RegExp(`^${escaped}$`, "s")
    return regex.test(command)
}

function decide(command) {
    const parts = command.split(/\s*(?:&&|\|\||;|\||&|\n)\s*/).filter((part) => part.length > 0)
    if (parts.some((part) => settings.permissions.ask.some((rule) => matches(rule, part)))) {
        return "ask"
    }
    if (parts.every((part) => settings.permissions.allow.some((rule) => matches(rule, part)))) {
        return "allow"
    }
    return "ask"
}

test("read-only checks and inspection run without asking", () => {
    for (const command of [
        "npm run typecheck",
        "npm run check",
        "npm run check:all",
        "npm run test:web -- tests/View/Landing",
        "npm test",
        "spaceboy whoami --json",
        "spaceboy projects list --json",
        "spaceboy projects show prj_1",
        "spaceboy deploys --json",
        "spaceboy logs --since 24h",
        "spaceboy cicd --project prj_1",
        "spaceboy db tables",
        "spaceboy db migrations --target development",
        "spaceboy secrets list",
        "spaceboy billing show --json",
    ]) {
        assert.equal(decide(command), "allow", command)
    }
})

test("anything that ships, deletes, changes data or secrets, or charges asks", () => {
    for (const command of [
        "spaceboy push",
        "spaceboy push --acknowledge abc",
        "spaceboy deploy",
        "spaceboy deploy --target production",
        "spaceboy undeploy --target development --force",
        "spaceboy projects delete prj_1 --yes",
        "spaceboy secrets set STRIPE_KEY --value x",
        "spaceboy secrets delete STRIPE_KEY",
        "spaceboy db query 'select 1'",
        "spaceboy db query 'delete from note' --write",
        "spaceboy billing buy app --project prj_1",
        "spaceboy billing publish --project prj_1 --confirm-charge 20",
        "spaceboy billing capacity add --project prj_1",
        "spaceboy topup 20 --charge",
        "spaceboy build ios",
        "git push origin main",
        "spaceboy logs && spaceboy deploy --target production",
        "spaceboy cicd; spaceboy push",
        "npm test && git push",
        "npm run codegen",
        "npm install",
        "spaceboy --json deploy --target production",
    ]) {
        assert.equal(decide(command), "ask", command)
    }
})

test("no allow rule has a wildcard before its subcommand", () => {
    for (const rule of settings.permissions.allow) {
        const pattern = patternOf(rule)
        assert.ok(
            pattern.indexOf("*") === -1 || pattern.indexOf("*") === pattern.length - 1,
            `wildcard must be trailing: ${rule}`,
        )
        assert.ok(
            !/^spaceboy db query/.test(pattern),
            `db query must stay ask (a rule cannot exclude --write safely): ${rule}`,
        )
    }
})

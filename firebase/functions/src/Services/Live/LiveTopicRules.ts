import { Actor, Principal } from "../../Utils/Principal.js"

/**
 * Live topic rules (docs/live.md). A live topic is something open pages can
 * follow: when it changes, the app publishes after its write commits, and
 * the platform's live relay tells every page following it. Each topic
 * declares who may follow it with the same seven rules as the GraphQL gate
 * (docs/authorization.md), and the kernel enforces them when it mints a
 * ticket (liveTicket):
 *
 * | Rule                     | Who may follow                          | Topic per        | Rows on publishQuery                   |
 * | ------------------------ | --------------------------------------- | ---------------- | -------------------------------------- |
 * | publicField(reason)      | any session, guests included            | app              | app-wide, argument-free, run as nobody |
 * | workspaceShared(reason)  | signed-in callers (APP-WIDE data only)  | app              | app-wide, argument-free, run as nobody |
 * | ownData()                | that user                               | user             | publisher is that user, no operator fields |
 * | accountData()            | the account's people (the team)         | account          | never: "changed" only                  |
 * | memberOnly(note, check)  | callers the named check admits          | resource id      | never: "changed" only                  |
 * | stateless()              | signed-in callers                       | app              | never: a signal                        |
 * | operatorOnly()           | the app's operators                     | app              | never: "changed" only                  |
 *
 * Team and member topics never carry rows: someone removed from a team may
 * keep a stream open for a few minutes, so those topics only say "changed"
 * and the page refetches through the GraphQL gate, which checks membership
 * again. Guests (anonymous sessions) follow only topics declared with
 * `{ guests: true }`.
 *
 * Topic names are built here, on the server, from the verified principal
 * and the declared key, never from a name a client sends: `<key>:app`,
 * `<key>:u:<userId>`, `<key>:a:<accountId>`, `<key>:r:<resourceId>`, or
 * `<key>:op:<hash of OPERATOR_EMAILS>` for operator topics (and
 * workspaceShared ones while WORKSPACE_SHARED_ACCESS=operators), so a change
 * of operators or access mode leaves old streams receiving nothing.
 * Keys cannot contain ":" and ids cannot either, so one name never means two
 * things.
 */
export type LiveTopicKind =
    | "publicField"
    | "workspaceShared"
    | "ownData"
    | "accountData"
    | "memberOnly"
    | "stateless"
    | "operatorOnly"

/** What a memberOnly check gets: the resource the page asked to follow, and who asks. */
export interface LiveMemberCheckRequest {
    resourceId: string
    principal: Principal
    actor: Actor
}

/**
 * A memberOnly topic's check: the same service method that guards the
 * resource's GraphQL fields (for example `projectService.getProjectForActor`).
 * Return exactly `true` to admit; anything else (false, undefined, null, a
 * throw) refuses, so a lookup that returns undefined for "not a member" is safe.
 */
export type LiveMemberCheck = (request: LiveMemberCheckRequest) => Promise<unknown>

export interface LiveTopicRule {
    kind: LiveTopicKind
    /** Whether an anonymous (guest) session may follow it. */
    guests: boolean
    /** Why the rule is right: the reason, or the service check that enforces it. */
    note: string
    /** memberOnly only: the check liveTicket runs for each resource id. */
    check?: LiveMemberCheck
}

/** Declared topics by key (Services/Live/LiveTopics.ts). */
export type LiveTopicRegistry = Record<string, LiveTopicRule>

interface GuestOption {
    guests?: boolean
}

/** The constructors, named like the GraphQL rules they mirror. */
export const liveTopic = {
    /** Anyone on the internet (any session, guests included). Only for data that is safe for everyone. */
    publicField(reason: string): LiveTopicRule {
        return { kind: "publicField", guests: true, note: reason }
    },
    /**
     * APP-WIDE: every signed-in user of the app. Never a person's or a team's
     * data (that is ownData / accountData). Operators only while
     * WORKSPACE_SHARED_ACCESS=operators, like the GraphQL rule.
     */
    workspaceShared(reason: string, options?: GuestOption): LiveTopicRule {
        return { kind: "workspaceShared", guests: options?.guests ?? false, note: reason }
    },
    /** One topic per user; only that user follows it. */
    ownData(options?: GuestOption): LiveTopicRule {
        return {
            kind: "ownData",
            guests: options?.guests ?? false,
            note: "Per user, from context.principal.userId.",
        }
    },
    /** One topic per account (the team); its people follow it. "changed" only. */
    accountData(options?: GuestOption): LiveTopicRule {
        return {
            kind: "accountData",
            guests: options?.guests ?? false,
            note: "Per account, from context.principal.accountId.",
        }
    },
    /** One topic per resource id; `check` decides who may follow it. "changed" only. */
    memberOnly(note: string, check: LiveMemberCheck, options?: GuestOption): LiveTopicRule {
        return { kind: "memberOnly", guests: options?.guests ?? false, note, check }
    },
    /** A signal with no data for every signed-in caller. */
    stateless(options?: GuestOption): LiveTopicRule {
        return { kind: "stateless", guests: options?.guests ?? false, note: "Carries no data." }
    },
    /** The app's operators (OPERATOR_EMAILS). "changed" only. */
    operatorOnly(): LiveTopicRule {
        return { kind: "operatorOnly", guests: false, note: "Operators only." }
    },
}

/** Topic keys: a lowercase letter, then letters, digits or "-" (at most 48). Never ":". */
export const LIVE_TOPIC_KEY_PATTERN = /^[a-z][A-Za-z0-9-]{0,47}$/
/** Ids inside topic names: letters, digits, "_" and "-" (kernel ids and UUIDs). Never ":". */
export const LIVE_TOPIC_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/

/** Kinds whose topic is one per app (no id in the name). */
export function isAppWideKind(kind: LiveTopicKind): boolean {
    return (
        kind === "publicField" ||
        kind === "workspaceShared" ||
        kind === "stateless" ||
        kind === "operatorOnly"
    )
}

/** Problems with a registry (empty when it is well-formed); the registry test fails on any. */
export function liveRegistryProblems(registry: LiveTopicRegistry): string[] {
    const problems: string[] = []
    for (const [key, rule] of Object.entries(registry)) {
        if (!LIVE_TOPIC_KEY_PATTERN.test(key)) {
            problems.push(`${key}: keys are a lowercase letter, then letters, digits or "-" (at most 48)`)
        }
        if (rule.note.trim() === "") {
            problems.push(`${key}: the rule needs a note`)
        }
        if ((rule.kind === "memberOnly") !== (typeof rule.check === "function")) {
            problems.push(`${key}: memberOnly topics, and only they, name a check`)
        }
        if (rule.kind === "operatorOnly" && rule.guests) {
            problems.push(`${key}: guests never follow operator topics`)
        }
    }
    return problems
}

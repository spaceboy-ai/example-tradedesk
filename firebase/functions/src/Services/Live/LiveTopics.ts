import { liveTopic, LiveTopicRegistry } from "./LiveTopicRules.js"

/**
 * YOUR APP'S live topics: what open pages may follow for live updates
 * (docs/live.md). This file is app code; edit it.
 *
 * Each key declares who may follow it, with the same rules as GraphQL
 * fields (docs/authorization.md). A key that is not listed here is refused.
 * For example:
 *
 *     import { liveTopic, LiveTopicRegistry } from "./LiveTopicRules.js"
 *     import { projectService } from "../Project/ProjectService.js"
 *
 *     export const liveTopics: LiveTopicRegistry = {
 *         // A trader's own fills (rows only to that trader).
 *         fills: liveTopic.ownData(),
 *         // The team's orders: "changed" only; pages refetch.
 *         orders: liveTopic.accountData(),
 *         // One project's board, for its members.
 *         projectBoard: liveTopic.memberOnly(
 *             "projectService.getProjectForActor: the project's members",
 *             async ({ resourceId, actor }) => {
 *                 await projectService.getProjectForActor(resourceId, actor) // throws for non-members
 *                 return true // only exactly true admits
 *             },
 *         ),
 *     }
 *
 * Never declare a person's or a team's data workspaceShared or publicField:
 * that sends it to everyone who signs up, or to everyone.
 */
export const liveTopics: LiveTopicRegistry = {
    // The simulated market (quotes, book, tape): one market every signed-in
    // trader sees alike, so app-wide. Published after every order and cancel.
    market: liveTopic.workspaceShared(
        "The simulated market is one app-wide market with no personal data (traders appear by display name only).",
    ),
    // A trader's own orders, fills and positions: only that trader follows it.
    orders: liveTopic.ownData(),
}

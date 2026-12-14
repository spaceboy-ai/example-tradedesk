import { GqlMutationResolvers } from "../../../../generated/GraphqlResolverTypes.js"
import { liveService } from "../../../Services/Live/LiveService.js"
import { RootFieldRule, stateless } from "../../GraphqlAuthorization.js"

/**
 * The request's Origin header, which GraphqlServer.ts puts on the context as
 * `requestOrigin`. Read structurally so this file also compiles against an
 * older GraphqlServer.ts (a kernel refresh does not replace it): there it is
 * undefined, and liveTicket issues only native tickets, which no browser
 * page can open.
 */
function requestOrigin(context: object): string | undefined {
    const value = (context as { requestOrigin?: unknown }).requestOrigin
    return typeof value === "string" ? value : undefined
}

/**
 * liveTicket (docs/live.md). The gate admits any session, guests included
 * (a ticket is no stored data); each topic's own declared rule
 * (Services/Live/LiveTopics.ts) is then checked by liveService for the
 * caller, so a guest gets only topics declared for guests.
 */
export const liveTicketResolver: NonNullable<GqlMutationResolvers["liveTicket"]> = async (
    _parent,
    { input },
    context,
) => {
    const ticket = await liveService.mintTicket({
        principal: context.principal,
        actor: () => context.actor(),
        origin: requestOrigin(context),
        topics: input.topics,
    })
    // Null (live updates off) answers as GraphQL null.
    return ticket ?? undefined
}

export const liveTicketRule: RootFieldRule = stateless({ guests: true })

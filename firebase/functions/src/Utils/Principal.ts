/**
 * The authenticated caller attached to every GraphQL request context.
 *
 * authSubject/email come from the verified token. userId/accountId are
 * hydrated by looking up the application user by auth_subject (see
 * Services/Identity/PrincipalService.ts); deployed apps (built-in auth)
 * create the user on first sight, so they are set for every signed-in
 * caller there. They stay optional because local-mode and test callers other
 * than the dev subject have no application user.
 */
export interface Principal {
    authSubject: string
    email: string
    userId?: string
    accountId?: string
    /**
     * True for anonymous (guest) sessions. Guests pass only root fields whose
     * authorization rule says `guests: true` (docs/authorization.md).
     */
    isGuest?: boolean
}

/**
 * Who a service acts for, built from the principal once per request
 * (GraphqlRequestContext.actor()). Services take it explicitly and decide
 * per-resource access from it; `isOperator` is the app-configured staff role
 * (OPERATOR_EMAILS), off for everyone unless the app sets it.
 */
export interface Actor {
    userId: string | undefined
    isOperator: boolean
}

/** The actor for trusted internal callers (subscribers, jobs): never a request. */
export const systemActor: Actor = { userId: undefined, isOperator: true }

// Module-level exports for the Identity domain. Cross-domain callers import
// from here, never from deep paths inside the domain.
export { accountService } from "./AccountService.js"
export { userService } from "./UserService.js"
export { principalService } from "./PrincipalService.js"
export { operatorService } from "./OperatorService.js"
export { teamService } from "./TeamService.js"
export { accountCaller, getAccountRowOrThrow, inAccount } from "./AccountScope.js"

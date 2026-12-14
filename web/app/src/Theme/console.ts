/**
 * The console kit's registry (`@ui/console`): pages import console pieces
 * from here, never from `@base/design-system/console` directly, so a piece
 * can be replaced with your own the same way `ui.ts` ejects a component:
 * copy it into `src/Theme/overrides/<Name>/` and re-point its export here
 * (explicit named exports win over `export *`).
 *
 * The kit is a starting point, not a rule (docs/design/reference.md, "The console kit"):
 * use what helps, restyle it through repobot.theme.json, or build your own.
 */
export * from "@base/design-system/console"

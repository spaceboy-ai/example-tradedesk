# Pack: blank (spaceboy starter)

Default pack every new sign-up starts from. Public landing only: a neutral empty page (near-black, one resting block cursor). No copy, no wordmark, no platform branding: the app is the project's own.

## What ships

- The empty page at `/` (`web/app/src/View/Blank/`): a near-black page with one off-white block cursor that blinks (still under `prefers-reduced-motion`). Art-directed custom view, not a `LandingConfig` composition. `/` is the page itself, not an in-page editable title field. Site title and copy are authored through the agent (and landing/project manifests) when the placeholder is replaced.
- No domain GraphQL contract beyond the kernel exemplars (`/login`, `/users`, `/projects`)

## Agent recipe

Treat this as a blank canvas. The empty page is a placeholder, not the product: keep it until the product has a real home, then replace `/` with the app shell the user asked for. Do not swap it for a click-to-edit title seed. Use Identity/Project exemplars as pattern references, not as the product UI.

One caveat: when `repobot.project.json` declares a marketing page at `/`, that manifest entry owns the home page. Design it through the page's inline `landing` config (or its sections) — never by rerouting `/` to a bespoke component, which leaves the manifest describing a page nobody renders (`verify-manifest-routes` fails the check).

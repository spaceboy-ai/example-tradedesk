# Auth emails

The sign-in, sign-up, and password-reset emails your deployed app sends are
customizable from this repo. The root file `repobot.emails.json` is the
contract: the platform reads it after every successful deploy and injects it
into the environment's auth service configuration (`AUTH_EMAIL_TEMPLATES`).
Edit the file like any code — templates version with the repo and land with
the next deploy.

## The contract file

`repobot.emails.json` has three optional sections, one per email type:

```json
{
    "magicLink": { "subject": "...", "html": "..." },
    "confirmation": { "subject": "...", "html": "..." },
    "recovery": { "subject": "...", "html": "..." }
}
```

| Section        | Sent when...                               |
| -------------- | ------------------------------------------ |
| `magicLink`    | An existing user signs in with their email |
| `confirmation` | A new user signs up and must confirm       |
| `recovery`     | A user asks to reset their password        |

Sections you omit keep their current templates.

## The file is generated from your brand

The committed file is written by `npm run codegen:emails` (part of
`npm run codegen`) in the app's one email layout
(`firebase/functions/src/Services/Mail/EmailLayout.ts`), with the project's
name, accent, mark, company and look (page, card, ink, button text, card
border and corners) read from `repobot.project.json` and
`repobot.theme.json` ([mail.md](mail.md#the-brand),
[the look](mail.md#the-look)). So the usual way to
change how sign-in mail looks is to change those documents and run the
command, not to edit this file: an edit here is overwritten by the next
`npm run codegen`. To hand-write the file instead, set
`"email": { "signInTemplates": "manual" }` in `repobot.project.json`; the
command then leaves it alone.

The words of the three emails live in `authEmailContents`
(`Services/Identity/BuiltinAuth/AuthEmailTemplates.ts`). The one-time code is
in the subject as well as the body ("Your Acme sign-in code: 123456"), so two
sign-in emails never thread together and hide the newer code.

The contract carries a subject and HTML only. The plain-text part is added
when the email is sent: the generated templates' own, or for a hand-written
template one read from its HTML with every link written out
([mail.md](mail.md#the-plain-text-part)).

## Required variables

Each `html` body **must** include at least one of:

- `{{ .Token }}` — the 6-digit code the user types into the app
- `{{ .ConfirmationURL }}` — the clickable sign-in/confirmation link

Without one of these, the email carries no way to sign in, so the platform
rejects the file (and keeps the previous templates). Which variable matters
depends on the email type:

- `magicLink` and `recovery`: the app's UI asks the user to type the code,
  so keep `{{ .Token }}` prominent (the link is a fallback).
- `confirmation`: the app has **no** code-entry step after sign-up — the
  user's only path is clicking `{{ .ConfirmationURL }}`, so render it as a
  prominent button (as the default does) and leave the code out entirely.
  Clicking the link verifies the email and signs the user in.

Two more variables are available but optional:

- `{{ .AppName }}` — the app's display name (`APP_NAME`, then the project's
  `marketing.siteName`, then the deployed hostname); the defaults use it as
  the wordmark when the project has no name of its own
- `{{ .SiteURL }}` — the environment's live URL (see images below)

## Images and logos

The generated templates already carry the app's mark when the project has
one ([mail.md](mail.md#theming-your-email)). In a hand-written template, show
**one** image, the mark, at a plain path on the deployed site:

1. Put the file (e.g. `brand/email.png`) in `web/app/public/` so it deploys
   with the site. If the user uploaded a logo, save it there.
2. Reference it through `{{ .SiteURL }}`:

```html
<img src="{{ .SiteURL }}/brand/email.png" alt="Acme" width="28" height="28" />
```

On a free (unpublished) project this is the only thing a sign-in template
may load. The platform fetches the file from the project's own
platform-assigned address and sends its own copy inside the message, so the
file must be a PNG, JPEG or GIF by content, at most 100 KB and 1024 px a
side, at a path with no query string. A template that loads anything else
(another host, a second image, a style with `url(...)`, SVG) is refused and
the platform's default is sent. The full rule is in
[mail.md](mail.md#the-mark-on-the-free-plan). Published projects' templates
are sent as written.

Do **not**:

- Inline images as base64 `data:` URIs: Gmail and Outlook block them, and
  they blow past the 64 KiB body cap, which silently keeps the old template.
- Use relative paths (`src="/logo.png"`): email clients have no base URL to
  resolve them against, so the image never loads.

Email-client HTML is limited in general: use inline `style` attributes
(many clients strip `<style>` blocks) and simple markup, as in the defaults.

## Validation rules

- `subject`: 1–200 characters
- `html`: non-empty, at most 64 KiB, must contain a required variable
- No unknown top-level keys

An invalid file never fails a deploy: the deploy lands, the previous
templates stay in effect, and the rejection is recorded in the
organization's audit log (`email_templates.rejected`).

## When it applies

- **Deploy time only (this file).** The platform applies the file at the
  deployed branch after each successful deploy. There is no live sync while
  editing. Templates saved on the dashboard's Email Templates page are
  different: they apply to deployed environments within about a minute and
  win over this file per email type.
- **Sandbox never sends email.** In the workspace sandbox, auth runs in
  local mode and the code step is simulated — deploy to see real emails.
- **Client-only projects** have no auth backend, so the file is inert there.

## Sending from your own domain

By default, auth emails come from the platform's shared sender address. Org
admins can verify their own domain (DKIM/SPF) on the dashboard's Domains
page, after which this environment's auth emails send from
`auth@yourdomain.com`. That is a dashboard/platform concern — nothing in
this repo changes.

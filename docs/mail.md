# Mail

The mail kernel: transactional email as **template key + variables**, sent
over the shared SMTP transport. Domains that need to email someone compose
this service — the payments receipt is the exemplar — and never touch SMTP,
inline HTML at the call site, or fork delivery plumbing.

## The shape of the kernel

| Piece             | Where                                                  | What it is                                                                |
| ----------------- | ------------------------------------------------------ | ------------------------------------------------------------------------- |
| Service           | `firebase/functions/src/Services/Mail/MailService.ts`  | `sendTemplatedMail({ toEmail, templateKey, variables })`                  |
| Templates         | `Services/Mail/MailTemplates.ts`                       | The kernel's registry: subject + content with `{{variable}}` placeholders |
| App templates     | `Services/Mail/AppMailTemplates.ts`                    | Your app's own emails, merged in; never overwritten by a kernel refresh   |
| Layout            | `Services/Mail/EmailLayout.ts`                         | The one design every message is rendered in: HTML part and plain text     |
| Brand             | `Services/Mail/EmailBrand.ts` (+ `.generated.ts`)      | Name, accent, mark, company and look, from the project's own documents    |
| Transport         | `DependencyWrappers/MailWrapper`                       | Real SMTP when deployed; an in-memory fake in tests/emulator              |
| Quota             | `Services/Mail/MailQuotaService.ts`                    | The daily send cap both transport callers reserve against (see below)     |
| Consumer exemplar | `Services/Payments/PaymentsService.ts` (`sendReceipt`) | One receipt per ledgered purchase, gated by the exactly-once ledger write |

**Transactional email is never hand-built.** A new email is a new entry in
`appMailTemplates` ([your own emails](#your-own-emails)) plus a
`sendTemplatedMail` call — not new rendering, new
transport code, or ad-hoc HTML strings in a service.

## One layout for every email

Every message the app sends, sign-in mail included, is rendered by
`EmailLayout.ts`: the product's mark and name, one headline, a few sentences,
a code shown large or one button, a line on why it arrived, and a quiet
footer. A template supplies the words; the layout supplies the HTML part and
a real plain-text part.

```ts
welcomeAboard: {
    subject: "Welcome to {{teamName}}",
    content: {
        headline: "You are in",
        paragraphs: ["**{{inviterName}}** added you to **{{teamName}}**."],
        button: { label: "Open the team", url: "{{teamUrl}}" },
        reason: "You received this because {{inviterName}} entered this address.",
    },
},
```

`content` (the `EmailContent` type) also takes `code`, `amount`, `details`
(label and value rows), `list`, `quote` (text kept as written), `notes`,
`preheader` (the inbox preview line) and `unsubscribe`. `**bold**` and
`` `code` `` work in sentences. To see a message, render it: add invented
values to `appMailSamples` (your template) or `test/Mail/EmailSamples.ts`
(a kernel template) and the snapshot test writes
`test/Mail/snapshots/<key>.html` and `.txt` (`UPDATE_EMAIL_SNAPSHOTS=1 npm
test`). Open the HTML in a browser, in light and dark, at phone width.

What the layout holds to, and `test/Mail/EmailDesignTest.ts` checks on every
message type:

- It reads in Gmail, Apple Mail and Outlook, light and dark, phone and
  desktop: tables and inline styles, system fonts, no image needed (the mark
  is optional, the name is always text).
- Every message has a plain-text part saying the same thing, with its links.
- **No postal address is printed, anywhere.** The footer is the product's
  name and the company's name.
- Mail a person needs (codes, receipts, invitations) carries no unsubscribe.
  Mail they can do without sets `unsubscribe` on the template (sent as
  `List-Unsubscribe`) and says how to stop it in `content.unsubscribe`.
- A one-time code is never put in the subject of a registry template (the
  degraded-mode log prints subjects). Sign-in mail is the exception, argued
  in `AuthEmailTemplates.ts`.

A template still written as `{ subject, html }` keeps working: its body is
wrapped in the same layout and its plain text is read from the HTML.

### The brand

The brand is read from documents the project already has, by
`npm run codegen:emails` (part of `npm run codegen`), and committed:

| What    | From                                                                                                 |
| ------- | ---------------------------------------------------------------------------------------------------- |
| Name    | `repobot.project.json` `marketing.siteName`                                                          |
| Accent  | `repobot.theme.json` `brand.primary` (dark mode: `brand.primaryDark`)                                |
| Mark    | `email.mark.src`, else `marketing.brand.icon` (`repobot.project.json`), when the platform accepts it |
| Company | `repobot.project.json` `email.company`                                                               |

`email` in `repobot.project.json` is optional: `company` (a name, never an
address), `mark` (`{ "src": "/brand/email.png", "width": 28, "height": 28 }`,
`"wordmark": true` when the image spells the name, or `false` for no image),
`accent` / `accentDark`, and `"signInTemplates": "manual"` to hand-write
`repobot.emails.json`. The command writes
`Services/Mail/EmailBrand.generated.ts` and `repobot.emails.json`. An app
that sets nothing still sends a clean email under its hostname.

### The look

Optional, in `repobot.project.json` `email`. Each key not set takes the
design direction's email tokens (`repobot.theme.json` `direction`, with
`surfaces.email` over it, resolved by
`web/design-system/src/theme/direction.mjs` `resolveSurfaceTokens(theme,
"email")`); with no direction either, the neutral layout is used, exactly as
before. Colours are `#rrggbb`; anything else is ignored with a warning.

| Key                     | What                                            | Default from the direction | Neutral default            |
| ----------------------- | ----------------------------------------------- | -------------------------- | -------------------------- |
| `email.ground`          | The page behind the card                        | `ground`                   | `#f4f4f2`                  |
| `email.card`            | The card                                        | `surface`                  | `#ffffff`                  |
| `email.ink`             | Headlines and strong text                       | `ink`                      | `#141416`                  |
| `email.buttonText`      | Text on the button                              | `accentInk`                | dark or white, by contrast |
| `email.cardBorder`      | The card's border colour                        | `outlineColor`             | `#e7e7e3`                  |
| `email.cardBorderWidth` | The card's border, px (0 to 6)                  | `outline`                  | `1`                        |
| `email.cardRadius`      | The card's corners, px (0 to 40)                | `radius.lg`                | `14`                       |
| `email.buttonRadius`    | The button's corners, px (0 to 999; 999 = pill) | `radius.control`           | `8`                        |

With a direction, the accent is `email.accent`, else the direction's
`accent`; `brand.primaryDark` is used in dark mode only when that accent is
`brand.primary`.

Readability is enforced, not advised (4.5:1, WCAG AA): `ink` that does not
read on the card, or `buttonText` that does not read on the accent, is
replaced by the most readable of ink, the card, white and near-black; a
mid-grey card or page nothing reads on is moved until it does. Body and muted
text are mixed from `ink` toward the card, and the name and footer (on the
page) get their own readable colours. The codegen prints a warning for each
replacement and writes what is actually sent. Fonts stay system fonts (mail
clients do not load web fonts reliably) and there is no shadow.

**Dark mode.** A light card keeps the neutral dark overrides: readers who
chose dark mode get a dark message, with the brand on the button
(`email.accentDark`, else a readable version of the accent). A dark card
(luminance under 0.2) is a dark message by design: its own colours are kept
in dark mode too, and only the mark's hairline is added.

## Theming your email

An app themes its email through its documents, never by editing the layout
or the generated files:

1. **Name**: `marketing.siteName` in `repobot.project.json`.
2. **Colour**: the button takes `brand.primary` from `repobot.theme.json`
   (`brand.primaryDark` in dark mode), or `email.accent` / `email.accentDark`
   to give email its own. A hex colour (`#0f766e`); the text on the button is
   picked for contrast. Everything else stays neutral so the message reads
   in every client.
3. **Mark**: put the image in `web/app/public/` (for example as
   `brand/email.png` there) and set `email.mark.src` to its path on the site
   (`/brand/email.png`), or let the app icon (`marketing.brand.icon`) stand
   in. It must follow [the free-plan rule](#the-mark-on-the-free-plan).
4. **Company**: `email.company`, the name in the footer. Never an address.
5. **Look** (optional): page, card, ink, button text, card border and
   corners, from the design direction or `email.*` ([the look](#the-look)).
6. Run `npm run codegen:emails` (also part of `npm run codegen`), read any
   warning it prints, and commit what it writes.

The mark is shown 28 px high by default, in the file's own shape (a
wordmark is wide). `width` and `height` change that; the layout keeps the
mark inside 200 x 48 px whatever they say, so an oversized image cannot push
the message down. Export the file at twice the shown size (a 56 px PNG for
the default 28) so it is sharp on high-density screens, and make it read on
white and on near-black (dark mode).

## The mark on the free plan

On a free (unpublished) project the platform's mail gateway sends sign-in
mail under a strict rule: the HTML may load nothing but **one image, the
mark, at a plain path on the app's own site**, written
`{{ .SiteURL }}/brand/email.png`. The reader's mail client never fetches it:
the gateway fetches the file itself from the project's platform-assigned
hosting address (never a custom domain), follows no redirect, and embeds its
own copy in the message (`cid:`), refreshed within ten minutes. The file
must be:

- at a path of letters, digits and `. _ ~ -`, no part starting with a dot,
  at most 200 characters, ending in `.png`, `.jpg`, `.jpeg` or `.gif`: no
  query string, no fragment, no other host, no `data:` URL, no SVG;
- a PNG, JPEG or GIF **by its content** (an SVG renamed `.png` is refused);
- at most **100 KB** and **1024 px** a side.

A template that loads anything else is refused whole, and the platform's
default is sent instead. A file that fails the checks is left out and the
mail goes with the name as text.

`npm run codegen:emails` holds the mark to this rule. A source that breaks
the path rule is not written at all, and the command prints a warning that
says what to change. A file in `web/app/public/` that is missing, too heavy,
too large or not really an image is still written (published projects are
not held to the rule, and their readers' clients load the image) with a
warning. The layout itself renders no image for a source that breaks the
path rule.

## The plain-text part

Every message has a plain-text part that says the same thing as the HTML,
with every link written out in full. For a registry template it is written
from the same content as the HTML. For a template written as HTML (a
hand-written sign-in template, an old registry entry) it is read from the
HTML by `htmlToText`, which drops styles, scripts, comments and the hidden
preview line, and keeps each link's address. `htmlToText` reads at most
256 KB, in one pass, so hostile markup costs no more than its length. No
markup from a variable reaches the plain-text part: tags in a value are
removed (`<b>Acme</b>` reads `Acme`).

## Rendering rules

- Templates use `{{variable}}` placeholders in the subject and the content.
- Every value is made safe for where it lands:
    - **HTML part**: escaped, so user- or provider-supplied strings (product
      names, references) can never inject markup.
    - **Plain-text part**: tags removed.
    - **Subject** (and the List-Unsubscribe header): one line. Line breaks,
      control characters and text-direction overrides are removed, and the
      subject is cut at 200 characters.
    - **Addresses** (`button.url`, `unsubscribe.url`, `href` and `src` in a
      template written as HTML): a value that starts the address must itself
      be an `http(s)` address, and characters not allowed in an address are
      percent-encoded. A value later in the address (`/orders/{{id}}`,
      `?ref={{ref}}`) is encoded as one part, so it cannot add a path, a query
      or a fragment. The result must be an `http(s)` address of at most 2048
      characters with no user name or password; anything else (`javascript:`,
      `data:`) throws `INTERNAL`. `unsubscribe.mailto` must be one plain email
      address.
    - A value longer than 2000 characters is cut with an ellipsis, before it
      is escaped, so a cut never splits an HTML entity or an emoji.
- A missing variable throws `INTERNAL`: a broken template is a programming
  error caught in tests, never a half-rendered email in an inbox.

## Modes and degraded behavior

The mode split follows the transport, not a `MAIL_MODE` variable:

- **Tests and the emulator** — `FakeMailWrapper` records messages in memory
  (and logs them under the emulator) instead of delivering. Assert with
  `setMailWrapperForTests(new FakeMailWrapper())` and `lastMessageTo(...)`.
- **Deployed with the `EMAIL` capability** — the platform provisions the
  SMTP account (`SMTP_HOST` etc., see `env.manifest.json`) and mail actually
  sends.
- **Deployed without it** — `sendTemplatedMail` degrades to a log line and
  returns `false`. Transactional mail is **best-effort by design**: a send
  failure must never fail the flow it rides on (see the receipt's try/catch
  in `PaymentsService`).

## The transport: SMTP or the platform mail gateway

The platform stages `MAIL_TRANSPORT` per environment
(`DependencyWrappers/MailWrapper/MailTransport.ts`):

| `MAIL_TRANSPORT`                               | Transport                             | Sign-in codes (`sendCode`)                                                                                                                                                     | Templated mail                                                                                                                                                   |
| ---------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| unset, `smtp`, anything else                   | `SmtpMailWrapper` (exactly as before) | rendered here, sent over SMTP, kernel quota applies                                                                                                                            | SMTP, kernel quota applies                                                                                                                                       |
| `gateway` with `MAIL_API_URL` and `MAIL_TOKEN` | `GatewayMailWrapper`                  | `POST $MAIL_API_URL/send` with `{kind:"auth", to, template, code, linkToken, redirectTo}` only; the platform renders the stored template, builds the link and picks the sender | `{kind:"customer", to, subject, html, idempotencyKey}`, with `from` only when `MAIL_FROM` is set; see [the sender](#the-sender-identity-branded-sending-domains) |
| `gateway` with the token missing               | SMTP (logged once as an error)        | as SMTP                                                                                                                                                                        | as SMTP                                                                                                                                                          |

Under the gateway the environment holds no shared provider credential: it
authenticates with its own token (`Authorization: Bearer`). The kernel's own
daily quota is skipped because the platform counts and caps there.

Failure is closed. A sign-in email the gateway did not send deletes the code
row and throws. Every refusal about the address, caps included (suppressed,
invalid, not a member of the organisation on a free project, too many codes
to this address, the environment's hourly or daily sign-in cap; the same for
an SMTP relay's 5xx refusal), is one `INVALID_ARGUMENT` with one generic
sentence ("We couldn't send a sign-in email to that address. Check it, or try
again later.") and no detail, answered no sooner than a 1.5 s floor like a
real send, so a caller cannot tell the cases apart. The reason is in the
server log, and the project owner sees it in the platform's mail log
(`spaceboy mail log`). Anything transient (gateway down, provider failure)
is `UNAVAILABLE` "We could not send your code. Try again in a minute.", with
one `console.error` line with the reason (never the code).

When this app cannot send sign-in mail at all, the answer is honest instead:
`FAILED_PRECONDITION` "Sign-in email is not set up for this app yet.", the
same for every address and checked before any address is looked at (so it
never tells whether an account exists), with the reason in the server log
only (`[Auth] Sign-in email is not set up: ...`). That is: no SMTP host; an
SMTP account staged with no password (the platform no longer hands its shared
password to apps, so an environment on a kernel without the gateway gets
none; its deploy carries the `SIGN_IN_MAIL_KERNEL_TOO_OLD` notice); or the
gateway asked for without its token (`MailWrapper.setupProblem`). Password
sign-up never auto-confirms in a deployed environment; with no transport it
is refused. A templated message the gateway refuses returns `false` like a
spent quota, with the gateway's reason and sentence in the log. With no
sender (`no_sender_domain`, or `from_not_allowed` for a `MAIL_FROM` off the
bound domain) that line is a `console.error` naming the commands to run,
because every templated message fails the same way until it is fixed.

### When the gateway answers late: `unconfirmed`

A late answer is not a refusal. The gateway scales to zero, and a send can
wait for it to start (one took 31 s and was delivered after the app had
given up at 30 s). Every templated send carries an idempotency key: the
caller's (`idempotencyKey`), or one `GatewayMailWrapper` makes per call. The
gateway never sends one key twice and keeps the key with the message.

When the answer may have been lost (the 30 s timeout, also while reading the
body; a connection reset, aborted or timed out mid-exchange; an HTTP 5xx
other than the gateway's own "not configured" answers) or the gateway says
the key was already used (`409 idempotency_key_reused`), the wrapper does not
send again. It asks `GET $MAIL_API_URL/sends?idempotencyKey=…` once, with a
5 s timeout. Delivered or held settle it, and refused or failed throw as
before. Anything else (unknown, accepted, or a lookup that fails or is
missing on an older platform) throws `MailGatewayUnconfirmedError`, which
carries the key. A refused connection or a DNS failure never reached the
gateway and stays `unreachable`. `sendMail` resolving always means the
gateway accepted the message.

| Call                                                          | Answer                                                                                                          |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `mailService.sendTemplatedMailOutcome({ …, idempotencyKey })` | `"sent"`, `"held"`, `"not_sent"` or `"unconfirmed"`                                                             |
| `mailService.sendTemplatedMail(…)`                            | `true` for sent or held; `false` otherwise (unchanged)                                                          |
| `mailService.sendStatus(idempotencyKey)`                      | `{ status: "accepted" \| "delivered" \| "held" \| "refused" \| "failed" \| "unknown", … }`; `undefined` on SMTP |

**The key contract.** A key names one logical email attempt.

- Repeat a key only to settle or retry a send that came back `unconfirmed`
  (or `failed`), within the gateway's 23-hour resume window. The gateway
  answers from its record and sends nothing twice.
- A `held` or `refused` answer is final for its key: repeating the key
  returns the same answer and sends nothing.
- A deliberate resend (an operator's resend, the next day's retry after a
  cap, changed content) uses a new key, for example with a suffix:
  `order:<id>:ready:2`.
- Keys are unique per environment for the project's life. A key built only
  from database ids can collide after a development database reset (the new
  row's id may match an old key, and the gateway then answers with the old
  send). Add a part that does not repeat, such as a random suffix stored
  with the record or the record's creation time.

To reconcile, store the key with the record and store `"unconfirmed"` as its
own state, never as not sent. Later (a scheduled job, or the next time the
record is read), call `sendStatus(key)`:

- `delivered` or `held` settle it.
- `refused` or `failed` mean it did not go. A retry of `failed` inside 23 h
  may reuse the key; anything else needs a new key.
- `unknown` or `accepted` mean ask again later.

Sign-in mail takes no key at the gateway, so a lost answer there stays
`UNAVAILABLE` "try again".

`kernel-contract.json` lists `"mail-gateway-transport"` in `capabilities`:
that is how the platform knows this kernel can send through the gateway.

## The daily send quota

Standalone EMAIL means arbitrary app-authored sending on the **shared
platform SMTP account**, where one spammy deploy damages deliverability for
every customer on the default sender. The guardrail is a per-project daily
quota, enforced at the shared transport layer: both callers of `MailWrapper`
— `mailService.sendTemplatedMail` and the auth kernel's code emails —
reserve a slot in `MailQuotaService` before handing a message to the
transport.

- **The limit** comes from `MAIL_DAILY_QUOTA` (staged per environment by the
  platform; see `env.manifest.json`). Unset, empty, or `0` means the kernel
  default of **200 sends per day**; a **negative value means unlimited** —
  the posture for projects that moved to their own verified sender domain
  and reputation.
- **Counting** is per UTC calendar day in the `mail_send_counters` table:
  one row per day, template and auth mail incrementing the same counter
  (they share the SMTP account, so they share the quota). The check is
  count-then-send with no locking, so **concurrent sends racing the read can
  overshoot the cap by a few messages** — an accepted trade for a lock-free
  send path.
- **At the limit** template sends keep the kernel's degrade posture: a
  refused send returns `false` and never throws into domain code, exactly
  like a deploy with no SMTP. The exhaustion warning logs **once per
  category per UTC day** (per process instance), not per send.
- **The auth carve-out**: auth mail (sign-in codes, confirmations, recovery)
  keeps sending until the shared counter reaches **twice the quota**. One
  counter, two thresholds — the simplest rule that guarantees a
  template-mail flood always leaves at least a full quota's worth of
  headroom for sign-in email. When even the 2x ceiling is hit, auth
  surfaces `RESOURCE_EXHAUSTED` instead of degrading silently (claiming a
  code was sent when it wasn't would strand the user).
- **Observability**: `mailQuotaService.remainingToday()` /
  `isQuotaExhausted()` are the reads a dashboard can surface; they report
  the template-mail quota (`remainingToday` is `Infinity` when unlimited).

## The sender identity (branded sending domains)

**Under the mail gateway** (`MAIL_TRANSPORT=gateway`, what the platform
stages for this kernel) sign-in mail and templated mail have different
senders, and the kernel still never hardcodes one:

- **Sign-in mail** goes from the platform's sign-in sender (the project's
  verified sign-in sender domain, else the platform's address), with the
  app's name. It works from the first deploy.
- **Templated mail** (`sendTemplatedMail`: receipts, welcome, invites)
  goes from the app's own mail domain. With `MAIL_FROM` unset the gateway
  sends from `hello@<domain>` on the `ACTIVE` mail domain bound to the
  environment (a binding with a `--match` pattern gets `*` replaced by
  `hello`), with the project's name as display name. Set `MAIL_FROM`
  (`"Name <desk@mail.example.com>"`) to pick another address on that domain.
  **With no mail domain bound there is no sender**: Spaceboy has no shared
  sending address, so the gateway refuses each message (`no_sender_domain`),
  writes it to the mail log as refused (`spaceboy mail log`), and the kernel
  logs a `console.error` naming the fix. The calling flow still succeeds.
  Adding a domain needs a paid plan or a published project:

    ```sh
    spaceboy mail domains add mail.example.com --target production
    spaceboy mail domains check mail.example.com --wait
    spaceboy mail domains bind mail.example.com --target development   # development too
    ```

    Mail starts going out as soon as the domain is `ACTIVE` and bound, with no
    code change or redeploy. The development test inbox keeps sign-in codes
    only, never templated mail.

**Over SMTP** (an older platform, or the gateway not staged) every send goes
out as `SMTP_SENDER_NAME <SMTP_SENDER_EMAIL>`: the kernel never hardcodes a
From address. Both values are platform-injected: by
default they point at the platform's shared sending address displaying the
app's own name, and when the app's owner verifies their own domain on the
platform dashboard (Domains page: DKIM/SPF records, checked by the
platform's email provider) the platform re-stages them as
`{name}@{their-domain}`, effective on the environment's next deploy.

DKIM signing happens **provider-side at the platform's SMTP relay** for
verified domains — this repo holds no keys and does no signing, which is
why there is no signing hook in `MailWrapper`. Auth emails additionally
pick up a sender change live (the `AUTH_EMAIL_CONFIG_SECRET` path in
`Services/Identity/BuiltinAuth/LiveAuthEmailConfig.ts`); the mail kernel
reads only the deploy-time env, so its sends adopt a new sender at the
next deploy.

## The auth exception

Built-in auth emails (sign-in codes, confirmations, recovery) predate this
kernel and keep the platform's `repobot.emails.json` contract — Go-template
variables and live-config overrides, in
`Services/Identity/BuiltinAuth/AuthEmailTemplates.ts`. They share the
`MailWrapper` transport (and therefore the daily send quota, with the
carve-out above) and the layout and brand, but not the template registry:
their defaults, and the committed `repobot.emails.json`, are built by the
same `EmailLayout.ts`. Don't migrate them; don't model new emails on them
either.

## Your own emails

`firebase/functions/src/Services/Mail/AppMailTemplates.ts` is the app's own
file: the kernel ships it empty as a seed file (docs/kernels.md, "Seed
files"), so a kernel refresh adds it to a project that lacks it and never
overwrites it afterwards. Never add an app email to `MailTemplates.ts`, the
kernel's registry.

- `appMailTemplates`: your templates, the same shape as the kernel's
  (`{ subject, content }`, see [one layout](#one-layout-for-every-email)).
- `appMailSamples`: invented values for each one. A template without a
  sample does not compile. The snapshot test and `npm run design:shoot`
  render every app template with them; write its snapshot with
  `UPDATE_EMAIL_SNAPSHOTS=1 npm test`.

`allMailTemplates` (what `sendTemplatedMail` sends from) is the kernel's
templates and yours, merged; `templateKey` accepts either
(`SendableMailTemplateKey`). `mailTemplates` / `MailTemplateKey` keep their
old meaning (the kernel's own) so code from an older kernel still compiles. **A key the kernel
already uses is an error**: the type check fails
(`appMailTemplateKeysAreOwn`) and loading the registry throws. Rename yours;
an app never silently replaces a kernel email, and a kernel refresh that adds
a key you already use fails loudly instead of changing what you send.

## Growing it

- **A new email** (booking confirmation, welcome note): add a template and
  its sample to `AppMailTemplates.ts`, call `sendTemplatedMail` from the
  owning domain's service, and test it through `FakeMailWrapper`.
- **Recipient addresses come from real flows** — the payments kernel records
  the buyer's email on the `purchases` ledger from Stripe Checkout; auth
  knows the account email. Never collect an email client-side just to mail it
  server-side without a domain reason.
- **Digests/scheduled mail** would add a scheduler, not change this kernel's
  contract: still template key + variables in, one send out.

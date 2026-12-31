# Field examples: what the placeholder promised, and what it says now

Captured from the real build at phone width (390 × 844 @2x) by
`scripts/field-examples-evidence.mjs`. The API is stubbed: nothing is created.

| Shot | What it shows |
| --- | --- |
| `01-register-neutral-email-and-phone.png` | Signup with `you@example.com` and `08012345678`. Before: `student@futa.edu.ng` (which read as "school addresses only") and `08012345678 or +2348012345678` (two formats to choose between, and the API then demanded the second). |
| `02-login-neutral-email.png` | Sign in shows the same neutral address example. |

## Why the placeholder mattered

A placeholder is the strongest sentence on a form. `student@futa.edu.ng` told a
graduate, a parent or a member of staff that the account was not for them, which
was never true: any email address opens an account. The phone one was worse, because
it was also a rule: registration compared the value against `^\+234\d{10}$`, so the
`080...` half of the example was rejected with "use international format".

Now the field shows one example, in the form a person actually types, and the API
accepts it: `normalize_nigerian_phone` turns `08031234567`, `8031234567`,
`2348031234567`, `+2348031234567` and the spaced or dashed spellings into
`+2348031234567` before the pattern check, on signup and on every profile save.

## Which numbers are accepted

Every Nigerian mobile prefix starts with 7, 8 or 9 after `+234`, and the rule now
says so explicitly (`^\+234[789]\d{9}$`, the documented default in
`app/config.py`, `.env.example` and `ENV_CONFIGURATION.md`, so a deployment that
never set the variable gets the same rule):

| Typed | Stored | Accepted |
| --- | --- | --- |
| `07031234567` | `+2347031234567` | yes |
| `08031234567` | `+2348031234567` | yes |
| `08131234567` | `+2348131234567` | yes |
| `09031234567` | `+2349031234567` | yes |
| `09131234567` | `+2349131234567` | yes |
| `0803 123 4567` | `+2348031234567` | yes |
| `06031234567` | rejected | no, not a mobile prefix |

Guards: `npm run test:field-examples` (source, part of `npm run build`) and
`holy-grills-backend/tests/test_phone_normalisation.py` (behaviour: every prefix
above, the stored form, the separators, and the rejected prefixes).

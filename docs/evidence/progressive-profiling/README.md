# Progressive profiling: evidence

Real captures of the built app, taken in headless Chromium with the API stubbed through request
interception. No account was created and no order was placed.

Regenerate with:

```bash
cd holy-grills-frontend
npm run build
PORT=4180 node scripts/serve-static.mjs &
node scripts/progressive-profiling-evidence.mjs --states   # the images below
node scripts/progressive-profiling-evidence.mjs --flow     # the request-level walkthrough
```

The Chromium prerequisite is the recorded workaround in `scripts/screenshot-preview.mjs`: npm is
reachable, the CDN is not, so `@sparticuz/chromium` provides the binary and `scripts/nss-stub.py`
provides the NSS/NSPR stubs it loads against.

| File | State |
| --- | --- |
| `01-signup-stage-one.png` | Signup: name, nickname, email, phone, campus, password, referral, terms and the promotion opt-in. No study fields, no birthday. |
| `02-step1-school-and-department.png` | Dashboard, step 1: the icon header, the three-step rail and the step question, with the department waiting for the school. |
| `03-step1-school-then-department.png` | Dashboard, step 1 with the school chosen and the department filtered to that mapping. |
| `04-step2-level.png` | Dashboard, step 2: level, with step 1 ticked and step 3 ahead. |
| `05-step3-birthday.png` | Dashboard, step 3: the birthday, its reason and the set-once note. |
| `06-dashboard-complete-no-card.png` | Complete profile: the card is gone. |
| `07-profile-card.png` | Profile page: the same step in its calm form. |
| `08-checkout-choice.png` | Checkout with an incomplete profile: both choices, order button waiting. |
| `09-checkout-guest-note.png` | Checkout after choosing the guest path: what a guest order is, and no claim about how it is paid. |
| `10-checkout-complete-profile.png` | Checkout after choosing to complete the profile: step 1 runs inline, cart intact. |
| `11-flow-complete.png` | End of the driven flow, tour and toast cleared: card gone, session says complete. |

## What the flow run proves

`--flow` drives the real app and inspects what the browser actually sent:

- the registration payload carries identity, campus and the promotion opt-in, and no study fields or birthday;
- step 1 saves `{"department": "Computer Science"}` and nothing else;
- step 2 saves `{"academic_level": "300L"}` and nothing else;
- step 3 saves `{"date_of_birth": "2004-05-01"}` and nothing else;
- the card disappears once the profile is complete;
- the step action names the next step ("Continue to level", "Continue to birthday", "Finish profile"), so the same control is found at every step.

Backend behaviour behind those payloads is covered by `holy-grills-backend/tests/test_profile_completion.py`
(34 tests), and the build gate `npm run test:progressive-profiling` (87 checks).

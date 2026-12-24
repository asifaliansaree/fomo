# Test table

Run on 22 December 2026 (reminders added on 24 December) with Node.js 24.21 and MongoDB Community 9.0.9 on macOS.
**A** = covered by the automated suite (`npm test`, 34 of 34 passed). **B** = done step by step in Chrome against a separate test database.

| SRS | What was tested | Steps | Expected | Actual | Result | How |
| --- | --- | --- | --- | --- | --- | --- |
| FR-1 | Sign up with a code | Fill in the form, enter the 6-digit code | Account created, signed in | 201, “Hi, …” page opens | Pass | A, B |
| FR-1 | Code goes to the email or number used | Sign up once with an email, once with a number | One message each, to the right place; log in with either | Same; +92 and 0 count as the same number | Pass | A, B |
| FR-1 | Wrong code, bad fields | Send a wrong code; send short name, bad email, no interests | 422 with a message for each field | 422, 7 field errors | Pass | A |
| FR-1 | Log in | Right and wrong password | 200 / 401 | 200 / 401 | Pass | A, B |
| FR-1 | Reset a forgotten password | Ask for a link, open it, set a new password, reuse the link | New password works, old one and old sessions don't, link works once | 200, then 401 for the old password and 410 for the reused link | Pass | A, B |
| FR-2 | Privacy of the profile | Switch “Public profile” off | Initials disappear from crews | Initials no longer returned | Pass | A |
| FR-3 | Badge follows the admin's decision | Look at a verified and an unverified host | “Verified” only after approval | Shown as expected | Pass | B |
| FR-4 | Join a public crew | Crews → Join | Member at once, chat opens | Joined, chat visible | Pass | A, B |
| FR-4 | Join an approve-only crew | Ask to join, try the chat, founder approves | 403 until approved, then 200 | 403, then 200 | Pass | A, B |
| FR-5 | Search and filters | Search “khel” (Urdu for sport) | Sports events | Padel and other sports events | Pass | B |
| FR-6 | Overselling | Many people book the last spots at the same moment | Only as many bookings as spots | Never more than capacity | Pass | A |
| FR-7 | Live availability | Book a slot, load the calendar again | Slot shows as taken | Taken | Pass | A |
| FR-8 | Double booking a court | Two people hold the same slot | One 201, one 409 | 201 and 409 | Pass | A |
| FR-8 | Database refuses duplicates | Insert a second active booking for a slot directly | Duplicate key error | Error E11000 | Pass | A |
| FR-9 | Pay the host | Reserve, enter the transaction ID, host confirms | awaiting_payment → payment_sent → confirmed | Same | Pass | A, B |
| FR-9 | Double tap on Reserve | Send the same order twice | One booking | Same reference returned | Pass | A |
| FR-9 | Unpaid reservation | Wait past the deadline | Spot released | Status expired | Pass | A |
| FR-10 | Chat privacy | Read the chat as a non-member; send a phone number | 403; number hidden | 403; “[number hidden]” | Pass | A, B |
| FR-11 | Cancel | Cancel before paying, and after | Nothing owed; refund by the host's rule | 0; full amount | Pass | A, B |
| FR-12 | List an event | Fill in the form, admin approves | Hidden, then public | pending → published | Pass | A, B |
| FR-12 | Edit an event | Change the title; change the date after someone booked | Goes back to review; date refused | pending; 422 | Pass | A, B |
| FR-12 | Remove an event | Hold “Remove” | Listing gone, guests' bookings cancelled | 200, booking cancelled with a note | Pass | A, B |
| FR-13 | Admin only | Open the queue as a member | 403 | 403 | Pass | A |
| Extra | Reminder emails | Book a plan, run the reminder job 25 and 23 hours before it, and twice at once | One email, only inside the last 24 hours; none if cancelled, unpaid or switched off | Same | Pass | A |
| FR-20 to 23 | Age gate and permits | Book an 18+ event without confirming; list a music event without a permit | 422 for both | 422 for both | Pass | A |
| Security | Request without the client header | POST without `X-Fomo-Client` | 403 | 403 | Pass | A |
| Security | Query operators as input | Send `{"$gt": ""}` as an email | Treated as bad input | No login, no data | Pass | A |
| Errors | Broken input | `null` as the body, `/%E0%A4%A`, odd values to 22 routes | 400 or 422, never 500 | No 500 | Pass | A |
| Accessibility | axe-core on 34 screens, phone and desktop | Load each page and run the audit | No violations | 0 violations | Pass | B |
| Responsive | 320 to 1920 px | Look for sideways scrolling | None | None after the fixes below | Pass | B |

## Problems found and fixed

| Problem | Cause | Fix |
| --- | --- | --- |
| A stranger could join a “Members approve” crew and read its chat | The joining rule was saved but never checked | Requests are stored apart from memberships; only the founder can turn one into a membership |
| `null` as a request body, or a broken URL, gave a 500 | Valid JSON that isn't an object, and `decodeURIComponent` throwing | Both are checked and answered with 400 |
| “Forgot password” did nothing | Only a log line had been written | One-time, 30-minute links; the database stores only a hash of the token |
| Hosts could not edit or remove events | Missing routes | `PUT` and `DELETE /api/host/events/:id`, with rules that protect guests who already booked |
| Green and orange text was hard to read (contrast 3.0 and 4.0) | One colour was used for both dots and text | Darker text colours, all at least 4.5 to 1 |
| On phones a picture tile covered the search box on Home | A fixed-height area was too short | Taller area, tile moved up |
| Pages were up to 168 px too wide between 1000 and 1175 px | The top bar kept all its links too long | It becomes a menu below 1180 px |
| The page jumped while loading (layout shift 0.106) | The footer showed before the content | The main area always fills the screen |

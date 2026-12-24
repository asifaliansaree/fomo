# Notes for the final presentation

Read the code named in each answer before the presentation. The questions are individual, and "I can't explain it" counts against you.

## 1. Architecture

![Architecture](architecture.svg)

The browser loads one HTML page and builds every screen with JavaScript. It asks the server for data over HTTP as JSON. The server checks each request, applies the rules and reads or writes MongoDB. The browser never talks to the database.

## 2. One action from browser to database and back: reserving a free spot

1. The guest presses **Reserve**. `public/js/forms.js` checks the fields and `placeOrder()` calls `API.post('/api/orders', …)`.
2. `public/js/core/api.js` sends `POST /api/orders` with a JSON body, the session cookie and the header `X-Fomo-Client: web`.
3. `server/app.js` finds the route, checks the header, reads the JSON, and looks the session up in MongoDB.
4. `server/routes/bookings.js` validates the fields again, waits its turn for that event (`inTurn`), counts the spots already taken and inserts the booking.
5. MongoDB checks the unique indexes. A repeated `orderKey` is refused, and the first booking is returned instead.
6. The server answers `201 Created` with the booking, and the browser draws the confirmation ticket.

## 3. Real requests and responses

Captured from the running app; long bodies are shortened with `…`.

```http
POST /api/orders                       (signed in, X-Fomo-Client: web)
{"idempotencyKey":"report-example-1","type":"event","eventId":"saidpur-photo-walk","tierId":"rsvp","qty":1,"name":"Ayan Malik","phone":"03111111111","email":"demo@fomo.pk"}

HTTP/1.1 201 Created
{"booking":{"ref":"FOMO-97842C","title":"Photography Walk: Saidpur Golden Hour","line":"RSVP × 1","total":0,"status":"confirmed",…}}
```

```http
POST /api/orders                       (same route, bad details)
{…,"qty":9,"name":"A","phone":"123","email":"x"}

HTTP/1.1 422 Unprocessable Entity
{"error":{"code":"invalid_input","message":"Some details need fixing.","fields":{"name":"The name on the booking needs at least 2 characters.","phone":"Use a Pakistani mobile number, e.g. 0312 3456789.","email":"Enter an email like name@example.com."}}}
```

```http
GET /api/events/margalla-morning-hike

HTTP/1.1 200 OK
{"event":{"id":"margalla-morning-hike","title":"Margalla Morning Hike: Trail 5","cap":40,"taken":20,"left":20,…}}
```

```http
GET /api/admin/queue                   (signed in as an ordinary member)

HTTP/1.1 403 Forbidden
{"error":{"code":"forbidden","message":"Only the FOMO trust team can open this."}}
```

| Method | Used for | Example |
| --- | --- | --- |
| GET | Reading; changes nothing | `/api/events/:id` |
| POST | Creating, or doing something | `/api/orders`, `/api/auth/login` |
| PUT | Replacing the whole thing | `/api/host/events/:id` |
| PATCH | Changing a part | `/api/me/prefs` |
| DELETE | Removing | `/api/host/events/:id` |

| Status | Meaning here |
| --- | --- |
| 200, 201 | Worked; 201 when something was created |
| 400 | The request itself is broken (not a JSON object, bad URL) |
| 401, 403 | Not signed in; signed in but not allowed |
| 404, 405 | Doesn't exist; wrong method for this address |
| 409 | Clashes with something, for example the slot was just taken |
| 410 | Existed but expired, for example a 10-minute hold or a reset link |
| 413, 422 | Too large; understood, but some fields are wrong |
| 429 | Too many attempts |
| 500 | A fault on our side |

## 4. Security

| Measure | Threat | Where |
| --- | --- | --- |
| scrypt password hashing with a random salt | A stolen database would reveal passwords; the salt stops ready-made lookup tables, and scrypt makes guessing slow | `hashPassword` in `lib/auth.js` |
| Session token in an `HttpOnly`, `SameSite=Lax` cookie, only its hash in the database | Scripts can't read the cookie; a stolen database can't be used to sign in | `createSession` in `lib/auth.js` |
| Required header `X-Fomo-Client` | CSRF: another site can make a browser send our cookie, but it can't add this header without our permission (CORS), which we never give | `respond` in `app.js` |
| Validation on the server | Anyone can skip the browser's checks by calling the API directly | `lib/validate.js` |
| Only text goes into queries (`text()`) | NoSQL injection such as `{"$gt": ""}` in place of an email | `lib/db.js` |
| Escaping all output (`esc()`) and a Content-Security-Policy | XSS: names and chat messages can't run as code | `core/util.js`, `lib/http.js` |
| Rate limits | Guessing passwords and codes | `rateLimiter` in `lib/http.js` |
| Secrets in environment variables | Passwords leaking through the repository | `.env.example` |

HTTPS comes from the hosting service; the cookie is then marked `Secure`.

## 5. Lighthouse: before and after

Same computer, same starting data, Lighthouse in headless Chrome, 22 December 2026. Scores move by a few points between runs, so run it again on your deployed site.

| Page | Performance | Accessibility | First paint | Layout shift |
| --- | --- | --- | --- | --- |
| Home, desktop | 85 → **100** | 95 → **100** | 1.4 s → 0.3 s | 0.106 → 0 |
| Home, mobile | 84 → **99** | 91 → **100** | 3.0 s → 1.1 s | 0.002 → 0.005 |
| Explore, desktop | 88 → **100** | 95 → **100** | 1.4 s → 0.3 s | 0.103 → 0.005 |
| Explore, mobile | 88 → **100** | 95 → **100** | 3.0 s → 1.1 s | 0.001 → 0.005 |

What was changed because of the audit:

1. **Web fonts no longer hold up the page**, and text files are compressed (gzip). The first paint is about three times faster.
2. **The main area fills the screen while loading**, so the footer no longer jumps.
3. **Text colours** were darkened to at least 4.5 to 1.
4. **Labels, heading order and tap sizes** were corrected.

## 6. Questions you should be able to answer

**How is a password stored?** `hashPassword` makes 16 random bytes (the salt), runs scrypt, and stores `scrypt$salt$hash`. At login the same steps run again and the two hashes are compared with `timingSafeEqual`, so the time taken gives nothing away.

**What happens when I log in?** The server creates a random 32-byte token, stores its SHA-256 hash in `sessions`, and sends the token as a cookie. Every later request carries the cookie, and `userFromRequest` hashes it and looks it up. Logging out deletes the session.

**Why not just use the browser's checks?** They help the user but can be skipped with one `curl` command.

**What does the CSRF header do?** See the table above. `SameSite=Lax` is a second layer.

**What is a unique index, and where do you rely on one?** MongoDB refuses a second document with the same value. `one_active_booking_per_slot` covers only active bookings, so a cancelled slot can be booked again. If two people tap together, both inserts reach the database and one gets error 11000, which becomes 409.

**How do you stop overselling an event?** Capacity is a count, so an index can't help. Orders for the same event wait in a queue (`inTurn` in `lib/db.js`): count, then insert. This works for one server process. With several, it would need a transaction.

**What is an idempotency key?** A random ID made when checkout opens. If the same order arrives twice, the second gets the first booking back.

**Why MongoDB?** Events have different shapes (some repeat weekly, some have tiers or permits), which suits documents. The price: links between collections are not checked by the database, so our code has to.

**Why no framework?** It let us show how routing, state and rendering work. The price is more code of our own.

**What are the limits?** One server process, no SMS provider, emails only when an email account is connected, no document upload for verification, and hosts must confirm payments by hand.

## 7. Order for the demo (10 to 12 minutes)

Run `npm run demo` first. Use two browser windows, one normal and one private.

1. Home, search “khel”, open an event.
2. Sign up with the code; show a field error on the way.
3. Reserve a paid spot, enter a transaction ID.
4. Window 2, admin: confirm that payment, and approve “Calligraphy Basics”.
5. Ask to join *Builders & Founders*, show the closed chat, approve as admin, chat with a phone number in the message.
6. Book a court; try the same slot in the other window.
7. As `demo@fomo.pk`: edit, then remove a listing.
8. Show the records in MongoDB Compass or `mongosh fomo`.

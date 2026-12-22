# fomo

**Your city. Your people. Your next story.**

fomo is a free platform for things to do in Islamabad and Rawalpindi: discover what's on near you, join interest-based crews, book sports courts, and list your own events. Every account can both join plans and host them. fomo never handles money: guests pay hosts directly (JazzCash, Easypaisa, Raast, bank transfer or cash) and the host confirms the payment, Airbnb-style but with no money passing through the platform.

This repository is a complete, working local build:

- a **MongoDB database** holding all the data: accounts, events, crews, venues, bookings, reviews, chat;
- a **Node.js server** with a JSON API, sign-up with SMS-style codes, sessions, court holds, bookings, refunds, organizer listings and a trust-team console;
- a **web app** (plain HTML, CSS and JavaScript) in the approved "warm paper + electric violet" design;
- **automated tests** that exercise the API end to end.

The only npm dependency is the official `mongodb` driver.

---

## Quick start

You need **Node.js 20.19 or newer** (https://nodejs.org) and **MongoDB Community Server** running on this computer.

1. Make sure MongoDB is running (Homebrew install):

   ```bash
   brew services start mongodb-community
   ```

2. In this folder, install the MongoDB driver (once):

   ```bash
   npm install
   ```

3. Start fomo:

   ```bash
   npm start
   ```

4. Open **http://localhost:3000** in your browser.

On the first start fomo creates a database called `fomo` in your MongoDB server. If `server/data/db.json` from an older version exists, its accounts, crews and bookings are copied in; otherwise the starting content is added. After that everything is read from and written to MongoDB, and the JSON file is no longer used.

To stop the server, press `Ctrl+C` in the terminal.

### Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Member | `demo@fomo.pk` | `demo12345` |
| Admin (the only staff account) | `admin@fomo.pk` | `admin12345` |

You can also create your own account. The 6-digit verification code is **printed in the terminal** (standing in for SMS) and, in development, shown on the page too.

### Useful commands

| Command | What it does |
| --- | --- |
| `npm start` | Runs the server on http://localhost:3000 |
| `npm run dev` | Same, but restarts automatically when you edit server files |
| `npm test` | Runs the API test suite (19 end-to-end tests) in a throwaway database that is dropped afterwards |
| `npm run seed` | Adds the starting content if the database is empty; changes nothing otherwise |
| `npm run db:reset` | **Erases the `fomo` database**, accounts and bookings included, and adds the starting content again |
| `PORT=4000 npm start` | Runs on another port (Windows PowerShell: `$env:PORT=4000; npm start`) |

In VS Code you can also press **F5** and choose **Run fomo server** or **Run tests** (see `.vscode/launch.json`), which lets you set breakpoints in the server code.

---

## Try these flows

1. **Near me.** Click **Near me** in the top bar and allow location (or pick your area). Home gets a "Happening near you" section, cards show distances, and Explore can sort by *Nearest to me* and filter *Within 3/5/10/20 km*. The location stays in the browser; it is never sent to the server. (Browsers only allow location on `localhost` or HTTPS.)
2. **Reserve and pay the host.** Open *Creative Pottery Workshop* → Reserve a spot → add details → you see the host's account details, the amount and your booking reference. Enter the transaction ID → the booking shows **Paid · host to confirm**. Log in as `admin@fomo.pk` (who handles the sample listings, which have no owner account) → Your hosting → Guests and payments → **Confirm received**. The guest's booking turns **Confirmed**.
3. **Book a court.** Venues → *Court Nine* → pick a slot → Reserve. The slot is held for 10 minutes while you add details, then reserved while you pay the venue.
3. **Join a crew and chat.** Crews → *Weekend Hikers* → Join. Type a phone number in chat: the server hides it.
4. **Host an event.** Any account: **List your event** → fill it in, add how guests pay you (saved for next time), optionally pin the exact location. It stays private ("In review") until the admin approves it in the **Admin console**. Guests who reserve then pay you directly, and you confirm them under **Guests and payments**.
5. **Cancel a booking.** Account → My plans → Cancel. Nothing is owed if you hadn't paid; otherwise the host's refund rule applies and the host refunds you directly.
6. **Search in Roman Urdu.** Try `khel`, `mausiqi`, `pahar` or `khana`.

---

## What's real and what's simulated

| Area | Status in this build |
| --- | --- |
| Accounts, passwords, sessions | Real. scrypt password hashing, HttpOnly session cookies, server-side role checks |
| Phone verification | Real flow; the code is printed in the terminal instead of sent by SMS |
| Event and venue data | In MongoDB. The starting records are labelled “Sample listing”; listings from members are not |
| Member counts, spots taken, ratings | Counted from real memberships, bookings and reviews |
| Court availability | Real holds and bookings only |
| Payments | **Not handled by fomo.** Guests pay hosts directly; hosts confirm. Unpaid reservations are released after 24 hours. Sample payout details are not real accounts |
| Location | Browser geolocation, kept in the browser. Area centre points are in the `areas` collection |
| Emails and reminders | Logged in the terminal; no email service connected |
| Photos | Generated colour "aura" artwork stands in for real event photography |
| Database | MongoDB Community Server, database `fomo` |

Every screen that depends on a simulated piece says so.

---

## Project structure

```
fomo/
├── package.json            Scripts and the MongoDB driver
├── server/
│   ├── index.js            Starts the HTTP server
│   ├── app.js              Router, CSRF check, auth and role checks
│   ├── lib/
│   │   ├── db.js           MongoDB connection, collections and indexes
│   │   ├── auth.js         Password hashing, sessions, verification codes
│   │   ├── validate.js     Centralised input validation
│   │   ├── domain.js       Business rules: availability, fees, refunds, views
│   │   ├── payout.js       Validates a host's "how guests pay me" details
│   │   ├── geo.js          Finds coordinates for "near me"
│   │   ├── http.js         JSON responses, body parsing, rate limits, static files
│   │   └── time.js         Pakistan Standard Time helpers
│   ├── routes/             public, auth, me, crews, bookings, host, admin
│   ├── seed/               Starting content, first-run setup and the old-file import
│   ├── data/               Old JSON data file, only read by the first-run import
│   └── uploads/            Private permit uploads (git-ignored, never served)
├── public/                 The web app (served as static files)
│   ├── index.html
│   ├── css/styles.css      Design system: tokens, components, layouts
│   └── js/app.js           Router, views, API calls
├── tests/api.test.js       End-to-end API tests (node:test)
└── docs/api.http           Example API calls for the VS Code REST Client extension
```

---

## API overview

All endpoints are under `/api` and return JSON. State-changing requests must send the header `X-Fomo-Client: web` (a CSRF guard) and `Content-Type: application/json`.

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| GET | `/api/bootstrap` | anyone | Events, crews, venues, categories, current user |
| GET | `/api/events`, `/api/events/:id` | anyone | Published events |
| GET | `/api/availability?date=YYYY-MM-DD` | anyone | Slot states for every venue |
| POST | `/api/auth/signup` → `/api/auth/verify` | anyone | Create an account with a verification code |
| POST | `/api/auth/login`, `/api/auth/logout` | anyone | Sessions |
| GET | `/api/me/bookings` | member | Your bookings with refund previews |
| PUT/DELETE | `/api/me/saved/:eventId` | member | Save or unsave |
| PATCH | `/api/me/prefs` | member | Privacy and reminder settings |
| DELETE | `/api/me` | member | Delete your account |
| POST | `/api/holds` | member | Hold a court slot for 10 minutes |
| POST | `/api/orders` | member | Reserve a spot (free: confirmed; paid: awaiting payment). Idempotent |
| POST | `/api/bookings/:ref/paid` | member | Guest marks the payment as sent, with a transaction ID |
| POST | `/api/bookings/:ref/review` | member | Rate a plan you went to, once per booking |
| POST | `/api/bookings/:ref/cancel` | member | Cancel under the host's refund rule |
| PUT | `/api/me/payout` | member | Save your default payment details |
| GET | `/api/host/bookings` | member | Guests and payments for your listings |
| POST | `/api/host/bookings/:ref/decision` | member | `confirm`, `not_received` or `release` |
| POST | `/api/crews`, `/api/crews/:id/join`, `/leave` | member | Crews |
| GET/POST | `/api/crews/:id/messages` | crew member | Members-only chat |
| POST | `/api/reports`, `/api/venues/:id/messages`, `/api/venue-requests` | member | Trust and venue contact |
| GET/POST | `/api/host/overview`, `/api/host/events` | member | Your hosting (every member) |
| GET/POST | `/api/admin/queue`, `/api/admin/decisions` | staff only | Review queue and audit log |

---

## How it maps to the SRS

| SRS requirement | Where |
| --- | --- |
| FR-1 Register and log in with OTP | `routes/auth.js`, sign-up screens |
| FR-2 Public profile | Account → Profile |
| FR-3 Verification and badges | Verified badges, trust console verification queue |
| FR-4 Crews: create, join, leave | `routes/crews.js`, Crews screens |
| FR-5 Event list with filters and detail page | Explore (filters kept in the URL), event pages |
| FR-6 Capacity and RSVP | Server-side capacity checks in `routes/bookings.js` |
| FR-7 Venues with live availability | `/api/availability`, Venues screens |
| FR-8 10-minute hold, no double booking | `POST /api/holds` and the final check in `POST /api/orders` |
| FR-9 Payment | Off-platform: host payout details shown after reserving, transaction ID, host confirmation (`routes/bookings.js`) |
| FR-10 In-app chat after joining, contacts hidden | Members-only crew chat with masking |
| FR-11 Cancel under the stated refund rule | `refundFor` in `lib/domain.js` |
| FR-12 Host and venue portal | Organizer portal |
| FR-13 Admin panel | Trust team console |
| FR-20 to FR-23 (category rules, age gate, NOC, banned content) | Age confirmation, permit upload, review before publishing |

---

## Going to production

These are the pieces to swap before real users and real money:

1. **Database.** Turn on MongoDB authentication and put the connection string in `MONGODB_URI`, and set up backups. Court slots are protected by a unique index, so the database itself refuses double bookings. Event capacity is checked one order at a time inside a single server process: before running several server processes, move MongoDB to a replica set and do that check in a transaction.
2. **Payments.** fomo deliberately takes no payments. Hosts are responsible for confirming money they receive and for refunds. Have a lawyer check your terms make this clear, and keep the report button prominent so guests can flag hosts who don't confirm or refund.
3. **SMS and email.** Send the verification code through an SMS provider instead of printing it, and set `NODE_ENV=production` so the code is never returned in API responses.
4. **Photos.** Replace the generated artwork with real event photography and an image CDN.
5. **Hosting.** Run behind HTTPS (the session cookie becomes `Secure` automatically when `X-Forwarded-Proto: https` is set by your proxy), set `PUBLIC_URL` for the sitemap, and change or remove the demo accounts in `server/seed/seed.js`.
6. **Legal.** Have a Pakistani lawyer review the terms, refund policy and event-permit rules.

### Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Use `0.0.0.0` to open it to your local network |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017` | MongoDB connection string |
| `MONGODB_DB` | `fomo` | Database name |
| `PUBLIC_URL` | `http://localhost:3000` | Used in `sitemap.xml` |
| `NODE_ENV` | (unset) | `production` hides the verification code from API responses |

With Node 20.6+ you can put these in a `.env` file (see `.env.example`) and run `npm run start:env`.

---

## Troubleshooting

- **"Port 3000 is already in use"**: another app is using it. Run `PORT=4000 npm start` (PowerShell: `$env:PORT=4000; npm start`).
- **"Can’t reach MongoDB"** on start: run `brew services start mongodb-community`, then `npm start`.
- **"Can't reach the fomo server"** in the browser: the server stopped. Run `npm start` again.
- **Fonts look plain**: the Geist and Bricolage Grotesque fonts load from Google Fonts, so you need an internet connection. Everything else works offline.
- **Start over with fresh data**: stop the server and run `npm run db:reset`. This erases every account and booking.
- **Look at the data**: run `mongosh fomo`, or connect MongoDB Compass to `mongodb://127.0.0.1:27017` and open the `fomo` database.

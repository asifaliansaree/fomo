# fomo

Repository: https://github.com/asifaliansaree/fomo

**Your city. Your people. Your next story.**

fomo is a free platform for things to do in Islamabad and Rawalpindi: discover what's on near you, join interest-based crews, book sports courts, and list your own events. Every account can both join plans and host them. fomo never handles money: guests pay hosts directly (JazzCash, Easypaisa, Raast, bank transfer or cash) and the host confirms the payment, Airbnb-style but with no money passing through the platform.

This repository is a complete, working local build:

- a **MongoDB database** holding all the data: accounts, events, crews, venues, bookings, reviews, chat;
- a **Node.js server** with a JSON API, sign-up with a 6-digit code by email or SMS, sessions, court holds, bookings, refunds, organizer listings and a trust-team console;
- a **web app** (plain HTML, CSS and JavaScript) in the approved "warm paper + electric violet" design;
- **automated tests** that exercise the API end to end.

The only npm dependency is the official `mongodb` driver.

---

## Quick start

You need **Node.js 20.19 or newer** (https://nodejs.org) and **MongoDB Community Server** (https://www.mongodb.com/try/download/community) running on this computer.

### 1. Start MongoDB

| System | Install | Start | Check it is running |
| --- | --- | --- | --- |
| **Windows** | Run the `.msi` from the link above, choose *Complete*, and keep *Install MongoDB as a Service* ticked | It starts by itself. Otherwise, in a terminal opened **as administrator**: `net start MongoDB` | `sc query MongoDB` says `RUNNING` |
| **macOS** | `brew tap mongodb/brew && brew install mongodb-community` | `brew services start mongodb-community` | `brew services list` |
| **Linux (Ubuntu/Debian)** | Add MongoDB's package source for your release (https://www.mongodb.com/docs/manual/administration/install-on-linux/), then `sudo apt install mongodb-org` | `sudo systemctl start mongod` (add `sudo systemctl enable mongod` to start it at boot) | `systemctl status mongod` |

No local MongoDB? A free MongoDB Atlas database works too: put its connection string in `MONGODB_URI` (see [Settings](#settings)).

### 2. Install and run

The same on every system, in this folder:

```bash
npm install
```

```bash
npm start
```

Open **http://localhost:3000**. To stop the server, press `Ctrl+C` in the terminal.

On the first start fomo creates a database called `fomo`, builds its indexes and adds the starting content by itself. There is no script to import.

### 3. Fill it with activity for a demo (optional)

A new database has no members, so crews and events look empty. This adds 20 made-up members who join crews, chat and book plans, plus two listings hosted by the demo member:

```bash
npm run demo
```

They are ordinary records that the app counts like any other, marked `demo: true`. `npm run demo:remove` takes them out again. Run it shortly before presenting: weekly events start counting again after each date passes.

### Demo accounts (local only)

| Role | Email | Password |
| --- | --- | --- |
| Member | `demo@fomo.pk` | `demo12345` |
| Admin (the only staff account) | `admin@fomo.pk` | `admin12345` |

These exist only for running fomo on your own computer. With `NODE_ENV=production` the demo member is not created and the admin gets the password in `ADMIN_PASSWORD`, or a random one that is printed once in the server log.

You can also create your own account with an email or a mobile number. Until you connect a service, the 6-digit code and password reset links are **printed in the terminal**, and in development the code is shown on the page too.

### Real emails and texts

People sign up with **an email or a Pakistani mobile number**. The 6-digit code goes to whichever one they used, and so do password reset links and the reminder 24 hours before each booked plan. Until you connect a service, these messages are printed in the terminal, and during development the sign-up code is also shown on the page.

Settings go in a file called `.env` (copy `.env.example`), which `npm start` reads. Git ignores it; never commit it.

**Email, with Gmail (free)**

1. Turn on 2-Step Verification for the Google account, then create an **App Password** at https://myaccount.google.com/apppasswords. Your normal password will not work.
2. Fill in the `SMTP_` lines and `MAIL_FROM` in `.env`.
3. Send yourself a sample, then restart fomo:

```bash
npm run mail:test -- you@example.com
```

**Texts, with Twilio (paid)**

Fill in `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM` from your Twilio account. Check Twilio's current rules and prices for Pakistan first. This has been tested against a stand-in, not with a real Twilio account. To use another SMS company, change only `twilio()` in `server/lib/notify.js`.

When fomo starts, it prints whether emails and texts are connected.

**Who gets a reminder:** anyone with a confirmed booking, or a payment the host has yet to confirm, unless they switched off *Reminders* in Settings. Nobody gets two for the same booking. Plans booked with less than 24 hours to go get none. The server must be running; if it was off at the 24-hour mark, the reminder goes out when it is back, as long as the plan hasn't started. A failed one is tried up to five times.

The sample accounts (`demo@fomo.pk`, `admin@fomo.pk`) are never sent anything; use your own account to try it.

### Useful commands

| Command | What it does |
| --- | --- |
| `npm start` | Runs the server on http://localhost:3000 |
| `npm run dev` | Same, but restarts automatically when you edit server files |
| `npm test` | Runs the API test suite (37 end-to-end tests) in a throwaway database that is dropped afterwards |
| `npm run demo`, `npm run demo:remove` | Adds or removes sample members, crew joins, chat and bookings |
| `npm run mail:test -- you@example.com` | Sends one sample reminder with the settings in `.env` |
| `npm run seed` | Adds the starting content if the database is empty; changes nothing otherwise |
| `npm run db:reset` | **Erases the `fomo` database**, accounts and bookings included, and adds the starting content again |
| `PORT=4000 npm start` | Runs on another port (Windows PowerShell: `$env:PORT=4000; npm start`) |

In VS Code you can also press **F5** and choose **Run fomo server** or **Run tests** (see `.vscode/launch.json`), which lets you set breakpoints in the server code.

---

## Try these flows

1. **Near me.** Click **Near me** in the top bar and allow location (or pick your area). Home gets a "Happening near you" section, cards show distances, and Explore can sort by *Nearest to me* and filter *Within 3/5/10/20 km*. The location stays in the browser; it is never sent to the server. (Browsers only allow location on `localhost` or HTTPS.)
2. **Reserve and pay the host.** Open *Creative Pottery Workshop* → Reserve a spot → add details → you see the host's account details, the amount and your booking reference. Enter the transaction ID → the booking shows **Paid · host to confirm**. Log in as `admin@fomo.pk` (who handles the sample listings, which have no owner account) → Your hosting → Guests and payments → **Confirm received**. The guest's booking turns **Confirmed**.
3. **Book a court.** Venues → *Court Nine* → pick a slot → Reserve. The slot is held for 10 minutes while you add details, then reserved while you pay the venue.
4. **Join a crew and chat.** Crews → *Weekend Hikers* → Join. Type a phone number in chat: the server hides it.
5. **Join a crew that approves members.** Crews → *Builders & Founders* → Ask to join. The chat stays closed until the founder approves (the admin does this for sample crews, on the crew's page).
6. **Host an event.** Any account: **List your event** → fill it in, add how guests pay you (saved for next time), optionally pin the exact location. It stays private ("In review") until the admin approves it in the **Admin console**. Guests who reserve then pay you directly, and you confirm them under **Guests and payments**.
7. **Edit or remove an event.** Your hosting → My listings. Changes to what guests read go back to the admin. Once someone has booked, the time, price and refund rule are fixed. Removing an event cancels its bookings and tells the guests.
8. **Cancel a booking.** Account → My plans → Cancel. Nothing is owed if you hadn't paid; otherwise the host's refund rule applies and the host refunds you directly.
9. **Forgot your password?** Log in → Forgot password. Open the link from the terminal; it works once and signs out every device.
10. **Search in Roman Urdu.** Try `khel`, `mausiqi`, `pahar` or `khana`.

---

## What's real and what's simulated

| Area | Status in this build |
| --- | --- |
| Accounts, passwords, sessions | Real. scrypt password hashing, HttpOnly session cookies, server-side role checks |
| Sign-up code | Goes to the email or mobile number used; sent for real once an email or SMS service is connected, otherwise printed in the terminal |
| Event and venue data | In MongoDB. The starting records are labelled “Sample listing”; listings from members are not |
| Member counts, spots taken, ratings | Counted from real memberships, bookings and reviews |
| Court availability | Real holds and bookings only |
| Payments | **Not handled by fomo.** Guests pay hosts directly; hosts confirm. Unpaid reservations are released after 24 hours. Sample payout details are not real accounts |
| Location | Browser geolocation, kept in the browser. Area centre points are in the `areas` collection |
| Password reset | Real one-time links (30 minutes); emailed once you connect an email account, otherwise printed in the terminal |
| Reminder emails | Sent 24 hours before each booked plan once you connect an email account (see [Real emails and texts](#real-emails-and-texts)); otherwise printed in the terminal |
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
│   │   ├── listings.js     Takes events down and cancels their bookings
│   │   ├── notify.js       Where SMS and email leave the app
│   │   ├── reminders.js    Finds plans starting within 24 hours and emails each guest once
│   │   ├── geo.js          Finds coordinates for "near me"
│   │   ├── http.js         JSON responses, body parsing, rate limits, static files
│   │   └── time.js         Pakistan Standard Time helpers
│   ├── routes/             public, auth, me, crews, bookings, host, admin
│   ├── seed/               Starting content, first-run setup, optional demo activity
│   ├── data/               Empty; an old db.json placed here is imported on the first run
│   └── uploads/            Private permit uploads (git-ignored, never served)
├── public/                 The web app (served as static files)
│   ├── index.html
│   ├── css/styles.css      Design system: tokens, components, layouts
│   ├── css/utilities.css   Small spacing, size and alignment helpers
│   └── js/
│       ├── main.js         Starts the app
│       ├── router.js       Address → page
│       ├── actions.js      What each button does
│       ├── forms.js        What each form does
│       ├── events.js       Page-wide listeners
│       ├── core/           API calls, state, time, search, location, icons
│       ├── components/     Top bar, cards, booking widget, micro-interactions
│       └── views/          One file per area: home, discover, crews, checkout, host…
├── tests/api.test.js       End-to-end API tests (node:test)
└── docs/                   Report, diagrams, test table, presentation notes, screenshots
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
| POST | `/api/auth/forgot` → `/api/auth/reset` | anyone | One-time password reset link |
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
| POST | `/api/crews`, `/api/crews/:id/join`, `/leave` | member | Crews; joining an approve-only crew sends a request |
| GET, POST | `/api/crews/:id/requests`, `/api/crews/:id/requests/:requestId` | founder | See, approve or decline join requests |
| GET/POST | `/api/crews/:id/messages` | crew member | Members-only chat |
| POST | `/api/reports`, `/api/venues/:id/messages`, `/api/venue-requests` | member | Trust and venue contact |
| GET/POST | `/api/host/overview`, `/api/host/events` | member | Your hosting (every member) |
| PUT/DELETE | `/api/host/events/:id` | the event's host | Edit or remove an event |
| GET/POST | `/api/admin/queue`, `/api/admin/decisions` | staff only | Review queue and audit log |

---

## How it maps to the SRS

| SRS requirement | Status | Where | Why it was chosen for this version |
| --- | --- | --- | --- |
| FR-1 Register and log in with OTP | Done | `routes/auth.js` | Bookings, crews and hosting all need to know who someone is |
| FR-2 Public profile | Partly | Account → Profile, privacy settings | Members control whether others see their initials; there is no separate profile page yet |
| FR-3 Verification and badges | Partly | Badges, admin queue | Guests pay hosts directly, so they must see who has been checked. Uploading identity documents is future work |
| FR-4 Crews: create, join, approve, leave | Done | `routes/crews.js` | Finding people to go with is the point of fomo |
| FR-5 Event list with filters and detail page | Done | Explore, event pages | The first thing every visitor needs |
| FR-6 Capacity and RSVP | Done | `routes/bookings.js` | A full event must never be oversold |
| FR-7 Venues with live availability | Done | `/api/availability` | Replaces phoning courts to ask what is free |
| FR-8 10-minute hold, no double booking | Done | `POST /api/holds`, unique index | Two people must never get the same slot |
| FR-9 Payment | Changed | `routes/bookings.js` | Guests pay hosts directly; fomo records and confirms it. A payment gateway needs a registered business |
| FR-10 Chat after joining, contacts hidden | Done | Crew chat | Lets members plan without sharing phone numbers |
| FR-11 Cancel under the stated refund rule | Done | `refundFor` in `lib/domain.js` | Fair, predictable cancellations |
| FR-12 Host and venue portal | Partly | Your hosting | Hosts can list, edit, remove and confirm payments. Venue owners can only ask to be listed |
| FR-13 Admin panel | Done | Admin console | Nothing goes public without a check |
| FR-20 to FR-23 Category rules, age gate, NOC, banned content | Done | Checkout, listing form, review | Legal and safety needs for public events |

### Changes since the design stage

| Change | Reason |
| --- | --- |
| Payment goes from guest to host, not through fomo | Handling money needs a registered business and a gateway contract, and mock payments would mislead people |
| Every member can host; no separate organizer account | One account is simpler, and most hosts are also guests |
| Data moved from a JSON file to MongoDB | A real database gives indexes, atomic updates and safe use by several people at once |
| Generated colour artwork instead of event photos | We have no rights to real event photos, and stock photos would misrepresent the plans |
| Darker green, amber and red for text | The original shades had contrast of 3.0 to 4.0 to 1; readable text needs 4.5 |
| The top bar collapses into a menu below 1180 px | At 1024 px the links pushed the page wider than the screen |
| Password reset, crew approval, and editing or removing events were added | They were missing or did not work in earlier versions |

### Future work

- Upload of identity documents for verification (FR-3) and a public profile page (FR-2).
- A calendar that venue owners manage themselves (FR-12).
- Real event photos, and replies from venues inside fomo.
- Any other SRS requirement not in the table above.

---

## Libraries, tools and credits

- [`mongodb`](https://www.npmjs.com/package/mongodb) 7 (Apache-2.0), the official Node.js driver.
- [`nodemailer`](https://www.npmjs.com/package/nodemailer) 11 (MIT-0), sends the emails.
- Fonts: [Geist](https://fonts.google.com/specimen/Geist) and [Bricolage Grotesque](https://fonts.google.com/specimen/Bricolage+Grotesque) from Google Fonts (SIL Open Font License).
- No front-end framework or CSS library.

---

## Put it online

GitHub Pages only serves plain files, so it can't run the Node.js server or MongoDB. The app itself runs on Render, its data is in MongoDB Atlas, and GitHub Pages shows a front page (the `site` folder) that links to it. All three have a free plan.

1. **MongoDB Atlas** (https://www.mongodb.com/cloud/atlas). Create a free cluster and a database user. Under *Network Access* allow `0.0.0.0/0`, because Render's address can change; the user's long random password is then what protects the data. Copy the connection string.
2. **Render** (https://dashboard.render.com). *New → Blueprint*, pick this repository, and fill in what `render.yaml` asks for: `MONGODB_URI`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` (use a new one, not `admin12345`). The first start fills the database.
3. **GitHub Pages.** In the repository: *Settings → Pages → Source: GitHub Actions*, then run the *GitHub Pages* workflow. If Render gave the app another address, change it in `site/index.html`.

Good to know:

- Free Render apps sleep after 15 minutes without visitors, and take about a minute to wake up. Reminders are not sent while it sleeps.
- Free Render apps can't use the SMTP ports, so the Gmail settings don't work there. To send real emails, make a Brevo account, verify your sender address, and add `BREVO_API_KEY` and `MAIL_FROM` on Render. Until then sign-up codes are shown on the page (`FOMO_SHOW_OTP`).
- `FOMO_DEMO=true` adds sample activity, a notice not to send real money, and a *Try it with the demo account* button. Everyone shares that account. Turn it off for real use.

### Current location

*Near me* uses the browser's Geolocation API, which needs HTTPS (or localhost) and the visitor's permission. After that the position follows them: moving about 150 m re-sorts the plans. The server turns the position, rounded to about 100 m, into a place name with [Nominatim](https://nominatim.org) (`server/lib/place-name.js`) and doesn't store it. The public Nominatim server is for light use only: at most one request a second for the whole app, with caching and credit to OpenStreetMap ([usage policy](https://operations.osmfoundation.org/policies/nominatim/)). For more visitors, set `NOMINATIM_URL` to another server.

## Going to production

1. **Database.** Create a MongoDB Atlas cluster (the free tier is enough for a demo) or run MongoDB with authentication, and put the connection string in `MONGODB_URI`. Set up backups. Court slots are protected by a unique index, so the database itself refuses double bookings. Event capacity is checked one order at a time inside a single server process, so run **one** server process.
2. **Web service** (Render, Railway or similar). Connect the Git repository, build with `npm install`, start with `npm start`, health check `/api/health`, and set:

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `HOST` | `0.0.0.0` |
   | `MONGODB_URI` | your connection string (keep it out of Git) |
   | `PUBLIC_URL` | the site's address, for example `https://fomo.example.com`; password reset links use it |
   | `ADMIN_EMAIL`, `ADMIN_PASSWORD` | your own admin login, set **before the first start** |
   | `FOMO_SHOW_OTP` | `true` only for a class demo, see below |

   The host provides `PORT` and HTTPS. Behind HTTPS the session cookie becomes `Secure` automatically.
3. **SMS and email.** Set the `SMTP_` variables so codes, reminders and reset links are emailed, and the `TWILIO_` ones for people who sign up with a number. Without them, the codes appear only in the server log and nobody could sign up. For a class demo, `FOMO_SHOW_OTP=true` shows a code on the page when it can't be sent, but then nobody's email or number is really checked.
4. **Uploaded permits** are saved in `server/uploads`. Free hosts erase that folder on every restart; use file storage for real use.
5. **An existing database keeps its accounts.** If you point production at a database that was filled during development, change the admin password with *Forgot password* first.
6. **Legal.** Have a Pakistani lawyer review the terms, refund policy and event-permit rules.

### Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Use `0.0.0.0` to open it to your local network |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017` | MongoDB connection string |
| `MONGODB_DB` | `fomo` | Database name |
| `PUBLIC_URL` | `http://localhost:3000` | Used in password reset links and `sitemap.xml` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | (unset) | The admin login created on the first start in production |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | (unset) | The Twilio account that sends texts |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | (unset) | The email account that sends codes, reminders and reset links |
| `FOMO_SHOW_OTP` | shown in development only | `true` or `false` forces showing the sign-up code on the page |
| `NODE_ENV` | (unset) | `production` hides the verification code and skips the demo accounts |

With Node 20.6+ you can put these in a `.env` file (see `.env.example`) and run `npm run start:env`.

---

## Troubleshooting

- **"Port 3000 is already in use"**: another app is using it. Run `PORT=4000 npm start` (PowerShell: `$env:PORT=4000; npm start`).
- **"Can’t reach MongoDB"** on start: start MongoDB (see [step 1](#1-start-mongodb) for your system), then run `npm start` again.
- **"Can't reach the fomo server"** in the browser: the server stopped. Run `npm start` again.
- **Fonts look plain**: the Geist and Bricolage Grotesque fonts load from Google Fonts, so you need an internet connection. Everything else works offline.
- **Start over with fresh data**: stop the server and run `npm run db:reset`. This erases every account and booking.
- **Look at the data**: run `mongosh fomo`, or connect MongoDB Compass to `mongodb://127.0.0.1:27017` and open the `fomo` database.

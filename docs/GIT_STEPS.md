# Git: what the team still has to do

The repository on this computer starts on 22 December 2026. The project was built before that without Git, and the first commit says so. **Don't change dates or commit in someone else's name.** Markers compare the contribution table with the history and ask about it.

## Once, by the person who has this folder

Create an **empty** repository on GitHub (no README, no licence) and copy its address. Then, in this folder:

```bash
git remote add origin https://github.com/asifaliansaree/fomo.git
```

```bash
git push -u origin main review-fixes
```

On GitHub, open a pull request from `review-fixes` into `main`, ask a teammate to review it, and merge it. Then add everyone under *Settings → Collaborators*, and add the link to the README and the report.

## Every member, on their own computer

```bash
git clone https://github.com/asifaliansaree/fomo.git
```

Check that your name and email are yours. The email must be the one on your GitHub account, or the commits won't count as yours.

```bash
git config user.name "Your Name"
```

```bash
git config user.email "you@example.com"
```

Then, for each piece of work: make a branch, commit small steps with clear messages, push, open a pull request, and let someone else review it.

```bash
git checkout -b your-name/short-topic
```

```bash
git push -u origin your-name/short-topic
```

## Real work that is still open

Everyone should touch both the front end and the server. Each of these does:

- A public profile page (FR-2).
- Editing a crew's description and rules, for its founder.
- Replies to questions sent to a venue.
- A “my reports” list, so people see what happened to a report.
- Paging or filters in the admin queue.
- More tests, for example for reviews and venue requests.

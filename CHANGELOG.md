# Changelog

Every user-visible change goes here. Keep the newest entry first and say what changed for the person using the app, not which files moved.

## Unreleased

### Added

- **Join a StaticScope team site.** Open a teammate's `.staticscope` invitation, check what it will install, and create a matching local site with its theme, plugins and content connection. StaticScope and add-ons can come from a licence key or from plugin zips you choose, and the site continues without them if you are not ready.
- **Share a site.** The Share with your team card and Share this site action check that StaticScope and Content Sync are ready, then write one package with the site's theme, custom plugins and an optional starter copy of the database. StaticScope options are removed from the starter, so your licence key and sync key do not travel with it.

## 0.3.0 — 2026-12-07

### Changed

- **One name.** The engine, its bundled CLI, its internal package names, the preview bridge, runtime files, URLs and environment variables now use siterun throughout. Studio names remain only in third-party build paths, the upstream patch copies and the attribution notices.
- **Backup filenames.** Exports now start with `siterun-backup-` instead of `studio-backup-`.
- **English only for now.** The engine no longer ships Studio's old translation catalogue, which covered AI, sync and publishing features siterun does not have. The app and CLI use English strings.
- **A clean start.** The app no longer carries migrations from Studio's data folders or the compatibility names from 0.2.0. New sites and the current site library are unaffected.

### Fixed

- **Restore from backup.** Importing a backup no longer fails while moving the old database aside.
- **Delete with files.** Deleting a site and its files now moves the folder to the Trash reliably.

## 0.2.0 — 2026-11-30

### Added

- **An in-app site preview.** Open a site or WP Admin inside siterun, with back, forward, reload, an address bar and a close button. External links open in your browser. The preview is for localhost sites for now.
- **A quiet view.** Clear the screen to a pixel-art siterun mark and one line: "Less to look at. More to make." Escape, or the same button, brings the details back. It stays on until you turn it off, including after a preview or a restart.
- **Sites that move.** Renaming or moving a site folder no longer strands it. siterun follows a renamed folder by the small marker it writes in `.siterun/site.json`, and a site whose folder cannot be found offers Locate folder. Choosing the folder that now holds all your sites repairs them all at once. The marker holds only the site id.
- **Editable sign-in details.** The Sign in card can update the stored WordPress username and password. Saving applies them to the site, so a renamed user or a changed password no longer leaves the card out of date.
- **Preview sign-in.** The preview chrome has a site login card with the stored WordPress admin username and password, copy and reveal controls, and a one-click sign-in that fills the site's own login form.
- **A cleaner preview bar and quiet view.** The bar shows the site's fixed host and an editable path, so `/wp-admin/` or `/about/` is a few keystrokes away, and another site's address is refused. The copy button copies the full address with a check animation, the bar is shorter and narrower with smaller controls, and the quiet view keeps a globe button beside Start/Stop so the site stays one click away.

### Fixed

- **Show siterun.** Closing the last window on macOS left the app running with no visible way back. The app menu now has Show siterun, and dock activation and a second launch use the same path.
- **Menu commands with the window closed.** New Site, Settings and About siterun now reopen the window and show their dialog, rather than doing nothing while the app stayed running.
- **A separate data folder.** Launching with a custom `--user-data-dir` no longer moves the real app's preferences and logs into it.
- **Busy ports.** If the site's recorded port is already held by an old PHP server or another app, the site moves to the next free port, updates its URL and says which port it used.
- **The Database and Backups cards** no longer stretch to the height of the site grid; they size to their content.

## 0.1.1 — 2026-11-24

### Changed

- **Updated Electron.** Electron 43.8.12 includes the security fixes for the 43.6.0 advisories. Nothing else changed.

## 0.1.0 — 2026-11-24

The first public build of siterun: a separate Electron app, with no AI, no account, no sync and no hosted previews. It runs WordPress, PHP and SQLite from one folder, with no system services.

### Added

- No account, no telemetry, no analytics and no install id.
- Sites list, create, start, stop and delete.
- Create from a blank site, a Blueprint file, or a backup.
- Site page with local URL, WP Admin, admin credentials, WordPress and PHP versions, port, folder and environment.
- Site settings for PHP, WordPress, custom domain, HTTPS, environment, admin email, Xdebug, debug log, debug display and script debug.
- Full-site, content-only and database-only export; restore from a backup.
- WP-CLI console.
- Open site, WP Admin, folder and terminal.
- Database browser. A Database card on each site opens a full window with a table list and row counts, a sortable and searchable grid, 50-row pages, a cell inspector with copy, and a SQL console. It is read-only by default.
- Write mode. Enabling it requires the site to be stopped and takes a full SQLite backup first. One statement runs at a time, destructive SQL asks first, and dropping a table requires typing its name. The write connection closes when write mode is turned off or the window closes.
- Database backups. "Back up now" writes a consistent copy to the app's `backups` folder and shows the path; "Save a copy…" asks where to put one.
- Database refresh. A refresh control re-reads the open table. Double-clicking the already-selected table no longer empties it.
- The SQL runner caps results at 500 rows and cells at 256KB, so a huge table cannot freeze the window.
- A siterun wordmark. A `</>` mark, then `siterun` with an italic `run`. It appears on the landing page, in the sidebar footer and in About.
- The Going Bold credit. The landing page ends with the Going Bold wordmark in "A GOING BOLD CONTRAPTION".
- Light, dark and system themes using the WordPress design system tokens.
- Sandboxed renderer, context isolation, strict CSP, pinned navigation, external URL allowlist and sender-checked IPC.
- README wordmark. The README uses separate light and dark SVGs, chosen by GitHub’s theme rather than the operating system, so the transparent lockup reads correctly in both.

### Changed

- **Signed and notarised for macOS.** The app, the disk image and the bundled PHP and Xdebug binaries are signed with a Developer ID, notarised by Apple and stapled, so macOS opens the download without a warning.
- **GPL-3.0-or-later.** siterun is licensed under GPL version 3 or later, including its copy of the engine. The engine's original GPLv2 licence is kept alongside its source.

### Fixed

- Double-clicking the selected table no longer clears its rows; the table stays put and the refresh control handles a deliberate re-read.
- A newly created site is selected as soon as the refreshed list contains it, even when the list already has sites. Previously the selection could fall back to the old site.
- Saving site settings no longer sends an empty custom domain. That bug made the CLI rewrite the hosts file and ask for an administrator password even when no domain had changed.
- The CLI runner now finishes when the engine says `done` instead of waiting for the process to exit, so a settings save no longer appears to hang. Quitting also kills any engine process still running, which prevents an orphaned child holding a site lock.
- The main content area now uses the design system's page padding, cards in a row have equal heights, and "At a glance" is a compact 2×2 grid.
- Progress notices now show one spinner instead of a spinner beside the notice's own icon. The same pattern is used in every dialog and on the site page.
- The Actions/footer button hierarchy is consistent: secondary actions are outlined, the primary action is solid, and text-only buttons are reserved for links.
- **Check again** on the missing-engine screen now rechecks the disk, so building the engine while the window is open works without a restart.
- Backup files carry a short unique suffix, so two backups taken in the same moment cannot overwrite each other.

### Security

- The database is opened read-only unless write mode is explicitly armed. The guarantee is enforced by SQLite's read-only connection, not only by parsing SQL.
- Write mode is refused while the site is running, and again in the main process before every write.
- One statement per run; `ATTACH`, multi-statement input and SQL outside the read allowlist are refused.
- Database paths are resolved from the site's `wp-config.php` and the app's data folder, and every IPC call is sender-checked.
- The app's only persistent writes are the site folders you choose and its own application-support folder. `/etc/hosts` and the certificate store are touched only for a custom domain or HTTPS, and deleted site files go to the operating system's trash.

### Known limitations

- Updates are a check and a download link, not an in-place update.
- The macOS build is arm64 only; there is no Intel build yet.
- I've only run it on macOS, so Windows and Linux are untested.

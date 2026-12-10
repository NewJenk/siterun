# StaticScope join flow

Status: design, not released.

## Goal

Two people should be able to work on the same WordPress site without sharing a
database or a server:

- one person creates a site, installs StaticScope and Content Sync, and shares
  an invite;
- the other downloads siterun, chooses **Join a StaticScope site**, pastes the
  invite, and gets a local site with the same theme and plugins, the same
  content, and a **Sync** button;
- when the theme or a plugin changes, the second person is told and can update
  to the team version with one click;
- either person can build and publish a static copy with StaticScope.

The database is not a multiplayer medium. A starter backup seeds a new site
once; after that, posts, pages and media travel through the Content Sync Git
repository.

## Manifest

`wp staticscope sync manifest` writes a JSON document. It is safe to share: it
contains no passwords, Git tokens or licence keys.

```json
{
  "format": 1,
  "generator": "staticscope-addon-sync/0.12.0",
  "generated_at": "2026-12-09T10:00:00Z",
  "site": {
    "id": "8fccf7ae-3b26-4c7e-9a6c-0ae7d3f1f7e2",
    "title": "Acme",
    "url": "https://acme.local"
  },
  "wordpress": "7.1.5",
  "php": "8.4",
  "theme": {
    "stylesheet": "acme-child",
    "name": "Acme Child",
    "version": "1.4.2",
    "hash": "…",
    "files": { "style.css": "…" },
    "source": {
      "type": "wordpress.org",
      "slug": "acme",
      "version": "1.4.2",
      "fallback": "manual"
    }
  },
  "plugins": [
    {
      "file": "wordpress-seo/wp-seo.php",
      "name": "Yoast SEO",
      "version": "24.1",
      "source": {
        "type": "wordpress.org",
        "slug": "wordpress-seo",
        "version": "24.1",
        "fallback": "manual"
      }
    },
    {
      "file": "staticscope/staticscope.php",
      "name": "StaticScope",
      "version": "1.3.0",
      "source": { "type": "licensed", "product": "staticscope" }
    }
  ],
  "permalinks": "/%postname%/",
  "post_types": [ "post", "page" ],
  "content": {
    "repo": "https://github.com/acme/site-content.git",
    "branch": "main"
  },
  "starter": null
}
```

`source` is how the join flow knows what to install:

- `wordpress.org`: install the pinned version from the WordPress.org API.
- `url`: download an immutable package and verify `sha256`.
- `licensed`: the collaborator supplies the plugin with a StaticScope key or
  a zip; the join flow prompts for one.
- `manual`: show the name and version and ask the person to install it, or use
  a starter backup.

A site owner can add sources with the `staticscope_sync_package_sources` filter,
or the join manifest can be edited before sharing. The source site should write
the manifest from its deploy process so it cannot drift from the code.

## Join flow

1. The source person opens **StaticScope → Sync → Invite a collaborator** and
   copies the manifest (or a link to `staticscope.json` in the content repo).
2. The collaborator opens siterun, chooses **Join a StaticScope site**, and
   pastes the manifest or its URL.
3. siterun reads the manifest and shows what it will install: WordPress, PHP,
   theme, plugins, starter backup, content repository.
4. siterun creates a local site. It installs the theme and plugins at the
   pinned versions. If a package is `licensed` or `manual`, it asks for a zip
   or shows the exact version to install.
5. If the manifest has a starter, siterun imports it once. This seeds users,
   menus, widgets, theme options and plugin settings.
6. siterun activates the theme and plugins, then connects Content Sync:
   repository URL and branch from the manifest, plus a Git token supplied by
   the collaborator. The token is never in the manifest.
7. siterun runs the first sync and opens the site. The first sync imports posts,
   pages, media, authors and links.

The join flow is a **provisioning** step, not a clone of the other database. A
starter backup is the only database copy, and only for the initial site.

## Environment updates

The manifest is also a lockfile. The Content Sync environment already records
theme and plugin names, versions and theme file hashes; the manifest adds the
source for each package.

When a collaborator's environment differs, siterun shows a **Team environment**
card:

- theme version differs, with an **Update theme** action;
- theme same version, different file hash, with **Update from team** when the
  manifest has a source, otherwise **Ask for their copy**;
- plugin version differs or is missing, with an **Install** or **Update**
  action;
- WordPress or PHP differs, with a link to change the local version.

An update:

1. takes a database backup;
2. downloads the package and verifies its checksum;
3. installs the exact version, keeping the previous version available;
4. activates it and runs a health check;
5. rolls back if the health check fails;
6. records the new environment and marks the StaticScope build stale.

Plugin updates can run database migrations. The backup and health check are not
optional. Local edits to a theme are detected by the existing theme hash and
must not be overwritten without a prompt.

## Package sources

- **wordpress.org** covers most themes and plugins, pinned by version.
- **Git release** or **URL** covers custom code. The manifest carries an
  immutable archive URL and a SHA-256. siterun reads these today but does not
  download them yet; the package carries the code instead.
- **Licensed** covers StaticScope and its add-ons. The collaborator brings a
  key or zip; the app does not redistribute the build. One key covers any
  number of sites, so a team shares it.
- **Manual** is the fallback for private code with no source. A starter backup
  can carry the files once, but later updates need a real source.

Do not put theme or plugin code in the content repository. It is a content
store, and code deployments need versioning, checksums and rollback.

## Responsibilities

### siterun

- The **Join a StaticScope site** screen.
- Manifest fetching and validation.
- Site creation at the requested WordPress and PHP versions.
- Package installation from wordpress.org, URL or a chosen zip.
- Starter backup import.
- A **Share with your team** card on the site page: whether StaticScope and
  Content Sync are on, whether a repository is connected, the last sync, and a
  Share action that is disabled until sharing would work.
- The share dialog checks readiness before the save picker, shows what the
  package will carry, and offers a way to fix what is missing.
- The join screen accepts a key or plugin zips, and ends on a result screen
  that lists anything still missing and points at the next step.
- Environment update cards and actions.
- No Git token storage of its own; the token goes to the Content Sync add-on.

### StaticScope content sync

- `wp staticscope sync manifest`: write the shareable manifest.
- `wp staticscope sync connect`: save and validate a connection.
- `wp staticscope sync status`: machine-readable status for siterun.
- `wp staticscope sync now`: run a sync from the command line.
- Extend the environment comparison with package sources and update actions.
- Keep the existing merge, conflict and preflight behaviour.

### StaticScope core

No change needed for the first version. The existing `wp staticscope` build and
publish commands are what siterun calls. A later change can expose a build and
publish status command if the site card needs more than the current CLI output.

### Publishing add-ons

No change for the first version. The join flow stops at a local site with
StaticScope installed. Build and publish stay in StaticScope.

## Security and licensing

- The manifest contains no secrets.
- Git tokens are entered by the collaborator and stored by the Content Sync
  add-on, in the same option it uses today.
- Only HTTPS package URLs; verify SHA-256 before installing.
- Do not execute arbitrary code from a manifest without a checksum and a
  trusted source.
- StaticScope and its add-ons are licence-gated for downloads. The join flow
  asks for a key or a package; it does not bundle the builds.
- A starter backup can contain user data. Share it only with the team and treat
  it as a private backup.

## Decisions

### StaticScope and paid add-ons

Use the existing StaticScope licence server, not a bundled copy.

The core plugin already has a signed licence key and a download manifest at:

```text
https://downloads.getstaticscope.com/updates?key=<key>&site=<url>
```

The response is keyed by plugin file, such as `staticscope/staticscope.php`
or `staticscope-addon-sync/staticscope-addon-sync.php`, and each entry carries
the current version and a `download_url`. The same key works on every site.

The join flow asks for the key once, verifies it through that endpoint,
downloads the core and the StaticScope add-ons the manifest says are active,
installs them, and saves the key in the new site’s `staticscope_license_key`
option so the site can check for updates itself. The key is never written to
the join manifest, the invite or siterun’s preferences.

If the key is missing, rejected or the server is unreachable, the same screen
accepts the product zips instead. That covers an offline setup and a customer
who has a zip but not the key to hand.

The server serves the current releases. If the source site is on an older
StaticScope or add-on version, the join flow installs the current one and
shows the environment difference. Use the source site’s code package if exact
versions are required.

### Custom theme and plugins

The simplest path is a **team starter package** generated by the source site,
not a Git URL per plugin.

A package contains:

```text
staticscope.json           the join manifest
access.json                the repository token, optional
themes/<stylesheet>.zip    the theme and its parent, when wordpress.org does not publish them
plugins/<directory>.zip    each custom plugin, when wordpress.org does not publish it
site-starter.zip           a full-site backup, optional and siterun-only
```

Theme and plugin names come from the manifest and are checked against a slug
pattern before they become file names. A package with anything else in it is
refused rather than unpacked.

The source person clicks **Invite a teammate** in StaticScope → Sync, where the
connection already lives. The plugin builds the manifest and the package, and
the team shares it through whatever they already use, such as Slack, Dropbox or
a private URL. siterun is not needed on the source computer. The invite panel
appears as the next step after a connection is saved, so nobody is left
wondering what sync is for.

**Invite a teammate** on the Sync screen opens its own screen, in the same
spirit as the Forms setup screen. It is a three-step wizard, using the
Overview’s numbered step cards:

1. **What they get.** Two cards: what comes across (content, media, theme,
   custom plugins) and what does not (users, menus, settings, StaticScope
   itself). Below them, two cards explain how the recipient opens the file:
   with WordPress they already have, or with siterun if they need one.
2. **Access.** Include the sync key in the file (one file, with the warning
   that anyone holding it can edit the content) or send it separately. A
   disclosure explains what the sync key is.
3. **Send.** A preflight of what the file will contain: the theme and its
   size, custom plugins and their size, public plugins that will be downloaded
   on their side, StaticScope items that are not in the file, and a
   reminder that content travels through Sync. Above 100 MB or 100 parts it
   warns and gives the CLI commands. Then the exact message in a read-only
   field, Download invitation, Copy message and, when the key is separate,
   Copy sync key.

WordPress.org checks run in one batch and are cached for six hours, so the
preflight and the download do not repeat them one slug at a time.

The step cards tick completed steps and mark the current one. The information
the sender needs is on the screen at the point they need it; the recipient’s
message repeats the parts that matter to them.

The access choice sits under **Advanced**:

- **Include access in this file** is the default. The token travels in
  `access.json`, so there is one file and nothing to paste. The panel warns
  that anyone with the file can edit the repository.
- **Send the sync key separately** leaves the token out. The panel can copy the
  key to send in a second message, and the forwarded message says it is coming.

The manifest records `content.access` as `included` or `separate`, and the join
uses the file presence as the truth.

siterun keeps **Share this site** for one thing the plugin cannot make: a
starter backup. That is a one-time seed for settings, menus, widgets and users,
and it only makes sense when the other side also uses siterun. A starter from a
SQLite site cannot be imported into Local, MAMP or MySQL, so the invite never
pretends otherwise.

The app removes every `staticscope_` option from the backup's SQL dump before
the file is written, so the licence key and the sync token cannot travel. The
joined site writes its own sync settings and, when a key was supplied, its own
licence key. Content is not imported again after the first sync.

The recipient has two routes and neither depends on the other:

- **siterun**: make a local WordPress, choose **Join a StaticScope site** and
  open the invitation.
- **A WordPress they already have**, made by Local, MAMP or a host: install
  StaticScope, open **Sync → Join a team site**, upload the invitation and, if
  it was sent separately, paste the sync key. The same steps exist as
  `wp staticscope sync join <file> [--token=…]`.

The plugin's join installs the theme and custom plugins, installs public
plugins from WordPress.org, connects the content repository and runs the first
sync. It cannot change the site's WordPress or PHP version; the tool that made
the site owns that, and a warning explains the difference.

For a cross-tool team, the invite is code and content only. Users, menus and
settings stay behind, because they live in a database.

### Theme updates

Not built yet. The next package format change adds a versioned theme update:
the source person clicks **Share theme update** in siterun, the app writes the
new theme files with the version and a SHA-256, and the collaborator’s **Team
environment** card changes from “Ask for their copy” to “Update theme”. The
app backs up the database, verifies the checksum, installs it and runs the
health check.

Until then, sharing a new package and joining it produces a site at the new
version, but it does not update an existing local site in place.

The same package can carry custom plugins. For updates, only the code is
replaced. The content repository and the database are untouched.

Until the app can upload packages itself, the source can share the update
file, or put it at a URL the manifest points to. The collaborator still only
clicks Update.

### The remaining hard part: content sync

The current Content Sync add-on uses a private Git repository and a token.
That is fine for a developer or a technical site owner. It is not a
non-technical onboarding step. The invite makes the **sharing** easy once sync
is connected; connecting sync is still a Git and token task, and that is the
next wall to knock down.

For the first version the join flow will guide the collaborator through the
token. For a genuinely non-technical team, the next decision is one of:

- a GitHub App or OAuth flow, so the collaborator clicks Connect GitHub and
  never pastes a token;
- a hosted StaticScope Sync service with invite links and no Git account;
- a team-managed Git repository where the source person creates the token and
  shares it through a password manager.

The first two need a small service or a GitHub App. They are the right answer
for editorial and marketing teams, but they are a product decision beyond the
local join flow.

## MVP

Built:

1. The manifest and the Content Sync CLI commands.
2. siterun’s **Join a StaticScope site** screen and **Share this site**.
3. Package reading with checks for unexpected, duplicated, linked or oversized
   parts, and package writing with theme and plugin zips.
4. Starter backup import, with `staticscope_` options removed before sharing.
5. The first sync, when a token is supplied.
6. The **Share with your team** card, readiness check before the save picker,
   the key-or-zips choice, and the join result screen.
7. A share writer that includes custom code when WordPress.org cannot be
   checked, rather than leaving it out.
8. The **Invite a teammate** panel in StaticScope, with the access choice and
   the post-connect prompt.
9. siterun reading `access.json`, so an invitation with access needs no token
   pasted.
10. **Join a team site** inside StaticScope for an existing WordPress, and
    `wp staticscope sync join`.

Still to build:

1. Build and publish from the sharing card.
2. Environment update cards for the theme and plugins.
3. The licence-key download path tested against a real key.
4. Downloading `url` package sources instead of asking for the code.
5. A portable site settings package for menus, widgets and theme options.

## Later

- Custom post types in Content Sync.
- Menus, widgets and plugin settings in a versioned site configuration package.
- A one-click GitHub App or OAuth flow instead of personal tokens.
- Publishing status and history in the siterun site card.
- A StaticScope Local edition name, if the workflow proves itself.

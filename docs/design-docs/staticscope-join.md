# StaticScope join flow

Status: MVP built on `add-staticscope-join`, not released. Sharing and team
management live in StaticScope; siterun only joins a local WordPress.

## Goal

Two people should be able to work on the same WordPress site without sharing a
database or a server:

- the source person uses **StaticScope → Sync → Invite a teammate** to create
  an invitation with the theme, custom plugins and content connection;
- a collaborator who already has WordPress joins from **StaticScope → Sync →
  Join a team site**, or with `wp staticscope sync join`;
- a collaborator who needs WordPress opens the invitation in siterun, chooses
  **Join a team site**, and gets a local WordPress with StaticScope and Content
  Sync installed. StaticScope's own join command installs the theme and
  plugins, connects the content and runs the first sync.

After that, both people edit their own WordPress. Content travels through the
Content Sync Git repository.

## Ownership boundary

### StaticScope plugin

StaticScope owns the team workflow:

- **Invite a teammate**: the manifest, access choice, theme/custom-plugin
  zips, preflight and download message.
- **Join a team site** inside any WordPress, and `wp staticscope sync join`.
- Content Sync connection, status, conflicts and future theme/plugin update
  handling.
- Building and publishing the static site.

### siterun

siterun owns only local-site plumbing:

- one **Join a team site** flow when the person does not have WordPress yet;
- reading and checking the invitation before creating anything;
- creating the local WordPress and installing StaticScope and its add-ons from
  a licence key or plugin packages;
- handing the package to `wp staticscope sync join`, then showing warnings and
  opening the site.

siterun does not have a Share card, Share dialog, team status card or its own
theme/plugin installation logic. There is one team workflow, in StaticScope.

## Invitation package

`Invite a teammate` builds the package in StaticScope:

```text
staticscope.json           the join manifest
access.json                the repository token, when access is included
themes/<stylesheet>.zip    the theme and its parent, when wordpress.org does not publish them
plugins/<directory>.zip    each custom plugin, when wordpress.org does not publish it
```

There is no database starter. A starter from a SQLite site cannot be imported
into Local, MAMP or MySQL, and copying a site's users and settings would create
a second sharing workflow in siterun. Content travels through Content Sync;
users, menus and settings stay behind.

siterun checks the archive before creating a site: every part must be named in
the manifest, duplicates, links, encryption, oversized entries and unexpected
files such as a starter backup are refused. It reads the manifest and
validates `access.json` without unpacking theme or plugin zips; StaticScope
validates and installs those itself.

## Manifest and sources

`wp staticscope sync manifest` writes a JSON document. It contains no tokens
or licence keys. The manifest names the WordPress and PHP versions, theme,
plugins, permalinks and optional content repository. `source` tells join how
each theme or plugin is obtained:

- `wordpress.org`: install the pinned version from WordPress.org.
- `licensed`: download from the StaticScope licence server with a key, or use
  plugin zips the person supplies.
- `manual`: present in the manifest but no usable source; ask the team or omit.
- `url`: HTTPS archive and optional SHA-256; read from the manifest but not
  downloaded yet.

A site owner can add sources with the `staticscope_sync_package_sources`
filter. The source site writes the manifest so it cannot drift from its code.

## Join flow

1. The source person sends the invitation from StaticScope → Sync.
2. The collaborator chooses **Join a team site** in siterun.
3. siterun reads the manifest and shows what will be installed: WordPress,
   PHP, theme, plugins, licence-key items and content repository.
4. siterun requires a StaticScope key or plugin packages. It creates a blank
   WordPress at the team's supported version and PHP, installs the licensed
   plugins from the key or supplied zips, activates StaticScope and Content
   Sync, saves the key on the new site and applies the manifest permalinks.
5. siterun runs `wp staticscope sync join <package> [--token=…]`. StaticScope
   installs the theme and plugins from the package or WordPress.org, activates
   them, connects Content Sync using the included or typed sync key and runs
   the first sync.
6. siterun reports what StaticScope returned, including any warnings, and
   offers to open the site or the Sync screen in StaticScope.

A person who already has WordPress skips siterun and uses the same StaticScope
join from WP Admin or WP-CLI.

## Security and licensing

- Invitations and manifests contain no licence keys, passwords or sync keys.
  An included sync key travels only in `access.json`.
- siterun downloads a licensed product only over HTTPS, only for a plugin the
  manifest names, and only when the licence server offers it. Product zips
  must be inside the size limit.
- A licence key is checked before a site is created. It is saved in the new
  site's `staticscope_license_key` option for updates, never in the package or
  siterun preferences.
- Sync keys are passed to StaticScope's join and stored by Content Sync. They
  are never written to siterun preferences or the invitation manifest.
- A package's theme and plugin names are validated before becoming paths;
  StaticScope validates zip entries again before WordPress unpacks them.

## Decisions

### Paid add-ons and licence keys

Use the existing StaticScope download Worker. One key covers the core plugin
and every add-on. The join flow asks for the key once, verifies it through
`/updates`, downloads the licensed plugins, and offers plugin packages as the
alternative when there is no key or server is unreachable. A real key was
tested against the live Worker for StaticScope 1.4.0 and Content Sync 0.12.0.

### One sharing workflow

StaticScope's **Invite a teammate** is the only way to create an invitation.
An earlier siterun Share card and starter-database package were removed: they
duplicated StaticScope's invitation UI, put team state on every siterun site
page and made two different sharing paths. siterun now only opens invitations
for people who need a local WordPress.

### Environment updates

Not built yet. Environment updates belong in StaticScope's Sync screen, not
siterun. When built, an update will back up the database, verify the package,
install the exact theme or plugin version, check health and roll back on
failure. siterun will not grow a second update card.

### The remaining hard part: content sync onboarding

Content Sync still needs a private Git repository and a token. The invitation
makes sharing easy once sync is connected; connecting the first repository is
still a Git and token task. The next product decision is:

- a GitHub App or OAuth flow, so a person clicks Connect GitHub;
- a hosted StaticScope Sync service with invite links and no Git account;
- a team-managed Git repository whose token the source person sets up.

The first two need a small service or app registration. That decision is
outside the local join flow.

## MVP

Built:

1. StaticScope invitation manifests and the Content Sync CLI commands:
   `manifest`, `connect`, `status`, `now`, `invite` and `join`.
2. StaticScope's **Invite a teammate** wizard: package contents, access
   choice, WordPress.org preflight and download message.
3. **Join a team site** inside existing WordPress and `wp staticscope sync
   join`.
4. siterun's single **Join a team site** flow: package preview, site creation,
   key or plugin-package installation, licensed plugin download, permalink
   setup, handoff to StaticScope's join, and result screen.

Still to build:

1. Downloading `url` package sources instead of asking for code.
2. Environment update cards in StaticScope's Sync screen.
3. A portable settings package if users, menus or widgets should cross sites.
4. A non-technical Content Sync connection flow (GitHub App/OAuth or hosted
   service).

## Later

- Custom post types in Content Sync.
- Menus, widgets and plugin settings in a versioned site configuration.
- Publishing status and history in StaticScope's site card.
- A StaticScope Local edition name, if the workflow proves itself.

# Security policy

siterun runs WordPress and PHP on your own machine. There's no account, no telemetry and no remote service behind it. The security boundary is the app, the engine and the files they touch.

## Supported versions

The current `0.2.x` line receives security fixes.

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Use GitHub's private vulnerability reporting:

https://github.com/NewJenk/siterun/security/advisories/new

If that is unavailable, email **shaun@goingbold.co.uk**.

Include the app version, your operating system, the steps to reproduce, the impact and any proof of concept. Remove real site data, passwords and personal information from screenshots and logs.

## In scope

- The desktop app and the engine in this repository.
- Site creation, start, stop and deletion.
- Custom domains and HTTPS certificate handling.
- The database browser, including the guarded write mode.
- Blueprint and backup import, including zip and URL handling.
- StaticScope invitation packages, sharing, licence downloads and sync key handling.
- WP-CLI execution and export/restore.
- The in-app site preview, including its same-origin navigation policy and per-site session.
- The preview login, which fills only the site's own login form with the stored admin credentials.
- Sandbox escape, arbitrary file read or write, command injection, path traversal, privilege escalation, unsafe temporary files and dependency vulnerabilities.

The custom-domain proxy listens on ports 80 and 443. The app writes both IPv4 and IPv6 loopback entries for those domains, and the proxy answers only for hosts it knows about. On a shared network, another device that sends the right Host header can reach a custom-domain site while it is running.

## Out of scope

- Vulnerabilities in WordPress core, PHP, WP-CLI, plugins or themes. Report those to their own projects.
- Sites you create, and anything installed into them.
- Issues that need physical access to an unlocked machine or an already-compromised administrator account.
- Social engineering.

## What to expect

I will acknowledge a report within three working days and aim to give an initial assessment within seven. Fixes are best effort; there is no bug bounty.

Thank you for reporting privately.

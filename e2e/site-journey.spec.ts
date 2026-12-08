import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

/**
 * The whole journey, against a real site. It creates a site, starts and stops
 * it, saves settings, runs WP-CLI, exports and deletes it. That takes minutes
 * and touches the machine, so it is opt-in:
 *
 *   SITERUN_E2E_SITE=1 npm run e2e -- site-journey
 *
 * The default smoke test opens the window and nothing more.
 */
const enabled = process.env.SITERUN_E2E_SITE === '1';

test.skip( ! enabled, 'Set SITERUN_E2E_SITE=1 to run the real-site journey.' );

test( 'a site can be created, used, backed up and deleted', async () => {
	test.setTimeout( 10 * 60 * 1000 );

	const name = `siterun E2E ${ randomUUID().slice( 0, 8 ) }`;
	const backup = path.join( os.tmpdir(), `siterun-e2e-${ Date.now() }.zip` );
	const userDataDir = process.env.SITERUN_E2E_USER_DATA;
	const app = await electron.launch( {
		args: [
			'.',
			'--no-sandbox',
			...( userDataDir ? [ `--user-data-dir=${ userDataDir }` ] : [] )
		],
		cwd: path.dirname( __dirname ),
		env: { ...process.env, NODE_ENV: 'production' }
	} );
	const page = await app.firstWindow();
	page.setDefaultTimeout( 5 * 60 * 1000 );
	let createdSiteId: string | null = null;

	try {
		const firstSite = page.getByRole( 'button', { name: 'Create your first site' } );
		const newSite = page.getByRole( 'button', { name: 'New site' } );
		await expect( firstSite.or( newSite ).first() ).toBeVisible();
		if ( await firstSite.isVisible() ) {
			await firstSite.click();
		} else {
			await newSite.click();
		}
		await page.getByLabel( 'Site name' ).fill( name );
		await page.getByRole( 'button', { name: 'Create site' } ).click();
		await expect( page.getByRole( 'heading', { name } ) ).toBeVisible( {
			timeout: 5 * 60 * 1000
		} );
		createdSiteId = await page.evaluate( async ( siteName ) => {
			const sites = await window.siterun.getSites();
			return sites.find( ( site ) => site.name === siteName )?.id ?? null;
		}, name );

		// Start and stop.
		await page.getByRole( 'button', { name: 'Stop site' } ).click();
		await expect( page.getByRole( 'button', { name: 'Start site' } ).first() ).toBeVisible();

		const siteId = createdSiteId;
		if ( ! siteId ) {
			throw new Error( 'The site was not created.' );
		}
		const beforePort = await page.evaluate( async ( id ) => {
			const sites = await window.siterun.getSites();
			return sites.find( ( site ) => site.id === id )?.port ?? 0;
		}, siteId );

		// A stale PHP server or another app can hold the recorded port. The
		// start must move to a free port rather than fail with EADDRINUSE.
		const blocker = net.createServer();
		await new Promise< void >( ( resolve, reject ) => {
			blocker.once( 'error', reject );
			blocker.listen( beforePort, '::1', () => resolve() );
		} );
		try {
			await page.getByRole( 'button', { name: 'Start site' } ).first().click();
			await expect( page.getByRole( 'button', { name: 'Stop site' } ) ).toBeVisible();
			await expect
				.poll(
					async () =>
						page.evaluate( async ( id ) => {
							const sites = await window.siterun.getSites();
							return sites.find( ( site ) => site.id === id )?.port ?? 0;
						}, siteId ),
					{ timeout: 30_000 }
				)
				.not.toBe( beforePort );
		} finally {
			await new Promise< void >( ( resolve ) => blocker.close( () => resolve() ) );
		}

		// The quiet view replaces the site details, and Escape brings them back.
		await page.getByRole( 'button', { name: 'Clear the screen' } ).click();
		await expect( page.getByText( 'Less to look at. More to make.' ) ).toBeVisible();
		await expect( page.getByText( 'At a glance', { exact: true } ) ).toBeHidden();
		await expect( page.getByRole( 'button', { name: 'Open site' } ) ).toBeVisible();
		await page.waitForTimeout( 1200 );

		await page.evaluate( () => window.siterun.setPreferences( { theme: 'light' } ) );
		await page.waitForTimeout( 300 );
		await page.screenshot( { path: 'test-results/quiet-view-light.png', fullPage: true } );
		await page.evaluate( () => window.siterun.setPreferences( { theme: 'dark' } ) );
		await page.waitForTimeout( 300 );
		await page.screenshot( { path: 'test-results/quiet-view-dark.png', fullPage: true } );
		await page.evaluate( () => window.siterun.setPreferences( { theme: 'system' } ) );

		// The mode outlives both a preview round trip and the window. The file
		// is what the next launch reads.
		await page.getByRole( 'button', { name: 'Open site' } ).click();
		await expect( page.getByRole( 'textbox', { name: 'Site path' } ) ).toBeVisible();
		await page.getByRole( 'button', { name: 'Close preview' } ).click();
		await expect( page.getByText( 'Less to look at. More to make.' ) ).toBeVisible();

		if ( userDataDir ) {
			const saved = JSON.parse(
				readFileSync( path.join( userDataDir, 'preferences.json' ), 'utf8' )
			);
			expect( saved.quietMode ).toBe( true );
		}

		await page.keyboard.press( 'Escape' );
		await expect( page.getByText( 'At a glance', { exact: true } ) ).toBeVisible();

		if ( userDataDir ) {
			const saved = JSON.parse(
				readFileSync( path.join( userDataDir, 'preferences.json' ), 'utf8' )
			);
			expect( saved.quietMode ).toBe( false );
		}

		await page.evaluate( () => {
			const details = document.querySelector( '.site-details' );
			let scroller = details?.parentElement ?? null;
			while ( scroller && scroller.scrollHeight <= scroller.clientHeight ) {
				scroller = scroller.parentElement;
			}
			scroller?.scrollTo( 0, scroller.scrollHeight );
		} );
		await page.waitForTimeout( 300 );
		await page.screenshot( { path: 'test-results/site-page-bottom.png' } );

		// The preview takes over the window, with a real address bar.
		await page.getByRole( 'button', { name: 'Open site' } ).click();
		const previewAddress = page.getByRole( 'textbox', { name: 'Site path' } );
		await expect( previewAddress ).toHaveValue( /^\// );
		await expect( page.locator( '.preview-address-origin' ) ).toHaveText( /^localhost:\d+$/ );
		await expect( page.getByText( 'Loading the site…' ) ).toBeHidden( { timeout: 60_000 } );
		await page.screenshot( { path: 'test-results/preview-light.png' } );

		// Clicking the address copies it and flips the copy control to a check.
		await page.getByRole( 'button', { name: 'Copy site address' } ).click();
		await expect( page.getByRole( 'button', { name: 'Address copied' } ) ).toBeVisible();
		await page.screenshot( { path: 'test-results/preview-address-copied.png' } );
		await page.waitForTimeout( 1600 );

		// The bar takes a path, but not another site's address.
		await previewAddress.fill( 'https://example.com/' );
		await previewAddress.press( 'Enter' );
		await expect( page.locator( '.preview-address-error' ) ).toContainText(
			'Use a path on this site'
		);
		await expect( previewAddress ).toHaveValue( /^\// );
		await page.screenshot( { path: 'test-results/preview-address-error.png' } );
		await page.getByRole( 'button', { name: 'Dismiss' } ).click();

		await previewAddress.fill( '/wp-login.php' );
		await previewAddress.press( 'Enter' );
		await expect( previewAddress ).toHaveValue( '/wp-login.php', { timeout: 30_000 } );
		await page.screenshot( { path: 'test-results/preview-path.png' } );

		// The stored WordPress admin details can sign the preview in without
		// copying a password into the form.
		await page.getByRole( 'button', { name: 'Site login' } ).click();
		const loginDialog = page.getByRole( 'dialog' );
		await expect( loginDialog.getByRole( 'heading', { name: 'Site login' } ) ).toBeVisible();
		await page.waitForTimeout( 500 );

		await page.evaluate( () => window.siterun.setPreferences( { theme: 'light' } ) );
		await page.waitForTimeout( 300 );
		await page.screenshot( { path: 'test-results/login-light.png' } );
		await page.evaluate( () => window.siterun.setPreferences( { theme: 'dark' } ) );
		await page.waitForTimeout( 300 );
		await page.screenshot( { path: 'test-results/login-dark.png' } );
		await page.evaluate( () => window.siterun.setPreferences( { theme: 'system' } ) );

		await loginDialog.getByRole( 'button', { name: 'Sign in', exact: true } ).click();
		await expect( previewAddress ).toHaveValue( /wp-admin/, { timeout: 30_000 } );

		await page.getByRole( 'button', { name: 'Close preview' } ).click();
		await expect( page.getByRole( 'heading', { name } ) ).toBeVisible();

		// Database: browse, then write behind the backup gate.
		await page.getByRole( 'button', { name: 'Stop site' } ).click();
		await expect( page.getByRole( 'button', { name: 'Start site' } ).first() ).toBeVisible();
		await page.getByRole( 'button', { name: 'Browse database' } ).click();
		await expect( page.getByRole( 'heading', { name: /Database/ } ) ).toBeVisible();
		await page.getByRole( 'button', { name: /wp_options/ } ).click();
		await page.getByRole( 'tab', { name: 'SQL' } ).click();
		const sqlPanel = page.locator( '.db-sql' );
		await sqlPanel.getByRole( 'button', { name: 'Enable write mode' } ).click();
		await page.getByRole( 'button', { name: 'Save backup and enable' } ).click();
		await expect( sqlPanel.getByText( /Write mode is on/ ) ).toBeVisible();

		const runSql = async ( statement: string ) => {
			await sqlPanel.locator( 'textarea' ).fill( statement );
			await sqlPanel.getByRole( 'button', { name: 'Run', exact: true } ).click();
			const confirm = page.getByRole( 'button', { name: 'Run statement' } );
			if ( await confirm.isVisible().catch( () => false ) ) {
				await confirm.click();
			}
			await page.waitForTimeout( 400 );
		};
		await runSql( 'CREATE TABLE wp_zz_e2e_db (id INTEGER PRIMARY KEY, note TEXT)' );
		await runSql( "INSERT INTO wp_zz_e2e_db (note) VALUES ('hello')" );
		await runSql( 'SELECT * FROM wp_zz_e2e_db' );
		await expect( page.locator( '.db-query-result' ) ).toContainText( 'hello' );
		await runSql( 'DROP TABLE wp_zz_e2e_db' );

		await sqlPanel.getByRole( 'button', { name: 'Turn off' } ).click();
		await expect( sqlPanel.getByRole( 'button', { name: 'Enable write mode' } ) ).toBeVisible();
		await page.getByRole( 'button', { name: 'Close', exact: true } ).last().click();
		await page.getByRole( 'button', { name: 'Start site' } ).first().click();
		await expect( page.getByRole( 'button', { name: 'Stop site' } ) ).toBeVisible();

		// Settings round-trip.
		await page.getByRole( 'button', { name: 'Site settings' } ).click();
		await page.getByLabel( 'Admin email' ).fill( 'e2e@example.com' );
		await page.getByRole( 'button', { name: 'Save changes' } ).click();
		await expect( page.getByText( 'Settings saved.' ) ).toBeVisible();
		await page.getByRole( 'button', { name: 'Site settings' } ).click();
		await expect( page.getByLabel( 'Admin email' ) ).toHaveValue( 'e2e@example.com' );
		await page.getByRole( 'button', { name: 'Cancel' } ).click();

		// The sign-in card holds the details the preview fills in. They can be
		// corrected when the WordPress user changes.
		const newUsername = 'e2e-admin';
		const newPassword = `E2e-${ Date.now() }!`;
		await page.getByRole( 'button', { name: 'Edit', exact: true } ).click();
		const credentialsDialog = page.getByRole( 'dialog' );
		await expect(
			credentialsDialog.getByRole( 'heading', { name: 'Edit sign-in details' } )
		).toBeVisible();
		await page.evaluate( () => window.siterun.setPreferences( { theme: 'light' } ) );
		await page.waitForTimeout( 300 );
		await page.screenshot( { path: 'test-results/credentials-light.png' } );
		await page.evaluate( () => window.siterun.setPreferences( { theme: 'dark' } ) );
		await page.waitForTimeout( 300 );
		await page.screenshot( { path: 'test-results/credentials-dark.png' } );
		await page.evaluate( () => window.siterun.setPreferences( { theme: 'system' } ) );
		await credentialsDialog.getByLabel( 'Username' ).fill( newUsername );
		await credentialsDialog.getByLabel( 'Password' ).fill( newPassword );
		await credentialsDialog.getByRole( 'button', { name: 'Save details' } ).click();
		await expect( page.getByText( 'Sign-in details saved.' ) ).toBeVisible( {
			timeout: 60_000
		} );
		await expect( page.getByText( newUsername, { exact: true } ) ).toBeVisible();

		const storedCredentials = await page.evaluate( async ( id ) => {
			const site = ( await window.siterun.getSites() ).find( ( candidate ) => candidate.id === id );
			return { username: site?.adminUsername, password: site?.adminPassword };
		}, siteId );
		expect( storedCredentials ).toEqual( { username: newUsername, password: newPassword } );

		// WP-CLI against the real install.
		await page.getByRole( 'button', { name: 'Run WP-CLI' } ).click();
		await page.getByLabel( 'Command' ).fill( 'option get siteurl' );
		await page.getByRole( 'button', { name: 'Run', exact: true } ).click();
		await expect( page.locator( '.wp-cli-output' ) ).toContainText( 'http://localhost' );
		await page.getByLabel( 'Command' ).fill( `user get ${ newUsername } --field=user_login` );
		await page.getByRole( 'button', { name: 'Run', exact: true } ).click();
		await expect( page.locator( '.wp-cli-output' ) ).toContainText( newUsername );
		await page.getByRole( 'button', { name: 'Close', exact: true } ).last().click();

		// Export through the same IPC the dialog uses; the destination picker
		// is a native dialog that a test cannot drive.
		const exported = await page.evaluate( async ( destination ) => {
			const [ site ] = await window.siterun.getSites();
			return window.siterun.exportSite( { siteId: site.id, mode: 'full', destination } );
		}, backup );
		expect( exported ).toBe( backup );

		// Restore the same archive. This exercises the metadata the exporter
		// wrote and leaves the site running for the rename check below.
		const imported = await page.evaluate(
			async ( [ id, file ] ) => window.siterun.importSite( id, file ),
			[ siteId, backup ]
		);
		expect( imported?.id ).toBe( siteId );
		await expect( page.getByRole( 'button', { name: 'Stop site' } ) ).toBeVisible( {
			timeout: 60_000
		} );

		// A folder renamed outside siterun is followed by its marker. A folder
		// with no marker is not guessed at, and is repaired through Locate.
		await page.getByRole( 'button', { name: 'Stop site' } ).click();
		await expect( page.getByRole( 'button', { name: 'Start site' } ).first() ).toBeVisible();

		const sitePath = await page.evaluate( async ( id ) => {
			const sites = await window.siterun.getSites();
			return sites.find( ( site ) => site.id === id )?.path ?? null;
		}, siteId );
		if ( ! sitePath ) {
			throw new Error( 'The site path was not found.' );
		}

		const movedPath = `${ sitePath }-moved`;
		renameSync( sitePath, movedPath );
		await page.evaluate( async ( id ) => window.siterun.updateSite( id, {} ), siteId );
		await expect(
			page.getByText( new RegExp( `${ path.basename( movedPath ) }$` ) ).first()
		).toBeVisible( { timeout: 30_000 } );

		const healedPath = await page.evaluate( async ( id ) => {
			const sites = await window.siterun.getSites();
			return sites.find( ( site ) => site.id === id )?.path ?? null;
		}, siteId );
		expect( healedPath ).toBe( movedPath );

		const movedAgainPath = `${ movedPath }-again`;
		renameSync( movedPath, movedAgainPath );
		rmSync( path.join( movedAgainPath, '.siterun' ), { recursive: true, force: true } );
		await page.evaluate( async ( id ) => window.siterun.updateSite( id, {} ), siteId );
		await expect( page.getByText( "This site's folder is missing" ) ).toBeVisible();
		await page.evaluate( () => window.siterun.setPreferences( { theme: 'light' } ) );
		await page.waitForTimeout( 300 );
		await page.screenshot( { path: 'test-results/site-missing-light.png' } );
		await page.evaluate( () => window.siterun.setPreferences( { theme: 'dark' } ) );
		await page.waitForTimeout( 300 );
		await page.screenshot( { path: 'test-results/site-missing-dark.png' } );
		await page.evaluate( () => window.siterun.setPreferences( { theme: 'system' } ) );

		const located = await page.evaluate(
			async ( [ id, folder ] ) => window.siterun.locateSite( id, folder ),
			[ siteId, movedAgainPath ]
		);
		expect( located.relinked ).toBe( 1 );
		await expect(
			page.getByText( new RegExp( `${ path.basename( movedAgainPath ) }$` ) ).first()
		).toBeVisible( { timeout: 30_000 } );

		// Delete, and prove the window returns to the welcome screen.
		await page.getByRole( 'button', { name: 'Actions' } ).click();
		await page.getByRole( 'menuitem', { name: 'Delete site…' } ).click();
		await page.getByRole( 'switch', { name: "Delete the site's files too" } ).click();
		await page.getByRole( 'button', { name: 'Delete site', exact: true } ).click();
		await expect( page.getByRole( 'heading', { name } ) ).toBeHidden();
		await expect(
			page
				.getByRole( 'heading', { name: 'My sites' } )
				.or( page.getByRole( 'button', { name: 'Create your first site' } ) )
		).toBeVisible();
	} finally {
		if ( createdSiteId ) {
			await page
				.evaluate( async ( id ) => {
					const sites = await window.siterun.getSites();
					if ( sites.some( ( site ) => site.id === id ) ) {
						await window.siterun.deleteSite( id, true );
					}
				}, createdSiteId )
				.catch( () => undefined );
		}
		await app.close();
	}
} );

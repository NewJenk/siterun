import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';

const root = path.dirname( __dirname );

async function launch(): Promise< { app: ElectronApplication; page: Page } > {
	const userDataDir = process.env.SITERUN_E2E_USER_DATA;
	const app = await electron.launch( {
		args: [
			'.',
			'--no-sandbox',
			...( userDataDir ? [ `--user-data-dir=${ userDataDir }` ] : [] )
		],
		cwd: root,
		env: { ...process.env, NODE_ENV: 'production' }
	} );
	const page = await app.firstWindow();
	await page.waitForLoadState( 'domcontentloaded' );
	return { app, page };
}

test( 'the window opens into a usable first screen', async () => {
	const { app, page } = await launch();

	try {
		await expect( page ).toHaveTitle( 'siterun' );

		const missingEngine = page.getByRole( 'button', { name: 'Check again' } );
		const emptyState = page.getByRole( 'heading', { name: 'Run WordPress on your machine.' } );
		const siteList = page.getByRole( 'heading', { name: 'My sites' } );

		await expect( missingEngine.or( emptyState ).or( siteList ).first() ).toBeVisible();

		await page.screenshot( { path: 'test-results/startup-light.png', fullPage: true } );

		// The same screen in the dark theme, through the real preference path.
		if ( await page.getByRole( 'heading', { name: 'My sites' } ).isVisible() ) {
			await page.getByRole( 'button', { name: 'Settings', exact: true } ).click();
			await page.getByRole( 'heading', { name: 'Settings' } ).waitFor();
			await page.getByRole( 'button', { name: 'Done' } ).click();
		} else {
			await page.evaluate( () => window.siterun.setPreferences( { theme: 'dark' } ) );
			await page.waitForTimeout( 300 );
			await page.screenshot( { path: 'test-results/startup-dark.png', fullPage: true } );
			await page.evaluate( () => window.siterun.setPreferences( { theme: 'system' } ) );
		}

		if ( await emptyState.isVisible() ) {
			await page.getByRole( 'button', { name: 'Create your first site' } ).click();
			await expect( page.getByRole( 'heading', { name: 'New site' } ) ).toBeVisible();
			await page.getByRole( 'button', { name: 'Cancel' } ).click();
			await expect( page.getByRole( 'heading', { name: 'New site' } ) ).toBeHidden();
		}

		if ( await missingEngine.isVisible() ) {
			await expect( page.getByRole( 'button', { name: 'Copy command' } ) ).toBeVisible();
		}
	} finally {
		await app.close();
	}
} );
test( 'the window can be reopened after it is closed', async () => {
	test.skip( process.platform !== 'darwin', 'The app keeps running after its last window closes on macOS.' );

	const { app } = await launch();

	try {
		await app.evaluate( ( { BrowserWindow } ) => {
			BrowserWindow.getAllWindows()[ 0 ].close();
		} );
		await expect.poll( () => app.windows().length ).toBe( 0 );

		await app.evaluate( ( { Menu } ) => {
			const item = Menu.getApplicationMenu()?.getMenuItemById( 'show-window' );
			( item?.click as unknown as ( () => void ) | undefined )?.();
		} );
		await expect.poll( () => app.windows().length ).toBe( 1 );
	} finally {
		await app.close();
	}
} );

test( 'a menu command reopens the window and shows its dialog', async () => {
	test.skip( process.platform !== 'darwin', 'The app keeps running after its last window closes on macOS.' );

	const { app } = await launch();

	try {
		const commands = [
			{ id: 'new-site', heading: 'New site' },
			{ id: 'settings', heading: 'Settings' },
			{ id: 'about', heading: 'About siterun' }
		];

		for ( const command of commands ) {
			await app.evaluate( ( { BrowserWindow } ) => {
				for ( const window of BrowserWindow.getAllWindows() ) {
					window.close();
				}
			} );
			await expect.poll( () => app.windows().length ).toBe( 0 );

			const nextWindow = app.waitForEvent( 'window' );
			await app.evaluate( ( { Menu }, itemId ) => {
				const item = Menu.getApplicationMenu()?.getMenuItemById( itemId );
				( item?.click as unknown as ( () => void ) | undefined )?.();
			}, command.id );

			const page = await nextWindow;
			await expect( page.getByRole( 'heading', { name: command.heading } ) ).toBeVisible( {
				timeout: 30_000
			} );
		}
	} finally {
		await app.close();
	}
} );

test( 'preferences survive a restart', async () => {
	const first = await launch();
	let original: boolean | null = null;

	try {
		const preferences = await first.page.evaluate( () => window.siterun.getPreferences() );
		original = preferences.quietMode;
		await first.page.evaluate( () => window.siterun.setPreferences( { quietMode: true } ) );
		await first.app.close();

		const second = await launch();
		try {
			const saved = await second.page.evaluate( () => window.siterun.getPreferences() );
			expect( saved.quietMode ).toBe( true );
			await second.page.evaluate(
				( quiet ) => window.siterun.setPreferences( { quietMode: quiet } ),
				original
			);
		} finally {
			await second.app.close();
		}
	} finally {
		await first.app.close().catch( () => undefined );
	}
} );

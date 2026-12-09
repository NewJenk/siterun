/**
 * Turn a manifest into the rows the join screen shows. Pure, so the wording
 * and the status of every part can be tested without a site.
 */

import type {
	JoinManifest,
	JoinPackageFiles,
	JoinPlanItem,
	JoinSource
} from './types';

export const SUPPORTED_PHP = [ '8.5', '8.4', '8.3', '8.2' ];
const WORDPRESS_VERSION = /^(latest|nightly|\d+\.\d+(\.\d+)?([.-][\w.-]+)?)$/;

export function pluginDirectory( file: string ): string {
	return file.split( '/' )[ 0 ] ?? '';
}

function sourceStatus( source: JoinSource | undefined ): JoinPlanItem[ 'status' ] {
	if ( source?.type === 'wordpress.org' ) {
		return 'install';
	}
	if ( source?.type === 'licensed' ) {
		return 'key';
	}
	return 'manual';
}

export function buildPlan( manifest: JoinManifest, files: JoinPackageFiles ): JoinPlanItem[] {
	const plan: JoinPlanItem[] = [];
	const bundledThemes = new Set( files.themes );
	const bundledPlugins = new Set( files.plugins );

	const themeVersion = manifest.theme.version ? ` ${ manifest.theme.version }` : '';
	const themeBundled = bundledThemes.has( manifest.theme.stylesheet );
	let themeDetail = 'Ask the team for the theme';

	if ( themeBundled ) {
		themeDetail = 'Bundled with the package';
	} else if ( manifest.theme.source?.type === 'wordpress.org' ) {
		themeDetail = `WordPress.org${ themeVersion }`;
	} else if ( manifest.theme.source?.type === 'licensed' ) {
		themeDetail = 'Comes with your StaticScope licence';
	}

	plan.push( {
		kind: 'theme',
		name: manifest.theme.name || manifest.theme.stylesheet,
		detail: themeDetail,
		status: themeBundled ? 'included' : sourceStatus( manifest.theme.source )
	} );

	const parent = manifest.theme.parent;
	if ( parent ) {
		const parentBundled = bundledThemes.has( parent.stylesheet );
		const parentStatus = parentBundled ? 'included' : sourceStatus( parent.source );
		let detail = 'Needed by the child theme';

		if ( parentBundled ) {
			detail = 'Bundled parent theme';
		} else if ( parentStatus === 'install' ) {
			detail = 'Downloaded from WordPress.org';
		} else {
			detail = 'Ask the team for the parent theme';
		}

		plan.push( {
			kind: 'theme',
			name: parent.name || parent.stylesheet,
			detail,
			status: parentStatus
		} );
	}

	for ( const plugin of manifest.plugins ) {
		const directory = pluginDirectory( plugin.file );
		const bundled = bundledPlugins.has( directory );
		const source = plugin.source;
		let status: JoinPlanItem[ 'status' ] = 'manual';
		let detail = 'Ask the team for this plugin';

		if ( bundled ) {
			status = 'included';
			detail = 'Bundled with the package';
		} else if ( source?.type === 'licensed' ) {
			status = 'key';
			detail = 'Comes with your StaticScope licence';
		} else if ( source?.type === 'wordpress.org' ) {
			status = 'install';
			detail = `WordPress.org${ plugin.version ? ` ${ plugin.version }` : '' }`;
		}

		plan.push( {
			kind: 'plugin',
			name: plugin.name || directory,
			detail,
			status
		} );
	}

	if ( files.starter ) {
		plan.push( {
			kind: 'starter',
			name: 'Starter site',
			detail: 'Users, menus and settings are imported once',
			status: 'included'
		} );
	}

	plan.push( {
		kind: 'wordpress',
		name: `WordPress ${ manifest.wordpress ?? 'latest' }`,
		detail: 'Created at the team’s version when it is supported',
		status: 'install'
	} );

	if ( manifest.php ) {
		const supported = SUPPORTED_PHP.includes( phpShortVersion( manifest.php ) );
		plan.push( {
			kind: 'php',
			name: `PHP ${ manifest.php }`,
			detail: supported ? 'Bundled with siterun' : 'Uses the closest PHP siterun bundles',
			status: supported ? 'install' : 'manual'
		} );
	}

	if ( manifest.content?.repo ) {
		plan.push( {
			kind: 'content',
			name: 'Content sync',
			detail: `${ manifest.content.repo }${
				manifest.content.branch ? ` (${ manifest.content.branch })` : ''
			} · ${ files.access ? 'access included' : 'access token needed' }`,
			status: 'install'
		} );
	}

	return plan;
}

export function phpShortVersion( value: string ): string {
	return value.split( '.' ).slice( 0, 2 ).join( '.' );
}

export function isWordPressVersion( value: string ): boolean {
	return WORDPRESS_VERSION.test( value );
}

export function pickWordPressVersion( value: string | undefined ): string {
	return value && WORDPRESS_VERSION.test( value ) ? value : 'latest';
}

export function pickPhpVersion( value: string | undefined ): string {
	const short = value ? phpShortVersion( value ) : '';
	return short && SUPPORTED_PHP.includes( short ) ? short : '8.4';
}

import assert from 'node:assert/strict';
import test from 'node:test';
import {
	buildPlan,
	isWordPressVersion,
	phpShortVersion,
	pickPhpVersion,
	pickWordPressVersion,
	pluginDirectory
} from '../src/shared/join-plan.ts';
import type { JoinManifest } from '../src/shared/types.ts';

function manifest( overrides: Partial< JoinManifest > = {} ): JoinManifest {
	return {
		format: 1,
		theme: {
			stylesheet: 'acme-theme',
			name: 'Acme Theme',
			version: '1.4.2',
			source: { type: 'wordpress.org', slug: 'acme-theme', version: '1.4.2' }
		},
		plugins: [],
		...overrides
	};
}

test( 'a bundled theme and plugin are already in the package', () => {
	const plan = buildPlan( manifest(), { starter: false, access: false, themes: [ 'acme-theme' ], plugins: [ 'acme-blocks' ] } );

	assert.equal( plan[ 0 ]?.status, 'included' );
	assert.match( plan[ 0 ]?.detail ?? '', /Bundled/ );
} );

test( 'a theme from WordPress.org is downloaded', () => {
	const plan = buildPlan( manifest(), { starter: false, access: false, themes: [], plugins: [] } );
	assert.equal( plan[ 0 ]?.status, 'install' );
	assert.match( plan[ 0 ]?.detail ?? '', /WordPress\.org 1\.4\.2/ );
} );

test( 'a licensed plugin asks for the key, and a manual one asks for a file', () => {
	const plan = buildPlan(
		manifest( {
			plugins: [
				{
					file: 'staticscope/staticscope.php',
					name: 'StaticScope',
					source: { type: 'licensed', product: 'staticscope' }
				},
				{
					file: 'acme-blocks/acme-blocks.php',
					name: 'Acme Blocks',
					source: { type: 'manual' }
				},
				{
					file: 'acme-seo/acme-seo.php',
					name: 'Acme SEO',
					source: { type: 'url', url: 'https://example.com/acme-seo.zip' }
				}
			]
		} ),
		{ starter: false, access: false, themes: [ 'acme-theme' ], plugins: [] }
	);

	const plugins = plan.filter( ( item ) => item.kind === 'plugin' );
	assert.equal( plugins[ 0 ]?.status, 'key' );
	assert.equal( plugins[ 1 ]?.status, 'manual' );
	assert.equal( plugins[ 2 ]?.status, 'manual' );
	assert.match( plugins[ 2 ]?.detail ?? '', /Ask the team/ );
} );

test( 'a parent theme that is not bundled is not promised to download', () => {
	const plan = buildPlan(
		manifest( {
			theme: {
				stylesheet: 'acme-child',
				source: { type: 'manual' },
				parent: { stylesheet: 'acme-parent' }
			}
		} ),
		{ starter: false, access: false, themes: [], plugins: [] }
	);

	assert.equal( plan[ 1 ]?.status, 'manual' );
	assert.match( plan[ 1 ]?.detail ?? '', /Ask the team/ );
} );

test( 'the content plan says whether access is included', () => {
	const manifestWithContent = manifest( {
		content: { repo: 'https://github.com/acme/content.git', branch: 'main' }
	} );
	const withAccess = buildPlan( manifestWithContent, {
		starter: false,
		access: true,
		themes: [ 'acme-theme' ],
		plugins: []
	} );
	const withoutAccess = buildPlan( manifestWithContent, {
		starter: false,
		access: false,
		themes: [ 'acme-theme' ],
		plugins: []
	} );

	const included = withAccess.find( ( item ) => item.kind === 'content' );
	const separate = withoutAccess.find( ( item ) => item.kind === 'content' );

	assert.match( included?.detail ?? '', /access included/ );
	assert.match( separate?.detail ?? '', /access token needed/ );
} );

test( 'the starter and content sync appear when the package carries them', () => {
	const plan = buildPlan(
		manifest( { content: { repo: 'https://github.com/acme/content.git', branch: 'main' } } ),
		{ starter: true, access: false, themes: [ 'acme-theme' ], plugins: [] }
	);

	assert.ok( plan.some( ( item ) => item.kind === 'starter' && item.status === 'included' ) );
	assert.ok( plan.some( ( item ) => item.kind === 'content' ) );
} );

test( 'PHP and WordPress versions fall back to what siterun supports', () => {
	assert.equal( phpShortVersion( '8.2.21' ), '8.2' );
	assert.equal( pickPhpVersion( '8.2.21' ), '8.2' );
	assert.equal( pickPhpVersion( '9.0' ), '8.4' );
	assert.equal( pickPhpVersion( undefined ), '8.4' );
	assert.equal( pickWordPressVersion( '7.2-RC1' ), '7.2-RC1' );
	assert.equal( pickWordPressVersion( 'nonsense' ), 'latest' );
	assert.equal( isWordPressVersion( '7.2-RC1' ), true );
	assert.equal( isWordPressVersion( 'nonsense' ), false );
} );

test( 'a plugin file names its directory', () => {
	assert.equal( pluginDirectory( 'acme-blocks/acme-blocks.php' ), 'acme-blocks' );
	assert.equal( pluginDirectory( 'single.php' ), 'single.php' );
} );

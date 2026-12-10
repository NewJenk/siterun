import assert from 'node:assert/strict';
import test from 'node:test';
import {
	JoinDataError,
	isHttpsUrl,
	isSafeRepositoryUrl,
	parseJoinAccess,
	parseLicenceProducts,
	parseManifest
} from '../src/shared/join-schema.ts';

function manifest( overrides: Record< string, unknown > = {} ): Record< string, unknown > {
	return {
		format: 1,
		theme: { stylesheet: 'probe-theme', version: '1.0.0' },
		plugins: [
			{
				file: 'probe-plugin/probe-plugin.php',
				version: '1.0.0',
				source: { type: 'wordpress.org', slug: 'probe-plugin', version: '1.0.0' }
			}
		],
		content: { repo: 'https://github.com/acme/site-content.git', branch: 'main' },
		...overrides
	};
}

test( 'accepts a manifest with the expected parts', () => {
	const parsed = parseManifest( manifest() );
	assert.equal( parsed.theme.stylesheet, 'probe-theme' );
	assert.equal( parsed.plugins[ 0 ]?.file, 'probe-plugin/probe-plugin.php' );
} );

test( 'rejects a manifest from a newer format', () => {
	assert.throws( () => parseManifest( manifest( { format: 2 } ) ), JoinDataError );
} );

test( 'rejects plugin paths that could escape the plugins folder', () => {
	for ( const file of [
		'../../evil.php',
		'/abs/evil.php',
		'probe-plugin\\evil.php',
		'probe-plugin/../evil.php',
		'probe-plugin/evil.txt'
	] ) {
		assert.throws(
			() =>
				parseManifest(
					manifest( { plugins: [ { file, source: { type: 'manual' } } ] } )
				),
			JoinDataError,
			file
		);
	}
} );

test( 'rejects a theme name with a slash', () => {
	assert.throws(
		() => parseManifest( manifest( { theme: { stylesheet: '../evil' } } ) ),
		JoinDataError
	);
} );

test( 'only plain https addresses count', () => {
	assert.equal( isHttpsUrl( 'https://example.com/a.zip' ), true );
	assert.equal( isHttpsUrl( 'http://example.com/a.zip' ), false );
	assert.equal( isHttpsUrl( 'https://user:pass@example.com/a.zip' ), false );
	assert.equal( isHttpsUrl( 'file:///etc/passwd' ), false );
	assert.equal( isHttpsUrl( 'not a url' ), false );
} );

test( 'a repository may use http only on this computer', () => {
	assert.equal( isSafeRepositoryUrl( 'http://127.0.0.1:8791/content.git' ), true );
	assert.equal( isSafeRepositoryUrl( 'http://localhost:3000/content.git' ), true );
	assert.equal( isSafeRepositoryUrl( 'http://example.com/content.git' ), false );
	assert.equal( isSafeRepositoryUrl( 'http://user:pass@127.0.0.1/content.git' ), false );
	assert.equal( isSafeRepositoryUrl( 'https://github.com/acme/content.git' ), true );
} );

test( 'rejects a content repository that is not https', () => {
	assert.throws(
		() => parseManifest( manifest( { content: { repo: 'http://example.com/x.git' } } ) ),
		JoinDataError
	);
} );

test( 'the content access choice is part of the manifest', () => {
	const included = parseManifest(
		manifest( { content: { repo: 'https://github.com/acme/x.git', access: 'included' } } )
	);
	assert.equal( included.content?.access, 'included' );

	assert.throws(
		() =>
			parseManifest(
				manifest( { content: { repo: 'https://github.com/acme/x.git', access: 'shared' } } )
			),
		JoinDataError
	);
} );

test( 'access.json needs a token and accepts a username', () => {
	assert.deepEqual( parseJoinAccess( { token: 'ghp_test', username: 'x-access-token' } ), {
		token: 'ghp_test',
		username: 'x-access-token'
	} );
	assert.throws( () => parseJoinAccess( {} ), JoinDataError );
	assert.throws( () => parseJoinAccess( { token: '' } ), JoinDataError );
} );

test( 'an unknown source falls back to no source rather than failing', () => {
	const parsed = parseManifest(
		manifest( { plugins: [ { file: 'probe-plugin/probe-plugin.php', source: { type: 'ftp' } } ] } )
	);
	assert.equal( parsed.plugins[ 0 ]?.source, undefined );
} );

test( 'licence products keep only readable https entries', () => {
	const products = parseLicenceProducts( {
		'staticscope/staticscope.php': {
			version: '1.3.0',
			download_url: 'https://downloads.example.com/staticscope.zip'
		},
		'bad/entry.php': { download_url: 'http://downloads.example.com/bad.zip' },
		'nope': 'not an object'
	} );

	assert.deepEqual( Object.keys( products ), [ 'staticscope/staticscope.php' ] );
} );

import assert from 'node:assert/strict';
import { createWriteStream, promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ZipArchive } from 'archiver';
import { JoinDataError } from '../src/shared/join-schema.ts';
import { readJoinPackageManifest } from '../src/main/join-package.ts';

const MANIFEST = {
	format: 1,
	site: { title: 'Acme' },
	theme: { stylesheet: 'probe-theme', version: '1.0.0' },
	plugins: [ { file: 'probe-plugin/probe-plugin.php', version: '1.0.0' } ],
	content: { repo: 'https://github.com/acme/site-content.git', branch: 'main' }
};

async function makeZip( entries: Record< string, string > ): Promise< string > {
	const directory = await fs.mkdtemp( path.join( tmpdir(), 'siterun-test-zip-' ) );
	const destination = path.join( directory, 'probe.staticscope' );

	await new Promise< void >( ( resolve, reject ) => {
		const output = createWriteStream( destination );
		const archive = new ZipArchive();
		output.on( 'close', resolve );
		output.on( 'error', reject );
		archive.on( 'error', reject );
		archive.pipe( output );
		for ( const [ name, contents ] of Object.entries( entries ) ) {
			archive.append( contents, { name } );
		}
		void archive.finalize();
	} );

	return destination;
}

test( 'a package describes what it carries without unpacking its code', async () => {
	const file = await makeZip( {
		'staticscope.json': JSON.stringify( MANIFEST ),
		'themes/probe-theme.zip': 'PK\u0003\u0004theme',
		'plugins/probe-plugin.zip': 'PK\u0003\u0004plugin'
	} );
	const summary = await readJoinPackageManifest( file );

	assert.equal( summary.manifest.theme.stylesheet, 'probe-theme' );
	assert.deepEqual( summary.files.themes, [ 'probe-theme' ] );
	assert.deepEqual( summary.files.plugins, [ 'probe-plugin' ] );
	assert.equal( summary.files.access, false );
} );

test( 'a package that carries access is accepted', async () => {
	const file = await makeZip( {
		'staticscope.json': JSON.stringify( MANIFEST ),
		'access.json': JSON.stringify( { token: 'ghp_test', username: 'x-access-token' } )
	} );
	const summary = await readJoinPackageManifest( file );

	assert.equal( summary.files.access, true );
} );

test( 'a malformed access file is refused', async () => {
	const file = await makeZip( {
		'staticscope.json': JSON.stringify( MANIFEST ),
		'access.json': '{}'
	} );

	await assert.rejects( () => readJoinPackageManifest( file ), JoinDataError );
} );

test( 'a package with a file it did not expect is refused', async () => {
	const file = await makeZip( {
		'staticscope.json': JSON.stringify( MANIFEST ),
		'evil.txt': 'not part of a site'
	} );

	await assert.rejects( () => readJoinPackageManifest( file ), JoinDataError );
} );

test( 'a starter database is not part of a StaticScope invitation', async () => {
	const file = await makeZip( {
		'staticscope.json': JSON.stringify( MANIFEST ),
		'site-starter.zip': 'PK\u0003\u0004starter'
	} );

	await assert.rejects( () => readJoinPackageManifest( file ), JoinDataError );
} );

test( 'a package with an unreadable manifest is refused', async () => {
	const file = await makeZip( { 'staticscope.json': '{ "format": 1 }' } );
	await assert.rejects( () => readJoinPackageManifest( file ), JoinDataError );
} );

test( 'bundled code the manifest does not name is refused', async () => {
	const file = await makeZip( {
		'staticscope.json': JSON.stringify( MANIFEST ),
		'plugins/extra-plugin.zip': 'PK\u0003\u0004not-really-a-zip'
	} );

	await assert.rejects(
		() => readJoinPackageManifest( file ),
		/the manifest does not name/
	);
} );

test( 'a non-zip file is refused with a sentence', async () => {
	const directory = await fs.mkdtemp( path.join( tmpdir(), 'siterun-test-bad-' ) );
	const file = path.join( directory, 'not-a-package.staticscope' );
	await fs.writeFile( file, 'plain text' );

	await assert.rejects( () => readJoinPackageManifest( file ), JoinDataError );
} );

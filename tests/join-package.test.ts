import assert from 'node:assert/strict';
import { createWriteStream, promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ZipArchive } from 'archiver';
import yauzl from 'yauzl';
import { JoinDataError } from '../src/shared/join-schema.ts';
import {
	openJoinPackage,
	readJoinPackageManifest,
	scrubStarterBackup,
	writeJoinPackage
} from '../src/main/join-package.ts';

const MANIFEST = {
	format: 1,
	site: { title: 'Acme' },
	theme: { stylesheet: 'probe-theme', version: '1.0.0' },
	plugins: [ { file: 'probe-plugin/probe-plugin.php', version: '1.0.0' } ],
	content: { repo: 'https://github.com/acme/site-content.git', branch: 'main' }
};

async function makePackage( withAccess = false ): Promise< string > {
	const directory = await fs.mkdtemp( path.join( tmpdir(), 'siterun-test-' ) );
	const theme = path.join( directory, 'theme' );
	const plugin = path.join( directory, 'plugin' );

	await fs.mkdir( theme, { recursive: true } );
	await fs.mkdir( plugin, { recursive: true } );
	await fs.writeFile( path.join( theme, 'style.css' ), '/* Theme Name: Probe */' );
	await fs.writeFile( path.join( plugin, 'probe-plugin.php' ), '<?php /* Plugin Name: Probe */' );

	const destination = path.join( directory, 'acme.staticscope' );
	const access = path.join( directory, 'access.json' );

	if ( withAccess ) {
		await fs.writeFile( access, JSON.stringify( { token: 'ghp_test', username: 'x-access-token' } ) );
	}

	await writeJoinPackage( {
		manifestJson: JSON.stringify( MANIFEST ),
		themes: [ { stylesheet: 'probe-theme', directory: theme } ],
		plugins: [ { directory: plugin, name: 'probe-plugin' } ],
		starterPath: null,
		accessPath: withAccess ? access : null,
		workDirectory: directory,
		destination
	} );

	return destination;
}

async function makeZip( entries: Record< string, string > ): Promise< string > {
	const directory = await fs.mkdtemp( path.join( tmpdir(), 'siterun-test-zip-' ) );
	const destination = path.join( directory, 'bad.staticscope' );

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

test( 'a written package describes what it carries without unpacking it', async () => {
	const file = await makePackage();
	const summary = await readJoinPackageManifest( file );

	assert.equal( summary.manifest.theme.stylesheet, 'probe-theme' );
	assert.deepEqual( summary.files.themes, [ 'probe-theme' ] );
	assert.deepEqual( summary.files.plugins, [ 'probe-plugin' ] );
	assert.equal( summary.files.starter, false );
	assert.equal( summary.files.access, false );
} );

test( 'opening a package extracts the nested zips a site needs', async () => {
	const file = await makePackage();
	const pkg = await openJoinPackage( file );

	try {
		const theme = pkg.paths.themes[ 'probe-theme' ];
		const plugin = pkg.paths.plugins[ 'probe-plugin' ];
		assert.ok( theme );
		assert.ok( plugin );

		const header = await fs.readFile( theme );
		assert.equal( header.subarray( 0, 2 ).toString(), 'PK' );
		assert.equal( ( await fs.readFile( plugin ) ).subarray( 0, 2 ).toString(), 'PK' );
	} finally {
		await fs.rm( pkg.directory, { recursive: true, force: true } );
	}
} );

test( 'an invitation that carries access gives the token to the join', async () => {
	const file = await makePackage( true );
	const summary = await readJoinPackageManifest( file );
	assert.equal( summary.files.access, true );

	const pkg = await openJoinPackage( file );

	try {
		assert.deepEqual( pkg.access, { token: 'ghp_test', username: 'x-access-token' } );
		assert.equal( pkg.files.access, true );
	} finally {
		await fs.rm( pkg.directory, { recursive: true, force: true } );
	}
} );

test( 'a malformed access file is refused', async () => {
	const file = await makeZip( {
		'staticscope.json': JSON.stringify( MANIFEST ),
		'access.json': '{}'
	} );

	await assert.rejects( () => openJoinPackage( file ), JoinDataError );
} );

test( 'a package with a file it did not expect is refused', async () => {
	const file = await makeZip( {
		'staticscope.json': JSON.stringify( MANIFEST ),
		'evil.txt': 'not part of a site'
	} );

	await assert.rejects( () => readJoinPackageManifest( file ), JoinDataError );
} );

test( 'a package with an unreadable manifest is refused', async () => {
	const file = await makeZip( { 'staticscope.json': '{ "format": 1 }' } );
	await assert.rejects( () => readJoinPackageManifest( file ), JoinDataError );
} );

test( 'bundled code the manifest does not name is refused before it is unpacked', async () => {
	const file = await makeZip( {
		'staticscope.json': JSON.stringify( MANIFEST ),
		'plugins/extra-plugin.zip': 'PK\u0003\u0004not-really-a-zip'
	} );

	await assert.rejects(
		() => readJoinPackageManifest( file ),
		/the manifest does not name/
	);
	await assert.rejects( () => openJoinPackage( file ), /the manifest does not name/ );
} );

test( 'an invitation that names its bundled theme and plugin is accepted', async () => {
	const file = await makeZip( {
		'staticscope.json': JSON.stringify( MANIFEST ),
		'themes/probe-theme.zip': 'PK\u0003\u0004theme',
		'plugins/probe-plugin.zip': 'PK\u0003\u0004plugin'
	} );

	const summary = await readJoinPackageManifest( file );
	assert.deepEqual( summary.files.themes, [ 'probe-theme' ] );
	assert.deepEqual( summary.files.plugins, [ 'probe-plugin' ] );
} );

function readZipEntry( filePath: string, wanted: string ): Promise< string > {
	return new Promise( ( resolve, reject ) => {
		yauzl.open( filePath, { lazyEntries: true, autoClose: false }, ( error, zip ) => {
			if ( error || ! zip ) {
				reject( error ?? new Error( 'The zip could not be opened.' ) );
				return;
			}
			zip.on( 'entry', ( entry: yauzl.Entry ) => {
				if ( entry.fileName !== wanted ) {
					zip.readEntry();
					return;
				}
				zip.openReadStream( entry, ( readError, stream ) => {
					if ( readError || ! stream ) {
						zip.close();
						reject( readError ?? new Error( 'The entry could not be read.' ) );
						return;
					}
					const chunks: Buffer[] = [];
					stream.on( 'data', ( chunk: Buffer ) => chunks.push( chunk ) );
					stream.on( 'error', ( streamError ) => {
						zip.close();
						reject( streamError );
					} );
					stream.on( 'end', () => {
						zip.close();
						resolve( Buffer.concat( chunks ).toString( 'utf8' ) );
					} );
				} );
			} );
			zip.on( 'end', () => {
				zip.close();
				reject( new Error( `Missing entry ${ wanted }` ) );
			} );
			zip.on( 'error', reject );
			zip.readEntry();
		} );
	} );
}

test( 'scrubbing a starter backup removes StaticScope options but keeps other files', async () => {
	const source = await makeZip( {
		'sql/site.sql': [
			"INSERT INTO `wp_options` VALUES (1,'siteurl','http://localhost:8881','on');",
			"INSERT INTO `wp_options` VALUES (2,'staticscope_license_key','SC-secret','on'),(3,'blogdescription','Hello','on');"
		].join( '\n' ),
		'wp-content/plugins/probe/probe.php': '<?php // Probe'
	} );
	const destination = path.join( path.dirname( source ), 'site-starter.zip' );

	await scrubStarterBackup( source, destination );

	const sql = await readZipEntry( destination, 'sql/site.sql' );
	assert.doesNotMatch( sql, /staticscope_license_key/ );
	assert.match( sql, /blogdescription/ );
	assert.equal(
		await readZipEntry( destination, 'wp-content/plugins/probe/probe.php' ),
		'<?php // Probe'
	);
} );

test( 'scrubbing a backup with no database dump is refused', async () => {
	const source = await makeZip( { 'wp-config.php': '<?php' } );
	const destination = path.join( path.dirname( source ), 'site-starter.zip' );

	await assert.rejects( () => scrubStarterBackup( source, destination ), JoinDataError );
} );

test( 'a non-zip file is refused with a sentence', async () => {
	const directory = await fs.mkdtemp( path.join( tmpdir(), 'siterun-test-bad-' ) );
	const file = path.join( directory, 'not-a-package.staticscope' );
	await fs.writeFile( file, 'plain text' );

	await assert.rejects( () => readJoinPackageManifest( file ), JoinDataError );
} );

import assert from 'node:assert/strict';
import test from 'node:test';
import { scrubSqlDump, splitTuples, splitValues } from '../src/main/sql-scrub.ts';

function optionsLine( id: number, name: string, value: string ): string {
	return `INSERT INTO \`wp_options\` VALUES (${ id },'${ name }','${ value }','on');`;
}

test( 'splits tuples and values without tripping over commas in strings', () => {
	const tuples = splitTuples( "(1,'one','Hello, world'),(2,'two','a \\'quote, here')" );
	assert.equal( tuples.length, 2 );
	assert.deepEqual( splitValues( tuples[ 0 ] ?? '' ), [ '1', "'one'", "'Hello, world'" ] );
	assert.deepEqual( splitValues( tuples[ 1 ] ?? '' ), [ '2', "'two'", "'a \\'quote, here'" ] );
} );

test( 'removes staticscope options and keeps everything else', () => {
	const dump = [
		optionsLine( 1, 'siteurl', 'http://example.test' ),
		optionsLine( 2, 'staticscope_license_key', 'SC-secret' ),
		optionsLine( 3, 'blogdescription', 'Hello, world' ),
		optionsLine( 4, 'staticscope_sync_settings', 'a:1:{s:5:"token";s:3:"abc";}' ),
		optionsLine( 5, 'template', 'probe-theme' ),
		"INSERT INTO `wp_posts` VALUES (1,'staticscope_license_key is only a title','body');"
	].join( '\n' );

	const clean = scrubSqlDump( dump );

	assert.doesNotMatch( clean, /SC-secret/ );
	assert.doesNotMatch( clean, /staticscope_sync_settings/ );
	assert.doesNotMatch( clean, /staticscope_license_key','/ );
	assert.match( clean, /blogdescription/ );
	assert.match( clean, /Hello, world/ );
	assert.match( clean, /template/ );
	assert.match( clean, /staticscope_license_key is only a title/ );
} );

test( 'keeps the other rows of a multi-row insert', () => {
	const dump =
		"INSERT INTO `wp_options` VALUES (10,'staticscope_sync_base','x','on'),(11,'stylesheet','probe-theme','on');";
	const clean = scrubSqlDump( dump );

	assert.doesNotMatch( clean, /staticscope_sync_base/ );
	assert.match( clean, /stylesheet/ );
	assert.match( clean, /probe-theme/ );
	assert.equal( clean.trim().endsWith( ';' ), true );
} );

test( 'leaves a database with no staticscope rows untouched', () => {
	const dump = [ optionsLine( 1, 'siteurl', 'http://example.test' ), optionsLine( 2, 'blogname', 'Acme' ) ].join(
		'\n'
	);
	assert.equal( scrubSqlDump( dump ), dump );
} );

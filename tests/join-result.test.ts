import assert from 'node:assert/strict';
import test from 'node:test';
import { JoinDataError } from '../src/shared/join-schema.ts';
import { parsePluginJoinResult } from '../src/main/join-result.ts';

test( 'reads the result StaticScope prints at the end of its join', () => {
	const result = parsePluginJoinResult(
		'Some WP-CLI notice\n' +
			JSON.stringify( {
				theme: 'acme-theme',
				installed: [ 'acme-theme', 'acme-blocks' ],
				warnings: [ 'Content sync needs a token.' ],
				connected: false,
				synced: false
			} )
	);

	assert.deepEqual( result.installed, [ 'acme-theme', 'acme-blocks' ] );
	assert.deepEqual( result.warnings, [ 'Content sync needs a token.' ] );
	assert.equal( result.connected, false );
	assert.equal( result.synced, false );
} );

test( 'drops malformed entries from the result rather than trusting them', () => {
	const result = parsePluginJoinResult(
		JSON.stringify( {
			installed: [ 'acme-theme', 3, '' ],
			warnings: [ null, 'Try again.' ],
			connected: 'yes',
			synced: true
		} )
	);

	assert.deepEqual( result.installed, [ 'acme-theme' ] );
	assert.deepEqual( result.warnings, [ 'Try again.' ] );
	assert.equal( result.connected, false );
	assert.equal( result.synced, true );
} );

test( 'refuses a join that did not print a readable result', () => {
	assert.throws( () => parsePluginJoinResult( 'Success: joined' ), JoinDataError );
	assert.throws( () => parsePluginJoinResult( '{ nope' ), JoinDataError );
	assert.throws( () => parsePluginJoinResult( '[ "not", "an", "object" ]' ), JoinDataError );
} );

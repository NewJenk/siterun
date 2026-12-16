import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSyncStatus } from '../src/shared/staticscope-status.ts';

test( 'reads the sync status and turns Unix seconds into a date', () => {
	const parsed = parseSyncStatus(
		[
			'Some notice before the JSON',
			JSON.stringify( {
				configured: true,
				repository: {
					url: 'https://github.com/acme/site-content.git',
					branch: 'main'
				},
				status: {
					changes: 3,
					conflicts: 1,
					last_synced: 1796732933
				},
				error: ''
			} )
		].join( '\n' )
	);

	assert.deepEqual( parsed, {
		configured: true,
		repository: 'https://github.com/acme/site-content.git',
		branch: 'main',
		changes: 3,
		conflicts: 1,
		lastSynced: new Date( 1796732933 * 1000 ).toISOString(),
		error: null
	} );
} );

test( 'an unconfigured site reports empty values', () => {
	const parsed = parseSyncStatus(
		JSON.stringify( {
			configured: false,
			repository: { url: '', branch: '' },
			status: { changes: 0, conflicts: 0, last_synced: 0 }
		} )
	);

	assert.deepEqual( parsed, {
		configured: false,
		repository: null,
		branch: null,
		changes: 0,
		conflicts: 0,
		lastSynced: null,
		error: null
	} );
} );

test( 'accepts a numeric timestamp as a string and ignores a zero date', () => {
	assert.equal(
		parseSyncStatus(
			JSON.stringify( {
				configured: true,
				status: { last_synced: '1796732933' }
			} )
		)?.lastSynced,
		new Date( 1796732933 * 1000 ).toISOString()
	);
	assert.equal(
		parseSyncStatus(
			JSON.stringify( {
				configured: true,
				status: { last_synced: 0 }
			} )
		)?.lastSynced,
		null
	);
} );

test( 'unreadable output returns null rather than a half-filled status', () => {
	assert.equal( parseSyncStatus( 'not json' ), null );
	assert.equal( parseSyncStatus( '{ broken' ), null );
	assert.equal( parseSyncStatus( '[]' ), null );
	assert.equal( parseSyncStatus( 'null' ), null );
} );

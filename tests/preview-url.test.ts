import assert from 'node:assert/strict';
import test from 'node:test';
import {
	isPreviewUrlAllowed,
	normalizePreviewBounds,
	previewOrigin
} from '../src/main/preview/url-policy.ts';

test( 'previewOrigin keeps ordinary web origins', () => {
	assert.equal( previewOrigin( 'http://localhost:8881' ), 'http://localhost:8881' );
	assert.equal( previewOrigin( 'https://example.com/a/path' ), 'https://example.com' );
} );

test( 'previewOrigin rejects addresses that are not web pages', () => {
	assert.equal( previewOrigin( 'file:///tmp/index.html' ), null );
	assert.equal( previewOrigin( 'javascript:alert(1)' ), null );
	assert.equal( previewOrigin( 'not a url' ), null );
} );

test( 'the preview only follows same-origin web addresses', () => {
	const origin = 'http://localhost:8881';

	assert.equal( isPreviewUrlAllowed( 'http://localhost:8881/', origin ), true );
	assert.equal( isPreviewUrlAllowed( 'http://localhost:8881/wp-admin/', origin ), true );
	assert.equal( isPreviewUrlAllowed( 'http://localhost:8882/', origin ), false );
	assert.equal( isPreviewUrlAllowed( 'http://127.0.0.1:8881/', origin ), false );
	assert.equal( isPreviewUrlAllowed( 'https://localhost:8881/', origin ), false );
	assert.equal( isPreviewUrlAllowed( 'https://example.com/', origin ), false );
	assert.equal( isPreviewUrlAllowed( 'javascript:alert(1)', origin ), false );
	assert.equal( isPreviewUrlAllowed( 'file:///etc/hosts', origin ), false );
	assert.equal( isPreviewUrlAllowed( 'not a url', origin ), false );
} );

test( 'preview bounds stay inside the window content area', () => {
	assert.deepEqual(
		normalizePreviewBounds( { x: 0, y: 56, width: 1180, height: 724 }, 1180, 780 ),
		{ x: 0, y: 56, width: 1180, height: 724 }
	);
	assert.deepEqual(
		normalizePreviewBounds( { x: -20, y: -10, width: 200, height: 200 }, 800, 600 ),
		{ x: 0, y: 0, width: 200, height: 200 }
	);
	assert.deepEqual(
		normalizePreviewBounds( { x: 700, y: 550, width: 400, height: 300 }, 800, 600 ),
		{ x: 700, y: 550, width: 100, height: 50 }
	);
	assert.deepEqual(
		normalizePreviewBounds( { x: Number.NaN, y: 0, width: Number.NaN, height: 100 }, 800, 600 ),
		{ x: 0, y: 0, width: 0, height: 100 }
	);
} );

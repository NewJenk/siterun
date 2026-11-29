import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
	ensureSiteMarkers,
	findMovedSite,
	findSitesInRoot,
	isWordPressFolder,
	readSiteMarker,
	writeSiteMarker
} from '../src/main/site-location.ts';

async function wordpressFolder( root: string, name: string ): Promise< string > {
	const folder = path.join( root, name );
	await mkdir( path.join( folder, 'wp-content' ), { recursive: true } );
	await mkdir( path.join( folder, 'wp-includes' ), { recursive: true } );
	await writeFile( path.join( folder, 'wp-load.php' ), '<?php\n' );
	return folder;
}

async function workspace(): Promise< string > {
	return mkdtemp( path.join( tmpdir(), 'siterun-location-' ) );
}

test( 'a WordPress folder is recognised by its own files', async () => {
	const root = await workspace();
	try {
		const site = await wordpressFolder( root, 'site' );
		assert.equal( isWordPressFolder( site ), true );
		assert.equal( isWordPressFolder( root ), false );
	} finally {
		await rm( root, { recursive: true, force: true } );
	}
} );

test( 'a renamed site is found by its marker in the old parent', async () => {
	const root = await workspace();
	try {
		const before = await wordpressFolder( root, 'staticscope-1-page' );
		await writeSiteMarker( before, 'site-a' );
		const after = path.join( root, 'static-scope-story' );
		await rename( before, after );

		assert.equal(
			await findMovedSite( { id: 'site-a', path: before }, [ root ] ),
			after
		);
	} finally {
		await rm( root, { recursive: true, force: true } );
	}
} );

test( 'a copied site leaves the match ambiguous', async () => {
	const root = await workspace();
	try {
		const original = await wordpressFolder( root, 'one' );
		const copy = await wordpressFolder( root, 'two' );
		await writeSiteMarker( original, 'site-a' );
		await writeSiteMarker( copy, 'site-a' );

		assert.equal( await findMovedSite( { id: 'site-a', path: original }, [ root ] ), null );
	} finally {
		await rm( root, { recursive: true, force: true } );
	}
} );

test( 'a moved sites folder is matched by marker and by folder name', async () => {
	const root = await workspace();
	const old = await workspace();
	try {
		const marked = await wordpressFolder( root, 'renamed-site' );
		const byName = await wordpressFolder( root, 'same-name' );
		await writeSiteMarker( marked, 'site-a' );

		const matches = await findSitesInRoot( root, [
			{ id: 'site-a', path: path.join( old, 'original-name' ) },
			{ id: 'site-b', path: path.join( old, 'same-name' ) },
			{ id: 'site-c', path: path.join( old, 'gone' ) }
		] );

		assert.equal( matches.get( 'site-a' ), marked );
		assert.equal( matches.get( 'site-b' ), byName );
		assert.equal( matches.has( 'site-c' ), false );
	} finally {
		await rm( root, { recursive: true, force: true } );
		await rm( old, { recursive: true, force: true } );
	}
} );

test( 'a missing marker is written, but a live site keeps its own', async () => {
	const root = await workspace();
	try {
		const unmarked = await wordpressFolder( root, 'unmarked' );
		const owned = await wordpressFolder( root, 'owned' );
		await writeSiteMarker( owned, 'site-b' );

		await ensureSiteMarkers( [
			{ id: 'site-a', path: unmarked, missing: false },
			{ id: 'site-b', path: owned, missing: false }
		] );

		assert.equal( await readSiteMarker( unmarked ), 'site-a' );
		assert.equal( await readSiteMarker( owned ), 'site-b' );
	} finally {
		await rm( root, { recursive: true, force: true } );
	}
} );

test( 'an orphan marker can be adopted by the record that now owns the folder', async () => {
	const root = await workspace();
	try {
		const folder = await wordpressFolder( root, 'orphan' );
		await writeSiteMarker( folder, 'deleted-site' );

		await ensureSiteMarkers( [ { id: 'site-a', path: folder, missing: false } ] );

		assert.equal( await readSiteMarker( folder ), 'site-a' );
	} finally {
		await rm( root, { recursive: true, force: true } );
	}
} );

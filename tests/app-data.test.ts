import assert from 'node:assert/strict';
import test from 'node:test';
import { isDefaultUserDataPath } from '../src/main/app-data-paths.ts';

test( 'the default user data folder is never treated as a legacy folder', () => {
	const macData = '/Users/sam/Library/Application Support';

	assert.equal( isDefaultUserDataPath( `${ macData }/Siterun`, macData, 'siterun', 'darwin' ), true );
	assert.equal( isDefaultUserDataPath( `${ macData }/siterun`, macData, 'siterun', 'darwin' ), true );
	assert.equal( isDefaultUserDataPath( `${ macData }/Studio Local`, macData, 'siterun', 'darwin' ), false );
} );

test( 'Linux keeps legacy folder names case-sensitive', () => {
	const linuxData = '/home/sam/.config';

	assert.equal( isDefaultUserDataPath( `${ linuxData }/siterun`, linuxData, 'siterun', 'linux' ), true );
	assert.equal( isDefaultUserDataPath( `${ linuxData }/Siterun`, linuxData, 'siterun', 'linux' ), false );
} );

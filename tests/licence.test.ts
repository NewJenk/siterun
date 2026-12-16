import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidLicenceKey, normalizeLicenceKey } from '../src/main/licence.ts';

const BODY = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const KEY = `SC-${ BODY.match( /.{4}/g )?.join( '-' ) }`;

test( 'a canonical StaticScope key is accepted', () => {
	assert.equal( KEY, 'SC-0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ' );
	assert.equal( isValidLicenceKey( KEY ), true );
	assert.equal( normalizeLicenceKey( KEY ), KEY );
} );

test( 'a pasted key is tidied like the WordPress plugin does', () => {
	assert.equal( normalizeLicenceKey( `  ${ KEY.toLowerCase() }  ` ), KEY );
	assert.equal( normalizeLicenceKey( KEY.replace( /-/g, ' ' ) ), KEY );
	assert.equal( normalizeLicenceKey( KEY.replace( /-/g, '' ) ), KEY );
	assert.equal( normalizeLicenceKey( KEY.replace( '0', 'O' ).replace( '1', 'L' ) ), KEY );
} );

test( 'a malformed key stays malformed and is not accepted', () => {
	assert.equal( isValidLicenceKey( 'SC-AAAA-AAAA' ), false );
	assert.equal( isValidLicenceKey( normalizeLicenceKey( 'not a key' ) ), false );
	assert.equal( isValidLicenceKey( normalizeLicenceKey( `${ KEY }-EXTRA` ) ), false );
} );

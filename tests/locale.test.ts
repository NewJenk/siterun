import assert from 'node:assert/strict';
import test from 'node:test';
import {
	DEFAULT_LOCALE,
	isSupportedLocale,
	supportedLocaleNames,
	supportedLocales
} from '../engine/common/lib/locale.ts';

test( 'the supported locales stay available without the old catalogue', () => {
	assert.equal( DEFAULT_LOCALE, 'en' );
	assert.equal( isSupportedLocale( 'en' ), true );
	assert.equal( isSupportedLocale( 'de' ), true );
	assert.equal( isSupportedLocale( 'xx' ), false );
	assert.equal( isSupportedLocale( undefined ), false );
	assert.ok( supportedLocales.includes( 'en' ) );
	assert.ok( supportedLocales.includes( 'de' ) );
	assert.equal( supportedLocales.length, Object.keys( supportedLocaleNames ).length );
} );

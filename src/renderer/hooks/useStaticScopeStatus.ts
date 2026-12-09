import { useCallback, useEffect, useRef, useState } from 'react';
import type { StaticScopeStatus } from '@shared/types';

/** A site's plugins do not change second to second; a short cache saves a WP-CLI call. */
const CACHE_MS = 10_000;
const cache = new Map< string, { at: number; value: StaticScopeStatus } >();

/**
 * The StaticScope state for one site. A site switch starts a fresh look, and
 * a late answer from the previous site is ignored.
 * @param siteId
 */
export function useStaticScopeStatus( siteId: string | null ) {
	const [ status, setStatus ] = useState< StaticScopeStatus | null >( null );
	const [ loading, setLoading ] = useState( false );
	const generation = useRef( 0 );

	const refresh = useCallback( async ( force = false ) => {
		if ( ! siteId ) {
			setStatus( null );
			return;
		}

		const cached = cache.get( siteId );
		if ( ! force && cached && Date.now() - cached.at < CACHE_MS ) {
			setStatus( cached.value );
			return;
		}

		const current = ++generation.current;
		setLoading( true );

		try {
			const next = await window.siterun.staticscopeStatus( siteId );
			cache.set( siteId, { at: Date.now(), value: next } );
			if ( current === generation.current ) {
				setStatus( next );
			}
		} catch {
			if ( current === generation.current ) {
				setStatus( null );
			}
		} finally {
			if ( current === generation.current ) {
				setLoading( false );
			}
		}
	}, [ siteId ] );

	useEffect( () => {
		void refresh();

		// Coming back from WP Admin is exactly when the plugins may have changed.
		let lastForced = 0;
		const onFocus = () => {
			if ( Date.now() - lastForced < 3000 ) {
				return;
			}
			lastForced = Date.now();
			void refresh( true );
		};
		window.addEventListener( 'focus', onFocus );

		return () => {
			generation.current += 1;
			window.removeEventListener( 'focus', onFocus );
		};
	}, [ refresh ] );

	return { status, loading, refresh };
}

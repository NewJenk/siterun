import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { __ } from '@wordpress/i18n';
import {
	chevronLeft,
	chevronRight,
	close,
	external,
	globe,
	rotateRight
} from '@wordpress/icons';
import { Button, Icon, IconButton, Notice, Spinner, Stack, Text } from '@wordpress/ui';
import type { PreviewState } from '@shared/preview';
import type { Site } from '@shared/types';
import './preview.css';

interface Props {
	site: Site;
	initialState: PreviewState;
	onClose: () => void;
	onStart: () => void;
}

export function PreviewChrome( { site, initialState, onClose, onStart }: Props ) {
	const [ state, setState ] = useState( initialState );
	const viewportRef = useRef< HTMLDivElement >( null );

	useEffect( () => {
		const unsubscribe = window.studio.onPreviewState( ( next ) => {
			if ( ! next ) {
				onClose();
				return;
			}
			setState( next );
		} );

		// The first state can arrive before this component mounts. Ask for it
		// once so a failed load cannot leave the chrome on a spinner.
		void window.studio.getPreviewState().then( ( next ) => {
			if ( next ) {
				setState( next );
			} else {
				onClose();
			}
		} );

		return unsubscribe;
	}, [ onClose ] );

	useEffect( () => {
		document.title = state.title || state.siteName;
	}, [ state.title, state.siteName ] );

	useEffect( () => {
		const onKeyDown = ( event: KeyboardEvent ) => {
			if ( event.key === 'Escape' ) {
				onClose();
			}
		};
		window.addEventListener( 'keydown', onKeyDown );
		return () => window.removeEventListener( 'keydown', onKeyDown );
	}, [ onClose ] );

	useLayoutEffect( () => {
		const viewport = viewportRef.current;
		if ( ! viewport ) {
			return;
		}

		let frame = 0;
		const sendBounds = () => {
			frame = 0;
			const rect = viewport.getBoundingClientRect();
			void window.studio.setPreviewBounds( {
				x: rect.left,
				y: rect.top,
				width: rect.width,
				height: rect.height
			} );
		};
		const schedule = () => {
			if ( ! frame ) {
				frame = requestAnimationFrame( sendBounds );
			}
		};

		sendBounds();
		const observer = new ResizeObserver( schedule );
		observer.observe( viewport );

		return () => {
			observer.disconnect();
			if ( frame ) {
				cancelAnimationFrame( frame );
			}
		};
	}, [] );

	const openInBrowser = useCallback( () => {
		void window.studio.openExternal( state.url ).catch( () => undefined );
	}, [ state.url ] );

	let placeholder: ReactNode = null;
	if ( state.error ) {
		placeholder = (
			<div className="preview-message">
				<Notice.Root intent="error" role="alert">
					<Notice.Title>{ __( 'The site did not load', 'siterun' ) }</Notice.Title>
					<Notice.Description>{ state.error }</Notice.Description>
					<Notice.Actions>
						<Stack direction="row" gap="sm" wrap="wrap">
							{ ! site.running ? (
								<Button variant="outline" tone="neutral" size="compact" onClick={ onStart }>
									{ __( 'Start site', 'siterun' ) }
								</Button>
							) : null }
							<Button
								variant="outline"
								tone="neutral"
								size="compact"
								onClick={ () => void window.studio.previewReload() }
							>
								{ __( 'Try again', 'siterun' ) }
							</Button>
							<Button
								variant="outline"
								tone="neutral"
								size="compact"
								onClick={ openInBrowser }
							>
								{ __( 'Open in browser', 'siterun' ) }
							</Button>
						</Stack>
					</Notice.Actions>
				</Notice.Root>
			</div>
		);
	} else if ( state.loading ) {
		placeholder = (
			<div className="preview-message">
				<Stack direction="column" gap="sm" align="center">
					<Spinner />
					<Text variant="body-sm" className="muted">
						{ __( 'Loading the site…', 'siterun' ) }
					</Text>
				</Stack>
			</div>
		);
	}

	return (
		<div className="preview-shell">
			<header className="preview-bar">
				<div className="preview-controls">
					<IconButton
						icon={ chevronLeft }
						label={ __( 'Back', 'siterun' ) }
						variant="minimal"
						tone="neutral"
						size="small"
						disabled={ ! state.canGoBack }
						onClick={ () => void window.studio.previewBack() }
					/>
					<IconButton
						icon={ chevronRight }
						label={ __( 'Forward', 'siterun' ) }
						variant="minimal"
						tone="neutral"
						size="small"
						disabled={ ! state.canGoForward }
						onClick={ () => void window.studio.previewForward() }
					/>
					<IconButton
						icon={ rotateRight }
						label={ __( 'Reload', 'siterun' ) }
						variant="minimal"
						tone="neutral"
						size="small"
						onClick={ () => void window.studio.previewReload() }
					/>
				</div>

				<div className="preview-address">
					<Icon icon={ globe } size={ 16 } />
					<input
						className="preview-address-input"
						value={ state.url }
						readOnly
						aria-label={ __( 'Site address', 'siterun' ) }
						spellCheck={ false }
						onFocus={ ( event ) => event.currentTarget.select() }
					/>
				</div>

				<div className="preview-end">
					<Text variant="body-sm" className="preview-site-name">
						{ state.siteName }
					</Text>
					<IconButton
						icon={ external }
						label={ __( 'Open in browser', 'siterun' ) }
						variant="minimal"
						tone="neutral"
						size="small"
						onClick={ openInBrowser }
					/>
					<IconButton
						icon={ close }
						label={ __( 'Close preview', 'siterun' ) }
						variant="minimal"
						tone="neutral"
						size="small"
						onClick={ onClose }
					/>
				</div>
			</header>

			<div className="preview-viewport" ref={ viewportRef }>
				{ placeholder }
			</div>
		</div>
	);
}

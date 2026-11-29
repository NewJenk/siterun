import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type ReactNode
} from 'react';
import { __ } from '@wordpress/i18n';
import {
	chevronLeft,
	chevronRight,
	close,
	copySmall,
	external,
	globe,
	key,
	rotateRight,
	seen,
	unseen
} from '@wordpress/icons';
import {
	Button,
	Dialog,
	Icon,
	IconButton,
	Notice,
	Spinner,
	Stack,
	Text
} from '@wordpress/ui';
import type { PreviewState } from '@shared/preview';
import type { Site } from '@shared/types';
import { useToast } from '../../components/ToastStack';
import { messageFrom } from '../../lib/errors';
import './preview.css';

interface Props {
	site: Site;
	initialState: PreviewState;
	onClose: () => void;
	onStart: () => void;
}

export function PreviewChrome( { site, initialState, onClose, onStart }: Props ) {
	const toast = useToast();
	const [ state, setState ] = useState( initialState );
	const [ loginOpen, setLoginOpen ] = useState( false );
	const [ showLoginPassword, setShowLoginPassword ] = useState( false );
	const [ signingIn, setSigningIn ] = useState( false );
	const [ loginError, setLoginError ] = useState< string | null >( null );
	const viewportRef = useRef< HTMLDivElement >( null );
	const signInRef = useRef< HTMLButtonElement >( null );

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
		if ( loginOpen ) {
			setShowLoginPassword( false );
			setLoginError( null );
		}
		void window.studio.setPreviewOverlay( loginOpen );
		return () => {
			if ( loginOpen ) {
				void window.studio.setPreviewOverlay( false );
			}
		};
	}, [ loginOpen ] );

	useEffect( () => {
		const onKeyDown = ( event: KeyboardEvent ) => {
			if ( event.key === 'Escape' && ! loginOpen ) {
				onClose();
			}
		};
		window.addEventListener( 'keydown', onKeyDown );
		return () => window.removeEventListener( 'keydown', onKeyDown );
	}, [ onClose, loginOpen ] );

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

	const copy = ( value: string, label: string ) => {
		void window.studio
			.copyText( value )
			.then( () => toast( label, 'success' ) )
			.catch( () => undefined );
	};

	const signIn = async () => {
		setSigningIn( true );
		setLoginError( null );
		try {
			const result = await window.studio.previewLogin();
			if ( result.ok ) {
				setLoginOpen( false );
			} else {
				setLoginError( result.message ?? __( 'WordPress did not sign in.', 'siterun' ) );
			}
		} catch ( error ) {
			setLoginError( messageFrom( error ) );
		} finally {
			setSigningIn( false );
		}
	};

	const isLoginPage = useMemo( () => {
		try {
			return new URL( state.url ).pathname === '/wp-login.php';
		} catch {
			return false;
		}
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

	const hasPassword = Boolean( site.adminPassword );
	let passwordLabel: string = __( 'Not set', 'siterun' );
	if ( hasPassword ) {
		passwordLabel = showLoginPassword ? site.adminPassword ?? '' : '••••••••';
	}

	return (
		<>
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
						{ isLoginPage ? (
							<Button
								variant="outline"
								tone="neutral"
								size="compact"
								onClick={ () => setLoginOpen( true ) }
							>
								<Icon icon={ key } size={ 16 } />
								{ __( 'Sign in', 'siterun' ) }
							</Button>
						) : (
							<IconButton
								icon={ key }
								label={ __( 'Site login', 'siterun' ) }
								variant="minimal"
								tone="neutral"
								size="small"
								onClick={ () => setLoginOpen( true ) }
							/>
						) }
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

			<Dialog.Root
				open={ loginOpen }
				onOpenChange={ ( next ) => {
					if ( ! next && ! signingIn ) {
						setLoginOpen( false );
					}
				} }
			>
				<Dialog.Popup
				size="small"
				className="preview-login-dialog"
				initialFocus={ signInRef }
			>
					<Dialog.Header>
						<Dialog.Title>{ __( 'Site login', 'siterun' ) }</Dialog.Title>
						{ signingIn ? null : <Dialog.CloseIcon /> }
					</Dialog.Header>
					<Dialog.Content>
						<Stack direction="column" gap="lg">
							<Text variant="body-md">
								{ __(
									'Use the WordPress admin details for this site. Sign in fills the login form and opens WP Admin.',
									'siterun'
								) }
							</Text>

							<div className="preview-login-field">
								<Text variant="body-sm" className="muted">
									{ __( 'Username', 'siterun' ) }
								</Text>
								<div className="preview-login-value">
									<Text variant="body-md">{ site.adminUsername }</Text>
									<IconButton
										icon={ copySmall }
										label={ __( 'Copy username', 'siterun' ) }
										variant="minimal"
										tone="neutral"
										size="small"
										onClick={ () =>
											copy( site.adminUsername, __( 'Username copied', 'siterun' ) )
										}
									/>
								</div>
							</div>

							<div className="preview-login-field">
								<Text variant="body-sm" className="muted">
									{ __( 'Password', 'siterun' ) }
								</Text>
								<div className="preview-login-value">
									<Text variant="body-md" className="preview-login-password">
										{ passwordLabel }
									</Text>
									{ hasPassword ? (
										<>
											<IconButton
												icon={ showLoginPassword ? unseen : seen }
												label={
													showLoginPassword
														? __( 'Hide password', 'siterun' )
														: __( 'Show password', 'siterun' )
												}
												variant="minimal"
												tone="neutral"
												size="small"
												onClick={ () => setShowLoginPassword( ( shown ) => ! shown ) }
											/>
											<IconButton
												icon={ copySmall }
												label={ __( 'Copy password', 'siterun' ) }
												variant="minimal"
												tone="neutral"
												size="small"
												onClick={ () =>
													copy( site.adminPassword ?? '', __( 'Password copied', 'siterun' ) )
												}
											/>
										</>
									) : null }
								</div>
							</div>

							{ loginError ? (
								<Notice.Root intent="warning">
									<Notice.Description>{ loginError }</Notice.Description>
								</Notice.Root>
							) : null }
						</Stack>
					</Dialog.Content>
					<Dialog.Footer>
						<Button
							variant="minimal"
							tone="neutral"
							disabled={ signingIn }
							onClick={ () => setLoginOpen( false ) }
						>
							{ __( 'Cancel', 'siterun' ) }
						</Button>
						<Button
							ref={ signInRef }
							variant="solid"
							tone="brand"
							disabled={ ! hasPassword || signingIn }
							loading={ signingIn }
							loadingAnnouncement={ __( 'Signing in', 'siterun' ) }
							onClick={ () => void signIn() }
						>
							{ __( 'Sign in', 'siterun' ) }
						</Button>
					</Dialog.Footer>
				</Dialog.Popup>
			</Dialog.Root>
		</>
	);
}

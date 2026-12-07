import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type FormEvent,
	type ReactNode
} from 'react';
import { __ } from '@wordpress/i18n';
import {
	caution,
	check,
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
import { splitPreviewAddress, type PreviewState } from '@shared/preview';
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
	const [ addressCopied, setAddressCopied ] = useState( false );
	const [ editingAddress, setEditingAddress ] = useState( false );
	const [ addressPath, setAddressPath ] = useState( '' );
	const [ addressError, setAddressError ] = useState< string | null >( null );
	const viewportRef = useRef< HTMLDivElement >( null );
	const signInRef = useRef< HTMLButtonElement >( null );
	const copiedTimer = useRef< number | null >( null );
	const submittedAddress = useRef( false );
	const addressRef = useRef< HTMLInputElement >( null );
	const address = splitPreviewAddress( state.url );

	useEffect( () => {
		const unsubscribe = window.siterun.onPreviewState( ( next ) => {
			if ( ! next ) {
				onClose();
				return;
			}
			setState( next );
		} );

		// The first state can arrive before this component mounts. Ask for it
		// once so a failed load cannot leave the chrome on a spinner.
		void window.siterun.getPreviewState().then( ( next ) => {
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

	// A submitted address can land somewhere else (a login redirect, for one).
	// Keep the field honest without stomping on a half-typed path.
	useEffect( () => {
		if ( editingAddress && submittedAddress.current ) {
			setAddressPath( address.path );
		}
	}, [ address.path, editingAddress ] );

	useEffect( () => {
		if ( loginOpen ) {
			setShowLoginPassword( false );
			setLoginError( null );
		}
		void window.siterun.setPreviewOverlay( loginOpen );
		return () => {
			if ( loginOpen ) {
				void window.siterun.setPreviewOverlay( false );
			}
		};
	}, [ loginOpen ] );

	useEffect( () => {
		return () => {
			if ( copiedTimer.current ) {
				window.clearTimeout( copiedTimer.current );
			}
		};
	}, [] );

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
			void window.siterun.setPreviewBounds( {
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
		void window.siterun.openExternal( state.url ).catch( () => undefined );
	}, [ state.url ] );

	const copy = ( value: string, label: string ) => {
		void window.siterun
			.copyText( value )
			.then( () => toast( label, 'success' ) )
			.catch( () => undefined );
	};

	const copyAddress = () => {
		void window.siterun
			.copyText( state.url )
			.then( () => {
				setAddressCopied( true );
				if ( copiedTimer.current ) {
					window.clearTimeout( copiedTimer.current );
				}
				copiedTimer.current = window.setTimeout( () => setAddressCopied( false ), 1400 );
			} )
			.catch( () => undefined );
	};

	const submitAddress = async ( event: FormEvent< HTMLFormElement > ) => {
		event.preventDefault();
		const value = addressPath.trim();
		if ( ! value ) {
			submittedAddress.current = false;
			setEditingAddress( false );
			setAddressError( null );
			addressRef.current?.blur();
			return;
		}

		try {
			const result = await window.siterun.previewNavigate( value );
			if ( ! result.ok ) {
				submittedAddress.current = false;
				setAddressError(
					result.message ?? __( 'Use a path on this site, like /about/.', 'siterun' )
				);
				setAddressPath( address.path );
				addressRef.current?.select();
				return;
			}
			submittedAddress.current = true;
			setAddressError( null );
			if ( result.url ) {
				setAddressPath( splitPreviewAddress( result.url ).path );
			}
		} catch ( error ) {
			submittedAddress.current = false;
			setAddressError( messageFrom( error ) );
			setAddressPath( address.path );
		}
	};

	const signIn = async () => {
		setSigningIn( true );
		setLoginError( null );
		try {
			const result = await window.siterun.previewLogin();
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
								onClick={ () => void window.siterun.previewReload() }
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
							className="preview-icon-button"
							icon={ chevronLeft }
							label={ __( 'Back', 'siterun' ) }
							variant="minimal"
							tone="neutral"
							size="small"
							disabled={ ! state.canGoBack }
							onClick={ () => void window.siterun.previewBack() }
						/>
						<IconButton
							className="preview-icon-button"
							icon={ chevronRight }
							label={ __( 'Forward', 'siterun' ) }
							variant="minimal"
							tone="neutral"
							size="small"
							disabled={ ! state.canGoForward }
							onClick={ () => void window.siterun.previewForward() }
						/>
						<IconButton
							className="preview-icon-button"
							icon={ rotateRight }
							label={ __( 'Reload', 'siterun' ) }
							variant="minimal"
							tone="neutral"
							size="small"
							onClick={ () => void window.siterun.previewReload() }
						/>
					</div>

					<div
						className={ `preview-address${ addressCopied ? ' is-copied' : '' }${
							addressError ? ' is-invalid' : ''
						}` }
					>
						<Icon icon={ globe } size={ 14 } />
						<span className="preview-address-origin" title={ address.origin }>
							{ address.origin }
						</span>
						<form className="preview-address-form" onSubmit={ submitAddress }>
							<input
								ref={ addressRef }
								className="preview-address-input"
								value={ editingAddress ? addressPath : address.path }
								aria-label={ __( 'Site path', 'siterun' ) }
								aria-invalid={ addressError ? true : undefined }
								aria-describedby={ addressError ? 'preview-address-error' : undefined }
								title={ __( 'Type a path on this site, like /about/', 'siterun' ) }
								placeholder="/"
								spellCheck={ false }
								autoCapitalize="off"
								autoCorrect="off"
								onFocus={ () => {
									submittedAddress.current = false;
									setEditingAddress( true );
									setAddressPath( address.path );
									setAddressError( null );
								} }
								onChange={ ( event ) => {
									submittedAddress.current = false;
									setAddressPath( event.target.value );
									setAddressError( null );
								} }
								onBlur={ () => {
									submittedAddress.current = false;
									setEditingAddress( false );
									setAddressError( null );
								} }
								onKeyDown={ ( event ) => {
									if ( event.key === 'Escape' ) {
										event.preventDefault();
										event.stopPropagation();
										submittedAddress.current = false;
										setEditingAddress( false );
										setAddressError( null );
										event.currentTarget.blur();
									}
								} }
							/>
						</form>
						<button
							type="button"
							className="preview-address-copy"
							aria-label={
								addressCopied
									? __( 'Address copied', 'siterun' )
									: __( 'Copy site address', 'siterun' )
							}
							onClick={ ( event ) => {
								event.stopPropagation();
								copyAddress();
							} }
						>
							<Icon icon={ addressCopied ? check : copySmall } size={ 14 } />
						</button>
					</div>

					<div className="preview-end">
						<IconButton
							className="preview-icon-button"
							icon={ key }
							label={ __( 'Site login', 'siterun' ) }
							variant="minimal"
							tone="neutral"
							size="small"
							onClick={ () => setLoginOpen( true ) }
						/>
						<IconButton
							className="preview-icon-button"
							icon={ external }
							label={ __( 'Open in browser', 'siterun' ) }
							variant="minimal"
							tone="neutral"
							size="small"
							onClick={ openInBrowser }
						/>
						<IconButton
							className="preview-icon-button"
							icon={ close }
							label={ __( 'Close preview', 'siterun' ) }
							variant="minimal"
							tone="neutral"
							size="small"
							onClick={ onClose }
						/>
					</div>
				</header>

				{ addressError ? (
					<div
						className="preview-address-error"
						id="preview-address-error"
						role="alert"
					>
						<Icon icon={ caution } size={ 16 } />
						<Text variant="body-sm" className="preview-address-error-text">
							{ addressError }
						</Text>
						<IconButton
							className="preview-icon-button"
							icon={ close }
							label={ __( 'Dismiss', 'siterun' ) }
							variant="minimal"
							tone="neutral"
							size="small"
							onClick={ () => setAddressError( null ) }
						/>
					</div>
				) : null }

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
							className="preview-icon-button"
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
							className="preview-icon-button"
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
							className="preview-icon-button"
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

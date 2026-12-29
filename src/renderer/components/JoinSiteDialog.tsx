import { useEffect, useId, useMemo, useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import {
	Badge,
	Button,
	Collapsible,
	Dialog,
	Icon,
	InputControl,
	Notice,
	Stack,
	Text
} from '@wordpress/ui';
import { check, chevronDown, external } from '@wordpress/icons';
import type {
	JoinPlanItem,
	JoinPreview,
	JoinSiteParams,
	JoinSiteResult,
	OperationProgress,
	Site
} from '@shared/types';
import { ProgressNotice } from './ProgressNotice';
import { proposedSitePath } from '../lib/create-site';
import { messageFrom } from '../lib/errors';

interface Props {
	open: boolean;
	busy: OperationProgress | null;
	defaultParent: string | null;
	existingPaths: string[];
	onInspect: ( packagePath: string ) => Promise< JoinPreview >;
	onJoin: ( params: JoinSiteParams ) => Promise< JoinSiteResult >;
	onOpenSite: ( site: Site ) => void;
	onOpenStaticScope: ( siteId: string ) => void;
	onOpenWebsite: () => void;
	onClose: () => void;
	onPickPackage: () => Promise< string | null >;
	onPickProductZips: () => Promise< string[] >;
	onPickParent: ( start: string | null ) => Promise< string | null >;
}

interface FormState {
	packagePath: string | null;
	packageName: string;
	name: string;
	parentDirectory: string;
	licenceKey: string;
	gitToken: string;
	productZips: string[];
}

function initialState( parent: string | null ): FormState {
	return {
		packagePath: null,
		packageName: '',
		name: '',
		parentDirectory: parent ?? '',
		licenceKey: '',
		gitToken: '',
		productZips: []
	};
}

function statusLabel( status: JoinPlanItem[ 'status' ] ): string {
	switch ( status ) {
		case 'included':
			return __( 'In the package', 'siterun' );
		case 'install':
			return __( 'Downloaded', 'siterun' );
		case 'key':
			return __( 'Needs your key', 'siterun' );
		default:
			return __( 'Needs a file', 'siterun' );
	}
}

function statusIntent( status: JoinPlanItem[ 'status' ] ): 'stable' | 'none' | 'high' {
	switch ( status ) {
		case 'included':
			return 'stable';
		case 'install':
			return 'none';
		default:
			return 'high';
	}
}

function planSummary( plan: JoinPlanItem[] ): string {
	const needsKey = plan.filter( ( item ) => item.status === 'key' ).length;
	const needsFile = plan.filter( ( item ) => item.status === 'manual' ).length;
	const notes: string[] = [];

	if ( needsKey > 0 ) {
		notes.push(
			sprintf(
				/* translators: %d: the number of parts that need a licence key. */
				__( '%d needs your key', 'siterun' ),
				needsKey
			)
		);
	}
	if ( needsFile > 0 ) {
		notes.push(
			sprintf(
				/* translators: %d: the number of parts that need a file. */
				__( '%d needs a file', 'siterun' ),
				needsFile
			)
		);
	}

	const base = sprintf(
		/* translators: %d: the number of parts in the package. */
		__( 'What will be set up (%d parts)', 'siterun' ),
		plan.length
	);

	return notes.length > 0 ? `${ base }. ${ notes.join( ', ' ) }.` : base;
}

function resultHeading( result: JoinSiteResult ): string {
	if ( result.warnings.length > 0 ) {
		return sprintf(
			/* translators: %s: site name. */
			__( '%s is ready, with a few things to fix.', 'siterun' ),
			result.site.name
		);
	}

	return sprintf(
		/* translators: %s: site name. */
		__( '%s is ready.', 'siterun' ),
		result.site.name
	);
}

function resultMessage( result: JoinSiteResult ): string {
	if ( result.synced ) {
		return __( 'The content is in and content sync is on.', 'siterun' );
	}
	if ( result.connected ) {
		return __( 'Content sync is connected. The first sync did not finish yet.', 'siterun' );
	}
	if ( result.content ) {
		return __( 'The site is set up, but content sync is not connected yet.', 'siterun' );
	}
	return __( 'The site is set up and ready to use.', 'siterun' );
}

function resultGuidance( result: JoinSiteResult ): string {
	if ( result.synced ) {
		return __( 'You can change any of this later in StaticScope.', 'siterun' );
	}
	if ( result.connected ) {
		return __( 'Open StaticScope to see why the first sync did not finish.', 'siterun' );
	}
	if ( result.content && result.staticscope && result.sync ) {
		return __( 'Connect content sync in StaticScope when you are ready.', 'siterun' );
	}
	if ( result.content && result.staticscope ) {
		return __( 'Install StaticScope Content Sync when you are ready to bring content down.', 'siterun' );
	}
	if ( result.content ) {
		return __( 'StaticScope is not on this site. Add it when you are ready to sync content.', 'siterun' );
	}
	return __( 'Open the site to start working.', 'siterun' );
}

function canOpenStaticScope( result: JoinSiteResult ): boolean {
	return result.content && result.staticscope && result.sync && ( ! result.connected || ! result.synced );
}

function baseName( filePath: string | null ): string {
	return filePath?.split( /[\\/]/ ).pop() ?? '';
}

function StaticScopeIntro( { onOpenWebsite }: { onOpenWebsite: () => void } ) {
	return (
		<div className="join-banner">
			<div className="join-banner-head">
				<div className="join-banner-brand">
					<svg
						className="join-banner-mark"
						viewBox="0 0 106 136"
						aria-hidden="true"
						focusable="false"
					>
						<g transform="translate(-67 -57)">
							<path
								d="M160 70H80V108L160 132V170H80"
								fill="none"
								stroke="currentColor"
								strokeWidth="26"
								strokeLinejoin="miter"
								strokeLinecap="butt"
							/>
							<path
								d="M75 183H165"
								fill="none"
								stroke="currentColor"
								strokeWidth="4"
								opacity="0.55"
							/>
							<path
								d="M70 191H170"
								fill="none"
								stroke="currentColor"
								strokeWidth="4"
								opacity="0.55"
							/>
						</g>
					</svg>
					<span className="join-banner-name">StaticScope</span>
				</div>
				<Button
					className="join-banner-link"
					variant="minimal"
					tone="neutral"
					size="compact"
					aria-label={ __( 'Visit the StaticScope website', 'siterun' ) }
					onClick={ onOpenWebsite }
				>
					{ __( 'Visit website', 'siterun' ) }
					<Icon icon={ external } size={ 12 } />
				</Button>
			</div>
			<p className="join-banner-blurb">
				{ __(
					'StaticScope publishes WordPress as fast static files, and Sync keeps everyone’s posts, pages and media in step.', 'siterun'
				) }
			</p>
		</div>
	);
}

export function JoinSiteDialog( {
	open,
	busy,
	defaultParent,
	existingPaths,
	onInspect,
	onJoin,
	onOpenSite,
	onOpenStaticScope,
	onOpenWebsite,
	onClose,
	onPickPackage,
	onPickProductZips,
	onPickParent
}: Props ) {
	const formId = useId();
	const [ form, setForm ] = useState< FormState >( () => initialState( defaultParent ) );
	const [ preview, setPreview ] = useState< JoinPreview | null >( null );
	const [ inspecting, setInspecting ] = useState( false );
	const [ error, setError ] = useState< string | null >( null );
	const [ submitted, setSubmitted ] = useState( false );
	const [ result, setResult ] = useState< JoinSiteResult | null >( null );
	const [ joinError, setJoinError ] = useState< string | null >( null );
	const [ joining, setJoining ] = useState( false );
	const [ lockedPath, setLockedPath ] = useState< string | null >( null );

	useEffect( () => {
		if ( open ) {
			setForm( initialState( defaultParent ) );
			setPreview( null );
			setInspecting( false );
			setError( null );
			setSubmitted( false );
			setResult( null );
			setJoinError( null );
			setJoining( false );
			setLockedPath( null );
		}
	}, [ open, defaultParent ] );

	const update = < K extends keyof FormState >( key: K, value: FormState[ K ] ) => {
		if ( key === 'name' || key === 'parentDirectory' ) {
			setLockedPath( null );
		}
		setForm( ( current ) => ( { ...current, [ key ]: value } ) );
	};

	const blocked = Boolean( busy ) || inspecting || joining;
	const cannotClose = Boolean( busy ) || joining;
	const sitePath = useMemo(
		() =>
			form.parentDirectory && form.name.trim()
				? proposedSitePath( form.parentDirectory, form.name, existingPaths )
				: '',
		[ form.parentDirectory, form.name, existingPaths ]
	);

	// A failed join must keep the path it used, so a second click cannot quietly
	// create a duplicate site beside the one that already exists.
	const targetPath = lockedPath ?? sitePath;
	const needsKey = preview?.plan.some( ( item ) => item.status === 'key' ) ?? false;
	const needsToken = preview?.needsToken ?? false;

	const choosePackage = async () => {
		const chosen = await onPickPackage();
		if ( ! chosen ) {
			return;
		}

		setError( null );
		setInspecting( true );
		update( 'packagePath', chosen );
		update( 'packageName', baseName( chosen ) );

		try {
			const next = await onInspect( chosen );
			setPreview( next );
			setLockedPath( null );
			setForm( ( current ) => ( {
				...current,
				name: next.manifest.site?.title || current.name,
				parentDirectory: current.parentDirectory || defaultParent || ''
			} ) );
		} catch ( inspectError ) {
			setPreview( null );
			setError( messageFrom( inspectError ) );
		} finally {
			setInspecting( false );
		}
	};

	const chooseZips = async () => {
		const chosen = await onPickProductZips();
		if ( chosen.length > 0 ) {
			update( 'productZips', chosen );
		}
	};

	const chooseParent = async () => {
		const chosen = await onPickParent( form.parentDirectory || defaultParent );
		if ( chosen ) {
			update( 'parentDirectory', chosen );
		}
	};

	const messages = useMemo( () => {
		const found: string[] = [];
		if ( ! form.packagePath ) {
			found.push( __( 'Choose the invitation your teammate sent.', 'siterun' ) );
		}
		if ( ! form.name.trim() ) {
			found.push( __( 'Give the site a name.', 'siterun' ) );
		}
		if ( ! form.parentDirectory.trim() ) {
			found.push( __( 'Choose where the site should live.', 'siterun' ) );
		}
		if ( needsKey && ! form.licenceKey.trim() && form.productZips.length === 0 ) {
			found.push( __( 'Add your StaticScope key or the plugin zips to join.', 'siterun' ) );
		}
		return found;
	}, [ form.packagePath, form.name, form.parentDirectory, form.licenceKey, form.productZips, needsKey ] );

	const submit = async () => {
		if ( blocked ) {
			return;
		}
		setSubmitted( true );
		if ( ! preview || ! form.packagePath || ! targetPath || messages.length > 0 ) {
			return;
		}

		setLockedPath( targetPath );
		setJoining( true );
		setJoinError( null );

		try {
			const joined = await onJoin( {
				packagePath: form.packagePath,
				name: form.name.trim(),
				path: targetPath,
				licenceKey: form.licenceKey.trim() || null,
				gitToken: form.gitToken.trim() || null,
				productZips: form.productZips
			} );
			setResult( joined );
		} catch ( joinFailure ) {
			setJoinError( messageFrom( joinFailure ) );
		} finally {
			setJoining( false );
		}
	};

	return (
		<Dialog.Root
			open={ open }
			onOpenChange={ ( next, details ) => {
				if ( next ) {
					return;
				}
				if ( cannotClose ) {
					details.cancel();
					return;
				}
				onClose();
			} }
		>
			<Dialog.Popup size="medium" className="join-site-dialog">
				<Dialog.Header>
					<Dialog.Title>
						{ result ? __( 'Site ready', 'siterun' ) : __( 'Join a team site', 'siterun' ) }
					</Dialog.Title>
					{ cannotClose ? null : <Dialog.CloseIcon /> }
				</Dialog.Header>
				<Dialog.Content>
					{ result ? (
						<Stack direction="column" gap="lg">
							<Stack direction="column" gap="sm">
								<Stack direction="row" gap="sm" align="center">
									<Icon icon={ check } size={ 20 } />
									<Text variant="heading-lg">
										{ resultHeading( result ) }
									</Text>
								</Stack>
								<Text variant="body-md" className="muted">
									{ resultMessage( result ) }
								</Text>
							</Stack>

							{ result.warnings.length > 0 ? (
								<Notice.Root intent="warning">
									<Notice.Description>
										<Stack direction="column" gap="sm">
											<Text variant="body-md">
												{ __( 'A few things still need a hand:', 'siterun' ) }
											</Text>
											<ul className="join-warnings">
												{ result.warnings.map( ( warning ) => (
													<li key={ warning }>
														<Text variant="body-sm">{ warning }</Text>
													</li>
												) ) }
											</ul>
										</Stack>
									</Notice.Description>
								</Notice.Root>
							) : null }

							<Text variant="body-sm" className="muted">
								{ resultGuidance( result ) }
							</Text>
						</Stack>
					) : (
					<form
						id={ formId }
						onSubmit={ ( event ) => {
							event.preventDefault();
							void submit();
						} }
						noValidate
					>
						<Stack direction="column" gap="lg">
							<StaticScopeIntro onOpenWebsite={ onOpenWebsite } />

							{ busy ? <ProgressNotice message={ busy.message } /> : null }

							{ error ? (
								<Notice.Root intent="error" role="alert">
									<Notice.Description>{ error }</Notice.Description>
								</Notice.Root>
							) : null }

							{ joinError ? (
								<Notice.Root intent="error" role="alert">
									<Notice.Description>{ joinError }</Notice.Description>
								</Notice.Root>
							) : null }

							{ submitted && messages.length > 0 ? (
								<Notice.Root intent="error" role="alert">
									<Notice.Description>{ messages.join( ' ' ) }</Notice.Description>
								</Notice.Root>
							) : null }

							{ ! preview ? (
								<>
									<Text variant="body-md">
										{ __(
											'Open the invitation your teammate sent. siterun creates a local WordPress, and StaticScope adds the team’s theme and plugins and brings their content in.', 'siterun'
										) }
									</Text>
									<div>
										<Button
											variant="outline"
											tone="neutral"
											disabled={ blocked }
											loading={ inspecting }
											onClick={ choosePackage }
										>
											{ __( 'Choose invitation…', 'siterun' ) }
										</Button>
									</div>
								</>
							) : (
								<>
									<Stack direction="row" gap="sm" align="center" wrap="wrap">
										<Text variant="body-sm" className="muted">
											{ form.packageName }
										</Text>
										<Button
											variant="minimal"
											tone="neutral"
											size="compact"
											disabled={ blocked }
											onClick={ choosePackage }
										>
											{ __( 'Choose another', 'siterun' ) }
										</Button>
									</Stack>

									<Collapsible.Root className="form-section">
										<Collapsible.Trigger
											render={
												<Button
													variant="minimal"
													tone="neutral"
													size="compact"
													className="advanced-trigger"
												>
													{ planSummary( preview.plan ) }
													<Icon icon={ chevronDown } size={ 16 } />
												</Button>
											}
										/>
										<Collapsible.Panel>
											<ul className="join-plan">
												{ preview.plan.map( ( item ) => (
													<li className="join-plan-item" key={ `${ item.kind }-${ item.name }` }>
														<div className="join-plan-text">
															<Text variant="body-md">{ item.name }</Text>
															<Text variant="body-sm" className="muted">
																{ item.detail }
															</Text>
														</div>
														<Badge intent={ statusIntent( item.status ) }>
															{ statusLabel( item.status ) }
														</Badge>
													</li>
												) ) }
											</ul>
										</Collapsible.Panel>
									</Collapsible.Root>

									<InputControl
										label={ __( 'Site name', 'siterun' ) }
										value={ form.name }
										disabled={ blocked }
										onChange={ ( event ) => update( 'name', event.currentTarget.value ) }
									/>

									<Stack direction="column" gap="sm">
										<InputControl
											label={ __( 'Where should it live?', 'siterun' ) }
											value={ form.parentDirectory }
											readOnly
											disabled={ blocked }
											description={ __(
												'A folder with the site name is created inside this one.', 'siterun'
											) }
										/>
										<div>
											<Button
												variant="outline"
												tone="neutral"
												size="compact"
												disabled={ blocked }
												onClick={ chooseParent }
											>
												{ __( 'Choose folder…', 'siterun' ) }
											</Button>
										</div>
									</Stack>

									{ targetPath ? (
										<Text variant="body-sm" className="muted">
											{ __( 'The site will be created at', 'siterun' ) } <code>{ targetPath }</code>
										</Text>
									) : null }

									{ needsKey ? (
										<Stack direction="column" gap="sm">
											<InputControl
												label={ __( 'StaticScope key', 'siterun' ) }
												placeholder="SC-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
												value={ form.licenceKey }
												disabled={ blocked }
												autoComplete="off"
												onChange={ ( event ) => update( 'licenceKey', event.currentTarget.value ) }
												description={ __(
													'Used once to download StaticScope and its add-ons. One key covers any number of sites. It is saved in the new site, never in the invitation.', 'siterun'
												) }
											/>
											<Stack direction="row" gap="sm" align="center" wrap="wrap">
												<Button
													variant="outline"
													tone="neutral"
													size="compact"
													disabled={ blocked }
													onClick={ chooseZips }
												>
													{ __( 'Add plugin zips…', 'siterun' ) }
												</Button>
												<Text variant="body-sm" className="muted">
													{ form.productZips.length > 0
														? form.productZips.map( baseName ).join( ', ' )
														: __( 'No key? Choose the plugin zips instead.', 'siterun' ) }
												</Text>
											</Stack>
										</Stack>
									) : null }

									{ preview.files.access && ! needsToken ? (
										<Text variant="body-sm" className="muted">
											{ __(
												'Content access is included in this invitation, so there is nothing to paste.', 'siterun'
											) }
										</Text>
									) : null }

									{ preview.manifest.content?.repo ? (
										<InputControl
											label={
												needsToken
													? __( 'Sync key', 'siterun' )
													: __( 'Use a different sync key', 'siterun' )
											}
											type="password"
											value={ form.gitToken }
											disabled={ blocked }
											autoComplete="off"
											onChange={ ( event ) => update( 'gitToken', event.currentTarget.value ) }
											description={
												needsToken
													? __(
															'Ask your teammate for this. It stays on this computer, inside StaticScope.', 'siterun'
													  )
													: __(
															'The invitation includes it. Leave this blank unless the included key has stopped working.', 'siterun'
													  )
											}
										/>
									) : null }

									{ needsToken ? (
										<Text variant="body-sm" className="muted">
											{ __(
												'You can join without the sync key and connect the content later in StaticScope. Anything still missing is listed when the site is ready.', 'siterun'
											) }
										</Text>
									) : null }
								</>
							) }
						</Stack>
					</form>
					) }
				</Dialog.Content>
				<Dialog.Footer>
					{ result ? (
						<>
							<Button variant="minimal" tone="neutral" onClick={ onClose }>
								{ __( 'Done', 'siterun' ) }
							</Button>
							{ canOpenStaticScope( result ) ? (
								<Button
									variant="solid"
									tone="brand"
									onClick={ () => onOpenStaticScope( result.site.id ) }
								>
									{ result.connected
										? __( 'Open StaticScope', 'siterun' )
										: __( 'Connect content sync', 'siterun' ) }
								</Button>
							) : (
								<Button variant="solid" tone="brand" onClick={ () => onOpenSite( result.site ) }>
									{ __( 'Open site', 'siterun' ) }
								</Button>
							) }
						</>
					) : (
						<>
							<Button variant="minimal" tone="neutral" disabled={ cannotClose } onClick={ onClose }>
								{ __( 'Cancel', 'siterun' ) }
							</Button>
							<Button
								type="submit"
								form={ formId }
								disabled={ ! preview || messages.length > 0 || blocked }
								loading={ Boolean( busy ) || joining }
								loadingAnnouncement={ sprintf(
									/* translators: %s: the site name. */
									__( 'Joining %s', 'siterun' ),
									form.name || __( 'the site', 'siterun' )
								) }
							>
								{ __( 'Join site', 'siterun' ) }
							</Button>
						</>
					) }
				</Dialog.Footer>
			</Dialog.Popup>
		</Dialog.Root>
	);
}

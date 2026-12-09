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
import { chevronDown } from '@wordpress/icons';
import type {
	JoinPlanItem,
	JoinPreview,
	JoinSiteParams,
	OperationProgress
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
	onJoin: ( params: JoinSiteParams ) => void;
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

function baseName( filePath: string | null ): string {
	return filePath?.split( /[\\/]/ ).pop() ?? '';
}

export function JoinSiteDialog( {
	open,
	busy,
	defaultParent,
	existingPaths,
	onInspect,
	onJoin,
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

	useEffect( () => {
		if ( open ) {
			setForm( initialState( defaultParent ) );
			setPreview( null );
			setInspecting( false );
			setError( null );
			setSubmitted( false );
		}
	}, [ open, defaultParent ] );

	const update = < K extends keyof FormState >( key: K, value: FormState[ K ] ) => {
		setForm( ( current ) => ( { ...current, [ key ]: value } ) );
	};

	const blocked = Boolean( busy ) || inspecting;
	const sitePath = useMemo(
		() =>
			form.parentDirectory && form.name.trim()
				? proposedSitePath( form.parentDirectory, form.name, existingPaths )
				: '',
		[ form.parentDirectory, form.name, existingPaths ]
	);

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
			setForm( ( current ) => ( {
				...current,
				name: current.name.trim() || next.manifest.site?.title || '',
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
			found.push( __( 'Choose the package you were sent.', 'siterun' ) );
		}
		if ( ! form.name.trim() ) {
			found.push( __( 'Give the site a name.', 'siterun' ) );
		}
		if ( ! form.parentDirectory.trim() ) {
			found.push( __( 'Choose where the site should live.', 'siterun' ) );
		}
		return found;
	}, [ form.packagePath, form.name, form.parentDirectory ] );

	const submit = () => {
		setSubmitted( true );
		if ( ! preview || ! form.packagePath || ! sitePath || messages.length > 0 ) {
			return;
		}

		onJoin( {
			packagePath: form.packagePath,
			name: form.name.trim(),
			path: sitePath,
			licenceKey: form.licenceKey.trim() || null,
			gitToken: form.gitToken.trim() || null,
			productZips: form.productZips
		} );
	};

	return (
		<Dialog.Root
			open={ open }
			onOpenChange={ ( next, details ) => {
				if ( next ) {
					return;
				}
				if ( blocked ) {
					details.cancel();
					return;
				}
				onClose();
			} }
		>
			<Dialog.Popup size="medium" className="join-site-dialog">
				<Dialog.Header>
					<Dialog.Title>{ __( 'Join a StaticScope site', 'siterun' ) }</Dialog.Title>
					{ blocked ? null : <Dialog.CloseIcon /> }
				</Dialog.Header>
				<Dialog.Content>
					<form
						id={ formId }
						onSubmit={ ( event ) => {
							event.preventDefault();
							submit();
						} }
						noValidate
					>
						<Stack direction="column" gap="lg">
							{ busy ? <ProgressNotice message={ busy.message } /> : null }

							{ error ? (
								<Notice.Root intent="error" role="alert">
									<Notice.Description>{ error }</Notice.Description>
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
											'Choose the .staticscope file your teammate sent. siterun sets up the same WordPress, theme and plugins, then brings the content down.', 'siterun'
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
											{ __( 'Choose package…', 'siterun' ) }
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

									{ sitePath ? (
										<Text variant="body-sm" className="muted">
											{ __( 'The site will be created at', 'siterun' ) } <code>{ sitePath }</code>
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
													'Used once to download StaticScope and its add-ons. It is saved in the new site, never in the package.', 'siterun'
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

									{ needsToken ? (
										<InputControl
											label={ __( 'Content repository token', 'siterun' ) }
											type="password"
											value={ form.gitToken }
											disabled={ blocked }
											autoComplete="off"
											onChange={ ( event ) => update( 'gitToken', event.currentTarget.value ) }
											description={ __(
												'Your teammate can send this separately. It is stored by StaticScope on this computer, never in the package.', 'siterun'
											) }
										/>
									) : null }

									{ needsKey || needsToken ? (
										<Text variant="body-sm" className="muted">
											{ __(
												'You can join without these and add them later in StaticScope. Anything still missing is listed when the site is ready.', 'siterun'
											) }
										</Text>
									) : null }
								</>
							) }
						</Stack>
					</form>
				</Dialog.Content>
				<Dialog.Footer>
					<Button variant="minimal" tone="neutral" disabled={ blocked } onClick={ onClose }>
						{ __( 'Cancel', 'siterun' ) }
					</Button>
					<Button
						type="submit"
						form={ formId }
						disabled={ ! preview || messages.length > 0 }
						loading={ Boolean( busy ) }
						loadingAnnouncement={ sprintf(
							/* translators: %s: the site name. */
							__( 'Joining %s', 'siterun' ),
							form.name || __( 'the site', 'siterun' )
						) }
					>
						{ __( 'Join site', 'siterun' ) }
					</Button>
				</Dialog.Footer>
			</Dialog.Popup>
		</Dialog.Root>
	);
}

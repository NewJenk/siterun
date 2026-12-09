import { useState } from 'react';
import { Page } from '@wordpress/admin-ui';
import { __, sprintf } from '@wordpress/i18n';
import {
	archive,
	caution,
	code,
	cog,
	copySmall,
	download,
	external,
	fullscreen,
	fullscreenExit,
	globe,
	offline,
	seen,
	share,
	table,
	trash,
	unseen,
	upload
} from '@wordpress/icons';
import {
	Badge,
	Button,
	Card,
	Icon,
	IconButton,
	Menu,
	Stack,
	Text
} from '@wordpress/ui';
import type { OperationProgress, Site, StaticScopeStatus } from '@shared/types';
import { QuietView } from '../features/quiet-view/QuietView';
import { useStaticScopeStatus } from '../hooks/useStaticScopeStatus';
import { formatPath, siteStatus, siteSummary } from '../lib/site-view';

interface Props {
	site: Site;
	homePath: string | null;
	busy: OperationProgress | null;
	quiet: boolean;
	onQuietChange: ( quiet: boolean ) => void;
	onLocate: () => void;
	onEditCredentials: () => void;
	onStart: () => void;
	onStop: () => void;
	onSettings: () => void;
	onExport: () => void;
	onRestore: () => void;
	onShare: () => void;
	onOpenStaticScope: () => void;
	onOpenAdmin: () => void;
	onWpCli: () => void;
	onDelete: () => void;
	onDatabase: ( tab: 'browse' | 'sql' ) => void;
	onPreview: ( destination: 'site' | 'admin' ) => void;
	onOpenInBrowser: ( destination: 'site' | 'admin' ) => void;
	onReveal: () => void;
	onTerminal: () => void;
	onCopy: ( value: string, label: string ) => void;
}

function statusWord( site: Site ): string {
	switch ( siteStatus( site ) ) {
		case 'running':
			return __( 'Running', 'siterun' );
		case 'busy':
			return __( 'Working', 'siterun' );
		case 'missing':
			return __( 'Folder missing', 'siterun' );
		default:
			return __( 'Stopped', 'siterun' );
	}
}

function passwordText( site: Site, shown: boolean ): string {
	if ( ! site.adminPassword ) {
		return __( 'Not set', 'siterun' );
	}
	return shown ? site.adminPassword : '••••••••';
}

function Detail( { label, value }: { label: string; value: string } ) {
	return (
		<div className="detail-row">
			<Text variant="body-sm" className="detail-label">
				{ label }
			</Text>
			<Text variant="body-md" className="detail-value">
				{ value }
			</Text>
		</div>
	);
}

function SiteMenu( {
	onSettings,
	onExport,
	onRestore,
	onShare,
	onWpCli,
	onOpenInBrowser,
	onReveal,
	onTerminal,
	onDelete
}: Omit<
	Props,
	| 'site'
	| 'homePath'
	| 'busy'
	| 'quiet'
	| 'onQuietChange'
	| 'onLocate'
	| 'onEditCredentials'
	| 'onStart'
	| 'onStop'
	| 'onPreview'
	| 'onCopy'
	| 'onDatabase'
	| 'onOpenStaticScope'
	| 'onOpenAdmin'
> ) {
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<Button variant="outline" tone="neutral" aria-label={ __( 'Site actions', 'siterun' ) }>
						{ __( 'Actions', 'siterun' ) }
					</Button>
				}
			/>
			<Menu.Popup>
				<Menu.Item onClick={ onSettings }>
					<Menu.ItemLabel>{ __( 'Site settings…', 'siterun' ) }</Menu.ItemLabel>
				</Menu.Item>
				<Menu.Item onClick={ onExport }>
					<Menu.ItemLabel>{ __( 'Export a backup…', 'siterun' ) }</Menu.ItemLabel>
				</Menu.Item>
				<Menu.Item onClick={ onRestore }>
					<Menu.ItemLabel>{ __( 'Restore from a backup…', 'siterun' ) }</Menu.ItemLabel>
				</Menu.Item>
				<Menu.Item onClick={ onShare }>
					<Menu.ItemLabel>{ __( 'Share this site…', 'siterun' ) }</Menu.ItemLabel>
				</Menu.Item>
				<Menu.Item onClick={ onWpCli }>
					<Menu.ItemLabel>{ __( 'Run WP-CLI…', 'siterun' ) }</Menu.ItemLabel>
				</Menu.Item>
				<Menu.Item onClick={ () => onOpenInBrowser( 'admin' ) }>
					<Menu.ItemLabel>{ __( 'Open WP Admin in browser', 'siterun' ) }</Menu.ItemLabel>
				</Menu.Item>
				<Menu.Separator />
				<Menu.Item onClick={ onReveal }>
					<Menu.ItemLabel>{ __( 'Open site folder', 'siterun' ) }</Menu.ItemLabel>
				</Menu.Item>
				<Menu.Item onClick={ onTerminal }>
					<Menu.ItemLabel>{ __( 'Open terminal here', 'siterun' ) }</Menu.ItemLabel>
				</Menu.Item>
				<Menu.Separator />
				<Menu.Item onClick={ onDelete }>
					<Menu.ItemLabel>{ __( 'Delete site…', 'siterun' ) }</Menu.ItemLabel>
				</Menu.Item>
			</Menu.Popup>
		</Menu.Root>
	);
}

function TeamCard( {
	status,
	onShare,
	onOpenStaticScope,
	onOpenAdmin,
	onRefresh
}: {
	status: StaticScopeStatus | null;
	onShare: () => void;
	onOpenStaticScope: () => void;
	onOpenAdmin: () => void;
	onRefresh: () => Promise< void > | void;
} ) {
	const [ checking, setChecking ] = useState( false );

	if ( ! status || ( ! status.installed && ! status.syncInstalled ) ) {
		return null;
	}

	const ready = status.active && status.syncActive;
	let message: string = __( 'StaticScope is not ready to share this site yet.', 'siterun' );

	if ( ! status.installed ) {
		message = __( 'StaticScope is not installed.', 'siterun' );
	} else if ( ! status.active ) {
		message = __( 'StaticScope is turned off. Turn it on in Plugins, then check again.', 'siterun' );
	} else if ( ! status.syncInstalled ) {
		message = __( 'StaticScope Content Sync is not installed.', 'siterun' );
	} else if ( ! status.syncActive ) {
		message = __( 'Content Sync is turned off. Turn it on in Plugins, then check again.', 'siterun' );
	} else if ( ! status.configured ) {
		message = __(
			'Connect a content repository in StaticScope → Sync, so content comes with the site.', 'siterun'
		);
	} else {
		message = sprintf(
			/* translators: 1: repository address, 2: branch. */
			__( 'Connected to %1$s on %2$s.', 'siterun' ),
			status.repository ?? '',
			status.branch || 'main'
		);
	}

	const check = () => {
		setChecking( true );
		void Promise.resolve( onRefresh() ).finally( () => setChecking( false ) );
	};

	return (
		<Card.Root className="site-card site-card-wide site-team-card">
			<Card.Header>
				<div className="site-card-heading">
					<Card.Title>{ __( 'Share with your team', 'siterun' ) }</Card.Title>
					<Stack direction="row" gap="sm" align="center" wrap="wrap">
						{ ready && status.configured ? (
							<Badge intent="stable">{ __( 'Content sync on', 'siterun' ) }</Badge>
						) : null }
						{ ready && ! status.configured ? (
							<Badge intent="low">{ __( 'No repository', 'siterun' ) }</Badge>
						) : null }
						{ ready && status.conflicts > 0 ? (
							<Badge intent="high">
								{ sprintf(
									/* translators: %d: the number of conflicts. */
									__( '%d conflicts', 'siterun' ),
									status.conflicts
								) }
							</Badge>
						) : null }
					</Stack>
				</div>
			</Card.Header>
			<Card.Content>
				<Stack direction="column" gap="md">
					<Text variant="body-md" className="muted">
						{ message }
					</Text>
					{ status.error ? (
						<Text variant="body-sm" className="muted">
							{ status.error }
						</Text>
					) : null }
					{ status.lastSynced ? (
						<Text variant="body-sm" className="muted">
							{ sprintf(
								/* translators: %s: a date and time. */
								__( 'Last synced %s', 'siterun' ),
								new Date( status.lastSynced ).toLocaleString()
							) }
						</Text>
					) : null }
					<Stack direction="row" gap="sm" wrap="wrap">
						<Button
							variant="solid"
							tone="brand"
							size="compact"
							disabled={ ! ready }
							onClick={ onShare }
						>
							<Icon icon={ share } size={ 16 } />
							{ __( 'Share this site…', 'siterun' ) }
						</Button>
						{ ready ? (
							<Button variant="outline" tone="neutral" size="compact" onClick={ onOpenStaticScope }>
								{ __( 'Open StaticScope', 'siterun' ) }
							</Button>
						) : (
							<Button variant="outline" tone="neutral" size="compact" onClick={ onOpenAdmin }>
								{ __( 'Open WP Admin', 'siterun' ) }
							</Button>
						) }
						{ ! ready || ! status.configured ? (
							<Button
								variant="minimal"
								tone="neutral"
								size="compact"
								loading={ checking }
								onClick={ check }
							>
								{ __( 'Check again', 'siterun' ) }
							</Button>
						) : null }
					</Stack>
				</Stack>
			</Card.Content>
		</Card.Root>
	);
}

export function SitePage( props: Props ) {
	const { site, homePath, busy, quiet, onQuietChange } = props;
	const [ showPassword, setShowPassword ] = useState( false );
	const status = siteStatus( site );
	const operationBusy = Boolean( busy );
	const { status: staticscope, refresh: refreshStaticScope } = useStaticScopeStatus(
		site.missing ? null : site.id
	);

	if ( site.missing ) {
		return (
			<Page
				className="site-page"
				hasPadding
				title={ site.name }
				subTitle={ formatPath( homePath, site.path ) }
				badges={
					<span className="site-status is-missing">
						<span className="site-dot is-missing" aria-hidden="true" />
						{ statusWord( site ) }
					</span>
				}
				actions={
					site.running ? (
						<Button
							variant="outline"
							tone="neutral"
							onClick={ props.onStop }
							loading={ operationBusy }
							disabled={ status === 'busy' }
						>
							{ __( 'Stop site', 'siterun' ) }
						</Button>
					) : undefined
				}
			>
				<div className="site-missing">
					<Card.Root className="site-card site-missing-card">
						<Card.Content>
							<Stack direction="column" gap="lg" align="flex-start">
								<Icon icon={ caution } size={ 24 } />
								<Text variant="heading-sm">
									{ __( "This site's folder is missing", 'siterun' ) }
								</Text>
								<Text variant="body-md" className="muted">
									{ __(
										'siterun looks for the site at the path below. If you renamed or moved the site folder, choose its new location. If you moved the folder that holds all your sites, choose that folder and siterun will find the sites inside it.',
										'siterun'
									) }
								</Text>
								<Text variant="body-sm" className="site-path">
									{ formatPath( homePath, site.path ) }
								</Text>
								<Stack direction="row" gap="sm" wrap="wrap">
									<Button variant="solid" tone="brand" onClick={ props.onLocate }>
										{ __( 'Locate folder…', 'siterun' ) }
									</Button>
									<Button variant="outline" tone="neutral" onClick={ props.onDelete }>
										{ __( 'Remove site…', 'siterun' ) }
									</Button>
								</Stack>
							</Stack>
						</Card.Content>
					</Card.Root>
				</div>
			</Page>
		);
	}

	return (
		<Page
			className="site-page"
			hasPadding
			title={ site.name }
			subTitle={ siteSummary( site ) }
			badges={
				<span className={ `site-status is-${ status }` }>
					<span className={ `site-dot is-${ status }` } aria-hidden="true" />
					{ statusWord( site ) }
				</span>
			}
			actions={
				<Stack direction="row" gap="sm" align="center">
					{ site.running ? (
						<Button
							variant="outline"
							tone="neutral"
							onClick={ props.onStop }
							loading={ operationBusy }
							disabled={ status === 'busy' }
						>
							{ __( 'Stop site', 'siterun' ) }
						</Button>
					) : (
						<Button
							variant="solid"
							tone="brand"
							onClick={ props.onStart }
							loading={ operationBusy }
							disabled={ status === 'busy' }
						>
							{ __( 'Start site', 'siterun' ) }
						</Button>
					) }
					{ quiet ? (
						<IconButton
							icon={ globe }
							label={ __( 'Open site', 'siterun' ) }
							variant="minimal"
							tone="neutral"
							size="small"
							onClick={ () => props.onPreview( 'site' ) }
						/>
					) : null }
					<IconButton
						icon={ quiet ? fullscreenExit : fullscreen }
						label={ quiet ? __( 'Show details', 'siterun' ) : __( 'Clear the screen', 'siterun' ) }
						variant="minimal"
						tone="neutral"
						onClick={ () => onQuietChange( ! quiet ) }
					/>
					<SiteMenu
						onSettings={ props.onSettings }
						onExport={ props.onExport }
						onShare={ props.onShare }
						onRestore={ props.onRestore }
						onWpCli={ props.onWpCli }
						onOpenInBrowser={ props.onOpenInBrowser }
						onReveal={ props.onReveal }
						onTerminal={ props.onTerminal }
						onDelete={ props.onDelete }
					/>
				</Stack>
			}
			ariaLabel={ site.name }
		>
			<div className="site-details" hidden={ quiet }>
			<div className="site-hero">
				<div className="site-hero-main">
					<Text variant="body-sm" className="eyebrow">
						{ __( 'Your local site', 'siterun' ) }
					</Text>
					<Text variant="heading-lg" className="site-url">
						{ site.customDomain ?? site.url }
					</Text>
					{ site.customDomain ? (
						<Text variant="body-sm" className="muted">
							{ sprintf( /* translators: %s: the site's local URL. */ __( 'Served at %s', 'siterun' ), site.url ) }
						</Text>
					) : null }
				</div>
				<Stack direction="row" gap="sm" wrap="wrap">
					<Button variant="solid" tone="brand" onClick={ () => props.onPreview( 'site' ) }>
						{ __( 'Open site', 'siterun' ) }
						<Icon icon={ globe } size={ 16 } />
					</Button>
					<Button variant="outline" tone="neutral" onClick={ () => props.onPreview( 'admin' ) }>
						{ __( 'WP Admin', 'siterun' ) }
					</Button>
					<IconButton
						icon={ external }
						label={ __( 'Open in browser', 'siterun' ) }
						variant="minimal"
						tone="neutral"
						onClick={ () => props.onOpenInBrowser( 'site' ) }
					/>
					<IconButton
						icon={ copySmall }
						label={ __( 'Copy site address', 'siterun' ) }
						variant="minimal"
						tone="neutral"
						onClick={ () => props.onCopy( site.url, __( 'Site address copied', 'siterun' ) ) }
					/>
				</Stack>
			</div>

			<TeamCard
				status={ staticscope }
				onShare={ props.onShare }
				onOpenStaticScope={ props.onOpenStaticScope }
				onOpenAdmin={ props.onOpenAdmin }
				onRefresh={ () => refreshStaticScope( true ) }
			/>

			<div className="site-grid">
				<Card.Root className="site-card">
					<Card.Header>
						<Card.Title>{ __( 'At a glance', 'siterun' ) }</Card.Title>
					</Card.Header>
					<Card.Content>
						<div className="detail-list detail-grid">
							<Detail label={ __( 'WordPress', 'siterun' ) } value={ site.wpVersion ?? __( 'Unknown', 'siterun' ) } />
							<Detail label={ __( 'PHP', 'siterun' ) } value={ site.phpVersion } />
							<Detail
								label={ __( 'Environment', 'siterun' ) }
								value={ site.environmentType ?? __( 'Local', 'siterun' ) }
							/>
							<Detail label={ __( 'Port', 'siterun' ) } value={ String( site.port ) } />
						</div>
					</Card.Content>
				</Card.Root>

				<Card.Root className="site-card">
					<Card.Header>
						<div className="site-card-heading">
							<Card.Title>{ __( 'Sign in', 'siterun' ) }</Card.Title>
							<Button
								variant="minimal"
								tone="neutral"
								size="compact"
								onClick={ props.onEditCredentials }
							>
								{ __( 'Edit', 'siterun' ) }
							</Button>
						</div>
					</Card.Header>
					<Card.Content>
						<div className="detail-list">
							<div className="detail-row">
								<Text variant="body-sm" className="detail-label">
									{ __( 'Username', 'siterun' ) }
								</Text>
								<div className="detail-inline">
									<Text variant="body-md" className="detail-value">
										{ site.adminUsername }
									</Text>
									<IconButton
										icon={ copySmall }
										label={ __( 'Copy username', 'siterun' ) }
										variant="minimal"
										tone="neutral"
										size="small"
										onClick={ () => props.onCopy( site.adminUsername, __( 'Username copied', 'siterun' ) ) }
									/>
								</div>
							</div>
							<div className="detail-row">
								<Text variant="body-sm" className="detail-label">
									{ __( 'Password', 'siterun' ) }
								</Text>
								<div className="detail-inline">
									<Text variant="body-md" className="detail-value detail-password">
										{ passwordText( site, showPassword ) }
									</Text>
									{ site.adminPassword ? (
										<>
											<IconButton
												icon={ showPassword ? unseen : seen }
												label={
													showPassword
														? __( 'Hide password', 'siterun' )
														: __( 'Show password', 'siterun' )
												}
												variant="minimal"
												tone="neutral"
												size="small"
												onClick={ () => setShowPassword( ( shown ) => ! shown ) }
											/>
											<IconButton
												icon={ copySmall }
												label={ __( 'Copy password', 'siterun' ) }
												variant="minimal"
												tone="neutral"
												size="small"
												onClick={ () =>
													props.onCopy(
														site.adminPassword ?? '',
														__( 'Password copied', 'siterun' )
													)
												}
											/>
										</>
									) : null }
								</div>
							</div>
							{ site.adminEmail ? (
								<Detail label={ __( 'Email', 'siterun' ) } value={ site.adminEmail } />
							) : null }
						</div>
					</Card.Content>
				</Card.Root>

				<Card.Root className="site-card">
					<Card.Header>
						<Card.Title>{ __( 'Location', 'siterun' ) }</Card.Title>
					</Card.Header>
					<Card.Content>
						<Text variant="body-md" className="site-path">
							{ formatPath( homePath, site.path ) }
						</Text>
						<Stack direction="row" gap="sm" wrap="wrap">
							<Button variant="outline" tone="neutral" size="compact" onClick={ props.onReveal }>
								<Icon icon={ archive } size={ 16 } />
								{ __( 'Open folder', 'siterun' ) }
							</Button>
							<Button variant="outline" tone="neutral" size="compact" onClick={ props.onTerminal }>
								<Icon icon={ code } size={ 16 } />
								{ __( 'Terminal', 'siterun' ) }
							</Button>
						</Stack>
					</Card.Content>
				</Card.Root>

				<Card.Root className="site-card">
					<Card.Header>
						<Card.Title>{ __( 'Development', 'siterun' ) }</Card.Title>
					</Card.Header>
					<Card.Content>
						<Stack direction="column" gap="md">
							<Stack direction="row" gap="sm" align="center">
								<Badge intent={ site.enableXdebug ? 'stable' : 'none' }>
									{ site.enableXdebug ? __( 'Xdebug on', 'siterun' ) : __( 'Xdebug off', 'siterun' ) }
								</Badge>
								{ site.enableDebugLog ? <Badge intent="low">{ __( 'Debug log', 'siterun' ) }</Badge> : null }
								{ site.enableScriptDebug ? (
									<Badge intent="low">{ __( 'Script debug', 'siterun' ) }</Badge>
								) : null }
							</Stack>
							<Text variant="body-sm" className="muted">
								{ __( 'Change PHP, debugging and the domain in Site settings.', 'siterun' ) }
							</Text>
							<Stack direction="row" gap="sm" wrap="wrap">
								<Button variant="outline" tone="neutral" size="compact" onClick={ props.onSettings }>
									<Icon icon={ cog } size={ 16 } />
									{ __( 'Site settings', 'siterun' ) }
								</Button>
								<Button variant="minimal" tone="neutral" size="compact" onClick={ props.onWpCli }>
									{ __( 'Run WP-CLI', 'siterun' ) }
								</Button>
							</Stack>
						</Stack>
					</Card.Content>
				</Card.Root>
			</div>

			<Card.Root className="site-card site-card-wide">
				<Card.Header>
					<Card.Title>{ __( 'Database', 'siterun' ) }</Card.Title>
				</Card.Header>
				<Card.Content>
					<Stack direction="row" gap="md" align="center" justify="space-between" wrap="wrap">
						<Text variant="body-md" className="muted">
							{ __(
								'Browse tables and rows, inspect values, and run SQL. Write mode stops the site and saves a backup first.',
								'siterun'
							) }
						</Text>
						<Stack direction="row" gap="sm" wrap="wrap">
							<Button
								variant="outline"
								tone="neutral"
								size="compact"
								onClick={ () => props.onDatabase( 'browse' ) }
							>
								<Icon icon={ table } size={ 16 } />
								{ __( 'Browse database', 'siterun' ) }
							</Button>
							<Button
								variant="outline"
								tone="neutral"
								size="compact"
								onClick={ () => props.onDatabase( 'sql' ) }
							>
								{ __( 'Run SQL', 'siterun' ) }
							</Button>
						</Stack>
					</Stack>
				</Card.Content>
			</Card.Root>

			<Card.Root className="site-card site-card-wide">
				<Card.Header>
					<Card.Title>{ __( 'Backups', 'siterun' ) }</Card.Title>
				</Card.Header>
				<Card.Content>
					<Stack direction="row" gap="md" align="center" justify="space-between" wrap="wrap">
						<Text variant="body-md" className="muted">
							{ __( 'Take a copy of the files and database, or replace this site with a backup.', 'siterun' ) }
						</Text>
						<Stack direction="row" gap="sm" wrap="wrap">
							<Button variant="outline" tone="neutral" size="compact" onClick={ props.onExport }>
								<Icon icon={ download } size={ 16 } />
								{ __( 'Export', 'siterun' ) }
							</Button>
							<Button variant="outline" tone="neutral" size="compact" onClick={ props.onRestore }>
								<Icon icon={ upload } size={ 16 } />
								{ __( 'Restore', 'siterun' ) }
							</Button>
							<Button
								variant="minimal"
								tone="neutral"
								size="compact"
								onClick={ props.onDelete }
							>
								<Icon icon={ trash } size={ 16 } />
								{ __( 'Delete site', 'siterun' ) }
							</Button>
						</Stack>
					</Stack>
				</Card.Content>
			</Card.Root>

			{ ! site.running ? (
				<div className="site-offline">
					<Icon icon={ offline } size={ 24 } />
					<Text variant="heading-sm">{ __( 'This site is stopped', 'siterun' ) }</Text>
					<Text variant="body-md" className="muted">
						{ __( 'Start it to open WordPress, WP Admin and WP-CLI.', 'siterun' ) }
					</Text>
					<Button
						variant="solid"
						tone="brand"
						onClick={ props.onStart }
						loading={ operationBusy }
						disabled={ status === 'busy' }
					>
						{ __( 'Start site', 'siterun' ) }
					</Button>
				</div>
			) : null }
			</div>

			{ quiet ? <QuietView onExit={ () => onQuietChange( false ) } /> : null }
		</Page>
	);
}

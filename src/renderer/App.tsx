import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { Button, Notice, Spinner, Stack, Text } from '@wordpress/ui';
import { SiterunWordmark } from './components/SiterunWordmark';
import type { PreviewState } from '@shared/preview';
import type {
	CreateSiteParams,
	ExportMode,
	JoinSiteParams,
	Site,
	SiteSettingsPatch,
	UpdateInfo,
	VersionOption
} from '@shared/types';
import { AboutDialog } from './components/AboutDialog';
import { AppTheme } from './components/AppTheme';
import { CliMissing } from './components/CliMissing';
import { CreateSiteDialog } from './components/CreateSiteDialog';
import { DatabaseDialog } from './components/DatabaseDialog';
import { DeleteSiteDialog } from './components/DeleteSiteDialog';
import { EmptyWorkspace } from './components/EmptyWorkspace';
import { ExportDialog } from './components/ExportDialog';
import { JoinSiteDialog } from './components/JoinSiteDialog';
import { PreferencesDialog } from './components/PreferencesDialog';
import { RestoreDialog } from './components/RestoreDialog';
import { ShareSiteDialog } from './components/ShareSiteDialog';
import { SitePage } from './components/SitePage';
import { SiteCredentialsDialog } from './components/SiteCredentialsDialog';
import { PreviewChrome } from './features/site-preview/PreviewChrome';
import { SiteSettingsDialog } from './components/SiteSettingsDialog';
import { SitesSidebar } from './components/SitesSidebar';
import { useToast } from './components/ToastStack';
import { WpCliDialog } from './components/WpCliDialog';
import { useAppInfo } from './hooks/useAppInfo';
import { usePreferences } from './hooks/usePreferences';
import { useProgress } from './hooks/useProgress';
import { useSites } from './hooks/useSites';
import { slugify, type SourceKind } from './lib/create-site';
import { messageFrom } from './lib/errors';

type Dialog =
	| { kind: 'create'; source: SourceKind }
	| { kind: 'join' }
	| { kind: 'preferences' }
	| { kind: 'site-settings'; siteId: string }
	| { kind: 'credentials'; siteId: string }
	| { kind: 'delete'; siteId: string }
	| { kind: 'export'; siteId: string }
	| { kind: 'share'; siteId: string }
	| { kind: 'restore'; siteId: string }
	| { kind: 'wp-cli'; siteId: string }
	| { kind: 'database'; tab: 'browse' | 'sql' }
	| { kind: 'about' };

function Loading() {
	return (
		<main className="app-loading">
			<SiterunWordmark className="loading-wordmark" />
			<Spinner />
			<Text variant="body-md" className="muted">
				{ __( 'Looking for your sites…', 'siterun' ) }
			</Text>
		</main>
	);
}

function UpdateBanner( { update }: { update: UpdateInfo } ) {
	return (
		<Notice.Root intent="info">
			<Notice.Description>
				{ sprintf(
					/* translators: %s: the newer version number. */
					__( 'Version %s is available.', 'siterun' ),
					update.version
				) }{ ' ' }
				{ update.notes }
			</Notice.Description>
			<Notice.Actions>
				<Button
					variant="outline"
					tone="neutral"
					size="compact"
					onClick={ () => void window.siterun.openExternal( update.url ) }
				>
					{ __( 'Download', 'siterun' ) }
				</Button>
			</Notice.Actions>
		</Notice.Root>
	);
}

export function App() {
	const toast = useToast();
	const { info, error: infoError, refresh: refreshInfo } = useAppInfo();
	const { sites, loading, error: sitesError, refresh } = useSites();
	const { preferences, update } = usePreferences();
	const [ selectedId, setSelectedId ] = useState< string | null >( null );
	const [ pendingSiteId, setPendingSiteId ] = useState< string | null >( null );
	const [ dialog, setDialog ] = useState< Dialog | null >( null );
	const [ preview, setPreview ] = useState< { siteId: string; state: PreviewState } | null >(
		null
	);
	const [ versions, setVersions ] = useState< VersionOption[] >( [] );
	const [ updateAvailable, setUpdateAvailable ] = useState< UpdateInfo | null >( null );
	const checkedForUpdates = useRef( false );

	const busy = useProgress( () => {
		void refresh();
	} );
	const lastWarning = useRef< string | null >( null );

	useEffect( () => {
		if ( busy?.status === 'warning' && busy.id !== lastWarning.current ) {
			lastWarning.current = busy.id;
			toast( busy.message, 'warning' );
		}
	}, [ busy, toast ] );

	const selected = sites.find( ( site ) => site.id === selectedId ) ?? null;

	const attempt = useCallback(
		async ( work: () => Promise< void >, success?: string ) => {
			try {
				await work();
				if ( success ) {
					toast( success, 'success' );
				}
			} catch ( error ) {
				toast( messageFrom( error ), 'error' );
			}
		},
		[ toast ]
	);

	// Keep a sensible selection: a newly created site as soon as it appears,
	// then the last site opened, then the first one.
	useEffect( () => {
		if ( pendingSiteId ) {
			if ( sites.some( ( site ) => site.id === pendingSiteId ) ) {
				setSelectedId( pendingSiteId );
				setPendingSiteId( null );
			}
			return;
		}
		if ( sites.length === 0 ) {
			if ( selectedId ) {
				setSelectedId( null );
			}
			return;
		}
		if ( selectedId && sites.some( ( site ) => site.id === selectedId ) ) {
			return;
		}
		const last = preferences?.lastSiteId;
		setSelectedId( sites.find( ( site ) => site.id === last )?.id ?? sites[ 0 ]?.id ?? null );
	}, [ sites, selectedId, preferences?.lastSiteId, pendingSiteId ] );

	useEffect( () => {
		if ( preview ) {
			return;
		}
		document.title = selected ? `${ selected.name } — siterun` : 'siterun';
	}, [ selected, preview ] );

	useEffect( () => {
		const off = window.siterun.onMenuCommand( ( command ) => {
			if ( preview ) {
				return;
			}
			if ( command === 'new-site' ) {
				setDialog( { kind: 'create', source: 'blank' } );
			} else if ( command === 'join-site' ) {
				setDialog( { kind: 'join' } );
			} else if ( command === 'settings' ) {
				setDialog( { kind: 'preferences' } );
			} else {
				setDialog( { kind: 'about' } );
			}
		} );
		void window.siterun.rendererReady();
		return off;
	}, [ preview ] );

	// The version list is needed by both dialogs.
	useEffect( () => {
		if ( dialog?.kind !== 'create' && dialog?.kind !== 'site-settings' ) {
			return;
		}
		let alive = true;
		void window.siterun.getWordPressVersions().then( ( next ) => {
			if ( alive ) {
				setVersions( next );
			}
		} );
		return () => {
			alive = false;
		};
	}, [ dialog?.kind ] );

	useEffect( () => {
		if ( ! preferences?.checkForUpdates || checkedForUpdates.current ) {
			return;
		}
		checkedForUpdates.current = true;
		void window.siterun
			.checkForUpdates()
			.then( setUpdateAvailable )
			.catch( () => undefined );
	}, [ preferences?.checkForUpdates ] );

	const select = ( siteId: string ) => {
		setPendingSiteId( null );
		setSelectedId( siteId );
		void update( { lastSiteId: siteId } ).catch( () => undefined );
	};

	const create = ( params: CreateSiteParams ) => {
		void attempt( async () => {
			const site = await window.siterun.createSite( params );
			await refresh();
			setPendingSiteId( site.id );
			void update( { lastSiteId: site.id } ).catch( () => undefined );
			setDialog( null );
			toast( sprintf( /* translators: %s: site name. */ __( '%s is ready.', 'siterun' ), site.name ), 'success' );
		} );
	};

	const join = async ( params: JoinSiteParams ) => {
		try {
			const result = await window.siterun.joinSite( params );
			setPendingSiteId( result.site.id );
			void update( { lastSiteId: result.site.id } ).catch( () => undefined );
			return result;
		} finally {
			// A join can create the site and then stop, so read the list again.
			await refresh();
		}
	};

	const share = ( site: Site, includeStarter: boolean ) => {
		void attempt( async () => {
			const destination = await window.siterun.chooseShareDestination(
				`${ slugify( site.name ) }.staticscope`
			);
			if ( ! destination ) {
				return;
			}
			await window.siterun.shareSite( { siteId: site.id, destination, includeStarter } );
			setDialog( null );
			toast(
				sprintf(
					/* translators: %s: where the package was saved. */
					__( 'Package saved to %s', 'siterun' ),
					destination
				),
				'success'
			);
		} );
	};

	const start = ( site: Site ) => {
		void attempt( async () => {
			await window.siterun.startSite( site.id );
			await refresh();
		}, sprintf( /* translators: %s: site name. */ __( '%s is running.', 'siterun' ), site.name ) );
	};

	const stop = ( site: Site ) => {
		void attempt( async () => {
			await window.siterun.stopSite( site.id );
			await refresh();
		}, sprintf( /* translators: %s: site name. */ __( '%s is stopped.', 'siterun' ), site.name ) );
	};

	const remove = ( site: Site, deleteFiles: boolean ) => {
		void attempt( async () => {
			const result = await window.siterun.deleteSite( site.id, deleteFiles );
			setDialog( null );
			setPendingSiteId( null );
			setSelectedId( null );
			await refresh();
			if ( result.warnings.length > 0 ) {
				toast( `${ site.name } was deleted. ${ result.warnings.join( ' ' ) }`, 'warning' );
			} else {
				toast(
					sprintf( /* translators: %s: site name. */ __( '%s was deleted.', 'siterun' ), site.name ),
					'success'
				);
			}
		} );
	};

	const saveSettings = ( site: Site, patch: SiteSettingsPatch ) => {
		void attempt( async () => {
			await window.siterun.updateSite( site.id, patch );
			setDialog( null );
			await refresh();
		}, __( 'Settings saved.', 'siterun' ) );
	};

	const saveCredentials = ( site: Site, username: string, password: string ) => {
		void attempt( async () => {
			await window.siterun.updateSite( site.id, {
				adminUsername: username,
				adminPassword: password
			} );
			setDialog( null );
			await refresh();
		}, __( 'Sign-in details saved.', 'siterun' ) );
	};

	const locate = ( site: Site ) => {
		void attempt( async () => {
			const trimmed = site.path.replace( /[\\/]+$/, '' );
			const separator = Math.max( trimmed.lastIndexOf( '/' ), trimmed.lastIndexOf( '\\' ) );
			const folder = await window.siterun.chooseFolder(
				separator > 0 ? trimmed.slice( 0, separator ) : null
			);
			if ( ! folder ) {
				return;
			}
			const result = await window.siterun.locateSite( site.id, folder );
			await refresh();
			toast(
				result.relinked === 1
					? __( 'Site located.', 'siterun' )
					: sprintf(
							/* translators: %d: the number of sites found in the chosen folder. */
							__( '%d sites located.', 'siterun' ),
							result.relinked
					  ),
				'success'
			);
		} );
	};

	const exportSite = ( site: Site, mode: ExportMode ) => {
		void attempt( async () => {
			const destination = await window.siterun.chooseExportDestination(
				`${ slugify( site.name ) }.zip`
			);
			if ( ! destination ) {
				return;
			}
			await window.siterun.exportSite( { siteId: site.id, mode, destination } );
			setDialog( null );
			toast(
				sprintf(
					/* translators: %s: where the archive was saved. */
					__( 'Backup saved to %s', 'siterun' ),
					destination
				),
				'success'
			);
		} );
	};

	const restore = ( site: Site, backupPath: string ) => {
		void attempt( async () => {
			await window.siterun.importSite( site.id, backupPath );
			setDialog( null );
			await refresh();
		}, __( 'The backup was restored.', 'siterun' ) );
	};

	const copy = ( value: string, label: string ) => {
		void attempt( () => window.siterun.copyText( value ), label );
	};

	const openInBrowser = ( site: Site, destination: 'site' | 'admin' ) => {
		void attempt( () => window.siterun.openSite( site.id, destination ) );
	};

	const openPreview = ( site: Site, destination: 'site' | 'admin' ) => {
		void attempt( async () => {
			if ( ! site.running ) {
				await window.siterun.startSite( site.id );
				await refresh();
			}
			const state = await window.siterun.openPreview( site.id, destination );
			setDialog( null );
			setPreview( { siteId: site.id, state } );
		} );
	};

	const closePreview = useCallback( () => {
		setPreview( null );
		void window.siterun.closePreview();
	}, [] );

	const startPreviewSite = ( site: Site ) => {
		void attempt( async () => {
			await window.siterun.startSite( site.id );
			await refresh();
			await window.siterun.previewReload();
		} );
	};

	useEffect( () => {
		if ( preview && ! sites.some( ( site ) => site.id === preview.siteId ) ) {
			closePreview();
		}
	}, [ sites, preview, closePreview ] );

	const dialogSite = ( id: string ) => sites.find( ( site ) => site.id === id ) ?? null;
	const busyFor = ( site: Site ) => ( busy?.siteId === site.id ? busy : null );
	const preference = preferences?.theme ?? 'system';

	if ( preview ) {
		const previewSite = sites.find( ( site ) => site.id === preview.siteId );
		if ( previewSite ) {
			return (
				<AppTheme preference={ preference }>
					<div className="app-root">
						<PreviewChrome
							site={ previewSite }
							initialState={ preview.state }
							onClose={ closePreview }
							onStart={ () => startPreviewSite( previewSite ) }
						/>
					</div>
				</AppTheme>
			);
		}
	}

	let workspace: ReactNode = null;
	if ( sites.length === 0 ) {
		workspace = (
			<EmptyWorkspace
				onCreate={ () => setDialog( { kind: 'create', source: 'blank' } ) }
				onJoin={ () => setDialog( { kind: 'join' } ) }
				onRestore={ () => setDialog( { kind: 'create', source: 'backup' } ) }
			/>
		);
	} else if ( selected ) {
		workspace = (
			<SitePage
				site={ selected }
				homePath={ info?.homePath ?? null }
				busy={ busyFor( selected ) }
				quiet={ preferences?.quietMode ?? false }
				onQuietChange={ ( quiet ) =>
					void update( { quietMode: quiet } ).catch( ( error ) =>
						toast( messageFrom( error ), 'error' )
					)
				}
				onLocate={ () => locate( selected ) }
				onEditCredentials={ () => setDialog( { kind: 'credentials', siteId: selected.id } ) }
				onStart={ () => start( selected ) }
				onStop={ () => stop( selected ) }
				onSettings={ () => setDialog( { kind: 'site-settings', siteId: selected.id } ) }
				onExport={ () => setDialog( { kind: 'export', siteId: selected.id } ) }
				onShare={ () => setDialog( { kind: 'share', siteId: selected.id } ) }
				onOpenStaticScope={ () =>
					void attempt( () => window.siterun.openStaticScope( selected.id ) )
				}
				onOpenAdmin={ () => openInBrowser( selected, 'admin' ) }
				onRestore={ () => setDialog( { kind: 'restore', siteId: selected.id } ) }
				onWpCli={ () => setDialog( { kind: 'wp-cli', siteId: selected.id } ) }
				onDelete={ () => setDialog( { kind: 'delete', siteId: selected.id } ) }
				onDatabase={ ( tab ) => setDialog( { kind: 'database', tab } ) }
				onPreview={ ( destination ) => openPreview( selected, destination ) }
				onOpenInBrowser={ ( destination ) => openInBrowser( selected, destination ) }
				onReveal={ () => void attempt( () => window.siterun.revealSite( selected.id ) ) }
				onTerminal={ () => void attempt( () => window.siterun.openTerminal( selected.id ) ) }
				onCopy={ copy }
			/>
		);
	}

	let content: ReactNode;
	if ( infoError ) {
		content = (
			<main className="app-loading">
				<Notice.Root intent="error" role="alert">
					<Notice.Description>{ messageFrom( infoError ) }</Notice.Description>
				</Notice.Root>
			</main>
		);
	} else if ( loading && sites.length === 0 ) {
		content = <Loading />;
	} else {
		content = (
			<div className={ sites.length === 0 ? 'app-shell is-empty' : 'app-shell' }>
				{ sites.length > 0 ? (
					<SitesSidebar
						sites={ sites }
						selectedId={ selectedId }
						homePath={ info?.homePath ?? null }
						version={ info?.version ?? '' }
						onSelect={ select }
						onCreate={ () => setDialog( { kind: 'create', source: 'blank' } ) }
						onJoin={ () => setDialog( { kind: 'join' } ) }
						onOpenSettings={ () => setDialog( { kind: 'preferences' } ) }
					/>
				) : null }

				<div className="app-main">
					{ updateAvailable || sitesError ? (
						<div className="app-banners">
							{ updateAvailable ? <UpdateBanner update={ updateAvailable } /> : null }
							{ sitesError ? (
								<Notice.Root intent="error" role="alert">
									<Notice.Description>{ sitesError }</Notice.Description>
									<Notice.Actions>
										<Stack direction="row" gap="sm">
											<Button
												variant="outline"
												tone="neutral"
												size="compact"
												onClick={ () => void refresh() }
											>
												{ __( 'Try again', 'siterun' ) }
											</Button>
											<Button
												variant="minimal"
												tone="neutral"
												size="compact"
												onClick={ () => setDialog( { kind: 'about' } ) }
											>
												{ __( 'Diagnostics', 'siterun' ) }
											</Button>
										</Stack>
									</Notice.Actions>
								</Notice.Root>
							) : null }
						</div>
					) : null }
					{ workspace }
				</div>
			</div>
		);
	}

	if ( info && ! info.cliReady ) {
		return (
			<AppTheme preference={ preference }>
				<div className="app-root">
					<CliMissing info={ info } onRetry={ refreshInfo } onCopy={ copy } />
				</div>
			</AppTheme>
		);
	}

	return (
		<AppTheme preference={ preference }>
			<div className="app-root">
				{ content }

				<CreateSiteDialog
					open={ dialog?.kind === 'create' }
					initialSource={ dialog?.kind === 'create' ? dialog.source : 'blank' }
					busy={ dialog?.kind === 'create' ? busy : null }
					defaultParent={ preferences?.defaultSiteDirectory ?? null }
					existingPaths={ sites.map( ( site ) => site.path ) }
					versions={ versions }
					onCreate={ create }
					onClose={ () => setDialog( null ) }
					onPickParent={ ( initial ) => window.siterun.chooseFolder( initial ) }
					onPickBlueprintFile={ () => window.siterun.chooseBlueprintFile() }
					onPickBackup={ () => window.siterun.chooseBackupFile() }
				/>

				<JoinSiteDialog
					open={ dialog?.kind === 'join' }
					busy={ dialog?.kind === 'join' ? busy : null }
					defaultParent={ preferences?.defaultSiteDirectory ?? null }
					existingPaths={ sites.map( ( site ) => site.path ) }
					onInspect={ ( packagePath ) => window.siterun.inspectJoinPackage( packagePath ) }
					onJoin={ join }
					onOpenSite={ ( site ) => {
						setDialog( null );
						openPreview( site, 'site' );
					} }
					onOpenStaticScope={ ( siteId ) => {
						setDialog( null );
						void attempt( () => window.siterun.openStaticScope( siteId ) );
					} }
					onClose={ () => setDialog( null ) }
					onPickPackage={ () => window.siterun.chooseJoinPackage() }
					onPickProductZips={ () => window.siterun.chooseProductZips() }
					onPickParent={ ( initial ) => window.siterun.chooseFolder( initial ) }
				/>

				<PreferencesDialog
					preferences={ preferences }
					open={ dialog?.kind === 'preferences' }
					onClose={ () => setDialog( null ) }
					onChange={ ( patch ) =>
						void update( patch ).catch( ( error ) => toast( messageFrom( error ), 'error' ) )
					}
					onPickFolder={ ( initial ) => window.siterun.chooseFolder( initial ) }
				/>

				{ dialog?.kind === 'site-settings' && dialogSite( dialog.siteId ) ? (
					<SiteSettingsDialog
						site={ dialogSite( dialog.siteId ) }
						open
						busy={ busy }
						versions={ versions }
						onSave={ ( patch ) => {
							const site = dialogSite( dialog.siteId );
							if ( site ) {
								saveSettings( site, patch );
							}
						} }
						onClose={ () => setDialog( null ) }
					/>
				) : null }

				{ dialog?.kind === 'credentials' && dialogSite( dialog.siteId ) ? (
					<SiteCredentialsDialog
						site={ dialogSite( dialog.siteId ) }
						open
						busy={ Boolean( busy ) }
						onSave={ ( username, password ) => {
							const site = dialogSite( dialog.siteId );
							if ( site ) {
								saveCredentials( site, username, password );
							}
						} }
						onClose={ () => setDialog( null ) }
					/>
				) : null }

				{ dialog?.kind === 'delete' && dialogSite( dialog.siteId ) ? (
					<DeleteSiteDialog
						site={ dialogSite( dialog.siteId ) }
						open
						busy={ busy }
						onConfirm={ ( deleteFiles ) => {
							const site = dialogSite( dialog.siteId );
							if ( site ) {
								remove( site, deleteFiles );
							}
						} }
						onClose={ () => setDialog( null ) }
					/>
				) : null }

				{ dialog?.kind === 'export' && dialogSite( dialog.siteId ) ? (
					<ExportDialog
						site={ dialogSite( dialog.siteId ) }
						open
						busy={ busy }
						onExport={ ( mode ) => {
							const site = dialogSite( dialog.siteId );
							if ( site ) {
								exportSite( site, mode );
							}
						} }
						onClose={ () => setDialog( null ) }
					/>
				) : null }

				{ dialog?.kind === 'share' && dialogSite( dialog.siteId ) ? (
					<ShareSiteDialog
						site={ dialogSite( dialog.siteId ) }
						open
						busy={ busy }
						onShare={ ( includeStarter ) => {
							const site = dialogSite( dialog.siteId );
							if ( site ) {
								share( site, includeStarter );
							}
						} }
						onCheck={ () => window.siterun.staticscopeStatus( dialog.siteId ) }
						onFix={ ( target ) => {
							const site = dialogSite( dialog.siteId );
							if ( ! site ) {
								return;
							}
							if ( target === 'sync' ) {
								void attempt( () => window.siterun.openStaticScope( site.id ) );
							} else {
								openInBrowser( site, 'admin' );
							}
						} }
						onClose={ () => setDialog( null ) }
					/>
				) : null }

				{ dialog?.kind === 'restore' && dialogSite( dialog.siteId ) ? (
					<RestoreDialog
						site={ dialogSite( dialog.siteId ) }
						open
						busy={ busy }
						onRestore={ ( backupPath ) => {
							const site = dialogSite( dialog.siteId );
							if ( site ) {
								restore( site, backupPath );
							}
						} }
						onClose={ () => setDialog( null ) }
						onPickBackup={ () => window.siterun.chooseBackupFile() }
					/>
				) : null }

				{ dialog?.kind === 'wp-cli' && dialogSite( dialog.siteId ) ? (
					<WpCliDialog
						site={ dialogSite( dialog.siteId ) }
						open
						onRun={ ( args ) => window.siterun.runWpCli( dialog.siteId, args ) }
						onClose={ () => setDialog( null ) }
					/>
				) : null }

				{ selected && dialog?.kind === 'database' ? (
					<DatabaseDialog
						site={ selected }
						open
						initialTab={ dialog.tab }
						onClose={ () => setDialog( null ) }
						onRefreshSite={ refresh }
					/>
				) : null }

				<AboutDialog
					info={ info }
					open={ dialog?.kind === 'about' }
					onClose={ () => setDialog( null ) }
					onCopy={ copy }
					onRetry={ refreshInfo }
				/>
			</div>
		</AppTheme>
	);
}

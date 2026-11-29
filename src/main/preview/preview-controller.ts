import { nativeTheme, WebContentsView, type BrowserWindow } from 'electron';
import { IPC } from '@shared/ipc';
import type { PreviewBounds, PreviewDestination, PreviewState } from '@shared/preview';
import { openExternalUrl } from '../security';
import { findSite } from '../sites';
import { getPreviewSession } from './preview-session';
import {
	isPreviewUrlAllowed,
	normalizePreviewBounds,
	previewOrigin
} from './url-policy';

const DEFAULT_CHROME_HEIGHT = 56;

interface CurrentPreview {
	siteId: string;
	siteName: string;
	origin: string;
	view: WebContentsView;
	state: PreviewState;
}

/**
 * Owns the native web view behind the preview chrome. The app renderer never
 * gets a reference to the site's web contents: it only sends commands and
 * receives a small state object.
 */
export class PreviewController {
	private current: CurrentPreview | null = null;

	constructor( private readonly window: BrowserWindow ) {}

	async open( siteId: string, destination: PreviewDestination ): Promise< PreviewState > {
		const site = await findSite( siteId );
		if ( ! site.running ) {
			throw new Error( 'Start the site before opening the preview.' );
		}

		const url = new URL( site.url );
		if ( url.protocol !== 'http:' && url.protocol !== 'https:' ) {
			throw new Error( 'The site address is not a web address.' );
		}
		if ( destination === 'admin' ) {
			url.pathname = '/wp-admin/';
			url.search = '';
			url.hash = '';
		}

		const origin = previewOrigin( url.toString() );
		if ( ! origin ) {
			throw new Error( 'The site address is not a web address.' );
		}

		this.destroyCurrent();

		const view = new WebContentsView( {
			webPreferences: {
				session: getPreviewSession( site.id ),
				sandbox: true,
				contextIsolation: true,
				nodeIntegration: false,
				nodeIntegrationInWorker: false,
				nodeIntegrationInSubFrames: false,
				webSecurity: true,
				allowRunningInsecureContent: false,
				spellcheck: false,
				safeDialogs: true,
				safeDialogsMessage: 'This page tried to open another dialog.',
				devTools: process.env.NODE_ENV !== 'production',
				backgroundThrottling: true,
				webviewTag: false
			}
		} );

		const state: PreviewState = {
			siteId,
			siteName: site.name,
			title: site.name,
			url: url.toString(),
			loading: true,
			canGoBack: false,
			canGoForward: false,
			error: null
		};

		this.current = { siteId, siteName: site.name, origin, view, state };

		// The native view cannot use a CSS token. Match the seed colours the
		// window uses before the design system paints.
		view.setBackgroundColor( nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#fcfcfc' );
		view.setVisible( false );
		this.window.contentView.addChildView( view );
		this.setInitialBounds( view );
		this.wire( view );
		this.emit();

		void view.webContents.loadURL( url.toString() ).catch( () => {
			// `did-fail-load` carries the useful description. This catch only
			// stops an unhandled rejection if the view closes mid-load.
		} );

		return { ...state };
	}

	getState(): PreviewState | null {
		return this.current ? { ...this.current.state } : null;
	}

	setBounds( bounds: PreviewBounds ): void {
		const current = this.current;
		if ( ! current || ! bounds || typeof bounds !== 'object' ) {
			return;
		}
		const content = this.window.getContentBounds();
		current.view.setBounds(
			normalizePreviewBounds(
				{
					x: Number( bounds.x ),
					y: Number( bounds.y ),
					width: Number( bounds.width ),
					height: Number( bounds.height )
				},
				content.width,
				content.height
			)
		);
	}

	back(): void {
		const contents = this.current?.view.webContents;
		if ( contents?.navigationHistory.canGoBack() ) {
			contents.navigationHistory.goBack();
		}
	}

	forward(): void {
		const contents = this.current?.view.webContents;
		if ( contents?.navigationHistory.canGoForward() ) {
			contents.navigationHistory.goForward();
		}
	}

	reload(): void {
		const current = this.current;
		if ( ! current || current.view.webContents.isDestroyed() ) {
			return;
		}
		current.view.setVisible( false );
		this.update( { loading: true, error: null } );
		current.view.webContents.reload();
	}

	close(): void {
		if ( ! this.current ) {
			return;
		}
		this.destroyCurrent();
		this.send( null );
	}

	dispose(): void {
		this.destroyCurrent();
	}

	private setInitialBounds( view: WebContentsView ): void {
		const content = this.window.getContentBounds();
		view.setBounds(
			normalizePreviewBounds(
				{
					x: 0,
					y: DEFAULT_CHROME_HEIGHT,
					width: content.width,
					height: Math.max( 0, content.height - DEFAULT_CHROME_HEIGHT )
				},
				content.width,
				content.height
			)
		);
	}

	private wire( view: WebContentsView ): void {
		const contents = view.webContents;

		contents.setWindowOpenHandler( ( { url } ) => {
			if ( this.isAllowed( view, url ) ) {
				void contents.loadURL( url );
			} else {
				void openExternalUrl( url ).catch( () => undefined );
			}
			return { action: 'deny' };
		} );

		const guardNavigation = ( event: { preventDefault: () => void }, url: string ) => {
			if ( this.isAllowed( view, url ) ) {
				return;
			}
			event.preventDefault();
			void openExternalUrl( url ).catch( () => undefined );
		};

		contents.on( 'will-navigate', guardNavigation );
		contents.on( 'will-redirect', guardNavigation );
		contents.on( 'will-attach-webview', ( event ) => event.preventDefault() );

		contents.on( 'did-start-loading', () => {
			if ( this.isCurrent( view ) ) {
				this.update( { loading: true, error: null } );
			}
		} );

		contents.on( 'dom-ready', () => {
			if ( this.isCurrent( view ) && ! this.current?.state.error ) {
				view.setVisible( true );
			}
		} );

		contents.on( 'did-stop-loading', () => {
			if ( this.isCurrent( view ) ) {
				this.update( {
					loading: false,
					canGoBack: contents.navigationHistory.canGoBack(),
					canGoForward: contents.navigationHistory.canGoForward()
				} );
			}
		} );

		contents.on( 'did-navigate', ( _event, url ) => {
			if ( this.isCurrent( view ) ) {
				this.updateNavigation( view, url );
			}
		} );

		contents.on( 'did-navigate-in-page', ( _event, url ) => {
			if ( this.isCurrent( view ) ) {
				this.updateNavigation( view, url );
			}
		} );

		contents.on( 'page-title-updated', ( _event, title ) => {
			if ( this.isCurrent( view ) ) {
				this.update( { title: title.slice( 0, 200 ) } );
			}
		} );

		contents.on( 'did-fail-load', ( _event, errorCode, description, _url, isMainFrame ) => {
			if ( ! isMainFrame || errorCode === -3 || ! this.isCurrent( view ) ) {
				return;
			}
			view.setVisible( false );
			this.update( {
				loading: false,
				error: description || 'The site could not be loaded.'
			} );
		} );

		contents.on( 'render-process-gone', () => {
			if ( this.isCurrent( view ) ) {
				view.setVisible( false );
				this.update( {
					loading: false,
					error: 'The site stopped responding. Try again.'
				} );
			}
		} );

		contents.on( 'before-input-event', ( event, input ) => {
			if ( input.type === 'keyDown' && input.key === 'Escape' ) {
				event.preventDefault();
				this.close();
			}
		} );
	}

	private updateNavigation( view: WebContentsView, url: string ): void {
		const contents = view.webContents;
		this.update( {
			url,
			title: contents.getTitle().slice( 0, 200 ) || this.current?.siteName || '',
			canGoBack: contents.navigationHistory.canGoBack(),
			canGoForward: contents.navigationHistory.canGoForward()
		} );
	}

	private isCurrent( view: WebContentsView ): boolean {
		return this.current?.view === view;
	}

	private isAllowed( view: WebContentsView, url: string ): boolean {
		const current = this.current;
		return current?.view === view && isPreviewUrlAllowed( url, current.origin );
	}

	private update( patch: Partial< PreviewState > ): void {
		if ( ! this.current ) {
			return;
		}
		this.current.state = { ...this.current.state, ...patch };
		this.emit();
	}

	private emit(): void {
		this.send( this.current ? { ...this.current.state } : null );
	}

	private send( state: PreviewState | null ): void {
		if ( this.window.isDestroyed() ) {
			return;
		}
		this.window.webContents.send( IPC.previewState, state );
	}

	private destroyCurrent(): void {
		const current = this.current;
		if ( ! current ) {
			return;
		}
		this.current = null;
		if ( ! this.window.isDestroyed() ) {
			this.window.contentView.removeChildView( current.view );
		}
		if ( ! current.view.webContents.isDestroyed() ) {
			current.view.webContents.close();
		}
	}
}

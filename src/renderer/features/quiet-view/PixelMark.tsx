import { useMemo, type CSSProperties } from 'react';

/**
 * The mark is drawn on a small grid and rendered as one rectangle per pixel.
 * Keeping it geometric rather than a font means it stays crisp at any size and
 * the intro animation can address each pixel individually.
 */
const WIDTH = 30;
const HEIGHT = 16;
const BRUSH_RADIUS = 0;

interface Pixel {
	x: number;
	y: number;
	delay: number;
}

function addLine( pixels: Set< string >, x0: number, y0: number, x1: number, y1: number ): void {
	const dx = Math.abs( x1 - x0 );
	const dy = Math.abs( y1 - y0 );
	const stepX = x0 < x1 ? 1 : -1;
	const stepY = y0 < y1 ? 1 : -1;
	let error = dx - dy;
	let x = x0;
	let y = y0;

	while ( true ) {
		for ( let offsetY = -BRUSH_RADIUS; offsetY <= BRUSH_RADIUS; offsetY++ ) {
			for ( let offsetX = -BRUSH_RADIUS; offsetX <= BRUSH_RADIUS; offsetX++ ) {
				const pixelX = x + offsetX;
				const pixelY = y + offsetY;
				if ( pixelX >= 0 && pixelX < WIDTH && pixelY >= 0 && pixelY < HEIGHT ) {
					pixels.add( `${ pixelX },${ pixelY }` );
				}
			}
		}

		if ( x === x1 && y === y1 ) {
			break;
		}
		const doubledError = error * 2;
		if ( doubledError > -dy ) {
			error -= dy;
			x += stepX;
		}
		if ( doubledError < dx ) {
			error += dx;
			y += stepY;
		}
	}
}

function buildPixels(): Pixel[] {
	const cells = new Set< string >();

	// The opening bracket, the slash and the closing bracket, with a pixel of
	// breathing room between each stroke.
	addLine( cells, 9, 2, 3, 8 );
	addLine( cells, 3, 8, 9, 14 );
	addLine( cells, 13, 14, 17, 2 );
	addLine( cells, 21, 2, 27, 8 );
	addLine( cells, 27, 8, 21, 14 );

	return Array.from( cells )
		.map( ( cell ) => {
			const [ xText = '0', yText = '0' ] = cell.split( ',' );
			const x = Number( xText );
			const y = Number( yText );
			return { x, y, delay: ( x + y ) * 12 };
		} )
		.sort( ( a, b ) => a.delay - b.delay || a.x - b.x || a.y - b.y );
}

export function PixelMark( { className }: { className?: string } ) {
	const pixels = useMemo( () => buildPixels(), [] );

	return (
		<svg
			className={ className }
			viewBox={ `0 0 ${ WIDTH } ${ HEIGHT }` }
			shapeRendering="crispEdges"
			aria-hidden="true"
			focusable="false"
		>
			{ pixels.map( ( pixel ) => (
				<rect
					key={ `${ pixel.x }-${ pixel.y }` }
					x={ pixel.x }
					y={ pixel.y }
					width={ 1 }
					height={ 1 }
					// eslint-disable-next-line toolkit/no-inline-styles -- the delay differs for every pixel; a class per pixel would be worse
					style={ { '--pixel-delay': `${ pixel.delay }ms` } as CSSProperties }
				/>
			) ) }
		</svg>
	);
}

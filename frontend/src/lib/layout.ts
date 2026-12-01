/**
 * El ancho del contenido (fase 53.5): crece con la pantalla por tramos hasta unos 1600 px (desde
 * 1920 px de ancho) y se centra en el hueco a la derecha de la barra lateral. Los tamaños de letra
 * no cambian: lo que gana sitio son las rejillas. Lo comparten `<main>`, la barra de arriba en
 * pantallas estrechas y el aviso de la demo, para que todo quede alineado.
 */
export const PAGE_WIDTH = 'mx-auto w-full max-w-6xl xl:max-w-7xl 2xl:max-w-[90rem] 3xl:max-w-[100rem]'

/*
 * Las columnas de dentro de cada página no miran la ventana sino el sitio que le queda a la página
 * (`@container` en `<main>`): con el panel del agente abierto, la página encoge 27,5 rem. Dos
 * columnas desde 72 rem de contenido (`@6xl:`); los repartos con un lateral ancho, desde 80 rem
 * (`@7xl:`).
 */

/** Las páginas de texto corrido (y sus párrafos largos): un ancho de línea legible, centrado. */
export const READING_WIDTH = 'mx-auto w-full max-w-3xl'

/** Una lista de filas en una tarjeta (portales, empresas): con sitio, de dos en dos, en el mismo
 * orden de lectura (de izquierda a derecha), con las mismas líneas entre filas. Con un número impar,
 * la última ocupa las dos columnas. */
export const ROW_LIST = [
  'divide-y overflow-hidden rounded-xl border bg-card',
  '@6xl:grid @6xl:grid-cols-2 @6xl:divide-y-0 @6xl:[&>li]:border-b @6xl:[&>li:nth-child(odd)]:border-r',
  '@6xl:[&>li:last-child]:border-b-0 @6xl:[&>li:nth-last-child(2):nth-child(odd)]:border-b-0',
  '@6xl:[&>li:last-child:nth-child(odd)]:col-span-2 @6xl:[&>li:last-child:nth-child(odd)]:border-r-0',
].join(' ')

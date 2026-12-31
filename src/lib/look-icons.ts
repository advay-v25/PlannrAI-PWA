/**
 * The icons that follow the mode of the app: the one of the browser tab, and the one an iPhone takes at the moment the app
 * is put on the home screen, and keeps. They are made here and not by React, which would add its own again. After these a
 * browser asks for /favicon.ico by itself. Android has one icon for all, in public/manifest.json.
 *
 * Also written into the first HTML as text, so nothing outside of it may be used in it.
 */
export function showIcons(look: 'light' | 'dark') {
    for (const [rel, file, type, sizes] of [
        ['icon', `tab-${look}-32.png`, 'image/png', '32x32'],
        ['icon', `tab-${look}.svg`, 'image/svg+xml', 'any'],
        ['apple-touch-icon', `app-${look}-180.png`, 'image/png', '180x180'],
    ]) {
        const id = `${rel}-${type}`, href = `/icons/${file}`;
        let link = document.getElementById(id) as HTMLLinkElement | null;
        if (!link) {
            link = document.createElement('link');
            link.id = id;
            link.rel = rel;
            link.type = type;
            link.setAttribute('sizes', sizes);
        }
        if (link.getAttribute('href') !== href) link.setAttribute('href', href);
        if (!link.parentNode) document.head.appendChild(link);
    }
}

/** The first script of every page: the mode, before anything is drawn, and its icons. */
export const FIRST_LOOK = `(function(){var d='light';try{var t=localStorage.getItem('plannrai-theme')||'system';d=t==='system'?window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light':t;document.documentElement.classList.add(d)}catch(e){}try{(${showIcons})(d==='dark'?'dark':'light')}catch(e){}})()`;
/** Without scripts. */
export const PLAIN_ICONS = '<link rel="icon" type="image/svg+xml" sizes="any" href="/icons/tab-light.svg"><link rel="apple-touch-icon" sizes="180x180" href="/icons/app-light-180.png">';

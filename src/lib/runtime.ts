// Static hosting and Vite development run transfers in the browser.
export const hasLauncher = import.meta.env.PROD && import.meta.env.VITE_STATIC !== 'true';

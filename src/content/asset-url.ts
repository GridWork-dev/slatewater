/** Turns a path in public/ into an address that also works when the game is hosted in a subfolder. */
export const assetUrl = (path: string) => import.meta.env.BASE_URL + path.replace(/^\//, '')

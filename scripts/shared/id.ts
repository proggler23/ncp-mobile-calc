/** Showdown-style id: lowercase, letters and digits only. */
export const toID = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

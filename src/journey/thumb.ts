/** The thumbnail URL of a photo, from its content hash (same origin, through the Pages proxy). */
export const thumbUrl = (contentHash: string) => `/api/thumbnails/${contentHash}`;

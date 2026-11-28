/** On its own, so the person page can ask without loading the renderer. */
export const hasWebGpu = (): boolean => 'gpu' in navigator;

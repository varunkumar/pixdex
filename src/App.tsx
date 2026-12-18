import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, RouterProvider, ScrollRestoration } from 'react-router-dom';
import AdminAccess from './components/AdminAccess';
import AlbumPhotos from './components/AlbumPhotos';
import Albums from './components/Albums';
import DailySuggestion from './components/DailySuggestion';
import Dashboard from './components/Dashboard';
import Layout from './components/Layout';
import LegacyAiRedirect from './components/LegacyAiRedirect';
import People from './components/People';
import PersonPage from './components/PersonPage';
import PhotoDetail from './components/PhotoDetail';
import ReviewAutoFaces from './components/ReviewAutoFaces';
import ReviewQueue from './components/ReviewQueue';
import Search from './components/Search';
import Timeline from './components/Timeline';
import { theme } from './theme';

const queryClient = new QueryClient({
  // One retry, then show the error: three backed-off retries kept spinners going for seconds.
  // Refetching on every tab focus only surfaces errors for data that rarely changes.
  // A two minute staleTime stops every page visit re-running the heavy list queries (albums, people);
  // mutations invalidate the keys they change.
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 120_000 } },
});

const RootLayout = () => (
  <>
    <Layout />
    <ScrollRestoration />
  </>
);

const router = createBrowserRouter([
  {
    element: <RootLayout />,
    // Nothing to show while a lazy page loads on the first visit.
    HydrateFallback: () => null,
    children: [
      { path: '/', element: <Dashboard /> },
      { path: '/albums', element: <Albums /> },
      { path: '/albums/:name', element: <AlbumPhotos /> },
      // Its own chunk: only a viewer who opens a slideshow loads its renderer.
      {
        path: '/albums/:name/slideshow',
        lazy: async () => ({ Component: (await import('./components/slideshow/SlideshowPage')).default }),
      },
      {
        path: '/albums/:name/carousel',
        lazy: async () => ({ Component: (await import('./components/carousel/CarouselPage')).default }),
      },
      { path: '/timeline', element: <Timeline /> },
      { path: '/map', lazy: async () => ({ Component: (await import('./components/map/MapPage')).default }) },
      { path: '/search', element: <Search /> },
      { path: '/photos/:id', element: <PhotoDetail /> },
      { path: '/people', element: <People /> },
      { path: '/review', element: <ReviewQueue /> },
      // Its own chunk: only a viewer who opens the galaxy loads its renderer.
      { path: '/people/galaxy', lazy: async () => ({ Component: (await import('./components/galaxy/GalaxyPage')).default }) },
      { path: '/people/:id', element: <PersonPage /> },
      { path: '/people/:id/review', element: <ReviewAutoFaces /> },
      // Its own chunk: only a viewer who opens the mosaic loads the renderer.
      { path: '/people/:id/mosaic', lazy: async () => ({ Component: (await import('./components/mosaic/MosaicPage')).default }) },
      { path: '/daily', element: <DailySuggestion /> },
      { path: '/wildlife', element: <Navigate to="/species" replace /> },
      { path: '/species', lazy: async () => ({ Component: (await import('./components/species/Species')).default }) },
      { path: '/species/honeycomb', lazy: async () => ({ Component: (await import('./components/honeycomb/HoneycombPage')).default }) },
      { path: '/species/:name', lazy: async () => ({ Component: (await import('./components/species/SpeciesPage')).default }) },
      { path: '/species/:name/honeycomb', lazy: async () => ({ Component: (await import('./components/honeycomb/HoneycombPage')).default }) },
      // Their own chunk: only a user who opens a journey loads the map library.
      { path: '/journeys', lazy: async () => ({ Component: (await import('./components/journey/JourneysPage')).default }) },
      { path: '/journeys/:id', lazy: async () => ({ Component: (await import('./components/journey/JourneyEditor')).default }) },
      { path: '/admin/access', element: <AdminAccess /> },
      { path: '/ai-search', element: <LegacyAiRedirect /> },
    ],
  },
]);

function App() {
  return (
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <Notifications />
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </MantineProvider>
  );
}

export default App;

import { useLocation, useNavigate } from 'react-router-dom';

/** Closes a show of an album. */
export function useCloseShow(album: string): () => void {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    // Back keeps the state of the album page, if the viewer came from there.
    if ((location.state as { fromApp?: boolean } | null)?.fromApp) navigate(-1);
    else navigate(`/albums/${encodeURIComponent(album)}`, { replace: true });
  };
}

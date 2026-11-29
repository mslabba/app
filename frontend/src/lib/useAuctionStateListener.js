import { useEffect, useRef, useState } from 'react';
import { db, doc, onSnapshot } from '@/lib/firebase';

/**
 * Live Firestore listener for the auction_state doc (`auction_{eventId}`).
 *
 * The backend writes every bid / spin / timer publish / sale into this doc,
 * so a snapshot push updates every open screen instantly — no polling lag.
 *
 * Returns true once the listener is attached and delivering snapshots.
 * On any error (e.g. permission-denied under the Firebase rules, or no
 * Firebase config at all) it returns false and calls onError, so the caller
 * falls back to its existing polling. It never retries on its own — the
 * polling fallback is the safety net, and a tight re-attach loop would spam
 * the console and the network.
 */
export function useAuctionStateListener(eventId, { enabled = true, onState, onError } = {}) {
  const [live, setLive] = useState(false);
  const onStateRef = useRef(onState);
  const onErrorRef = useRef(onError);
  onStateRef.current = onState;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!enabled || !eventId || !db) {
      setLive(false);
      return undefined;
    }
    let cancelled = false;
    let unsubscribe = null;
    try {
      unsubscribe = onSnapshot(
        doc(db, 'auction_state', `auction_${eventId}`),
        (snap) => {
          if (cancelled) return;
          // Attached and delivering — even before the doc exists (it is
          // created when the auction starts, and this fires again then).
          setLive(true);
          if (snap.exists()) {
            onStateRef.current?.({
              id: snap.id,
              event_id: eventId,
              ...snap.data(),
            });
          }
        },
        (err) => {
          if (cancelled) return;
          console.warn(
            'Live auction listener failed — falling back to polling',
            err?.code || err
          );
          setLive(false);
          onErrorRef.current?.(err);
        }
      );
    } catch (err) {
      console.warn(
        'Live auction listener could not attach — falling back to polling',
        err
      );
      setLive(false);
      onErrorRef.current?.(err);
      return undefined;
    }
    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [eventId, enabled]);

  return live;
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeliverableVersion, DeliverableVersionList } from '@fleex/shared';
import * as api from '../../../services/api';

/**
 * The versions of the deliverable shown in the overlay (#992). The list is fetched when the deliverable opens and
 * again whenever its current version moves; a version's content is fetched the first time it is needed and kept
 * for as long as this deliverable stays open — a version never changes (RG-1), so the cache never goes stale.
 */
export function useDeliverableVersions(deliverableId: string | undefined, currentVersion: number | undefined) {
  const [held, setHeld] = useState<{ id: string; list: DeliverableVersionList } | null>(null);
  const [, setLoaded] = useState(0);
  const contents = useRef(new Map<number, DeliverableVersion>());
  const pending = useRef(new Map<number, Promise<DeliverableVersion>>());

  useEffect(() => {
    contents.current = new Map();
    pending.current = new Map();
  }, [deliverableId]);

  useEffect(() => {
    if (!deliverableId) return;
    let live = true;
    api.fetchDeliverableVersions(deliverableId).then(
      (l) => {
        if (live) setHeld({ id: deliverableId, list: l });
      },
      () => {
        /* the Versions button stays without a count */
      },
    );
    return () => {
      live = false;
    };
  }, [deliverableId, currentVersion]);

  const load = useCallback(
    (n: number): Promise<DeliverableVersion> => {
      const known = contents.current.get(n);
      if (known) return Promise.resolve(known);
      const inFlight = pending.current.get(n);
      if (inFlight) return inFlight;
      if (!deliverableId) return Promise.reject(new Error('No deliverable'));
      const map = pending.current;
      const p = api.fetchDeliverableVersion(deliverableId, n).then(
        (v) => {
          if (pending.current === map) {
            contents.current.set(n, v);
            setLoaded((x) => x + 1);
          }
          map.delete(n);
          return v;
        },
        (err: unknown) => {
          map.delete(n);
          throw err;
        },
      );
      map.set(n, p);
      return p;
    },
    [deliverableId],
  );

  const get = useCallback((n: number): DeliverableVersion | undefined => contents.current.get(n), []);

  // A list fetched for the deliverable shown before is never shown for this one.
  const list = held && held.id === deliverableId ? held.list : null;
  return { list, load, get };
}

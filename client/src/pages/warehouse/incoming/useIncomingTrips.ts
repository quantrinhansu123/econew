import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiRequest } from '../../../lib/api';
import { loadRemainingPages } from '../../../lib/loadRemainingPages';
import { getStoredAuthUser } from '../../../lib/authUser';
import type { IncomingTrip, IncomingTripListResponse } from './types';
import { isInTransitTrip, MANAGER_ROLES, POLLING_INTERVAL_MS } from './incomingTripUtils';

export type IncomingTripsSource = 'overview' | 'expected-arrivals';

const normalizeList = (response: IncomingTripListResponse | IncomingTrip[]) => (
  Array.isArray(response) ? response : response.data || response.items || response.trips || []
);

const normalizeTotal = (response: IncomingTripListResponse | IncomingTrip[], fallback: number) => (
  Array.isArray(response) ? fallback : response.total ?? response.meta?.total ?? fallback
);

export function useIncomingTrips(options?: { source?: IncomingTripsSource }) {
  const source = options?.source ?? 'expected-arrivals';
  const user = useMemo(() => getStoredAuthUser(), []);
  const userHubId = user?.hub_id != null ? String(user.hub_id) : null;
  const isManagerPlus = Boolean(user && (user.role_mask & MANAGER_ROLES) !== 0);
  const [trips, setTrips] = useState<IncomingTrip[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const activeRequest = useRef<AbortController | null>(null);

  const updateTrip = useCallback((tripId: string | number, patch: Partial<IncomingTrip>) => {
    setTrips((current) => current.map((trip) => (
      String(trip.id) === String(tripId) ? { ...trip, ...patch } : trip
    )));
  }, []);

  const fetchOverview = useCallback(async (signal: AbortSignal) => {
    const loadPage = (page: number) => apiRequest<IncomingTripListResponse | IncomingTrip[]>(
      `/trips/incoming-overview?page=${page}&limit=100`, { signal },
    );
    const firstResponse = await loadPage(1);
    const firstPage = normalizeList(firstResponse);
    const total = normalizeTotal(firstResponse, firstPage.length);
    const pageCount = Math.max(1, Math.ceil(total / 100));
    const remaining = await loadRemainingPages(pageCount, async (page) => normalizeList(await loadPage(page)), signal);
    return [...firstPage, ...remaining];
  }, []);

  const fetchExpectedArrivals = useCallback(async (signal: AbortSignal) => {
    const query = new URLSearchParams({ limit: '100' });
    const response = await apiRequest<IncomingTripListResponse | IncomingTrip[]>(
      `/trips/expected-arrivals?${query.toString()}`, { signal },
    );
    return normalizeList(response).filter(isInTransitTrip);
  }, []);

  const fetchIncomingTrips = useCallback(async (showLoading = false) => {
    if (!userHubId && !isManagerPlus) {
      setTrips([]);
      setError('Tài khoản chưa được gán bưu cục để xem chuyến xe.');
      setIsLoading(false);
      return;
    }

    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    if (showLoading) setIsLoading(true);
    setError('');
    try {
      const data = source === 'overview'
        ? await fetchOverview(controller.signal)
        : await fetchExpectedArrivals(controller.signal);
      if (controller.signal.aborted) return;
      setTrips(data);
      setUpdatedAt(new Date());
    } catch (err) {
      if (controller.signal.aborted) return;
      setTrips([]);
      setError(err instanceof ApiError ? err.message : 'Không thể tải danh sách chuyến xe.');
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setIsLoading(false);
      }
      controller.abort();
    }
  }, [fetchExpectedArrivals, fetchOverview, isManagerPlus, source, userHubId]);

  useEffect(() => {
    const initialLoadId = window.setTimeout(() => void fetchIncomingTrips(true), 0);
    const refreshIfVisible = () => {
      if (!document.hidden && !activeRequest.current) void fetchIncomingTrips(false);
    };
    const intervalId = window.setInterval(refreshIfVisible, POLLING_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearTimeout(initialLoadId);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, [fetchIncomingTrips]);

  return { trips, isLoading, error, updatedAt, refresh: fetchIncomingTrips, updateTrip };
}

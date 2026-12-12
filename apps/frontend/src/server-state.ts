import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { client } from '@calendar/api-client/client';
import type {
  ApiError,
  BookingList,
  BookingResult,
  MeetingType,
  MeetingTypeList,
} from '@calendar/api-client';
import {
  cancelBookingMutation,
  createMeetingTypeMutation,
  deleteMeetingTypeMutation,
  getAvailabilityOptions,
  getAvailabilityQueryKey,
  getBookingOptions,
  getBookingQueryKey,
  getMeetingTypeByCodeOptions,
  getMeetingTypeByCodeQueryKey,
  listBookingsOptions,
  listBookingsQueryKey,
  listMeetingTypesOptions,
  listMeetingTypesQueryKey,
} from '@calendar/api-client/query';

// Generated throwing options otherwise throw only the response body. Preserve
// HTTP evidence: a domain-looking body on a 5xx must not unlock a write attempt.
export class HttpFailure extends Error implements ApiError {
  code: string;
  fieldErrors?: ApiError['fieldErrors'];
  constructor(
    readonly status: number,
    body: unknown,
  ) {
    const error = body as Partial<ApiError> | undefined;
    super(typeof error?.message === 'string' ? error.message : 'Не удалось выполнить запрос');
    this.code = typeof error?.code === 'string' ? error.code : 'HTTP_ERROR';
    this.fieldErrors = error?.fieldErrors;
  }
}
client.interceptors.error.use((error, response) =>
  response ? new HttpFailure(response.status, error) : error,
);

export const apiOptions = () => ({ baseUrl: window.location.origin });
export const apiFailure = (error: unknown) => (error instanceof HttpFailure ? error : undefined);

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        refetchOnMount: 'always',
        networkMode: 'always',
      },
      // No automatic/offline write replay. Recovery belongs to each operation.
      mutations: { retry: false, networkMode: 'always' },
    },
  });
}

export const useMeetingTypes = () => useQuery(listMeetingTypesOptions(apiOptions()));
export const usePublicType = (code: string) =>
  useQuery(getMeetingTypeByCodeOptions({ ...apiOptions(), path: { code } }));
export const useAvailability = (id: number) =>
  useQuery(getAvailabilityOptions({ ...apiOptions(), path: { id } }));
export const useBooking = (id: number) =>
  useQuery(getBookingOptions({ ...apiOptions(), path: { id } }));
export const useOwnerMeetings = () => useQuery(listBookingsOptions(apiOptions()));

function markAvailabilityStale(cache: QueryClient) {
  // Occupied intervals span every type. Keep the generated operation identity,
  // omitting only the path to match all its cached type-specific snapshots.
  const { _id, baseUrl } = getAvailabilityQueryKey({ ...apiOptions(), path: { id: 0 } })[0];
  void cache.invalidateQueries({ queryKey: [{ _id, baseUrl }], refetchType: 'none' });
}

export function useCreateType() {
  const cache = useQueryClient();
  return useMutation({
    ...createMeetingTypeMutation(apiOptions()),
    retry: false,
    onSuccess: () => cache.invalidateQueries({ queryKey: listMeetingTypesQueryKey(apiOptions()) }),
  });
}

export function useDeleteType(item: MeetingType) {
  const cache = useQueryClient();
  return useMutation({
    ...deleteMeetingTypeMutation(apiOptions()),
    retry: false,
    onSuccess: async () => {
      await cache.cancelQueries({ queryKey: listMeetingTypesQueryKey(apiOptions()) });
      cache.setQueryData<MeetingTypeList>(
        listMeetingTypesQueryKey(apiOptions()),
        (current) =>
          current && { ...current, items: current.items.filter((type) => type.id !== item.id) },
      );
      void cache.invalidateQueries({
        queryKey: getMeetingTypeByCodeQueryKey({ ...apiOptions(), path: { code: item.code } }),
        refetchType: 'none',
      });
      markAvailabilityStale(cache);
      const { _id, baseUrl } = getBookingQueryKey({ ...apiOptions(), path: { id: 0 } })[0];
      void cache.invalidateQueries({ queryKey: [{ _id, baseUrl }], refetchType: 'none' });
      void cache.invalidateQueries({
        queryKey: listBookingsQueryKey(apiOptions()),
        refetchType: 'none',
      });
    },
  });
}

export async function recordBooking(cache: QueryClient, result: BookingResult) {
  // Reads started before the authoritative write must not overwrite it later.
  await cache.cancelQueries({
    queryKey: getBookingQueryKey({ ...apiOptions(), path: { id: result.booking.id } }),
  });
  await cache.cancelQueries({ queryKey: listBookingsQueryKey(apiOptions()) });
  cache.setQueryData(
    getBookingQueryKey({ ...apiOptions(), path: { id: result.booking.id } }),
    result,
  );
  if (result.booking.status === 'cancelled' || result.booking.endsAt <= result.serverNow) {
    // Authoritative removal precedes any fallible refresh of the owner's snapshot.
    cache.setQueryData<BookingList>(
      listBookingsQueryKey(apiOptions()),
      (current) =>
        current && {
          ...current,
          items: current.items.filter((item) => item.id !== result.booking.id),
        },
    );
  }
  void cache.invalidateQueries({
    queryKey: listBookingsQueryKey(apiOptions()),
    refetchType: 'none',
  });
  markAvailabilityStale(cache);
}

export function useCancelBooking() {
  const cache = useQueryClient();
  return useMutation({
    ...cancelBookingMutation(apiOptions()),
    retry: false,
    onSuccess: (result) => recordBooking(cache, result),
  });
}

export function useReadBooking() {
  const cache = useQueryClient();
  return async (id: number) => {
    const result = await cache.fetchQuery({
      ...getBookingOptions({ ...apiOptions(), path: { id } }),
      staleTime: 0,
    });
    await recordBooking(cache, result);
    return result;
  };
}

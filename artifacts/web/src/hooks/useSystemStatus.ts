import { useQuery } from '@tanstack/react-query';

function useLiveData(path: string) {
  return useQuery({
    queryKey: ['live', path],
    refetchInterval: 2000, refetchIntervalInBackground: true, retry: false,
    queryFn: async ({ signal }) => {
      const token = localStorage.getItem('accessToken');
      const response = await fetch((import.meta.env.VITE_API_URL || '/api') + path, {
        signal, headers: { Authorization: 'Bearer ' + token },
      });
      if (!response.ok) throw new Error('Live data unavailable (HTTP ' + response.status + ')');
      return response.json();
    },
  });
}

export function useSystemStatus() {
  const query = useLiveData('/telemetry/status');
  return {
    ...query,
    health: query.isError ? 'Unavailable' : query.data?.health ?? 'Checking',
    incidents: query.data?.incidents ?? [],
    activeCount: query.data?.activeCount ?? 0,
    mlAvailable: query.isError ? null : query.data?.mlAvailable,
  };
}

export function useLiveReports() {
  return useLiveData('/reports');
}

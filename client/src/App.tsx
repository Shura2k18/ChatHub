import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { healthResponseSchema, type HealthResponse } from '@chathub/shared';
import { useAppStore } from './stores/useAppStore';

async function fetchHealth(): Promise<HealthResponse> {
  const { data } = await axios.get('/api/health');
  return healthResponseSchema.parse(data);
}

export function App() {
  const initialized = useAppStore((state) => state.initialized);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
  });

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-8 shadow-xl">
        <h1 className="text-2xl font-semibold tracking-tight text-white">ChatHub v2</h1>
        <p className="mt-2 text-sm text-slate-400">
          Monorepo scaffold ready. Store initialized: {initialized ? 'yes' : 'no'}.
        </p>

        <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-sm">
          <div className="font-medium text-slate-300">API Health Check</div>
          {isLoading && <p className="mt-1 text-slate-400">Checking server...</p>}
          {isError && (
            <p className="mt-1 text-amber-400">
              Server offline (start with <code className="text-slate-200">npm run dev:server</code>)
            </p>
          )}
          {data && (
            <p className="mt-1 text-emerald-400">
              {data.service}: {data.status}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

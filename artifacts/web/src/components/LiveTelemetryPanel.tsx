import { useLiveReports, useSystemStatus } from '@/hooks/useSystemStatus';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation } from 'wouter';
import { Activity, Cpu, MemoryStick, Gauge, Timer, AlertTriangle, CheckCircle2, ShieldAlert, FileText, ExternalLink } from 'lucide-react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts';

interface TelemetryRow {
  id: number;
  repositoryId: string | null;
  cpuUsage: string | number | null;
  memoryUsage: string | number | null;
  requestRate: string | number | null;
  errorRate: string | number | null;
  responseTime: string | number | null;
  httpStatus: number | null;
  serviceAvailability: string | number | null;
  telemetrySource: string;
  createdAt: string;
}

interface RepoOption { id: string; name: string; vercelDeploymentUrl?: string | null; monitoringEnabled?: boolean; }

interface IncidentRow {
  id: string; title: string; description?: string; severity: string; status: string;
  rootCause?: string; recommendedAction?: string; createdAt?: string; timestamp?: string; resolvedAt?: string;
}

interface ReportRow { id: string; incidentId?: string | null; content?: any; }

function num(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : null;
}

function fmt(v: number | null, suffix: string): string {
  return v === null ? 'N/A' : v.toFixed(2) + suffix;
}

function fmtErrorPct(v: number | null): string {
  return v === null ? 'N/A' : (v * 100).toFixed(1) + '%';
}

function fmtClock(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return 'N/A';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return 'N/A';
  const s = Math.round(ms / 1000);
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return m + 'm ' + rem + 's';
  const h = Math.floor(m / 60);
  return h + 'h ' + (m % 60) + 'm';
}

function statsOf(values: (number | null)[]): { min: number | null; max: number | null; avg: number | null; count: number } {
  const clean = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (clean.length === 0) return { min: null, max: null, avg: null, count: 0 };
  const sum = clean.reduce((a, b) => a + b, 0);
  return { min: Math.min(...clean), max: Math.max(...clean), avg: sum / clean.length, count: clean.length };
}

function isHealthySample(r: TelemetryRow): boolean {
  const cpu = num(r.cpuUsage);
  const mem = num(r.memoryUsage);
  const err = num(r.errorRate);
  const lat = num(r.responseTime);
  if (cpu !== null && cpu >= 80) return false;
  if (mem !== null && mem >= 80) return false;
  if (err !== null && err >= 0.2) return false;
  if (r.httpStatus !== null && r.httpStatus !== undefined && r.httpStatus >= 500) return false;
  if (lat !== null && lat >= 1000) return false;
  return true;
}

function parseIncidentDescription(desc: string | undefined): { detectionSource: string; mlConfidence: string; mlPrediction: string; mlStatus: string; breaches: string; rootCause: string; recommendedAction: string } {
  const text = desc || '';
  let detectionSource = 'Not recorded in incident description';
  if (text.includes('measured-threshold fallback')) detectionSource = 'Measured-threshold fallback (ML returned normal)';
  else if (text.includes('via ML model')) detectionSource = 'Random Forest ML model';
  const grab = (marker: string, endChars: string[]): string => {
    const idx = text.indexOf(marker);
    if (idx === -1) return '';
    const rest = text.slice(idx + marker.length);
    let cut = rest.length;
    endChars.forEach((c) => { const p = rest.indexOf(c); if (p !== -1 && p < cut) cut = p; });
    return rest.slice(0, cut).trim();
  };
  return {
    detectionSource,
    mlConfidence: grab('ML confidence:', ['%', ',']),
    mlPrediction: grab('ML prediction:', [',', ')']),
    mlStatus: grab('ML status:', [')', '|']),
    breaches: grab('Measured threshold breaches:', ['|']),
    rootCause: grab('Root cause:', ['|']),
    recommendedAction: grab('Recommended action:', ['|']),
  };
}

export function LiveTelemetryPanel() {
  const [, navigate] = useLocation();
  const [repos, setRepos] = useState<RepoOption[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [samples, setRows] = useState<TelemetryRow[]>([]);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const [agentKey, setAgentKey] = useState('');
  const [agentKeyMsg, setAgentKeyMsg] = useState('');
  const [rangeMin, setRangeMin] = useState(5);
  const incidents: IncidentRow[] = useSystemStatus().incidents;
  const reports: ReportRow[] = useLiveReports().data ?? [];
  const [nowTick, setNowTick] = useState(() => Date.now());

  const baseUrl = import.meta.env.VITE_API_URL || '/api';
  const token = () => localStorage.getItem('accessToken') || '';

  const generateAgentKey = async () => {
    if (!selectedId) { setAgentKeyMsg('Select a repository first'); return; }
    try {
      const res = await fetch(baseUrl + '/repositories/' + selectedId + '/agent-key', { method: 'POST', headers: { Authorization: 'Bearer ' + token() } });
      const data = await res.json();
      if (!res.ok) { setAgentKeyMsg(data.error || 'Failed to generate agent key'); return; }
      setAgentKey(data.apiKey || '');
      setAgentKeyMsg('Agent key generated for selected repository. Keep it secret.');
    } catch (e: any) {
      setAgentKeyMsg(e?.message || 'Failed to generate agent key');
    }
  };

  const fetchRepos = useCallback(async () => {
    try {
      const res = await fetch(baseUrl + '/repositories', { headers: { Authorization: 'Bearer ' + token() } });
      if (!res.ok) return;
      const data = await res.json();
      const list: RepoOption[] = (Array.isArray(data) ? data : []).map((r: any) => ({ id: r.id, name: r.name, vercelDeploymentUrl: r.vercelDeploymentUrl || null, monitoringEnabled: !!r.monitoringEnabled }));
      setRepos(list);
      if (list.length > 0) setSelectedId((prev) => prev || list[0].id);
    } catch { /* panel shows empty state */ }
  }, [baseUrl]);

  const fetchRecent = useCallback(async (signal: AbortSignal) => {
    if (!selectedId) return;
    try {
      const res = await fetch(baseUrl + '/telemetry/recent/' + selectedId + '?limit=500', { signal, headers: { Authorization: 'Bearer ' + token() } });
      if (!res.ok) { setError('Telemetry HTTP ' + res.status); return; }
      const data = await res.json();
      const arr: TelemetryRow[] = Array.isArray(data) ? data : (data.telemetry || []);
      const seen = new Set<number>();
      const deduped: TelemetryRow[] = [];
      arr.slice().reverse().forEach((r) => { if (!seen.has(r.id)) { seen.add(r.id); deduped.push(r); } });
      setRows(deduped.slice(-500));
      setError(null);
    } catch (e: any) {
      if (!signal.aborted) setError(e?.message || 'Telemetry unavailable');
    }
  }, [baseUrl, selectedId]);

  useEffect(() => { fetchRepos(); }, [fetchRepos]);
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    setRows([]);
    setLive(false);
    const refresh = () => fetchRecent(controller.signal);
    refresh();
    const poll = setInterval(refresh, 3000);
    if (esRef.current) { esRef.current.close(); esRef.current = null; }
    try {
      const es = new EventSource(baseUrl + '/telemetry/stream/' + selectedId + '?token=' + encodeURIComponent(token()));
      esRef.current = es;
      es.addEventListener('ready', () => setLive(true));
      es.addEventListener('telemetry', (ev: any) => {
        try {
          const row = JSON.parse(ev.data) as TelemetryRow;
          setRows((prev) => (prev.some((p) => p.id === row.id) ? prev : [...prev.slice(-499), row]));
          setLive(true);
        } catch { /* ignore malformed event */ }
      });
      es.onerror = () => setLive(false);
    } catch { setLive(false); }
    return () => {
      controller.abort();
      clearInterval(poll);
      if (esRef.current) { esRef.current.close(); esRef.current = null; }
    };
  }, [selectedId, fetchRecent, baseUrl]);


  const selectedRepo = repos.find((r) => r.id === selectedId) || null;
  const rows = samples.filter(r => r.repositoryId === selectedId)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id);
  const latest = rows.length > 0 ? rows[rows.length - 1] : null;
  const latestTs = latest ? new Date(latest.createdAt).getTime() : null;
  // SDK samples every 5s, uptime checks every 30s. Expire each independently.
  const recent = rows.slice().reverse();
  const agent = recent.find(r => r.telemetrySource === 'nodejs_process_agent');
  const uptime = recent.find(r => r.telemetrySource === 'uptime_monitor');
  const freshAgent = agent && nowTick - Date.parse(agent.createdAt) <= 15000 ? agent : null;
  const freshUptime = uptime && nowTick - Date.parse(uptime.createdAt) <= 65000 ? uptime : null;
  const other = latest && !['uptime_monitor', 'nodejs_process_agent'].includes(latest.telemetrySource)
    && latestTs !== null && nowTick - latestTs <= 15000 ? latest : null;
  const processSample = freshAgent ?? other;
  const probe = freshUptime ?? other;
  const latencySample = probe ?? (selectedRepo?.monitoringEnabled ? null : freshAgent);
  const errorSample = processSample ?? probe;
  const stale = !!latest && !processSample && !probe;
  const connectionLabel = !latest ? 'No data' : stale ? 'Stale - no new samples' : live ? 'LIVE (SSE)' : 'Polling 3s';
  const connectionColor = !latest || stale ? 'text-amber-400' : live ? 'text-emerald-400' : 'text-cyan-400';

  const rangeStart = nowTick - rangeMin * 60000;
  const filteredRows = rows.filter((r) => new Date(r.createdAt).getTime() >= rangeStart);
  const chartPoint = (r: TelemetryRow) => {
    const err = num(r.errorRate);
    return {
      source: r.telemetrySource,
      ts: new Date(r.createdAt).getTime(),
      cpu: num(r.cpuUsage),
      mem: num(r.memoryUsage),
      reqRate: num(r.requestRate),
      latency: num(r.responseTime),
      errorPct: err !== null ? Number((err * 100).toFixed(2)) : null,
      availability: num(r.serviceAvailability),
    };
  };
  const chartData = filteredRows.map(chartPoint);
  const current: Record<string, number | null> = {
    cpu: num(processSample?.cpuUsage), mem: num(processSample?.memoryUsage),
    reqRate: num(processSample?.requestRate), latency: num(latencySample?.responseTime),
    errorPct: errorSample ? chartPoint(errorSample).errorPct : null,
    availability: num(probe?.serviceAvailability),
  };
  const breach = [processSample, probe].some(r => r && !isHealthySample(r));
  const repoIncidents = incidents
    .filter((i) => (i.description || '').includes('Repository ID: ' + selectedId))
    .slice()
    .sort((a, b) => new Date(b.createdAt || b.timestamp || 0).getTime() - new Date(a.createdAt || a.timestamp || 0).getTime());
  const activeIncident = repoIncidents.find((i) => i.status === 'open' || i.status === 'investigating' || i.status === 'acknowledged') || null;
  const focusIncident = activeIncident || repoIncidents[0] || null;
  const focusReport = focusIncident ? (reports.find((r) => r.incidentId === focusIncident.id) || null) : null;
  const critical = activeIncident?.severity === 'critical' || [processSample, probe].some(r => r && (
    Number(r.cpuUsage) >= 95 || Number(r.memoryUsage) >= 95 || Number(r.errorRate) >= 0.2 || Number(r.httpStatus) >= 500));
  const health = critical ? 'Critical' : activeIncident || breach ? 'Degraded' : !latest ? 'No data' : stale ? 'Stale' : 'Healthy';
  const healthyStreak = Math.min(...Object.values<number>(focusReport?.content?.streaks ?? { unknown: 0 }));
  const parsed = parseIncidentDescription(focusIncident?.description);
  const reportIncident = focusReport?.content?.incident || null;
  const detectionSource = reportIncident?.detectionSource || parsed.detectionSource;
  const mlPrediction = parsed.mlPrediction || (reportIncident?.mlPrediction !== undefined && reportIncident?.mlPrediction !== null ? String(reportIncident.mlPrediction) : '');
  const mlConfidence = parsed.mlConfidence || (reportIncident?.mlConfidence !== undefined && reportIncident?.mlConfidence !== null ? (Number(reportIncident.mlConfidence) * 100).toFixed(1) : '');
  const mlStatus = parsed.mlStatus || reportIncident?.mlAnomalyStatus || '';
  const breachesText = Array.isArray(reportIncident?.thresholdBreaches) && reportIncident.thresholdBreaches.length > 0 ? reportIncident.thresholdBreaches.join(', ') : parsed.breaches;
  const rootCauseText = focusIncident?.rootCause || reportIncident?.rootCause || parsed.rootCause;
  const recommendedText = focusIncident?.recommendedAction || reportIncident?.recommendedAction || parsed.recommendedAction;
  const incidentStartTs = focusIncident ? new Date(focusIncident.createdAt || focusIncident.timestamp || 0).getTime() : null;
  const incidentEndTs = focusIncident?.resolvedAt ? new Date(focusIncident.resolvedAt).getTime() : null;
  const incidentDurationMs = incidentStartTs ? (incidentEndTs || nowTick) - incidentStartTs : null;
  const incidentResolved = !!focusIncident && (focusIncident.status === 'resolved' || focusIncident.status === 'closed');

  const chartMinTs = chartData.length > 0 ? chartData[0].ts : null;
  const chartMaxTs = chartData.length > 0 ? chartData[chartData.length - 1].ts : null;
  const markers: { ts: number; label: string; color: string }[] = [];
  repoIncidents.forEach((inc) => {
    const cTs = new Date(inc.createdAt || inc.timestamp || 0).getTime();
    if (chartMinTs !== null && chartMaxTs !== null && cTs >= chartMinTs && cTs <= chartMaxTs) markers.push({ ts: cTs, label: 'Incident', color: '#f97316' });
    if (inc.resolvedAt) {
      const rTs = new Date(inc.resolvedAt).getTime();
      if (chartMinTs !== null && chartMaxTs !== null && rTs >= chartMinTs && rTs <= chartMaxTs) markers.push({ ts: rTs, label: 'Recovered', color: '#22c55e' });
    }
  });

  const cards = [
    { label: 'CPU Usage', value: fmt(num(processSample?.cpuUsage), '%'), icon: Cpu },
    { label: 'Process Memory', value: fmt(num(processSample?.memoryUsage), '%'), icon: MemoryStick },
    { label: 'Request Rate', value: fmt(num(processSample?.requestRate), ' req/s'), icon: Gauge },
    { label: 'Avg Latency', value: fmt(num(latencySample?.responseTime), ' ms'), icon: Timer },
    { label: 'Error Rate', value: fmtErrorPct(num(errorSample?.errorRate)), icon: AlertTriangle },
    { label: 'Availability', value: fmt(num(probe?.serviceAvailability), '%'), icon: CheckCircle2 },
    { label: 'HTTP Status', value: probe?.httpStatus != null ? String(probe.httpStatus) : 'N/A', icon: Activity },
  ];

  const chartDefs = [
    { key: 'cpu', title: 'CPU Utilization', unit: '%', color: '#f87171', threshold: 80, domain: [0, 100] as [number, number] | undefined },
    { key: 'mem', title: 'Process Memory', unit: '%', color: '#fbbf24', threshold: 80, domain: [0, 100] as [number, number] | undefined },
    { key: 'reqRate', title: 'Requests / Second', unit: ' req/s', color: '#06b6d4', threshold: null, domain: undefined as [number, number] | undefined },
    { key: 'latency', title: 'Response Latency', unit: ' ms', color: '#a78bfa', threshold: 1000, domain: undefined as [number, number] | undefined },
    { key: 'errorPct', title: 'Error Rate', unit: '%', color: '#34d399', threshold: 20, domain: [0, 100] as [number, number] | undefined },
    { key: 'availability', title: 'Availability', unit: '%', color: '#22c55e', threshold: null, domain: [0, 100] as [number, number] | undefined },
  ];

  const rangeOptions = [
    { label: '1m', value: 1 },
    { label: '5m', value: 5 },
    { label: '15m', value: 15 },
    { label: '1h', value: 60 },
  ];

  const isDemoSource = freshAgent && selectedRepo?.vercelDeploymentUrl === 'http://127.0.0.1:4999';
  const endpointLabel = selectedRepo?.vercelDeploymentUrl || 'Agent-only source (no monitored endpoint URL configured)';

  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-white flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-cyan-400" /> Live Telemetry
            <span className={'text-[11px] font-semibold ' + connectionColor}>{connectionLabel}</span>
            <span className={'text-[11px] px-2 py-0.5 rounded-full border ' + (health === 'Healthy' ? 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10' : health === 'Degraded' || critical ? 'border-red-500/30 text-red-400 bg-red-500/10' : 'border-amber-500/30 text-amber-400 bg-amber-500/10')}>{health}</span>
          </h3>
          <p className="text-[12px] text-gray-500 mt-1">
            Agent: {agent ? fmtDateTime(agent.createdAt) + (freshAgent ? '' : ' (stale)') : 'N/A'}
            {' | '}Uptime: {uptime ? fmtDateTime(uptime.createdAt) + (freshUptime ? '' : ' (stale)') : 'N/A'}
            {other && ' | ' + other.telemetrySource}
          </p>
          <p className="text-[12px] text-gray-500 mt-0.5 truncate max-w-[640px]">
            Monitored endpoint: <span className="text-gray-300">{endpointLabel}</span>
            {selectedRepo?.monitoringEnabled ? ' | Uptime monitoring: ON' : ' | Uptime monitoring: OFF'}
          </p>
          {isDemoSource && (
            <div className="mt-2 inline-flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[12px] text-amber-300">
              Local demo target: ShopSphere test app (127.0.0.1:4999) sending via this repository agent key. This is demo telemetry, not production telemetry of the repository name above.
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="bg-[#161b22] border border-white/[0.08] rounded-lg px-3 py-2 text-[13px] text-white"
          >
            {repos.length === 0 ? <option value={''}>No repositories</option> : repos.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <div className="flex items-center rounded-lg border border-white/[0.08] overflow-hidden">
            {rangeOptions.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setRangeMin(opt.value)}
                className={'px-2.5 py-2 text-[12px] font-medium ' + (rangeMin === opt.value ? 'bg-cyan-500/20 text-cyan-300' : 'bg-[#161b22] text-gray-400 hover:text-white')}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button onClick={generateAgentKey} className="bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 rounded-lg px-3 py-2 text-[13px] text-cyan-300">Generate Agent Key</button>
        </div>
      </div>
      {agentKey && (
        <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-3 space-y-2">
          <div className="text-[12px] text-cyan-300 font-medium">Repository Agent Key (keep secret)</div>
          <input readOnly value={agentKey} className="w-full bg-[#161b22] border border-white/[0.08] rounded-lg px-3 py-2 text-[12px] text-white font-mono" />
          <div className="text-[12px] text-gray-400">Node.js/Express SDK: startIncidentIQAgent with endpoint http://localhost:3001/api/telemetry/agent and apiKey set to the key above (or env INCIDENTIQ_API_KEY). CPU, memory, request rate, latency and errors are measured by the agent itself; unsupported metrics stay N/A.</div>
          {agentKeyMsg && <div className="text-[12px] text-gray-500">{agentKeyMsg}</div>}
        </div>
      )}
      {!agentKey && agentKeyMsg && <div className="text-[12px] text-amber-400">{agentKeyMsg}</div>}

      {error && <div className="text-[12px] text-red-400">{error}</div>}

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-gray-500"><c.icon className="h-3.5 w-3.5" />{c.label}</div>
            <div className="text-[16px] font-bold text-white mt-1">{c.value}</div>
          </div>
        ))}
      </div>


      {filteredRows.length === 0 ? (
        <div className="text-[13px] text-gray-500 py-6 text-center">
          No telemetry samples in the selected time range for this repository. Start monitoring (deployment URL) or attach the Node.js agent, then data appears here automatically.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {chartDefs.map((def) => {
            const source = def.key === 'latency' ? latencySample : def.key === 'errorPct' ? errorSample : null;
            const series = chartData.filter(d => {
              if (source) return d.source === source.telemetrySource;
              if (def.key === 'availability' || (def.key === 'latency' && selectedRepo?.monitoringEnabled)) return d.source !== 'nodejs_process_agent';
              return d.source !== 'uptime_monitor';
            });
            const st = statsOf(series.map((d: any) => d[def.key] as number | null));
            const currentVal = current[def.key];
            return (
              <div key={def.key} className="rounded-lg border border-white/[0.06] bg-white/[0.01] p-3">
                <div className="flex items-start justify-between gap-2 mb-1">
                  <div>
                    <div className="text-[12px] font-medium text-gray-300">{def.title} ({def.unit.trim()})</div>
                    <div className="text-[11px] text-gray-500">
                      {st.count === 0 ? 'N/A - not measured by this source' : 'min ' + fmt(st.min, def.unit) + ' | avg ' + fmt(st.avg, def.unit) + ' | max ' + fmt(st.max, def.unit) + ' | ' + st.count + ' samples'}
                    </div>
                  </div>
                  <div className="text-[15px] font-bold whitespace-nowrap" style={{ color: def.color }}>{fmt(currentVal, def.unit)}</div>
                </div>
                <ResponsiveContainer width="100%" height={170}>
                  <AreaChart data={series} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                    <XAxis dataKey="ts" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v: any) => fmtClock(Number(v))} tick={{ fill: '#6b7280', fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={40} />
                    <YAxis domain={def.domain} width={40} tick={{ fill: '#6b7280', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <RTooltip labelFormatter={(v: any) => fmtDateTime(new Date(Number(v)).toISOString())} formatter={(v: any, name: any) => [v === null || v === undefined ? 'N/A' : v, name]} />
                    {def.threshold !== null && <ReferenceLine y={def.threshold} stroke="#ef4444" strokeDasharray="4 4" label={String(def.threshold) + def.unit} />}
                    {markers.map((m, idx) => <ReferenceLine key={idx} x={m.ts} stroke={m.color} strokeDasharray="3 3" label={m.label} />)}
                    <Area type="monotone" dataKey={def.key} name={def.title} stroke={def.color} fill={def.color} fillOpacity={0.12} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-lg border border-white/[0.06] bg-white/[0.01] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[13px] font-semibold text-white flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-orange-400" /> Incident Intelligence
            {focusIncident && <span className="text-[11px] px-2 py-0.5 rounded-full border border-orange-500/30 bg-orange-500/10 text-orange-300 uppercase">{focusIncident.severity}</span>}
            {focusIncident && <span className="text-[11px] px-2 py-0.5 rounded-full border border-white/[0.08] bg-white/[0.04] text-gray-300 capitalize">{focusIncident.status}</span>}
          </h4>
          {focusIncident && (
            <div className="flex items-center gap-2">
              <button onClick={() => navigate('/incidents/' + focusIncident.id)} className="flex items-center gap-1.5 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 rounded-lg px-3 py-1.5 text-[12px] text-cyan-300"><ExternalLink className="h-3.5 w-3.5" />View Incident</button>
              <button onClick={() => navigate(focusReport ? '/reports?report=' + encodeURIComponent(focusReport.id) : '/reports')} className="flex items-center gap-1.5 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] rounded-lg px-3 py-1.5 text-[12px] text-gray-200"><FileText className="h-3.5 w-3.5" />{focusReport ? 'View Report' : 'Open Reports'}</button>
            </div>
          )}
        </div>
        {!focusIncident ? (
          <p className="text-[12px] text-gray-500">
            No incidents recorded for this repository yet. Detection runs automatically on every telemetry sample (Random Forest model, with measured-threshold fallback documented honestly when the model returns normal). New incidents appear here without a page refresh.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="text-[13px] font-medium text-gray-200">{focusIncident.title}</div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-[12px]">
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="text-gray-500 text-[11px] uppercase tracking-wide">Affected service</div>
                <div className="text-gray-200 mt-1">{selectedRepo?.name || 'Selected repository'}</div>
                <div className="text-gray-500 mt-0.5 break-all">{endpointLabel}</div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="text-gray-500 text-[11px] uppercase tracking-wide">Detection source</div>
                <div className="text-gray-200 mt-1">{detectionSource}</div>
                <div className="text-gray-500 mt-0.5">ML prediction: {mlPrediction || 'Not recorded'} | Confidence: {mlConfidence ? mlConfidence + '%' : 'Not recorded'} | Status: {mlStatus || 'Not recorded'}</div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="text-gray-500 text-[11px] uppercase tracking-wide">Measured threshold breaches</div>
                <div className="text-gray-200 mt-1">{breachesText || 'None recorded'}</div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="text-gray-500 text-[11px] uppercase tracking-wide">Duration</div>
                <div className="text-gray-200 mt-1">{fmtDuration(incidentDurationMs ?? 0)}</div>
                <div className="text-gray-500 mt-0.5">Started {fmtDateTime(focusIncident.createdAt || focusIncident.timestamp)}</div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="text-gray-500 text-[11px] uppercase tracking-wide">Root cause (evidence-based)</div>
                <div className="text-gray-200 mt-1">{rootCauseText || 'Not recorded'}</div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="text-gray-500 text-[11px] uppercase tracking-wide">Recommended action</div>
                <div className="text-gray-200 mt-1">{recommendedText || 'Not recorded'}</div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="text-gray-500 text-[11px] uppercase tracking-wide">Recovery progress</div>
                {incidentResolved ? (
                  <div className="text-emerald-300 mt-1">Resolved at {fmtDateTime(focusIncident.resolvedAt)}</div>
                ) : (
                  <div className="text-gray-200 mt-1">Healthy streak: {Math.min(healthyStreak, 2)}/2 consecutive healthy readings</div>
                )}
                <div className="text-gray-500 mt-0.5">Server policy: auto-resolve after 2 consecutive healthy readings. Each affected source must recover independently.</div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="text-gray-500 text-[11px] uppercase tracking-wide">Evidence report</div>
                <div className="text-gray-200 mt-1">{focusReport ? 'Auto-generated report linked to this incident' : 'No linked report found yet'}</div>
                <div className="text-gray-500 mt-0.5">Use View Report above to open the Reports page with before/during/after telemetry.</div>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 text-[12px] text-gray-500">
        {health === 'Healthy' ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : <AlertTriangle className="h-3.5 w-3.5 text-red-400" />}
        Charts update automatically from measured samples only (SSE + 3s polling, deduplicated by sample id). Missing metrics stay N/A and are never interpolated. Dashed red lines match backend detection thresholds (CPU/Memory 80%, Error 20%, Latency 1000ms); orange/green vertical lines mark incident start/recovery.
      </div>
    </div>
  );
}

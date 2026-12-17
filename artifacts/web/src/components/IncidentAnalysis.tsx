import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Printer, X } from 'lucide-react';
import './IncidentAnalysis.css';

type Sample = {
  id: number; createdAt: string; telemetrySource: string; repositoryId?: string;
  [field: string]: string | number | null | undefined;
};
type Report = { id: string; generatedAt: string; title: string; content?: any };
const metrics = [
  ['cpuUsage', 'CPU utilization', '%', '#006aab'],
  ['memoryUsage', 'Process memory', '%', '#6854ad'],
  ['responseTime', 'Latency', ' ms', '#b55415'],
  ['requestRate', 'Request rate', ' req/s', '#007965'],
  ['errorRate', 'Error rate', '%', '#b32c50'],
] as const;
const agent = 'nodejs_process_agent';
const probe = 'uptime_monitor';
const sourceName = (s?: string) => s === agent ? 'Process agent' : s === probe ? 'Uptime probe' : s || 'Unknown source';
const time = (s?: string) => s ? Date.parse(s) : NaN;
const date = (value?: string, short = false) => !Number.isFinite(time(value)) ? 'N/A' :
  new Date(value!).toLocaleString('en-GB', {
    timeZone: 'Asia/Kolkata', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit',
    ...(short ? {} : { day: '2-digit', month: 'short', year: 'numeric' }),
  });
function duration(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return 'N/A';
  return [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
    .map(v => String(v).padStart(2, '0')).join(':') + '.' + String(Math.floor(ms % 1000)).padStart(3, '0');
}
function value(row: Sample | undefined, key: string) {
  const raw = row?.[key];
  if (raw == null || raw === '' || !Number.isFinite(Number(raw))) return null;
  return Number(raw) * (key === 'errorRate' ? 100 : 1);
}
function measure(row: Sample | undefined, key: string, unit = '') {
  const n = value(row, key);
  return n === null ? 'N/A' : n.toFixed(2) + unit;
}
function delta(before: Sample | undefined, during: Sample | undefined, key: string) {
  const a = value(before, key), b = value(during, key);
  if (a === null || b === null || a === 0) return 'N/A';
  const change = (b - a) * 100 / a;
  return (change > 0 ? '+' : '') + change.toFixed(1) + '%';
}
function symptoms(row: Sample) {
  const items: string[] = [];
  if (Number(row.cpuUsage) >= 80) items.push('CPU ' + measure(row, 'cpuUsage', '%'));
  if (Number(row.memoryUsage) >= 80) items.push('memory ' + measure(row, 'memoryUsage', '%'));
  if (Number(row.responseTime) >= 1000) items.push('latency ' + measure(row, 'responseTime', ' ms'));
  if (Number(row.errorRate) >= 0.2) items.push('errors ' + measure(row, 'errorRate', '%'));
  if (Number(row.httpStatus) >= 500) items.push('HTTP ' + row.httpStatus);
  return items;
}

async function get(path: string, signal: AbortSignal) {
  const res = await fetch((import.meta.env.VITE_API_URL || '/api') + path, {
    signal, headers: { Authorization: 'Bearer ' + localStorage.getItem('accessToken') },
  });
  if (!res.ok) throw new Error('Report evidence unavailable');
  return res.json();
}

async function loadEvidence(report: Report, signal: AbortSignal) {
  const result = await get('/reports/' + encodeURIComponent(report.id), signal);
  const repo = result.content?.repositoryId;
  if (!repo || Array.isArray(result.samples)) return result;
  // Older API builds expose recent history and repository names separately.
  const [repos, samples] = await Promise.all([
    get('/repositories', signal).catch(() => []),
    get('/telemetry/recent/' + encodeURIComponent(repo) + '?limit=500', signal).catch(() => []),
  ]);
  return { ...result, applicationName: Array.isArray(repos) ? repos.find(r => r.id === repo)?.name : undefined,
    samples: Array.isArray(samples) ? samples : [], recentOnly: true };
}

function Chart({ rows, metric, onset }: { rows: Sample[]; metric: typeof metrics[number]; onset: number }) {
  const [key, name, unit, color] = metric;
  const points = rows.map(r => ({ t: time(r.createdAt), y: value(r, key) }));
  const measured = points.flatMap(p => p.y === null ? [] : [p.y]);
  const peak = measured.reduce((max, v) => Math.max(max, v), 0);
  const from = points[0]?.t, to = points[points.length - 1]?.t;
  const x = (t: number) => to === from ? 305 : 64 + (t - from) / (to - from) * 486;
  const y = (n: number) => 75 - n / (peak || 1) * 62;
  const gap = rows[0]?.telemetrySource === probe ? 65000 : 15000;
  return <figure>
    <figcaption><strong>{name}</strong><span>{measured.length ? 'Peak ' + peak.toFixed(2) + unit + '  /  ' + measured.length + ' readings' : 'No measurements'}</span></figcaption>
    {!!measured.length && <svg viewBox="0 0 580 100" role="img" aria-label={name + ' over time'}>
      {[13,44,75].map(v => <path key={v} d={'M64 ' + v + 'H550'} stroke="#dbe4ee" />)}
      <text x="57" y="78" textAnchor="end">0</text>
      {peak > 0 && <text x="57" y="17" textAnchor="end">{peak.toFixed(2)}</text>}
      {onset >= from && onset <= to && <path d={'M' + x(onset) + ' 6V79'} stroke="#db6b35" strokeDasharray="3 3" />}
      {points.map((p,i) => {
        const prev = points[i-1];
        if (p.y === null) return null;
        return <g key={rows[i].id}>
          {prev && prev.y !== null && p.t-prev.t <= gap && <line x1={x(prev.t)} x2={x(p.t)} y1={y(prev.y)} y2={y(p.y)} stroke={color} strokeWidth="1.8" />}
          <circle cx={x(p.t)} cy={y(p.y)} r="2.5" fill={color}><title>{date(rows[i].createdAt)} IST · {p.y.toFixed(2) + unit}</title></circle>
        </g>;
      })}
      <text x="64" y="94">{date(rows[0].createdAt,true)}</text>
      <text x="550" y="94" textAnchor="end">{date(rows[rows.length-1].createdAt,true)}</text>
    </svg>}
  </figure>;
}

function Page({ title, number, id, children }: { title: string; number: number; id: string; children: React.ReactNode }) {
  return <article>
    <div className="iq-mast"><strong><svg width="30" height="24" viewBox="0 0 30 24"><path d="M1 13h7l4-10 6 18 4-8h7" fill="none" stroke="#00aac1" strokeWidth="3"/></svg>Incident<span>IQ</span></strong>
      <span>INCIDENT ANALYSIS &nbsp; / &nbsp; {String(number).padStart(2,'0')}</span></div>
    <h1>{title}</h1>
    {children}
    <div className="iq-foot">IncidentIQ &nbsp; / &nbsp; Report {id}<span>IST · UTC+05:30</span></div>
  </article>;
}

export function IncidentAnalysis({ report, close, printOnOpen }: { report: Report; close: () => void; printOnOpen: boolean }) {
  const isOpen = !report.content?.recovery && !!report.content?.incident && !['closed','resolved'].includes(report.content.incident.status);
  const query = useQuery({
    queryKey: ['analysis', report.id, report.content?.incident?.status, report.content?.recovery?.resolvedAt],
    queryFn: ({ signal }) => loadEvidence(report, signal),
    refetchInterval: isOpen ? 4000 : false, retry: false, staleTime: 0,
  });
  const printed = useRef(false);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const old = document.body.style.overflow;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', key);
    return () => { document.body.style.overflow = old; window.removeEventListener('keydown', key); };
  }, []);
  const print = () => {
    const old = document.title;
    document.title = 'IncidentIQ-' + (report.content?.incident?.id || report.id);
    try { window.print(); } finally { document.title = old; }
  };
  useEffect(() => {
    if (!printOnOpen || printed.current || query.isFetching || !query.data) return;
    const handle = requestAnimationFrame(() => { printed.current = true; print(); });
    return () => cancelAnimationFrame(handle);
  }, [query.isFetching, query.data, printOnOpen]);

  const detail = query.data ?? report;
  const c = detail.content ?? {};
  const inc = c.incident ?? {};
  const onset = c.during?.createdAt ?? inc.createdAt;
  const end = c.recovery?.resolvedAt ?? inc.resolvedAt;
  const start = time(onset), stop = end ? time(end) : Date.now();
  const app = detail.applicationName || c.applicationName || 'Application name unavailable';
  const source = c.during?.telemetrySource;
  const unique = new Map<number, Sample>();
  for (const row of [...(detail.samples ?? []), c.before, c.during, c.after,
    ...Object.values<any>(c.breachesBySource ?? {}).map(b => b.sample), ...Object.values(c.healthyBySource ?? {})]) {
    if (row && (!row.repositoryId || row.repositoryId === c.repositoryId) && Number.isFinite(time(row.createdAt)) && time(row.createdAt) <= stop && time(row.createdAt) >= start - 65000) unique.set(row.id, row);
  }
  const history = [...unique.values()].sort((a,b) => time(a.createdAt)-time(b.createdAt) || a.id-b.id);
  const during = history.filter(r => time(r.createdAt) >= start);
  const chartSource = during.some(r => r.telemetrySource === agent) ? agent : source;
  const series = history.filter(r => r.telemetrySource === chartSource);
  const before = c.before?.telemetrySource === source ? c.before :
    history.filter(r => r.telemetrySource === source && time(r.createdAt) < start).pop();
  const after = c.after?.telemetrySource === source ? c.after : undefined;
  const mlResult = inc.mlPrediction === 1 ? 'Anomaly' : inc.mlPrediction === 0 ? 'Normal' : 'Unavailable';
  const confidence = mlResult !== 'Unavailable' && Number.isFinite(inc.mlConfidence) && inc.mlConfidence >= 0 && inc.mlConfidence <= 1
    ? (inc.mlConfidence * 100).toFixed(1) + '%' : 'N/A';
  const detection = inc.detectionSource || (inc.source === 'threshold_detected' ? 'Measured thresholds' : 'Not recorded');
  const symptomsAtStart = c.during ? symptoms(c.during) : [];
  const actions: [string,string,string][] = [];
  if (during.some(r => Number(r.cpuUsage) >= 80)) actions.push(['CPU contention may have limited throughput.', 'Profile CPU and event-loop delay during the spike. Limit concurrency on the busiest route.', 'Load-test that route and size capacity for peak concurrency.']);
  if (during.some(r => Number(r.memoryUsage) >= 80)) actions.push(['Memory pressure may have increased garbage collection.', 'Compare heap snapshots and resident memory across workers. Check cache growth.', 'Bound cache sizes and alert on sustained memory growth.']);
  if (during.some(r => Number(r.responseTime) >= 1000)) actions.push(['Queueing or slow dependencies may have increased response time.', 'Trace slow requests and compare queue, database and upstream timings.', 'Set latency budgets and test timeouts against slow dependencies.']);
  if (during.some(r => Number(r.errorRate) >= .2 || Number(r.httpStatus) >= 500)) actions.push(['Request failures may originate in the application or an upstream service.', 'Group failures by route and status. Correlate exceptions with dependency failures and releases.', 'Add per-route error alerts and regression tests for the failing paths.']);
  if (!actions.length) actions.push(['The available measurements do not isolate a cause.', 'Compare logs and traces around detection with the previous healthy interval.', 'Retain correlated request traces and review model alerts against confirmed incidents.']);
  const recoveryChanges = metrics.flatMap(([key, name, unit]) => {
    const first = value(c.during, key), last = value(after, key);
    if (first === null || last === null || first === last) return [];
    return [name + ' ' + measure(c.during, key, unit) + ' → ' + measure(after, key, unit)];
  });
  const progress = Object.entries<number>(c.streaks ?? {});
  const required = c.recovery?.healthyStreakRequired;
  return createPortal(<div className="iq-preview" role="dialog" aria-modal="true" aria-label="IncidentIQ report">
    <div className="iq-toolbar">
      <button onClick={print} disabled={query.isLoading}><Printer size={16}/> Print / Save PDF</button>
      <button onClick={close}><X size={16}/> Close</button>
    </div>
    {query.isLoading ? <div className="iq-message">Loading report evidence…</div> : <>
      {query.isError && <div className="iq-message">History unavailable. Showing the saved report evidence.</div>}
      {!c.incident ? <Page number={1} title={report.title} id={report.id}>
        <p>Generated {date(report.generatedAt)} IST · {c.incidentCount ?? 'N/A'} incidents</p>
        <table><thead><tr><th>Incident</th><th>Severity</th><th>Status</th></tr></thead><tbody>
          {c.incidents?.map((i:any) => <tr key={i.id}><td>{i.title}</td><td>{i.severity}</td><td>{i.status}</td></tr>)}
        </tbody></table>
      </Page> : <>
      <Page number={1} title={app} id={report.id}>
        <div className="iq-sub">Incident {inc.id ?? detail.incidentId} · {sourceName(source)}</div>
        <div className="iq-grid">
          <div>Severity<b className={inc.severity === 'critical' ? 'iq-red' : ''}>{inc.severity ?? 'N/A'}</b></div>
          <div>Current status<b>{inc.status ?? 'N/A'}</b></div>
          <div>{end ? 'Total duration' : 'Elapsed time'}<b>{duration(c.recovery?.durationMs ?? (stop-start))}</b></div>
        </div>
        <p>Detected <strong>{date(onset)} IST</strong> &nbsp; / &nbsp; Resolved <strong>{end ? date(end) + ' IST' : isOpen ? 'Pending' : 'N/A'}</strong></p>
        <h2>Executive summary</h2>
        <p>{app} recorded a {inc.severity || 'reported'} incident. {symptomsAtStart.length ? 'At detection, measured breaches included ' + symptomsAtStart.join(', ') + '.' : 'No threshold breach is recorded in the opening sample.'} {c.recovery ? 'Monitoring confirmed recovery and closed the incident automatically.' : end ? 'The incident was resolved.' : 'Recovery has not been confirmed.'}</p>
        <h2>Detection evidence</h2>
        <div className="iq-callout"><b>{detection}</b><p>Random Forest at detection · {mlResult} &nbsp; / &nbsp; Confidence {confidence}</p></div>
        <h2>Telemetry comparison</h2>
        <p>{sourceName(source)} · The during column shows the sample that opened the incident.</p>
        <table><thead><tr><th>Measurement</th><th>Before</th><th>During</th><th>After</th><th>Change¹</th></tr></thead>
          <tbody><tr><td>Time (IST)</td>{[before,c.during,after].map((r,i) => <td key={i}>{date(r?.createdAt,true)}</td>)}<td>—</td></tr>
            {metrics.map(([key,name,unit]) => <tr key={key}><td>{name}</td>{[before,c.during,after].map((r,i) => <td key={i}>{measure(r,key,unit)}</td>)}<td>{delta(before,c.during,key)}</td></tr>)}
            <tr><td>HTTP status</td>{[before,c.during,after].map((r,i) => <td key={i}>{r?.httpStatus ?? 'N/A'}</td>)}<td>—</td></tr>
          </tbody></table>
        <p className="iq-note">¹ Relative change from before to during. A zero baseline has no defined percentage change. N/A indicates missing or unsupported evidence.</p>
      </Page>
      <Page number={2} title="Telemetry trends" id={report.id}>
        <p>{sourceName(chartSource)} · {series.length} samples · Times in IST. The dashed marker indicates detection. Each chart uses its own scale.</p>
        {metrics.map(metric => <Chart key={metric[0]} rows={series} metric={metric} onset={start}/>)}
        <p className="iq-note">Values are measured at each point. Missing measurements and long collection gaps remain unconnected.</p>
      </Page>
      <Page number={3} title="Analysis and recovery" id={report.id}>
        <h2>Observed symptoms</h2>
        <p>{symptomsAtStart.join(' · ') || 'No measured breach at onset.'} See the timeline for subsequent readings from each source.</p>
        <h2>Suspected causes and corrective actions</h2>
        <p>These are hypotheses. Threshold crossings alone cannot establish the cause.</p>
        {actions.map(([cause,action]) => <div className="iq-action" key={cause}><strong>{cause}</strong><p>{action}</p></div>)}
        <h2>Preventive recommendations</h2>
        <ul>{actions.map(([cause,,prevention]) => <li key={cause}>{prevention}</li>)}</ul>
        <h2>Automatic recovery</h2>
        <div className="iq-callout">
          <p>{c.recovery ? 'Automatic resolution recorded at ' + date(end) + ' IST after ' + duration(c.recovery.durationMs) + '.' : end ? 'Resolution recorded. Automatic recovery evidence is unavailable.' : 'Monitoring continues. Each affected source must independently satisfy the recovery policy.'}</p>
          {!!recoveryChanges.length && <p>Opening to recovery · {recoveryChanges.join(' · ')}</p>}
          {required && <p>Required consecutive healthy readings per source · {required}</p>}
          {progress.map(([name,count]) => <p key={name}>{sourceName(name)} · {count} consecutive healthy readings{count > 0 && c.healthyBySource?.[name] ? ' as of ' + date(c.healthyBySource[name].createdAt) + ' IST' : ''}</p>)}
        </div>
      </Page>
      <Page number={4} title="Incident timeline" id={report.id}>
        <p>All timestamps in IST. {detail.recentOnly || query.isError ? 'History is limited to saved evidence and available recent samples.' : 'Includes all recorded samples in the incident window.'}</p>
        <table className="iq-events"><thead><tr><th>Timestamp</th><th>Source</th><th>Event and evidence</th></tr></thead><tbody>
          {before && <tr><td>{date(before.createdAt)}</td><td>{sourceName(source)}</td><td>Pre-incident reading #{before.id}</td></tr>}
          <tr><td>{date(onset)}</td><td>IncidentIQ</td><td>Incident opened · {detection}</td></tr>
          {!during.length && <tr><td colSpan={3}>No time-series measurements available for this interval.</td></tr>}
          {during.map(r => <tr key={r.id}><td>{date(r.createdAt)}</td><td>{sourceName(r.telemetrySource)}<br/>#{r.id}</td><td>
            {symptoms(r).join(' · ') || 'No measured threshold breach'}
            {r.httpStatus != null && Number(r.httpStatus) < 500 && ' · HTTP ' + r.httpStatus}
            {c.breachesBySource?.[r.telemetrySource]?.sample?.id === r.id && r.id !== c.during?.id &&
              ' · Last recorded anomaly for this source (' + (c.breachesBySource[r.telemetrySource].detectionSource || 'source unavailable') + ')'}
            {c.healthyBySource?.[r.telemetrySource]?.id === r.id && ' · Healthy reading recorded'}
          </td></tr>)}
          {end && <tr><td>{date(end)}</td><td>IncidentIQ</td><td>{c.recovery ? 'Automatically resolved' : 'Resolved'} · {duration(c.recovery?.durationMs ?? (stop-start))}</td></tr>}
        </tbody></table>
      </Page>
      </>}
    </>}
  </div>, document.body);
}

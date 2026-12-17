import { useLocation } from 'wouter';
import { Shield, ArrowLeft, BookOpen, Github, Globe, Activity, AlertTriangle } from 'lucide-react';

export function DocsPage() {
  const [, navigate] = useLocation();

  return (
    <div className="min-h-screen bg-[#0a0e1a] text-gray-200">
      <header className="border-b border-white/[0.06] bg-[#0d1117]/90 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-2.5 text-white font-semibold hover:opacity-90"
          >
            <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center">
              <Shield className="h-4 w-4 text-white" />
            </div>
            <span>IncidentIQ</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400 uppercase tracking-wider">Docs</span>
          </button>
          <button
            onClick={() => navigate('/')}
            className="text-xs text-gray-400 hover:text-white flex items-center gap-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-12 space-y-10">
        <div>
          <h1 className="text-3xl font-bold text-white tracking-tight flex items-center gap-3">
            <BookOpen className="h-7 w-7 text-cyan-400" />
            IncidentIQ Documentation
          </h1>
          <p className="text-gray-400 mt-2 text-sm">
            Technical guide for connecting GitHub and Vercel, configuring live application monitoring, and understanding automated ML anomaly detection.
          </p>
        </div>

        <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6 space-y-3">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Github className="h-5 w-5 text-cyan-400" /> 1. GitHub & Vercel Connection
          </h2>
          <p className="text-sm text-gray-300 leading-relaxed">
            Navigate to <strong>Repositories</strong> in the IncidentIQ dashboard and click <strong>Connect GitHub Account</strong> to authorize repository discovery via OAuth (or use an optional Personal Access Token). Once connected, click <strong>Connect Vercel</strong> to authorize read access to your Vercel projects and automatically match GitHub repositories to their production deployment URLs.
          </p>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6 space-y-3">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Globe className="h-5 w-5 text-cyan-400" /> 2. Uptime & Process Monitoring Setup
          </h2>
          <ul className="list-disc pl-5 text-sm text-gray-300 space-y-2">
            <li><strong>Uptime Monitoring:</strong> Select any tracked repository with a deployment URL and start monitoring. IncidentIQ polls the authorized HTTP/HTTPS endpoint every 30 seconds to record HTTP status, response latency, and availability.</li>
            <li><strong>Node.js Process Agent:</strong> For applications hosted on Node.js servers, generate an application-scoped API key (<code>x-incidentiq-key</code>) and attach the lightweight <code>incidentiq-agent</code> middleware to report real process CPU utilization, RSS memory usage, request rate, latency, and error rate.</li>
          </ul>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6 space-y-3">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Activity className="h-5 w-5 text-cyan-400" /> 3. Available Telemetry Metrics & Limitations
          </h2>
          <ul className="list-disc pl-5 text-sm text-gray-300 space-y-2">
            <li><strong>Uptime Checks:</strong> HTTP status code, response time (ms), and service availability (%).</li>
            <li><strong>Node.js Agent:</strong> Process CPU %, RSS memory %, request rate, average latency, and 5xx error rate.</li>
            <li><strong>Vercel Deployments:</strong> Deployment ready state, URL, and static vs. serverless function detection. Static sites do not execute serverless functions, so CPU and memory are reported as <code>N/A</code>.</li>
          </ul>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6 space-y-3">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-cyan-400" /> 4. Automated Anomaly Detection & Incidents
          </h2>
          <p className="text-sm text-gray-300 leading-relaxed">
            Incoming telemetry is persisted in PostgreSQL and evaluated by the IncidentIQ ML service. When an anomaly is detected, an incident is automatically created with severity derived from telemetry thresholds and model confidence, with duplicate prevention for ongoing open incidents.
          </p>
        </section>
      </main>
    </div>
  );
}

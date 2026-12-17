import { useLocation } from 'wouter';
import { Shield, ArrowLeft, Lock } from 'lucide-react';

export function PrivacyPolicyPage() {
  const [, navigate] = useLocation();

  return (
    <div className="min-h-screen bg-[#0a0e1a] text-gray-200">
      <header className="border-b border-white/[0.06] bg-[#0d1117]/90 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <button onClick={() => navigate('/')} className="flex items-center gap-2.5 text-white font-semibold">
            <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center">
              <Shield className="h-4 w-4 text-white" />
            </div>
            <span>IncidentIQ</span>
          </button>
          <button onClick={() => navigate('/')} className="text-xs text-gray-400 hover:text-white flex items-center gap-1.5">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-12 space-y-8">
        <div>
          <h1 className="text-3xl font-bold text-white flex items-center gap-3">
            <Lock className="h-7 w-7 text-cyan-400" />
            Privacy Policy
          </h1>
          <p className="text-xs text-gray-500 mt-2">Effective Date: December 10, 2026 • IncidentIQ Enterprise</p>
        </div>

        <section className="space-y-3 text-sm text-gray-300 leading-relaxed">
          <h2 className="text-base font-semibold text-white">1. Data Collection & Usage</h2>
          <p>
            IncidentIQ collects account details (username, email), connected repository metadata, deployment URLs, webhook delivery metadata, and application telemetry (HTTP status, response latency, availability, and optional process CPU/memory metrics) solely to provide monitoring and incident detection.
          </p>
        </section>

        <section className="space-y-3 text-sm text-gray-300 leading-relaxed">
          <h2 className="text-base font-semibold text-white">2. Encrypted OAuth Credential Storage</h2>
          <p>
            GitHub and Vercel OAuth access tokens and refresh tokens are encrypted at rest using AES-256-GCM before being stored in PostgreSQL. Tokens are never stored in browser localStorage and are never returned in frontend API responses.
          </p>
        </section>

        <section className="space-y-3 text-sm text-gray-300 leading-relaxed">
          <h2 className="text-base font-semibold text-white">3. Data Retention & Disconnection</h2>
          <p>
            You may disconnect your GitHub or Vercel integration at any time from the Repositories page. Disconnecting removes your stored OAuth credentials from the database and unlinks associated Vercel project metadata.
          </p>
        </section>

        <section className="space-y-3 text-sm text-gray-300 leading-relaxed">
          <h2 className="text-base font-semibold text-white">4. Contact</h2>
          <p>
            For privacy questions or data removal requests, contact the IncidentIQ administrator at <strong>https://incidentiq.jatinxkumar.xyz</strong>.
          </p>
        </section>
      </main>
    </div>
  );
}

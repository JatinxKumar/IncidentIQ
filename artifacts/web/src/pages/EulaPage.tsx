import { useLocation } from 'wouter';
import { Shield, ArrowLeft, FileText } from 'lucide-react';

export function EulaPage() {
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
            <FileText className="h-7 w-7 text-cyan-400" />
            End User License Agreement (EULA)
          </h1>
          <p className="text-xs text-gray-500 mt-2">Effective Date: December 10, 2026 • IncidentIQ Enterprise</p>
        </div>

        <section className="space-y-3 text-sm text-gray-300 leading-relaxed">
          <h2 className="text-base font-semibold text-white">1. Authorized Application Monitoring</h2>
          <p>
            You may only use IncidentIQ to monitor applications, repositories, and deployment URLs that you own or have explicit authorization to monitor. Unauthorized scanning, probing, or load testing of third-party infrastructure is strictly prohibited.
          </p>
        </section>

        <section className="space-y-3 text-sm text-gray-300 leading-relaxed">
          <h2 className="text-base font-semibold text-white">2. Acceptable Usage</h2>
          <p>
            You agree not to misuse IncidentIQ APIs, webhook endpoints, or monitoring agents to bypass security controls, transmit malicious payloads, or exceed reasonable polling intervals.
          </p>
        </section>

        <section className="space-y-3 text-sm text-gray-300 leading-relaxed">
          <h2 className="text-base font-semibold text-white">3. Service Limitations</h2>
          <p>
            IncidentIQ provides automated uptime checks, process telemetry ingestion, and machine-learning anomaly detection on an "as-is" basis. Availability of provider-specific metrics depends on your connected GitHub or Vercel account permissions and plan capabilities.
          </p>
        </section>

        <section className="space-y-3 text-sm text-gray-300 leading-relaxed">
          <h2 className="text-base font-semibold text-white">4. User Responsibilities</h2>
          <p>
            You are responsible for safeguarding your account credentials, application-scoped agent API keys, and OAuth authorizations, and for reviewing automated incident alerts before taking operational action.
          </p>
        </section>
      </main>
    </div>
  );
}

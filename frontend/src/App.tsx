import { useState, useEffect, useRef } from 'react';
import { GoogleLogin } from '@react-oauth/google';
import {
  Mail,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  Plus,
  Search,
  Clock,
  Upload,
  X,
  RefreshCw,
  Info
} from 'lucide-react';
import {
  getCurrentUser,
  setToken,
  loginWithGoogle,
  loginWithDeveloperBypass,
  scheduleEmails,
  getScheduledEmails,
  getSentEmails,
  User,
  EmailJob
} from './services/api.ts';

export default function App() {
  const [user, setUser] = useState<User | null>(getCurrentUser());
  const [tokenLoaded, setTokenLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<'scheduled' | 'sent'>('scheduled');
  const [scheduledJobs, setScheduledJobs] = useState<EmailJob[]>([]);
  const [sentJobs, setSentJobs] = useState<EmailJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  
  // Compose modal state
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [recipientInput, setRecipientInput] = useState('');
  const [recipientsList, setRecipientsList] = useState<string[]>([]);
  const [startTime, setStartTime] = useState('');
  const [delaySec, setDelaySec] = useState(2);
  const [hourlyLimit, setHourlyLimit] = useState(20);
  const [composeLoading, setComposeLoading] = useState(false);
  const [composeSuccess, setComposeSuccess] = useState<string | null>(null);
  const [composeError, setComposeError] = useState<string | null>(null);
  
  // Developer login state
  const [devEmail, setDevEmail] = useState('');
  const [showDevLogin, setShowDevLogin] = useState(false);

  // Search filter state
  const [searchQuery, setSearchQuery] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-refresh timer
  useEffect(() => {
    setTokenLoaded(true);
  }, []);

  useEffect(() => {
    if (user) {
      fetchJobs();
      const interval = setInterval(fetchJobs, 5000); // refresh every 5 seconds
      return () => clearInterval(interval);
    }
  }, [user]);

  const fetchJobs = async () => {
    try {
      setLoading(true);
      const [scheduled, sent] = await Promise.all([
        getScheduledEmails(),
        getSentEmails()
      ]);
      setScheduledJobs(scheduled);
      setSentJobs(sent);
      setErrorMsg(null);
    } catch (err: any) {
      console.error(err);
      setErrorMsg('Failed to sync scheduler status from backend.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSuccess = async (response: any) => {
    try {
      setErrorMsg(null);
      const data = await loginWithGoogle(response.credential);
      setUser(data.user);
    } catch (err: any) {
      setErrorMsg(err.message || 'Google Login failed.');
    }
  };

  const handleDevLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devEmail || !devEmail.includes('@')) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    try {
      setErrorMsg(null);
      const data = await loginWithDeveloperBypass(devEmail);
      setUser(data.user);
    } catch (err: any) {
      setErrorMsg(err.message || 'Developer bypass login failed.');
    }
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setScheduledJobs([]);
    setSentJobs([]);
  };

  // CSV Lead parser
  const handleCSVUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      if (!text) return;

      // Simple regex to detect emails in text/csv
      const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
      const foundEmails = text.match(emailRegex) || [];
      
      // Deduplicate
      const uniqueEmails = Array.from(new Set(foundEmails.map(e => e.toLowerCase())));
      
      if (uniqueEmails.length > 0) {
        setRecipientsList(prev => Array.from(new Set([...prev, ...uniqueEmails])));
        setComposeSuccess(`Parsed ${uniqueEmails.length} unique email address(es) from file.`);
        setComposeError(null);
      } else {
        setComposeError('No valid email addresses found in file.');
      }
    };
    reader.readAsText(file);
  };

  // Process text area recipients
  const handleAddManualRecipients = () => {
    if (!recipientInput.trim()) return;
    const emails = recipientInput
      .split(/[\s,;\n]+/)
      .map(e => e.trim().toLowerCase())
      .filter(e => /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(e));

    if (emails.length > 0) {
      setRecipientsList(prev => Array.from(new Set([...prev, ...emails])));
      setRecipientInput('');
      setComposeSuccess(`Added ${emails.length} email(s) manually.`);
      setComposeError(null);
    } else {
      setComposeError('No valid email format entered.');
    }
  };

  const handleRemoveRecipient = (indexToRemove: number) => {
    setRecipientsList(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setComposeError(null);
    setComposeSuccess(null);

    if (recipientsList.length === 0) {
      setComposeError('Please add at least one recipient email address.');
      return;
    }
    if (!subject.trim()) {
      setComposeError('Subject is required.');
      return;
    }
    if (!body.trim()) {
      setComposeError('Email body is required.');
      return;
    }

    try {
      setComposeLoading(true);
      const res = await scheduleEmails({
        subject,
        body,
        recipients: recipientsList,
        startTime: startTime || new Date().toISOString(),
        delaySec,
        hourlyLimit
      });

      setComposeSuccess(res.message);
      // Reset compose state
      setSubject('');
      setBody('');
      setRecipientsList([]);
      setRecipientInput('');
      
      // Close modal after delay
      setTimeout(() => {
        setIsComposeOpen(false);
        setComposeSuccess(null);
        fetchJobs();
      }, 2000);
    } catch (err: any) {
      setComposeError(err.message || 'Failed to schedule emails.');
    } finally {
      setComposeLoading(false);
    }
  };

  // Helper formats
  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleString();
  };

  // Search filter logic
  const filterJobs = (jobs: EmailJob[]) => {
    if (!searchQuery) return jobs;
    const query = searchQuery.toLowerCase();
    return jobs.filter(
      j =>
        j.recipient.toLowerCase().includes(query) ||
        j.subject.toLowerCase().includes(query) ||
        j.body.toLowerCase().includes(query)
    );
  };

  const activeJobs = activeTab === 'scheduled' ? filterJobs(scheduledJobs) : filterJobs(sentJobs);

  // Status badges
  const getStatusBadge = (status: EmailJob['status'], error: string | null) => {
    switch (status) {
      case 'PENDING':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
            <Clock className="w-3.5 h-3.5" /> Scheduled
          </span>
        );
      case 'PROCESSING':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 animate-pulse">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Processing
          </span>
        );
      case 'SENT':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5" /> Sent
          </span>
        );
      case 'DELAYED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-purple-50 text-purple-700 border border-purple-200" title="Delayed due to hourly rate limits. Will send next hour window.">
            <Clock className="w-3.5 h-3.5" /> Rate Limited
          </span>
        );
      case 'FAILED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200" title={error || 'Failed'}>
            <AlertTriangle className="w-3.5 h-3.5" /> Failed
          </span>
        );
      default:
        return null;
    }
  };

  if (!tokenLoaded) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <RefreshCw className="w-10 h-10 animate-spin text-brand-600" />
      </div>
    );
  }

  // --- LOGIN PAGE ---
  if (!user) {
    return (
      <div className="min-h-screen flex flex-col md:flex-row bg-[#0b0f19] text-white">
        {/* Left Side: Branding / Banner */}
        <div className="md:w-1/2 flex flex-col justify-between p-8 md:p-16 gradient-bg relative overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.15),transparent)] pointer-events-none"></div>
          
          <div className="flex items-center gap-2.5 z-10">
            <div className="bg-white/20 p-2 rounded-xl backdrop-blur-md">
              <Mail className="w-6 h-6 text-white" />
            </div>
            <span className="text-xl font-bold tracking-tight font-sans">ReachInbox<span className="text-white/70">.ai</span></span>
          </div>

          <div className="my-auto py-12 z-10">
            <h1 className="text-4xl md:text-5xl lg:text-6xl font-extrabold tracking-tight leading-tight text-white mb-6">
              AI-Driven Email <br />
              <span className="text-white/90 underline decoration-indigo-200 decoration-wavy">Job Scheduler</span>
            </h1>
            <p className="text-indigo-100 text-lg max-w-md font-light leading-relaxed">
              Stagger, rate-limit, and schedule thousands of high-intent marketing cold emails using persistent Redis-backed BullMQ queues.
            </p>
          </div>

          <div className="text-indigo-200 text-sm z-10 font-mono">
            ReachInbox Hiring Assignment © 2026
          </div>
        </div>

        {/* Right Side: Authentication Forms */}
        <div className="md:w-1/2 flex items-center justify-center p-8 bg-[#0b0f19]">
          <div className="w-full max-w-md space-y-8 glass-panel p-8 rounded-3xl border-slate-800 bg-slate-900/40">
            <div className="text-center">
              <h2 className="text-3xl font-extrabold tracking-tight text-white font-sans">
                Welcome back
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Log in to schedule and audit automated lead campaigns
              </p>
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2 p-4 text-sm rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20">
                <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="space-y-4">
              {/* Google OAuth Login */}
              <div className="flex justify-center w-full">
                <div className="w-full">
                  <GoogleLogin
                    onSuccess={handleGoogleSuccess}
                    onError={() => setErrorMsg('Google Sign-In was cancelled or failed.')}
                    useOneTap
                    shape="pill"
                    width="100%"
                    theme="filled_blue"
                  />
                </div>
              </div>

              <div className="relative flex py-3 items-center">
                <div className="flex-grow border-t border-slate-800"></div>
                <span className="flex-shrink mx-4 text-slate-500 text-xs uppercase font-mono">Or test locally</span>
                <div className="flex-grow border-t border-slate-800"></div>
              </div>

              {/* Developer Bypass Mode */}
              {!showDevLogin ? (
                <button
                  type="button"
                  onClick={() => setShowDevLogin(true)}
                  className="w-full py-3 px-4 rounded-full text-sm font-medium text-slate-300 bg-slate-800/80 hover:bg-slate-800 hover:text-white border border-slate-700 transition duration-150 text-center"
                >
                  Use Developer Bypass
                </button>
              ) : (
                <form onSubmit={handleDevLogin} className="space-y-4">
                  <div>
                    <label htmlFor="dev-email" className="block text-xs font-medium text-slate-400 uppercase tracking-wider mb-2">
                      Developer Email Address
                    </label>
                    <input
                      id="dev-email"
                      type="email"
                      required
                      placeholder="e.g. grading-intern@outboxlabs.com"
                      value={devEmail}
                      onChange={(e) => setDevEmail(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition"
                    />
                  </div>
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowDevLogin(false)}
                      className="w-1/3 py-2.5 px-4 rounded-xl text-sm font-medium text-slate-400 bg-slate-800 hover:bg-slate-700 transition"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      className="w-2/3 py-2.5 px-4 rounded-xl text-sm font-medium text-white gradient-bg hover:opacity-90 shadow-lg shadow-brand-500/20 transition"
                    >
                      Login Instantly
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div className="bg-slate-950/40 p-4 rounded-2xl border border-slate-800/60 text-xs text-slate-500 leading-relaxed flex gap-2.5">
              <Info className="w-5 h-5 flex-shrink-0 text-slate-400" />
              <span>
                To test Google Auth, configuration of Google credentials in `.env` is required. The **Developer Bypass** allows immediate access using mock JWT credentials.
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- DASHBOARD PAGE ---
  return (
    <div className="min-h-screen bg-[#fafbfd] flex">
      {/* Sidebar Navigation */}
      <aside className="w-64 bg-white border-r border-slate-100 flex flex-col justify-between hidden md:flex">
        <div>
          <div className="p-6 flex items-center gap-2.5 border-b border-slate-100">
            <div className="gradient-bg p-2 rounded-xl text-white shadow-md shadow-brand-500/20">
              <Mail className="w-5 h-5" />
            </div>
            <span className="font-bold text-lg tracking-tight font-sans">ReachInbox<span className="text-slate-400 font-normal">.ai</span></span>
          </div>

          <div className="p-4 space-y-1">
            <button
              onClick={() => setActiveTab('scheduled')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition ${
                activeTab === 'scheduled'
                  ? 'bg-brand-50 text-brand-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Clock className="w-4 h-4" />
              Scheduled Queue
              {scheduledJobs.length > 0 && (
                <span className="ml-auto bg-brand-200 text-brand-800 text-xs font-semibold px-2 py-0.5 rounded-full">
                  {scheduledJobs.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('sent')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition ${
                activeTab === 'sent'
                  ? 'bg-brand-50 text-brand-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              Sent & Audits
              {sentJobs.length > 0 && (
                <span className="ml-auto bg-slate-100 text-slate-600 text-xs font-semibold px-2 py-0.5 rounded-full">
                  {sentJobs.length}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="p-4 border-t border-slate-100">
          <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-slate-50 mb-3">
            {user.avatar ? (
              <img src={user.avatar} alt="Avatar" className="w-9 h-9 rounded-full bg-slate-200 border" />
            ) : (
              <div className="w-9 h-9 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center font-bold text-sm">
                {user.name.charAt(0)}
              </div>
            )}
            <div className="overflow-hidden min-w-0">
              <p className="text-sm font-semibold text-slate-800 truncate">{user.name}</p>
              <p className="text-xs text-slate-400 truncate">{user.email}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-xl text-sm font-medium text-rose-600 hover:bg-rose-50 transition border border-transparent hover:border-rose-100"
          >
            <LogOut className="w-4 h-4" /> Logout
          </button>
        </div>
      </aside>

      {/* Main Panel Content Area */}
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Top Header */}
        <header className="h-16 bg-white border-b border-slate-100 px-6 flex items-center justify-between z-10">
          <div className="flex items-center gap-4">
            <span className="md:hidden font-bold text-brand-600">ReachInbox</span>
            <div className="text-sm text-slate-400 font-medium hidden sm:flex items-center gap-2">
              Email Scheduler Dashboard
              {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin text-brand-500" />}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsComposeOpen(true)}
              className="flex items-center gap-2 py-2 px-4 rounded-full text-sm font-semibold text-white gradient-bg hover:opacity-90 shadow-md shadow-brand-500/10 transition"
            >
              <Plus className="w-4 h-4" /> Compose Campaign
            </button>

            {/* Mobile Profile View */}
            <div className="md:hidden flex items-center gap-2">
              <button
                onClick={handleLogout}
                className="p-2 text-rose-600 hover:bg-rose-50 rounded-full transition"
                title="Logout"
              >
                <LogOut className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>

        <div className="p-6 md:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* Dashboard Title & Mobile Tabs */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-slate-800 font-sans">
                {activeTab === 'scheduled' ? 'Scheduled Queue' : 'Sent & Audits'}
              </h1>
              <p className="text-sm text-slate-400 mt-1">
                Monitor and schedule automated email deliveries at scale.
              </p>
            </div>

            <div className="flex md:hidden border-b border-slate-200">
              <button
                onClick={() => setActiveTab('scheduled')}
                className={`py-2 px-4 text-sm font-medium border-b-2 transition ${
                  activeTab === 'scheduled'
                    ? 'border-brand-500 text-brand-600 font-semibold'
                    : 'border-transparent text-slate-500'
                }`}
              >
                Scheduled
              </button>
              <button
                onClick={() => setActiveTab('sent')}
                className={`py-2 px-4 text-sm font-medium border-b-2 transition ${
                  activeTab === 'sent'
                    ? 'border-brand-500 text-brand-600 font-semibold'
                    : 'border-transparent text-slate-500'
                }`}
              >
                Sent
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2.5 p-4 rounded-2xl bg-rose-50 text-rose-700 border border-rose-200">
              <AlertTriangle className="w-5 h-5" />
              <span className="text-sm font-medium">{errorMsg}</span>
            </div>
          )}

          {/* Metrics summary widgets */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-3xl border border-slate-100 flex items-center justify-between shadow-sm">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Scheduled Queue</span>
                <h3 className="text-3xl font-bold text-slate-800 mt-1">{scheduledJobs.length}</h3>
              </div>
              <div className="p-3.5 rounded-2xl bg-amber-50 text-amber-500">
                <Clock className="w-6 h-6" />
              </div>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-100 flex items-center justify-between shadow-sm">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Total Sent</span>
                <h3 className="text-3xl font-bold text-slate-800 mt-1">
                  {sentJobs.filter(j => j.status === 'SENT').length}
                </h3>
              </div>
              <div className="p-3.5 rounded-2xl bg-emerald-50 text-emerald-500">
                <CheckCircle2 className="w-6 h-6" />
              </div>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-100 flex items-center justify-between shadow-sm">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Total Failed</span>
                <h3 className="text-3xl font-bold text-slate-800 mt-1">
                  {sentJobs.filter(j => j.status === 'FAILED').length}
                </h3>
              </div>
              <div className="p-3.5 rounded-2xl bg-rose-50 text-rose-500">
                <AlertTriangle className="w-6 h-6" />
              </div>
            </div>
          </div>

          {/* Main audit lists */}
          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden flex flex-col">
            {/* Search filter row */}
            <div className="p-5 border-b border-slate-100 flex items-center gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search emails, subjects, contents..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-sm placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition"
                />
              </div>
            </div>

            {/* List tables */}
            <div className="overflow-x-auto">
              {activeJobs.length === 0 ? (
                <div className="py-20 flex flex-col items-center justify-center text-center">
                  <div className="w-16 h-16 rounded-3xl bg-slate-50 flex items-center justify-center text-slate-400 mb-4 border border-slate-100/60">
                    <Mail className="w-7 h-7" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-800">No matching emails found</h3>
                  <p className="text-sm text-slate-400 mt-1 max-w-xs px-4">
                    {searchQuery ? 'Adjust your search queries or compile a new scheduling campaign.' : 'Click "Compose Campaign" to upload a lead sheet and start schedule.'}
                  </p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-slate-50/50 text-slate-400 font-semibold text-xs border-b border-slate-100">
                      <th className="py-4 px-6">Recipient</th>
                      <th className="py-4 px-6">Subject</th>
                      <th className="py-4 px-6">Scheduled Time</th>
                      {activeTab === 'sent' && <th className="py-4 px-6">Sent Time</th>}
                      <th className="py-4 px-6">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                    {activeJobs.map((job) => (
                      <tr key={job.id} className="hover:bg-slate-50/30 transition">
                        <td className="py-4 px-6 font-medium text-slate-800">{job.recipient}</td>
                        <td className="py-4 px-6">
                          <p className="font-semibold text-slate-800 line-clamp-1">{job.subject}</p>
                          <p className="text-xs text-slate-400 line-clamp-1 mt-0.5">{job.body}</p>
                        </td>
                        <td className="py-4 px-6 text-slate-500 font-mono text-xs">{formatDate(job.scheduledAt)}</td>
                        {activeTab === 'sent' && (
                          <td className="py-4 px-6 text-slate-500 font-mono text-xs">
                            {job.sentAt ? formatDate(job.sentAt) : '-'}
                          </td>
                        )}
                        <td className="py-4 px-6">
                          {getStatusBadge(job.status, job.errorMessage)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* --- COMPOSE NEW EMAIL MODAL --- */}
      {isComposeOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-xl w-full max-w-3xl overflow-hidden border border-slate-100 my-8">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between gradient-bg text-white">
              <div>
                <h3 className="text-xl font-bold">Compose Campaign</h3>
                <p className="text-xs text-indigo-100 mt-0.5">Schedule staggered lead emails</p>
              </div>
              <button
                onClick={() => {
                  setIsComposeOpen(false);
                  setComposeSuccess(null);
                  setComposeError(null);
                }}
                className="p-1.5 hover:bg-white/10 rounded-full transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleScheduleSubmit} className="p-6 space-y-6">
              {composeError && (
                <div className="flex items-center gap-2 p-3 text-sm rounded-xl bg-rose-50 text-rose-700 border border-rose-200">
                  <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                  <span>{composeError}</span>
                </div>
              )}
              {composeSuccess && (
                <div className="flex items-center gap-2 p-3 text-sm rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
                  <span>{composeSuccess}</span>
                </div>
              )}

              {/* 1. RECIPIENTS UPLOADER / LIST */}
              <div className="space-y-3">
                <label className="block text-sm font-semibold text-slate-800">
                  Recipients List
                </label>
                
                {/* Drag-drop file parser */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div 
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-200 hover:border-brand-500 rounded-2xl p-5 text-center cursor-pointer transition flex flex-col items-center justify-center group"
                  >
                    <Upload className="w-7 h-7 text-slate-400 group-hover:text-brand-500 mb-2 transition" />
                    <span className="text-sm font-bold text-slate-800">Upload CSV / TXT Leads</span>
                    <span className="text-xs text-slate-400 mt-1">Parses all detected email addresses</span>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleCSVUpload}
                      accept=".csv,.txt"
                      className="hidden"
                    />
                  </div>

                  {/* Manual entry area */}
                  <div className="flex flex-col gap-2">
                    <textarea
                      placeholder="Or type emails separated by commas or lines... e.g. lead1@test.com, lead2@test.com"
                      value={recipientInput}
                      onChange={(e) => setRecipientInput(e.target.value)}
                      rows={3}
                      className="w-full p-3 border border-slate-200 rounded-2xl text-sm placeholder-slate-400 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 resize-none h-full"
                    />
                    <button
                      type="button"
                      onClick={handleAddManualRecipients}
                      className="py-1.5 px-3 rounded-xl bg-slate-800 text-white font-semibold text-xs hover:bg-slate-700 transition self-end"
                    >
                      Add Manually
                    </button>
                  </div>
                </div>

                {/* Parsed list count & tags */}
                {recipientsList.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                        Targets ({recipientsList.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setRecipientsList([])}
                        className="text-xs text-rose-500 hover:underline"
                      >
                        Clear all
                      </button>
                    </div>
                    
                    <div className="max-h-24 overflow-y-auto border border-slate-100 rounded-2xl p-3 bg-slate-50 flex flex-wrap gap-2">
                      {recipientsList.map((email, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 bg-white border border-slate-100 text-xs px-2.5 py-1 rounded-full text-slate-600 font-medium"
                        >
                          {email}
                          <button
                            type="button"
                            onClick={() => handleRemoveRecipient(idx)}
                            className="text-slate-400 hover:text-rose-500 rounded-full"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 2. SUBJECT & BODY */}
              <div className="grid grid-cols-1 gap-4">
                <div className="space-y-1">
                  <label htmlFor="subject" className="block text-sm font-semibold text-slate-800">
                    Subject Line
                  </label>
                  <input
                    id="subject"
                    type="text"
                    required
                    placeholder="Enter email subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full px-4 py-2.5 border border-slate-200 rounded-2xl text-sm placeholder-slate-400 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="body" className="block text-sm font-semibold text-slate-800">
                    Email Contents (HTML support)
                  </label>
                  <textarea
                    id="body"
                    required
                    rows={6}
                    placeholder="Write your email body here... (you can write HTML tags like <p>, <b>, <a> etc.)"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    className="w-full p-4 border border-slate-200 rounded-2xl text-sm placeholder-slate-400 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
                  />
                </div>
              </div>

              {/* 3. SCHEDULE CONTROLS */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 bg-slate-50 p-5 rounded-3xl border border-slate-100">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider">
                    Start Campaign
                  </label>
                  <input
                    type="datetime-local"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-brand-500"
                  />
                  <p className="text-[10px] text-slate-400">Leave blank to send immediately</p>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider flex justify-between">
                    <span>Stagger Delay</span>
                    <span className="text-brand-600 font-bold">{delaySec}s</span>
                  </label>
                  <input
                    type="range"
                    min="1"
                    max="60"
                    value={delaySec}
                    onChange={(e) => setDelaySec(parseInt(e.target.value, 10))}
                    className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-brand-600"
                  />
                  <p className="text-[10px] text-slate-400">Minimum spacing between email sends</p>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider flex justify-between">
                    <span>Hourly Rate Limit</span>
                    <span className="text-brand-600 font-bold">{hourlyLimit}/hr</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="5000"
                    value={hourlyLimit}
                    onChange={(e) => setHourlyLimit(parseInt(e.target.value, 10) || 1)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-brand-500"
                  />
                  <p className="text-[10px] text-slate-400">Jobs delayed to next hour if limit is hit</p>
                </div>
              </div>

              {/* FOOTER ACTIONS */}
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsComposeOpen(false)}
                  className="py-2.5 px-5 rounded-full text-sm font-semibold text-slate-600 hover:bg-slate-50 transition border border-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={composeLoading}
                  className="py-2.5 px-6 rounded-full text-sm font-bold text-white gradient-bg hover:opacity-90 transition disabled:opacity-50 flex items-center gap-2 shadow-lg shadow-brand-500/10"
                >
                  {composeLoading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" /> Scheduling...
                    </>
                  ) : (
                    <>
                      <Calendar className="w-4 h-4" /> Start Scheduling
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

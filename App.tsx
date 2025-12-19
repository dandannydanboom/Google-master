
import React, { useState, useEffect, useRef } from 'react';
import { GoogleSheetsService } from './services/googleSheetsService';
import { processSpreadsheetRequest } from './services/geminiService';
import SpreadsheetTable from './components/SpreadsheetTable';
import { SpreadsheetInfo, SheetData, ChatMessage, AIStep, SpreadsheetFile } from './types';

// The Google Identity Services (GIS) client
const SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';

const App: React.FC = () => {
  // Navigation State
  const [view, setView] = useState<'auth' | 'picker' | 'editor'>('auth');
  
  // Configuration State
  const [clientId, setClientId] = useState(localStorage.getItem('g_client_id') || '');
  const [token, setToken] = useState<string | null>(localStorage.getItem('g_token'));
  
  // Data State
  const [files, setFiles] = useState<SpreadsheetFile[]>([]);
  const [spreadsheet, setSpreadsheet] = useState<SpreadsheetInfo | null>(null);
  const [sheetData, setSheetData] = useState<SheetData | null>(null);
  
  // UI State
  const [loading, setLoading] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [aiStep, setAiStep] = useState<AIStep>(AIStep.IDLE);
  const [error, setError] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isGisReady, setIsGisReady] = useState(false);

  const tokenClient = useRef<any>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // 1. Load GIS Script and check for existing session
  useEffect(() => {
    const checkAuth = () => {
      const storedToken = localStorage.getItem('g_token');
      const storedClientId = localStorage.getItem('g_client_id');
      if (storedToken && storedClientId) {
        setToken(storedToken);
        setClientId(storedClientId);
        setView('picker');
      }
    };

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      setIsGisReady(true);
      checkAuth();
    };
    document.body.appendChild(script);
  }, []);

  // 2. Initialize tokenClient whenever clientId changes
  useEffect(() => {
    const google = (window as any).google;
    if (isGisReady && google?.accounts && clientId && clientId.includes('.apps.googleusercontent.com')) {
      try {
        tokenClient.current = google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: SCOPES,
          callback: (resp: any) => {
            if (resp.access_token) {
              setToken(resp.access_token);
              localStorage.setItem('g_token', resp.access_token);
              setView('picker');
              setError(null);
            }
          },
          error_callback: (err: any) => {
            setError(`Auth Error: ${err.message || 'Verification failed. Check your Client ID.'}`);
          }
        });
      } catch (e: any) {
        console.error("GIS Init Error", e);
      }
    }
  }, [isGisReady, clientId]);

  // 3. Auto-load files when switching to picker
  useEffect(() => {
    if (view === 'picker' && token) {
      loadFiles();
    }
  }, [view, token]);

  // 4. Scroll chat to bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, aiStep]);

  const loadFiles = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const service = new GoogleSheetsService(token);
      const list = await service.listSpreadsheets();
      setFiles(list);
    } catch (err: any) {
      setError(`Failed to load files: ${err.message}`);
      if (err.message.includes('401')) handleLogout();
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = () => {
    if (!clientId || !clientId.includes('.apps.googleusercontent.com')) {
      setError("Please enter a valid Google Client ID ending in .apps.googleusercontent.com");
      return;
    }
    localStorage.setItem('g_client_id', clientId);
    if (tokenClient.current) {
      tokenClient.current.requestAccessToken();
    } else {
      setError("Google Identity Service is not ready. Refresh and try again.");
    }
  };

  const handleLogout = () => {
    setToken(null);
    localStorage.removeItem('g_token');
    setView('auth');
    setSpreadsheet(null);
    setSheetData(null);
    setMessages([]);
    setError(null);
  };

  const selectSpreadsheet = async (file: SpreadsheetFile) => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const service = new GoogleSheetsService(token);
      const info = await service.getSpreadsheet(file.id);
      setSpreadsheet(info);
      const firstSheet = info.sheets[0].properties.title;
      const data = await service.getValues(file.id, `${firstSheet}!A1:Z100`);
      setSheetData(data);
      setView('editor');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handlePromptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || !spreadsheet || !token || !sheetData) return;

    const userMsg: ChatMessage = { role: 'user', content: prompt, timestamp: Date.now() };
    setMessages(prev => [...prev, userMsg]);
    setPrompt('');
    setAiStep(AIStep.THINKING);

    try {
      const activeSheet = spreadsheet.sheets[0].properties;
      const result = await processSpreadsheetRequest(prompt, sheetData, activeSheet.sheetId, activeSheet.title);

      setAiStep(AIStep.PLANNING_EDITS);
      
      const assistantMsg: ChatMessage = { 
        role: 'assistant', 
        content: result.explanation + (result.summary ? `\n\n**Data Summary:**\n${result.summary}` : ''),
        timestamp: Date.now(),
        pendingRequests: result.requests
      };
      setMessages(prev => [...prev, assistantMsg]);
    } catch (err: any) {
      setError(`AI Error: ${err.message}`);
    } finally {
      setAiStep(AIStep.IDLE);
    }
  };

  const applyAndSaveCopy = async (requests: any[]) => {
    if (!token || !spreadsheet) return;
    setAiStep(AIStep.APPLYING_EDITS);
    setLoading(true);
    try {
      const service = new GoogleSheetsService(token);
      const newName = `[Gemini Edit] ${spreadsheet.properties.title} (${new Date().toLocaleTimeString()})`;
      
      // Step 1: Create copy (Safety first, never touch original)
      const copy = await service.copySpreadsheet(spreadsheet.spreadsheetId, newName);
      
      // Step 2: Apply edits to copy
      await service.batchUpdate(copy.id, requests);
      
      // Step 3: Switch context to copy so user can see their work
      const info = await service.getSpreadsheet(copy.id);
      setSpreadsheet(info);
      const firstSheet = info.sheets[0].properties.title;
      const data = await service.getValues(copy.id, `${firstSheet}!A1:Z100`);
      setSheetData(data);
      
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: `✅ Successfully created a new copy: "${newName}". Your changes have been applied there. The original file is untouched.`,
        timestamp: Date.now()
      }]);
    } catch (err: any) {
      setError(`Save Error: ${err.message}`);
    } finally {
      setAiStep(AIStep.IDLE);
      setLoading(false);
    }
  };

  // --- RENDERING ---

  if (view === 'auth') {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6 relative overflow-hidden">
        {/* Background Decorative Elements */}
        <div className="absolute top-0 -left-20 w-80 h-80 bg-blue-600/20 rounded-full blur-[120px]"></div>
        <div className="absolute bottom-0 -right-20 w-80 h-80 bg-purple-600/20 rounded-full blur-[120px]"></div>

        <div className="max-w-md w-full bg-white/10 backdrop-blur-2xl rounded-[2.5rem] border border-white/10 shadow-2xl overflow-hidden p-10 relative z-10 animate-in fade-in zoom-in duration-700">
          <div className="text-center mb-10">
            <div className="inline-flex bg-gradient-to-tr from-blue-600 to-indigo-500 p-5 rounded-3xl shadow-2xl shadow-blue-500/20 mb-8 border border-white/20">
              <svg className="w-12 h-12 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z" />
              </svg>
            </div>
            <h1 className="text-4xl font-black text-white mb-3 tracking-tighter">Sheets Copilot</h1>
            <p className="text-slate-400 text-lg font-medium leading-tight">Intelligent automation for your Google Spreadsheets.</p>
          </div>

          <div className="space-y-8">
            <div className="space-y-3">
              <div className="flex justify-between items-center px-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em]">OAuth Client ID</label>
                <a href="https://console.cloud.google.com/apis/credentials" target="_blank" className="text-[10px] text-blue-400 hover:text-blue-300 transition-colors font-bold uppercase tracking-wider">Get ID →</a>
              </div>
              <input
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="Enter Client ID..."
                className="w-full bg-white/5 border border-white/10 rounded-2xl px-6 py-5 text-sm text-white focus:ring-4 focus:ring-blue-500/20 focus:border-blue-500/50 outline-none transition-all placeholder-slate-600"
              />
            </div>

            <button 
              onClick={handleLogin}
              className="group w-full bg-white text-slate-950 hover:bg-slate-100 px-4 py-5 rounded-2xl font-black text-lg transition-all shadow-xl active:scale-[0.97] flex items-center justify-center space-x-4"
            >
              <img src="https://www.google.com/favicon.ico" className="w-5 h-5" alt="G" />
              <span>Connect Workspace</span>
              <svg className="w-5 h-5 group-hover:translate-x-1 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
              </svg>
            </button>

            {error && (
              <div className="p-4 bg-red-500/10 text-red-400 text-xs font-bold rounded-2xl border border-red-500/20 animate-in shake duration-300">
                <div className="flex items-start space-x-3">
                  <span className="text-lg">⚠️</span>
                  <span>{error}</span>
                </div>
              </div>
            )}
            
            <p className="text-[10px] text-slate-500 text-center uppercase tracking-widest font-bold px-8 leading-relaxed">
              Your credentials are stored locally. Gemini will never access your data without your prompt.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (view === 'picker') {
    return (
      <div className="h-screen bg-slate-50 flex flex-col overflow-hidden">
        <header className="bg-white border-b border-slate-100 px-10 py-8 flex items-center justify-between">
          <div>
            <h2 className="text-3xl font-black text-slate-900 tracking-tight">Your Spreadsheets</h2>
            <p className="text-slate-400 text-sm font-bold uppercase tracking-widest mt-1">Select a file from Google Drive</p>
          </div>
          <div className="flex items-center space-x-6">
            <button onClick={loadFiles} className="p-3 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-full transition-all">
              <svg className={`w-6 h-6 ${loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </button>
            <button onClick={handleLogout} className="text-xs font-black text-slate-400 hover:text-red-500 uppercase tracking-[0.2em] transition-colors border-l pl-6 border-slate-200">Sign Out</button>
          </div>
        </header>

        <div className="flex-1 overflow-hidden flex flex-col p-10 max-w-6xl mx-auto w-full">
          <div className="relative mb-10 group">
            <div className="absolute inset-y-0 left-6 flex items-center pointer-events-none">
              <svg className="w-6 h-6 text-slate-300 group-focus-within:text-blue-500 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
            <input
              type="text"
              placeholder="Search your library..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-[2rem] pl-16 pr-8 py-6 text-xl font-medium shadow-sm focus:ring-8 focus:ring-blue-500/5 focus:border-blue-500 outline-none transition-all placeholder-slate-300"
            />
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-4">
            {loading && files.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-32 space-y-6">
                <div className="w-12 h-12 border-[5px] border-slate-100 border-t-blue-600 rounded-full animate-spin"></div>
                <p className="text-slate-400 font-black text-xs uppercase tracking-[0.3em]">Querying Drive</p>
              </div>
            ) : files.filter(f => f.name.toLowerCase().includes(searchQuery.toLowerCase())).length > 0 ? (
              files.filter(f => f.name.toLowerCase().includes(searchQuery.toLowerCase())).map((file, idx) => (
                <button
                  key={file.id}
                  onClick={() => selectSpreadsheet(file)}
                  className="w-full flex items-center p-7 bg-white border border-slate-200 rounded-[2.5rem] hover:border-blue-500 hover:shadow-2xl hover:shadow-blue-500/10 transition-all group text-left animate-in slide-in-from-bottom-4 duration-500"
                  style={{ animationDelay: `${idx * 50}ms` }}
                >
                  <div className="bg-emerald-50 text-emerald-600 p-5 rounded-3xl mr-8 group-hover:bg-blue-600 group-hover:text-white transition-all transform group-hover:scale-110">
                    <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM9 17H7v-2h2v2zm0-4H7v-2h2v2zm0-4H7V7h2v2zm4 8h-2v-2h2v2zm0-4h-2v-2h2v2zm0-4h-2V7h2v2zm4 8h-2v-2h2v2zm0-4h-2v-2h2v2zm0-4h-2V7h2v2z"/>
                    </svg>
                  </div>
                  <div className="flex-1">
                    <h3 className="font-black text-slate-800 text-xl tracking-tight mb-1">{file.name}</h3>
                    <div className="flex items-center space-x-3 text-slate-400 text-xs font-bold uppercase tracking-widest">
                      <span>{new Date(file.modifiedTime).toLocaleDateString()}</span>
                      <span className="w-1 h-1 bg-slate-300 rounded-full"></span>
                      <span>Google Sheet</span>
                    </div>
                  </div>
                  <div className="bg-slate-50 p-4 rounded-2xl text-slate-300 group-hover:text-blue-600 group-hover:bg-blue-50 transition-all">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M9 5l7 7-7 7" />
                    </svg>
                  </div>
                </button>
              ))
            ) : (
              <div className="text-center py-32">
                <div className="bg-slate-100 w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-6 text-slate-300">
                  <svg className="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                </div>
                <h3 className="text-slate-400 font-black text-lg uppercase tracking-widest">No matching results</h3>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-slate-50 flex overflow-hidden font-inter">
      {/* Sidebar Workspace Context */}
      <aside className={`bg-slate-950 text-white transition-all duration-500 flex flex-col z-40 ${isSidebarOpen ? 'w-80' : 'w-0 overflow-hidden'}`}>
        <div className="p-8 flex flex-col h-full min-w-[20rem]">
          <div className="flex items-center space-x-4 mb-14">
            <div className="bg-blue-600 p-2.5 rounded-2xl shadow-xl shadow-blue-600/20">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
              </svg>
            </div>
            <span className="font-black text-2xl tracking-tighter">Copilot</span>
          </div>

          <div className="flex-1 space-y-8 overflow-y-auto custom-scrollbar pr-2">
            <div className="space-y-4">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em]">Context</label>
              <button 
                onClick={() => setView('picker')}
                className="w-full group flex items-center space-x-4 p-5 rounded-[1.5rem] bg-white/5 hover:bg-white/10 transition-all border border-white/5 hover:border-white/10"
              >
                <div className="p-2 bg-slate-800 rounded-lg group-hover:bg-blue-600 transition-colors">
                  <svg className="w-5 h-5 text-slate-400 group-hover:text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                  </svg>
                </div>
                <span className="font-bold text-sm text-slate-300">Change File</span>
              </button>
            </div>

            {spreadsheet && (
              <div className="p-6 bg-white/5 rounded-[2rem] border border-white/5 space-y-3 relative overflow-hidden group">
                <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                  <svg className="w-12 h-12" fill="currentColor" viewBox="0 0 24 24"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z" /></svg>
                </div>
                <h4 className="text-[10px] font-black text-slate-600 uppercase tracking-widest">Active File</h4>
                <p className="text-base font-bold text-white leading-tight">{spreadsheet.properties.title}</p>
                <div className="flex items-center space-x-2">
                  <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse"></span>
                  <span className="text-[10px] text-emerald-500 font-black uppercase tracking-widest">Connected</span>
                </div>
              </div>
            )}

            <div className="p-6 bg-blue-600/10 rounded-[2rem] border border-blue-500/20">
              <h4 className="text-[10px] font-black text-blue-500 uppercase tracking-widest mb-3">Safety Protocol</h4>
              <p className="text-[11px] text-slate-400 font-medium leading-relaxed">
                We never modify your original file. All applied changes create a <span className="text-white font-bold">new timestamped copy</span> in your Drive.
              </p>
            </div>
          </div>

          <button onClick={handleLogout} className="mt-auto pt-8 border-t border-white/5 text-slate-500 hover:text-white transition-all text-xs font-black uppercase tracking-[0.2em] flex items-center space-x-3">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M17 16l4-4m0 0l-4-4m4 4H7" />
            </svg>
            <span>Disconnect</span>
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <main className="flex-1 flex flex-col relative overflow-hidden bg-white">
        <header className="h-24 border-b border-slate-100 flex items-center px-10 justify-between bg-white/50 backdrop-blur-3xl z-30">
          <div className="flex items-center space-x-6">
            <button onClick={() => setIsSidebarOpen(!isSidebarOpen)} className="p-3 text-slate-400 hover:bg-slate-100 rounded-2xl transition-all active:scale-95 shadow-sm">
              <svg className={`w-6 h-6 transition-transform duration-500 ${isSidebarOpen ? '' : 'rotate-180'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div>
              <h1 className="font-black text-2xl text-slate-900 tracking-tight truncate max-w-xl">{spreadsheet?.properties.title}</h1>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em] mt-0.5">Live Preview Mode</p>
            </div>
          </div>
          
          <div className="flex items-center space-x-4">
            {error && (
              <div className="px-5 py-2.5 bg-red-50 text-red-600 text-[10px] font-black rounded-full border border-red-100 uppercase tracking-widest animate-in zoom-in">
                {error}
              </div>
            )}
            {spreadsheet && (
              <div className="px-5 py-2.5 bg-emerald-50 text-emerald-600 text-[10px] font-black rounded-full border border-emerald-100 uppercase tracking-[0.2em] flex items-center">
                <span className="w-2 h-2 bg-emerald-500 rounded-full mr-3 animate-pulse"></span> READ ONLY ORIGIN
              </div>
            )}
          </div>
        </header>

        <div className="flex-1 flex overflow-hidden">
          {/* Main Grid Area */}
          <div className="flex-1 p-10 overflow-hidden flex flex-col bg-slate-50/80">
            <div className="flex-1 rounded-[2.5rem] overflow-hidden shadow-2xl shadow-slate-200/50 bg-white border border-slate-200/50">
              <SpreadsheetTable data={sheetData} loading={loading} />
            </div>
          </div>

          {/* AI Sidecar Interface */}
          <div className="w-[480px] border-l border-slate-100 bg-white flex flex-col shadow-2xl">
            <div className="flex-1 overflow-y-auto p-10 space-y-8 custom-scrollbar">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-8 animate-in fade-in duration-1000">
                  <div className="w-24 h-24 bg-gradient-to-tr from-blue-50 to-indigo-50 text-blue-600 rounded-[2.5rem] flex items-center justify-center shadow-inner relative">
                    <svg className="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                    <div className="absolute -top-1 -right-1 w-5 h-5 bg-blue-500 rounded-full animate-ping"></div>
                  </div>
                  <div>
                    <h3 className="font-black text-slate-900 text-2xl tracking-tighter mb-3">Ask Copilot</h3>
                    <p className="text-sm text-slate-400 font-bold uppercase tracking-widest leading-relaxed">
                      Transform data with English prompts. Try "Bold headers" or "Summarize Column C".
                    </p>
                  </div>
                </div>
              ) : (
                messages.map((m, i) => (
                  <div key={i} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} animate-in slide-in-from-bottom-6 duration-500`}>
                    <div className={`max-w-[95%] p-7 text-[15px] leading-relaxed font-medium ${
                      m.role === 'user' 
                        ? 'bg-slate-900 text-white rounded-[2rem] rounded-tr-none shadow-2xl shadow-slate-900/20' 
                        : 'bg-slate-100 text-slate-800 rounded-[2rem] rounded-tl-none border border-slate-200/50'
                    }`}>
                      <p className="whitespace-pre-wrap">{m.content}</p>
                      {m.role === 'assistant' && m.pendingRequests && (
                        <div className="mt-8 pt-8 border-t border-slate-300/30">
                          <button
                            onClick={() => applyAndSaveCopy(m.pendingRequests!)}
                            className="w-full bg-blue-600 hover:bg-blue-700 text-white py-5 rounded-2xl font-black text-sm transition-all shadow-xl shadow-blue-600/20 active:scale-95 flex items-center justify-center space-x-3"
                          >
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                            <span className="uppercase tracking-widest">Apply to New Copy</span>
                          </button>
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] font-black text-slate-300 mt-3 uppercase tracking-widest">{m.role} • {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                ))
              )}
              {aiStep !== AIStep.IDLE && (
                <div className="flex justify-start">
                  <div className="bg-slate-50 border border-slate-200/50 p-6 rounded-[2rem] rounded-tl-none flex items-center space-x-5">
                    <div className="flex space-x-2">
                      <div className="w-2 h-2 bg-blue-600 rounded-full animate-bounce" style={{animationDelay: '0ms'}}></div>
                      <div className="w-2 h-2 bg-blue-600 rounded-full animate-bounce" style={{animationDelay: '150ms'}}></div>
                      <div className="w-2 h-2 bg-blue-600 rounded-full animate-bounce" style={{animationDelay: '300ms'}}></div>
                    </div>
                    <span className="text-[10px] font-black text-blue-600 uppercase tracking-[0.3em]">{aiStep.replace('_', ' ')}</span>
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Prompt Input Container */}
            <div className="p-10 border-t border-slate-50 bg-slate-50/30">
              <form onSubmit={handlePromptSubmit} className="relative group">
                <div className="absolute -inset-1 bg-gradient-to-tr from-blue-600 to-indigo-500 rounded-[2.5rem] blur opacity-10 group-focus-within:opacity-25 transition-opacity duration-500"></div>
                <div className="relative">
                  <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handlePromptSubmit(e); } }}
                    disabled={!spreadsheet || aiStep !== AIStep.IDLE}
                    placeholder={spreadsheet ? "Describe your automation..." : "Select a spreadsheet first..."}
                    rows={2}
                    className="w-full bg-white border border-slate-200 rounded-[2.5rem] px-8 py-7 pr-20 text-base font-semibold shadow-sm focus:ring-4 focus:ring-blue-500/5 focus:border-blue-500 outline-none transition-all disabled:opacity-50 resize-none placeholder-slate-300"
                  />
                  <button
                    type="submit"
                    disabled={!prompt.trim() || aiStep !== AIStep.IDLE}
                    className="absolute right-4 bottom-4 p-4 bg-slate-900 text-white rounded-[1.8rem] hover:bg-black transition-all disabled:opacity-50 shadow-2xl active:scale-90"
                  >
                    <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 10l7-7m0 0l7 7m-7-7v18" />
                    </svg>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default App;

"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, BarChart3, CalendarDays, Camera, Check,
  ChevronDown, CircleHelp, Clock3, Crosshair, FileImage, Filter, LayoutDashboard,
  LockKeyhole, LogOut, Menu, Plus, Search, Settings2, ShieldCheck, Target, TrendingUp,
  Upload, Wallet, X
} from "lucide-react";
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis
} from "recharts";
import { supabase } from "@/lib/supabase";

type Trade = {
  id: string; instrument: string; direction: "buy"|"sell"; setup: string;
  result: "win"|"loss"|"breakeven"|"open"; pnl: number; pnl_usd: number;
  risk_percent: number|null; reward_risk: number|null; entry_price: number|null;
  exit_price: number|null; opened_at: string; closed_at: string|null; notes: string;
  screenshots: string[]; account_id: string|null; session: string|null; screenshotUrls?: string[];
};
type Account = { id:string; name:string; firm:string; account_type:string; balance:number; currency:string; phase:string; daily_loss_limit:number; max_loss_limit:number; profit_target:number; created_at:string };
type Tab = "overview"|"journal"|"accounts"|"analytics"|"settings";
const fmt = (n:number, currency="USD") => new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:2}).format(Number(n)||0);
const day = () => new Date().toISOString().slice(0,10);
const emptyTrade = { instrument:"XAUUSD",direction:"buy" as const,setup:"SMC + Trendline",result:"open" as const,pnl:"",risk_percent:"1",reward_risk:"",entry_price:"",exit_price:"",opened_at:new Date().toISOString().slice(0,16),notes:"",session:"London",account_id:"" };

export default function Home() {
  const [session,setSession] = useState<any>(null);
  const [authReady,setAuthReady] = useState(false);
  const [authMode,setAuthMode] = useState<"login"|"signup">("login");
  const [email,setEmail] = useState("");
  const [password,setPassword] = useState("");
  const [authError,setAuthError] = useState("");
  const [tab,setTab] = useState<Tab>("overview");
  const [trades,setTrades] = useState<Trade[]>([]);
  const [accounts,setAccounts] = useState<Account[]>([]);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState("");
  const [toast,setToast] = useState("");
  const [showTrade,setShowTrade] = useState(false);
  const [showAccount,setShowAccount] = useState(false);
  const [draft,setDraft] = useState(emptyTrade);
  const [files,setFiles] = useState<File[]>([]);
  const [query,setQuery] = useState("");
  const [filter,setFilter] = useState("all");
  const [mobileNav,setMobileNav] = useState(false);
  const [accountDraft,setAccountDraft] = useState({name:"",firm:"",account_type:"Challenge",balance:"5000",currency:"USD",phase:"Phase 1",daily_loss_limit:"5",max_loss_limit:"10",profit_target:"8"});
  const [saving,setSaving] = useState(false);

  useEffect(()=>{
    supabase.auth.getSession().then(({data})=>{setSession(data.session);setAuthReady(true);});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>setSession(next));
    return ()=>subscription.unsubscribe();
  },[]);

  async function load() {
    if(!session?.user?.id) return;
    setLoading(true);setError("");
    try {
      const [tr,ac]=await Promise.all([
        supabase.from("trades").select("*").order("opened_at",{ascending:false}).limit(500),
        supabase.from("trading_accounts").select("*").order("created_at",{ascending:false})
      ]);
      if(tr.error) throw tr.error;
      if(ac.error) throw ac.error;
      const rows=(tr.data||[]) as Trade[];
      const hydrated=await Promise.all(rows.map(async t=>{
        const urls=await Promise.all((t.screenshots||[]).map(async path=>{
          const {data,error}=await supabase.storage.from("trade-journal").createSignedUrl(path,1800);
          return error ? "" : data?.signedUrl||"";
        }));
        return {...t,screenshotUrls:urls.filter(Boolean)};
      }));
      setTrades(hydrated);setAccounts((ac.data||[]) as Account[]);
    } catch(e:any) { setError(e?.message||"Could not load your journal."); }
    finally {setLoading(false);}
  }
  useEffect(()=>{if(session?.user?.id) void load();},[session?.user?.id]);

  async function authenticate(e:FormEvent) {
    e.preventDefault();setAuthError("");setSaving(true);
    try {
      const result=authMode==="login"
        ? await supabase.auth.signInWithPassword({email:email.trim(),password})
        : await supabase.auth.signUp({email:email.trim(),password});
      if(result.error) throw result.error;
      if(authMode==="signup"&&!result.data.session) setAuthError("Check your email to confirm your account, then sign in.");
    } catch(e:any){setAuthError(e?.message||"Authentication failed.");}
    finally{setSaving(false);}
  }

  async function saveTrade(e:FormEvent) {
    e.preventDefault();if(!session?.user?.id)return;
    setSaving(true);setError("");
    try{
      const payload={
        user_id:session.user.id,instrument:draft.instrument.trim().toUpperCase(),direction:draft.direction,
        setup:draft.setup,result:draft.result,pnl:Number(draft.pnl||0),currency:"USD",pnl_usd:Number(draft.pnl||0),
        risk_percent:draft.risk_percent===""?null:Number(draft.risk_percent),
        reward_risk:draft.reward_risk===""?null:Number(draft.reward_risk),
        entry_price:draft.entry_price===""?null:Number(draft.entry_price),
        exit_price:draft.exit_price===""?null:Number(draft.exit_price),
        opened_at:new Date(draft.opened_at).toISOString(),closed_at:draft.result==="open"?null:new Date().toISOString(),
        notes:draft.notes,session:draft.session,account_id:draft.account_id||null
      };
      const {data,error}=await supabase.from("trades").insert(payload).select("*").single();
      if(error)throw error;
      const paths:string[]=[];
      for(const file of files){
        const ext=file.name.split(".").pop()?.toLowerCase()||"jpg";
        const path=session.user.id+"/"+data.id+"/"+crypto.randomUUID()+"."+ext;
        const up=await supabase.storage.from("trade-journal").upload(path,file,{upsert:false,contentType:file.type});
        if(up.error)throw up.error;
        paths.push(path);
      }
      if(paths.length){
        const upd=await supabase.from("trades").update({screenshots:paths}).eq("id",data.id);
        if(upd.error)throw upd.error;
      }
      setShowTrade(false);setDraft(emptyTrade);setFiles([]);setToast("Trade saved");await load();
    }catch(e:any){setError(e?.message||"Could not save trade.");}
    finally{setSaving(false);}
  }

  async function saveAccount(e:FormEvent){
    e.preventDefault();if(!session?.user?.id)return;
    setSaving(true);setError("");
    try{
      const payload={user_id:session.user.id,name:accountDraft.name,firm:accountDraft.firm,account_type:accountDraft.account_type,balance:Number(accountDraft.balance),currency:accountDraft.currency,phase:accountDraft.phase,daily_loss_limit:Number(accountDraft.daily_loss_limit),max_loss_limit:Number(accountDraft.max_loss_limit),profit_target:Number(accountDraft.profit_target)};
      const {error}=await supabase.from("trading_accounts").insert(payload);
      if(error)throw error;
      setShowAccount(false);setAccountDraft({name:"",firm:"",account_type:"Challenge",balance:"5000",currency:"USD",phase:"Phase 1",daily_loss_limit:"5",max_loss_limit:"10",profit_target:"8"});
      setToast("Account added");await load();
    }catch(e:any){setError(e?.message||"Could not save account.");}
    finally{setSaving(false);}
  }

  async function removeTrade(t:Trade){
    if(!confirm("Delete this trade and its private screenshots?"))return;
    setError("");
    try{
      if(t.screenshots?.length){const {error}=await supabase.storage.from("trade-journal").remove(t.screenshots);if(error)throw error;}
      const {error}=await supabase.from("trades").delete().eq("id",t.id);if(error)throw error;
      await load();
    }catch(e:any){setError(e?.message||"Could not delete trade.");}
  }

  const closed=trades.filter(t=>t.result!=="open");
  const wins=closed.filter(t=>t.result==="win");
  const losses=closed.filter(t=>t.result==="loss");
  const net=closed.reduce((s,t)=>s+Number(t.pnl_usd||0),0);
  const winRate=closed.length?Math.round(wins.length/closed.length*100):0;
  const avgRR=closed.filter(t=>t.reward_risk!==null).length?closed.reduce((s,t)=>s+Number(t.reward_risk||0),0)/closed.filter(t=>t.reward_risk!==null).length:0;
  const filtered=useMemo(()=>trades.filter(t=>(filter==="all"||t.result===filter)&&(!query||t.instrument.toLowerCase().includes(query.toLowerCase())||t.setup.toLowerCase().includes(query.toLowerCase()))),[trades,filter,query]);
  const chart=useMemo(()=>{
    const groups=new Map<string,number>();
    [...closed].reverse().forEach(t=>{const key=new Date(t.closed_at||t.opened_at).toLocaleDateString("en-US",{month:"short",day:"numeric"});groups.set(key,(groups.get(key)||0)+Number(t.pnl_usd||0));});
    let running=0;return Array.from(groups.entries()).map(([date,pnl])=>{running+=pnl;return {date,pnl,equity:running};});
  },[closed]);

  if(!authReady)return <div className="loading-screen"><div className="loader-mark"><Activity size={20}/></div><span>INITIALIZING PRIVATE JOURNAL</span></div>;
  if(!session)return <main className="auth-screen"><div className="auth-art"><div className="auth-orbit orbit-a"/><div className="auth-orbit orbit-b"/><div className="auth-grid"/><div className="auth-brand"><div className="brand-icon"><Activity size={21}/></div><span>EDGE<span className="brand-dot">.</span>LOG</span></div><div className="auth-copy"><span className="eyebrow">PERSONAL TRADING INTELLIGENCE</span><h1>Trade with<br/><em>intention.</em></h1><p>A private workspace for disciplined execution, clean records, and measurable progress.</p><div className="auth-proof"><ShieldCheck size={15}/> PRIVATE BY DESIGN <span/> ENCRYPTED SESSION</div></div><div className="auth-watermark">01 / EXECUTION</div></div><div className="auth-panel"><div className="auth-panel-top"><span className="eyebrow">SECURE ACCESS</span><LockKeyhole size={18}/></div><h2>{authMode==="login"?"Welcome back.":"Create your private account."}</h2><p>{authMode==="login"?"Sign in to open your trading workspace.":"Your account will be the only account allowed to use this journal."}</p><form onSubmit={authenticate} className="auth-form"><label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" required autoComplete="email"/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" minLength={8} required autoComplete={authMode==="login"?"current-password":"new-password"}/></label>{authError&&<div className="inline-error">{authError}</div>}<button className="primary-btn wide" disabled={saving}>{saving?"PLEASE WAIT":authMode==="login"?"SIGN IN":"CREATE ACCOUNT"}<ArrowUpRight size={15}/></button></form><div className="auth-switch">{authMode==="login"?"New here?":"Already registered?"}<button onClick={()=>{setAuthMode(authMode==="login"?"signup":"login");setAuthError("");}}>{authMode==="login"?"Create account":"Sign in"}</button></div><div className="auth-foot"><ShieldCheck size={13}/> Your trading data is private to your account.</div></div></main>;

  const navItems:[Tab,string,any][]=[["overview","Overview",LayoutDashboard],["journal","Trade journal",Activity],["accounts","Accounts",Wallet],["analytics","Analytics",BarChart3],["settings","Settings",Settings2]];
  return <div className="app-shell">
    {mobileNav&&<button className="mobile-backdrop" onClick={()=>setMobileNav(false)} aria-label="Close navigation"/>}
    <aside className={"sidebar "+(mobileNav?"sidebar-open":"")}><div className="brand"><div className="brand-icon"><Activity size={19}/></div><div><strong>EDGE<span className="brand-dot">.</span>LOG</strong><small>TRADING WORKSPACE</small></div><button className="mobile-close" onClick={()=>setMobileNav(false)}><X size={17}/></button></div><div className="side-label">WORKSPACE</div><nav>{navItems.map(([id,label,Icon])=><button key={id} className={"nav-link "+(tab===id?"active":"")} onClick={()=>{setTab(id);setMobileNav(false);}}><Icon size={17}/>{label}{id==="journal"&&<span className="nav-count">{trades.length}</span>}</button>)}</nav><div className="sidebar-bottom"><div className="privacy-card"><ShieldCheck size={17}/><div><b>Private workspace</b><small>Only your account can access this data.</small></div></div><button className="signout-btn" onClick={()=>supabase.auth.signOut()}><LogOut size={16}/> Sign out</button><div className="sidebar-user"><div className="avatar">{(session.user.email||"U")[0].toUpperCase()}</div><div><b>{session.user.email}</b><small>OWNER ACCOUNT</small></div></div></div></aside>
    <main className="main-content">
      <header className="topbar"><div className="top-left"><button className="mobile-menu" onClick={()=>setMobileNav(true)}><Menu size={19}/></button><div><div className="breadcrumb">WORKSPACE <span>/</span> {tab.toUpperCase()}</div><h1>{({overview:"Overview",journal:"Trade journal",accounts:"Trading accounts",analytics:"Performance analytics",settings:"Settings"})[tab]}</h1></div></div><div className="top-actions"><div className="live-status"><span/> PRIVATE SESSION</div><div className="top-date"><CalendarDays size={14}/>{new Date().toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"})}</div><button className="icon-btn" onClick={()=>setShowTrade(true)} title="Log trade"><Plus size={18}/></button></div></header>
      {error&&<div className="error-banner"><CircleHelp size={15}/>{error}<button onClick={()=>setError("")}><X size={15}/></button></div>}
      {loading&&<div className="loading-line"><span/></div>}
      {tab==="overview"&&<><section className="welcome-row"><div><div className="eyebrow">YOUR EDGE, MEASURED</div><h2>Execution overview</h2><p>Review your process. Let the numbers speak.</p></div><button className="primary-btn" onClick={()=>setShowTrade(true)}><Plus size={16}/> LOG A TRADE</button></section><section className="metric-grid"><Metric label="NET P&L" value={fmt(net)} icon={net>=0?ArrowUpRight:ArrowDownRight} tone={net>=0?"positive":"negative"} sub={closed.length+" closed trades"}/><Metric label="WIN RATE" value={winRate+"%"} icon={Target} tone="neutral" sub={wins.length+" wins · "+losses.length+" losses"}/><Metric label="TOTAL TRADES" value={String(trades.length)} icon={Activity} tone="neutral" sub={trades.filter(t=>t.result==="open").length+" currently open"}/><Metric label="AVERAGE R:R" value={avgRR?avgRR.toFixed(2)+"R":"—"} icon={Crosshair} tone="neutral" sub="Recorded reward / risk"/></section><section className="content-grid"><div className="panel performance-panel"><div className="panel-heading"><div><span className="eyebrow">PERFORMANCE</span><h3>Equity progression</h3></div><span className="panel-meta">CUMULATIVE P&L · USD</span></div>{chart.length?<div className="chart-area"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chart}><defs><linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#d9ad51" stopOpacity={.26}/><stop offset="95%" stopColor="#d9ad51" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false}/><XAxis dataKey="date" tick={{fill:"#7d8796",fontSize:10}} axisLine={false} tickLine={false}/><YAxis tick={{fill:"#7d8796",fontSize:10}} axisLine={false} tickLine={false} width={44}/><Tooltip contentStyle={{background:"#171d27",border:"1px solid #2b3442",borderRadius:10,color:"#fff"}} formatter={(v:any)=>fmt(Number(v))}/><Area type="monotone" dataKey="equity" stroke="#d9ad51" strokeWidth={2.3} fill="url(#equityFill)" activeDot={{r:4,fill:"#e5bd68"}}/></AreaChart></ResponsiveContainer></div>:<EmptyState title="No performance data yet" copy="Log your first closed trade to start building your equity curve."/>}</div><div className="panel discipline-panel"><div className="panel-heading"><div><span className="eyebrow">DISCIPLINE</span><h3>Trading snapshot</h3></div><ShieldCheck size={18}/></div><div className="discipline-stat"><div><span>Profit factor</span><b>{losses.length&&wins.length?Math.abs(wins.reduce((s,t)=>s+t.pnl_usd,0)/Math.min(-.00001,losses.reduce((s,t)=>s+t.pnl_usd,0))).toFixed(2):"—"}</b></div><div><span>Average win</span><b className="positive">{wins.length?fmt(wins.reduce((s,t)=>s+t.pnl_usd,0)/wins.length):"—"}</b></div><div><span>Average loss</span><b className="negative">{losses.length?fmt(losses.reduce((s,t)=>s+t.pnl_usd,0)/losses.length):"—"}</b></div><div><span>Open positions</span><b>{trades.filter(t=>t.result==="open").length}</b></div></div><div className="discipline-note"><Activity size={15}/><span>Consistency comes from following the plan, not forcing a result.</span></div></div></section><section className="panel recent-panel"><div className="panel-heading"><div><span className="eyebrow">LATEST ACTIVITY</span><h3>Recent trades</h3></div><button className="text-btn" onClick={()=>setTab("journal")}>VIEW JOURNAL <ArrowUpRight size={14}/></button></div><TradeTable trades={trades.slice(0,5)} onDelete={removeTrade}/></section></>}
      {tab==="journal"&&<><section className="section-toolbar"><div><span className="eyebrow">EXECUTION HISTORY</span><p>Every setup. Every decision. One source of truth.</p></div><button className="primary-btn" onClick={()=>setShowTrade(true)}><Plus size={16}/> NEW TRADE</button></section><div className="journal-tools"><div className="search-field"><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search symbol or setup"/></div><div className="filter-field"><Filter size={14}/><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All results</option><option value="win">Wins</option><option value="loss">Losses</option><option value="breakeven">Breakeven</option><option value="open">Open</option></select><ChevronDown size={13}/></div><span className="result-count">{filtered.length} RECORDS</span></div><div className="panel journal-panel"><TradeTable trades={filtered} onDelete={removeTrade}/></div></>}
      {tab==="accounts"&&<><section className="section-toolbar"><div><span className="eyebrow">CAPITAL & CHALLENGES</span><p>Track prop firm accounts, rules, and current phase.</p></div><button className="primary-btn" onClick={()=>setShowAccount(true)}><Plus size={16}/> ADD ACCOUNT</button></section>{accounts.length?<div className="account-grid">{accounts.map(a=><div className="panel account-card" key={a.id}><div className="account-card-top"><div className="account-symbol"><Wallet size={19}/></div><span className="phase-pill">{a.phase}</span></div><span className="eyebrow">{a.firm||"PERSONAL ACCOUNT"}</span><h3>{a.name}</h3><div className="account-balance">{fmt(a.balance,a.currency)}</div><span className="account-type">{a.account_type} · {a.currency}</span><div className="rule-list"><div><span>Profit target</span><b>{a.profit_target}%</b></div><div><span>Daily loss limit</span><b>{a.daily_loss_limit}%</b></div><div><span>Maximum loss</span><b>{a.max_loss_limit}%</b></div></div><div className="account-linked">{trades.filter(t=>t.account_id===a.id).length} linked trades</div></div>)}</div>:<EmptyState title="No trading accounts added" copy="Add your live or prop firm account to keep its rules and challenge phase in one place."/>}</>}
      {tab==="analytics"&&<><section className="welcome-row"><div><div className="eyebrow">DATA, NOT GUESSWORK</div><h2>Performance analytics</h2><p>Understand what is working across your recorded trades.</p></div></section><section className="metric-grid"><Metric label="NET P&L" value={fmt(net)} icon={TrendingUp} tone={net>=0?"positive":"negative"} sub="All closed trades"/><Metric label="WIN RATE" value={winRate+"%"} icon={Target} tone="neutral" sub="Wins / closed trades"/><Metric label="AVERAGE R:R" value={avgRR?avgRR.toFixed(2)+"R":"—"} icon={Crosshair} tone="neutral" sub="Recorded trades"/><Metric label="EXPECTANCY" value={closed.length?fmt(net/closed.length):"—"} icon={Activity} tone="neutral" sub="Average P&L per trade"/></section><section className="panel analytics-panel"><div className="panel-heading"><div><span className="eyebrow">CUMULATIVE PERFORMANCE</span><h3>Equity progression</h3></div></div>{chart.length?<div className="chart-area large"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chart}><defs><linearGradient id="analyticsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#d9ad51" stopOpacity={.25}/><stop offset="100%" stopColor="#d9ad51" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false}/><XAxis dataKey="date" tick={{fill:"#7d8796",fontSize:10}} axisLine={false} tickLine={false}/><YAxis tick={{fill:"#7d8796",fontSize:10}} axisLine={false} tickLine={false}/><Tooltip contentStyle={{background:"#171d27",border:"1px solid #2b3442",borderRadius:10,color:"#fff"}}/><Area type="monotone" dataKey="equity" stroke="#d9ad51" strokeWidth={2.3} fill="url(#analyticsFill)"/></AreaChart></ResponsiveContainer></div>:<EmptyState title="Waiting for trade data" copy="Your analytics will appear as you log and close trades."/>}</section></>}
      {tab==="settings"&&<section className="panel settings-panel"><div className="panel-heading"><div><span className="eyebrow">ACCOUNT & SECURITY</span><h3>Workspace settings</h3></div><ShieldCheck size={19}/></div><div className="settings-row"><div><b>Signed-in account</b><small>{session.user.email}</small></div><span className="secure-tag"><Check size={13}/> VERIFIED SESSION</span></div><div className="settings-row"><div><b>Data protection</b><small>Database records are isolated by owner-level Row Level Security.</small></div><LockKeyhole size={17}/></div><div className="settings-row"><div><b>Trade screenshots</b><small>Stored in a private bucket. Links expire after 30 minutes.</small></div><FileImage size={17}/></div><div className="settings-row"><div><b>Session</b><small>Sign out when you finish using this device.</small></div><button className="secondary-btn" onClick={()=>supabase.auth.signOut()}><LogOut size={14}/> SIGN OUT</button></div></section>}
    </main>
    {showTrade&&<div className="modal-backdrop" onClick={()=>setShowTrade(false)}><div className="modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">TRADE RECORD</span><h2>Log a trade</h2></div><button className="icon-btn" onClick={()=>setShowTrade(false)}><X size={17}/></button></div><form className="modal-form" onSubmit={saveTrade}><div className="form-grid"><Field label="Instrument"><input value={draft.instrument} onChange={e=>setDraft({...draft,instrument:e.target.value})} required/></Field><Field label="Direction"><select value={draft.direction} onChange={e=>setDraft({...draft,direction:e.target.value as any})}><option value="buy">Buy / Long</option><option value="sell">Sell / Short</option></select></Field><Field label="Setup / Strategy"><input value={draft.setup} onChange={e=>setDraft({...draft,setup:e.target.value})} placeholder="SMC, trendline, liquidity sweep"/></Field><Field label="Result"><select value={draft.result} onChange={e=>setDraft({...draft,result:e.target.value as any})}><option value="open">Open</option><option value="win">Win</option><option value="loss">Loss</option><option value="breakeven">Breakeven</option></select></Field><Field label="P&L (USD)"><input type="number" step="0.01" value={draft.pnl} onChange={e=>setDraft({...draft,pnl:e.target.value})} placeholder="0.00"/></Field><Field label="Risk (%)"><input type="number" step="0.01" value={draft.risk_percent} onChange={e=>setDraft({...draft,risk_percent:e.target.value})}/></Field><Field label="Reward / Risk"><input type="number" step="0.01" value={draft.reward_risk} onChange={e=>setDraft({...draft,reward_risk:e.target.value})} placeholder="e.g. 2"/></Field><Field label="Session"><select value={draft.session} onChange={e=>setDraft({...draft,session:e.target.value})}><option>Asia</option><option>London</option><option>New York</option><option>Overlap</option></select></Field><Field label="Entry price"><input type="number" step="any" value={draft.entry_price} onChange={e=>setDraft({...draft,entry_price:e.target.value})}/></Field><Field label="Exit price"><input type="number" step="any" value={draft.exit_price} onChange={e=>setDraft({...draft,exit_price:e.target.value})}/></Field><Field label="Opened at"><input type="datetime-local" value={draft.opened_at} onChange={e=>setDraft({...draft,opened_at:e.target.value})} required/></Field><Field label="Prop / live account"><select value={draft.account_id} onChange={e=>setDraft({...draft,account_id:e.target.value})}><option value="">No linked account</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field><Field label="Execution notes" wide><textarea rows={3} value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})} placeholder="Why did you enter? What confirmed the setup? Did you follow your rules?"/></Field><Field label="Chart screenshots" wide><label className="upload-zone"><Upload size={17}/><span>{files.length?files.length+" image(s) selected":"Upload chart screenshots"}</span><small>JPG, PNG or WEBP · up to 10 MB each</small><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={e=>setFiles(Array.from(e.target.files||[]).filter(f=>f.size<=10*1024*1024))}/></label></Field></div><div className="modal-actions"><button type="button" className="secondary-btn" onClick={()=>setShowTrade(false)}>CANCEL</button><button className="primary-btn" disabled={saving}>{saving?"SAVING...":"SAVE TRADE"} <Check size={15}/></button></div></form></div></div>}
    {showAccount&&<div className="modal-backdrop" onClick={()=>setShowAccount(false)}><div className="modal small-modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">ACCOUNT TRACKER</span><h2>Add trading account</h2></div><button className="icon-btn" onClick={()=>setShowAccount(false)}><X size={17}/></button></div><form className="modal-form" onSubmit={saveAccount}><div className="form-grid"><Field label="Account name"><input required value={accountDraft.name} onChange={e=>setAccountDraft({...accountDraft,name:e.target.value})} placeholder="e.g. Stellar Lite 5K"/></Field><Field label="Prop firm / Broker"><input value={accountDraft.firm} onChange={e=>setAccountDraft({...accountDraft,firm:e.target.value})} placeholder="e.g. FundedNext"/></Field><Field label="Account type"><select value={accountDraft.account_type} onChange={e=>setAccountDraft({...accountDraft,account_type:e.target.value})}><option>Challenge</option><option>Funded</option><option>Personal</option><option>Demo</option></select></Field><Field label="Phase"><select value={accountDraft.phase} onChange={e=>setAccountDraft({...accountDraft,phase:e.target.value})}><option>Phase 1</option><option>Phase 2</option><option>Funded</option><option>Verification</option><option>Personal</option></select></Field><Field label="Starting balance"><input type="number" value={accountDraft.balance} onChange={e=>setAccountDraft({...accountDraft,balance:e.target.value})}/></Field><Field label="Currency"><select value={accountDraft.currency} onChange={e=>setAccountDraft({...accountDraft,currency:e.target.value})}><option>USD</option><option>EUR</option><option>XAF</option></select></Field><Field label="Profit target (%)"><input type="number" value={accountDraft.profit_target} onChange={e=>setAccountDraft({...accountDraft,profit_target:e.target.value})}/></Field><Field label="Daily loss limit (%)"><input type="number" value={accountDraft.daily_loss_limit} onChange={e=>setAccountDraft({...accountDraft,daily_loss_limit:e.target.value})}/></Field><Field label="Maximum loss (%)"><input type="number" value={accountDraft.max_loss_limit} onChange={e=>setAccountDraft({...accountDraft,max_loss_limit:e.target.value})}/></Field></div><div className="modal-actions"><button type="button" className="secondary-btn" onClick={()=>setShowAccount(false)}>CANCEL</button><button className="primary-btn" disabled={saving}>SAVE ACCOUNT <Check size={15}/></button></div></form></div></div>}
    {toast&&<div className="toast"><Check size={15}/>{toast}</div>}
  </div>;
}

function Metric({label,value,icon:Icon,tone,sub}:any){return <div className="metric-card"><div className="metric-top"><span>{label}</span><Icon size={17}/></div><strong className={tone}>{value}</strong><small>{sub}</small></div>}
function EmptyState({title,copy}:any){return <div className="empty-state"><div className="empty-icon"><Activity size={19}/></div><b>{title}</b><p>{copy}</p></div>}
function Field({label,children,wide}:any){return <label className={"field "+(wide?"field-wide":"")}>{label}{children}</label>}
function TradeTable({trades,onDelete}:any){return trades.length?<div className="table-scroll"><table className="trade-table"><thead><tr><th>INSTRUMENT</th><th>SETUP</th><th>DATE</th><th>RISK</th><th>R:R</th><th>RESULT</th><th>P&L</th><th/></tr></thead><tbody>{trades.map((t:Trade)=><tr key={t.id}><td><div className="instrument-cell"><span className={"direction-mark "+t.direction}>{t.direction==="buy"?"B":"S"}</span><div><b>{t.instrument}</b><small>{t.session||"—"} session</small></div></div>{(t.screenshotUrls?.length ?? 0)>0&&<div className="table-thumbs">{(t.screenshotUrls ?? []).slice(0,2).map((url:string,i)=><a key={i} href={url} target="_blank" rel="noreferrer"><img src={url} alt="Trade chart screenshot"/></a>)}</div>}</td><td>{t.setup||"—"}</td><td>{new Date(t.opened_at).toLocaleDateString("en-US",{month:"short",day:"numeric"})}</td><td>{t.risk_percent===null?"—":t.risk_percent+"%"}</td><td>{t.reward_risk===null?"—":t.reward_risk+"R"}</td><td><span className={"result-pill "+t.result}>{t.result}</span></td><td className={t.pnl_usd>=0?"positive":"negative"}>{fmt(t.pnl_usd)}</td><td><button className="row-delete" onClick={()=>onDelete(t)} title="Delete trade"><X size={14}/></button></td></tr>)}</tbody></table></div>:<EmptyState title="No trades recorded" copy="Your journal is ready. Add a trade to begin tracking your execution."/>}

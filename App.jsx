import { useCallback, useEffect, useMemo, useState } from 'react';
import { ReactFlow, Background, Controls, MiniMap, addEdge, useEdgesState, useNodesState, Handle, Position } from '@xyflow/react';
import { io } from 'socket.io-client';
import { Activity, Bell, CircleHelp, CloudUpload, Cpu, Gauge, LogOut, Plus, Radio, Send, Settings2, ShieldCheck, Workflow } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { API, request } from './api';

const starterNodes = [
  { id: 'sensor-1', type: 'sensor', position: { x: 80, y: 140 }, data: { label: 'TURBINE-01 · Temperature', deviceId: 'TURBINE-01' } },
  { id: 'avg-1', type: 'average', position: { x: 330, y: 140 }, data: { label: 'Moving average', window: 5 } },
  { id: 'threshold-1', type: 'threshold', position: { x: 580, y: 140 }, data: { label: 'Safety threshold', limit: 80, operator: '>' } },
  { id: 'alert-1', type: 'webhook', position: { x: 830, y: 140 }, data: { label: 'Webhook alert', message: 'Turbine anomaly detected', webhookUrl: '' } }
];
const starterEdges = [{ id: 'e1', source: 'sensor-1', target: 'avg-1', animated: true }, { id: 'e2', source: 'avg-1', target: 'threshold-1', animated: true }, { id: 'e3', source: 'threshold-1', target: 'alert-1', animated: true }];

function NodeShell({ data, children, tone = 'blue' }) {
  return <div className={`flow-node ${tone}`}><Handle type="target" position={Position.Left}/><div className="node-top"><span className="node-dot"/><small>{data.label || 'Rule node'}</small></div>{children}<Handle type="source" position={Position.Right}/></div>;
}
function SensorNode({ data }) { return <NodeShell data={data} tone="cyan"><strong><Radio size={15}/> DATA SOURCE</strong><p>{data.deviceId || 'TURBINE-01'}</p></NodeShell>; }
function AverageNode({ data }) { return <NodeShell data={data} tone="violet"><strong><Activity size={15}/> MOVING AVG</strong><p>Window · {data.window || 5} samples</p></NodeShell>; }
function ThresholdNode({ data }) { return <NodeShell data={data} tone="amber"><strong><Gauge size={15}/> THRESHOLD</strong><p>{data.operator || '>'} {data.limit ?? 80} °C</p></NodeShell>; }
function WebhookNode({ data }) { return <NodeShell data={data} tone="green"><strong><Bell size={15}/> ACTION</strong><p>Webhook / alert</p></NodeShell>; }
const nodeTypes = { sensor: SensorNode, average: AverageNode, threshold: ThresholdNode, webhook: WebhookNode };

function Auth({ onAuth }) {
  const [mode, setMode] = useState('login'), [name, setName] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault(); setError('');
    try { const data = await request(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify({ name, email, password }) }); onAuth(data); }
    catch (err) { setError(err.message); }
  }
  return <main className="auth-wrap"><div className="auth-card"><div className="brand-mark"><Workflow/></div><p className="eyebrow">NEXUSFLOW · INDUSTRIAL IOT</p><h1>{mode === 'login' ? 'Welcome back.' : 'Create your workspace.'}</h1><p className="muted">Visual telemetry pipelines. Real-time intelligence.</p>
    <form onSubmit={submit}>{mode === 'signup' && <input placeholder="Full name" value={name} onChange={e=>setName(e.target.value)} required/>}<input type="email" placeholder="Work email" value={email} onChange={e=>setEmail(e.target.value)} required/><input type="password" placeholder="Password (8+ characters)" value={password} onChange={e=>setPassword(e.target.value)} minLength="8" required/>{error && <p className="error">{error}</p>}<button className="primary full">{mode === 'login' ? 'Sign in to NexusFlow' : 'Create account'}</button></form>
    <p className="switch-auth">{mode === 'login' ? 'New to NexusFlow?' : 'Already registered?'} <button onClick={()=>setMode(mode==='login'?'signup':'login')}>{mode==='login'?'Create account':'Sign in'}</button></p><div className="auth-foot"><ShieldCheck size={14}/> Protected operator access · JWT session</div></div></main>;
}

export default function App() {
  const [session, setSession] = useState(() => { try { return JSON.parse(localStorage.getItem('nexus_session') || 'null'); } catch { return null; } });
  const [nodes, setNodes, onNodesChange] = useNodesState(starterNodes), [edges, setEdges, onEdgesChange] = useEdgesState(starterEdges);
  const [telemetry, setTelemetry] = useState([]), [alerts, setAlerts] = useState([]), [toast, setToast] = useState(''), [selected, setSelected] = useState(null), [tab, setTab] = useState('studio'), [deployed, setDeployed] = useState(false);
  const [metric, setMetric] = useState(74), [theme, setTheme] = useState('dark');
  const token = session?.token;
  const user = session?.user;
  const chartData = useMemo(() => telemetry.slice(-30).map((x,i)=>({ index:i+1, value:x.value })), [telemetry]);
  const onConnect = useCallback(params => setEdges(eds => addEdge({ ...params, animated:true }, eds)), [setEdges]);
  useEffect(() => { if (session) localStorage.setItem('nexus_session', JSON.stringify(session)); else localStorage.removeItem('nexus_session'); }, [session]);
  useEffect(() => {
    if (!token) return;
    request('/api/telemetry?limit=30', { token }).then(data=>setTelemetry(data.reverse())).catch(()=>{});
    request('/api/alerts', { token }).then(setAlerts).catch(()=>{});
    const socket = io(API, { auth: { token } });
    socket.on('telemetry', row => setTelemetry(prev=>[...prev.slice(-99), row]));
    socket.on('alert', row => setAlerts(prev=>[row,...prev].slice(0,100)));
    return ()=>socket.disconnect();
  }, [token]);
  if (!session) return <Auth onAuth={setSession}/>;
  function notify(message) { setToast(message); window.setTimeout(()=>setToast(''), 2800); }
  async function deploy() {
    try { await request('/api/rules/deploy', { token, method:'POST', body:JSON.stringify({ ruleId:'factory-temperature-rule', name:'Factory temperature safety', graph:{ nodes, edges } }) }); setDeployed(true); notify('Rule deployed · listening for telemetry'); }
    catch(e) { notify(e.message); }
  }
  async function sendTelemetry() {
    const value = Math.round(55 + Math.random()*55); setMetric(value);
    try { await request('/api/telemetry', { token, method:'POST', body:JSON.stringify({ deviceId:'TURBINE-01', metric:'temperature', value }) }); notify(`Telemetry sent · ${value}°C`); }
    catch(e) { notify(e.message); }
  }
  function addNode(type) {
    const id = `${type}-${Date.now()}`, position = { x: 160+Math.random()*350, y: 260+Math.random()*180 };
    const data = type==='sensor'?{label:'New sensor',deviceId:'TURBINE-01'}:type==='average'?{label:'Moving average',window:5}:type==='threshold'?{label:'Threshold',limit:80,operator:'>'}:{label:'Webhook action',message:'Anomaly detected',webhookUrl:''};
    setNodes(ns=>[...ns,{id,type,position,data}]); setSelected(id);
  }
  const activeNode = nodes.find(n=>n.id===selected);
  function updateNode(key,value) { setNodes(ns=>ns.map(n=>n.id===selected?{...n,data:{...n.data,[key]:value}}:n)); }
  return <div className={`app ${theme}`}>
    <aside className="sidebar"><div className="brand"><div className="brand-mark small"><Workflow/></div><span>NEXUS<span className="brand-light">FLOW</span><small>TELEMETRY STUDIO</small></span></div>
      <div className="workspace-label">WORKSPACE <span>01</span></div><button className={`nav-item ${tab==='studio'?'active':''}`} onClick={()=>setTab('studio')}><Workflow/> Rule Studio</button><button className={`nav-item ${tab==='analytics'?'active':''}`} onClick={()=>setTab('analytics')}><Activity/> Live Analytics</button><button className={`nav-item ${tab==='alerts'?'active':''}`} onClick={()=>setTab('alerts')}><Bell/> Alert Center <i>{alerts.length}</i></button>
      <div className="sidebar-bottom"><div className="online"><span/> SYSTEM ONLINE</div><div className="user-row"><div className="avatar">{user?.name?.[0]?.toUpperCase()||'O'}</div><div><b>{user?.name||'Operator'}</b><small>Factory operator</small></div><button className="icon-btn" title="Sign out" onClick={()=>setSession(null)}><LogOut size={16}/></button></div></div>
    </aside>
    <main className="main"><header className="topbar"><div><p className="eyebrow">FACTORY / TURBINE LINE 01</p><h2>{tab==='studio'?'Rule Studio':tab==='analytics'?'Live Analytics':'Alert Center'}</h2></div><div className="top-actions"><span className="live-pill"><span/> LIVE STREAM</span><button className="icon-btn" onClick={()=>setTheme(theme==='dark'?'light':'dark')} title="Toggle theme"><Settings2/></button><button className="primary" onClick={deploy}><CloudUpload size={16}/> Deploy rule</button></div></header>
      <section className="metrics"><div className="metric-card"><span>LIVE TEMPERATURE</span><strong>{telemetry.at(-1)?.value ?? metric}<small>°C</small></strong><em className="positive">● STREAMING</em></div><div className="metric-card"><span>RULE STATUS</span><strong className="status-value">{deployed?'ACTIVE':'DRAFT'}</strong><em>{deployed?'Rule engine listening':'Deploy to activate'}</em></div><div className="metric-card"><span>ALERTS TODAY</span><strong>{alerts.length.toString().padStart(2,'0')}</strong><em className={alerts.length?'warning':'positive'}>{alerts.length?'● Attention required':'● All systems nominal'}</em></div><div className="metric-card"><span>INGESTION RATE</span><strong>24<small>/s</small></strong><em>Mock device stream</em></div></section>
      {tab==='studio' && <><div className="section-head"><div><h3><span className="section-icon"><Workflow size={16}/></span> Visual pipeline</h3><p>Connect data sources, transformations and actions.</p></div><div className="toolbar"><button onClick={()=>addNode('sensor')}><Plus/> Sensor</button><button onClick={()=>addNode('average')}><Plus/> Average</button><button onClick={()=>addNode('threshold')}><Plus/> Threshold</button><button onClick={()=>addNode('webhook')}><Plus/> Action</button></div></div>
        <div className="canvas-wrap"><div className="canvas-badge"><span/> GRAPH CANVAS <small>JSON · RXJS</small></div><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onNodeClick={(_,node)=>setSelected(node.id)} fitView><Background color="#283445" gap={22}/><Controls/><MiniMap nodeColor="#28b8c8" maskColor="rgba(5,12,23,.7)"/></ReactFlow></div>
        <div className="section-head lower"><div><h3><span className="section-icon"><Activity size={16}/></span> Live telemetry</h3><p>Recent sensor readings · TURBINE-01</p></div><button className="primary" onClick={sendTelemetry}><Send size={15}/> Send test telemetry</button></div>
        <div className="chart-card"><div className="chart-title"><div><strong>Temperature stream</strong><p>Last 30 events · °C</p></div><span className="chart-tag">LIVE</span></div><div className="chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData}><defs><linearGradient id="fillTelemetry" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#26c6da" stopOpacity={.3}/><stop offset="100%" stopColor="#26c6da" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#253245" strokeDasharray="3 3"/><XAxis dataKey="index" stroke="#64748b" tickLine={false}/><YAxis stroke="#64748b" tickLine={false}/><Tooltip contentStyle={{background:'#111c2b',border:'1px solid #2d3c50',borderRadius:8}}/><Area type="monotone" dataKey="value" stroke="#26c6da" fill="url(#fillTelemetry)" strokeWidth={2} isAnimationActive={false}/></AreaChart></ResponsiveContainer></div></div>
      </>}
      {tab==='analytics' && <div className="chart-card analytics-card"><h3>Week 3 · Live telemetry analytics</h3><p className="muted">WebSocket stream visualized as events arrive.</p><div className="chart tall"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData}><CartesianGrid stroke="#253245" strokeDasharray="3 3"/><XAxis dataKey="index"/><YAxis/><Tooltip/><Area dataKey="value" stroke="#26c6da" fill="#26c6da" fillOpacity={.15}/></AreaChart></ResponsiveContainer></div><div className="metric-card"><span>READINGS ABOVE 80°C</span><strong>{telemetry.filter(t=>t.value>80).length}</strong></div></div>}
      {tab==='alerts' && <div className="alert-list"><h3>Week 4 · Webhook & alert delivery</h3>{alerts.length===0?<div className="empty-state"><Bell/><h4>No alerts yet</h4><p>Deploy a rule and send test telemetry above the threshold.</p></div>:alerts.map((a,i)=><div className="alert-row" key={a._id||i}><div className="alert-symbol"><Bell/></div><div><b>{a.message}</b><p>{a.deviceId} · {a.metric} · {a.value}°C</p></div><span>{a.status||'triggered'}</span></div>)}</div>}
      <footer><span>© 2026 NEXUSFLOW SYSTEMS</span><span><Cpu size={13}/> NODE / EXPRESS · MONGODB TIME-SERIES · SOCKET.IO</span><span><CircleHelp size={13}/> SYSTEM DOCUMENTATION</span></footer>
    </main>
    {activeNode && <aside className="inspector"><div className="inspector-head"><div><p className="eyebrow">NODE CONFIGURATION</p><h3>{activeNode.data.label}</h3></div><button className="icon-btn" onClick={()=>setSelected(null)}>×</button></div><label>Node label<input value={activeNode.data.label||''} onChange={e=>updateNode('label',e.target.value)}/></label>
      {activeNode.type==='sensor'&&<label>Device ID<input value={activeNode.data.deviceId||''} onChange={e=>updateNode('deviceId',e.target.value)}/></label>}
      {activeNode.type==='average'&&<label>Window size<input type="number" min="1" value={activeNode.data.window||5} onChange={e=>updateNode('window',Number(e.target.value))}/></label>}
      {activeNode.type==='threshold'&&<><label>Operator<select value={activeNode.data.operator||'>'} onChange={e=>updateNode('operator',e.target.value)}><option>&gt;</option><option>&gt;=</option><option>&lt;</option><option>&lt;=</option><option>==</option></select></label><label>Threshold limit<input type="number" value={activeNode.data.limit??80} onChange={e=>updateNode('limit',Number(e.target.value))}/></label></>}
      {activeNode.type==='webhook'&&<><label>Alert message<input value={activeNode.data.message||''} onChange={e=>updateNode('message',e.target.value)}/></label><label>Webhook URL<input placeholder="https://example.com/hook" value={activeNode.data.webhookUrl||''} onChange={e=>updateNode('webhookUrl',e.target.value)}/></label><p className="muted small-note">Week 4 action: sends a JSON POST when the threshold triggers.</p></>}
      <button className="danger-btn" onClick={()=>{setNodes(ns=>ns.filter(n=>n.id!==selected));setEdges(es=>es.filter(e=>e.source!==selected&&e.target!==selected));setSelected(null)}}>Remove node</button></aside>}
    {toast&&<div className="toast">{toast}</div>}
  </div>;
}

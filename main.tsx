import React,{useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {Layers,LayoutDashboard,Users,Folder,SquareCheck,Receipt,Shield,History,LogOut,Plus,ArrowUpRight,Search} from 'lucide-react'
import './app.css'

type Row={id:number,name:string,parent:string,parentId:number,status:string,due:string,amount:number,email:string,role:string,actor:string,action:string,at:string,client:string,total:number,done:number}
type User={email:string,viewer:boolean,admin:boolean,states:Record<string,string[]>}
type Summary={clients:number,tasks:number,paid:number,unpaid:number,projects:Row[],balances:Row[]}
const nav={overview:LayoutDashboard,clients:Users,projects:Folder,tasks:SquareCheck,invoices:Receipt,accounts:Shield,activity:History}
const money=(v:number)=>v.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0})
const cap=(v:string)=>v[0].toUpperCase()+v.slice(1)
async function api(path:string,body?:unknown,method=body?'POST':'GET'){
 const r=await fetch('/api/'+path,{method,headers:{'X-Desk':'1','Content-Type':'application/json'},body:JSON.stringify(body)})
 const text=await r.text()
 if(!r.ok){
 if(r.status===401&&path!=='login'&&path!=='me')location.reload()
 throw Error(r.status===401?'Check your email and password.':text.startsWith('"')?JSON.parse(text):r.status===429?'Try again in one minute.':'Request failed. Check the form and retry.')
 }
 return text?JSON.parse(text):null
}
function Dashboard({data:d,go}:{data:Summary,go:(s:string)=>void}){
 return <><section className="stats">{[['Paid invoices',money(d.paid),'invoices'],['Outstanding',money(d.unpaid),'invoices'],['Active clients',String(d.clients),'clients'],['Open tasks',String(d.tasks),'tasks']].map(([label,value,key])=><button key={label} onClick={()=>go(key)}>{label}<ArrowUpRight/><strong>{value}</strong></button>)}</section>
 <section className="split"><article><h2>Recent projects</h2>{d.projects.map(x=><button className="row" key={x.name+x.client} onClick={()=>go('projects')}><span><b>{x.name}</b><small>{x.client} · {x.status}</small></span><span>{x.done} / {x.total} tasks<progress value={x.done} max={x.total||1}/></span></button>)}</article>
 <article><h2>Awaiting payment</h2>{d.balances.map(x=><button className="row" key={x.name+x.client} onClick={()=>go('invoices')}><span><b>{x.client}</b><small>{x.name} · Due {x.due}</small></span>{money(x.amount)}</button>)}{!d.balances.length&&'All caught up.'}</article></section></>
}
function App(){
 const [user,setUser]=useState<User>(),[kind,K]=useState('overview'),[q,Q]=useState(''),[status,S]=useState(''),[page,P]=useState(1),[version,V]=useState(0)
 const [summary,D]=useState<Summary>(),[rows,R]=useState<Row[]>([]),[count,C]=useState(0),[options,O]=useState<Row[]>([]),[edit,E]=useState<Partial<Row>|null>(null),[error,F]=useState(''),[busy,B]=useState(false)
 const home=kind==='overview',account=kind==='accounts',audit=kind==='activity',client=kind==='clients',billing=kind==='invoices',parent=kind==='tasks'?'projects':'clients'
 const writable=!user?.viewer&&!audit&&(!billing||user?.admin)
 function go(k:string){K(k);Q('');S('');P(1);F('');R([]);C(0);D(undefined);V(v=>v+1)}
 useEffect(()=>{api('me').then(setUser).catch(()=>{})},[])
 useEffect(()=>{
 if(!user)return
 let active=true
 const timer=setTimeout(async()=>{
 try{
 const data=await api(home?kind:kind+'?'+new URLSearchParams({q,status,page:String(page)}))
 if(!active)return
 if(home)D(data)
 else{R(data.items);C(data.count);if(!data.items.length&&page>1)P(page-1)}
 }catch(e){if(active)F((e as Error).message)}
 },150)
 return ()=>{active=false;clearTimeout(timer)}
 },[user,kind,q,status,page,version])
 async function perform(fn:()=>Promise<void>){
 F('');B(true);try{await fn()}catch(e){F((e as Error).message)}finally{B(false)}
 }
 function open(row:Partial<Row>){perform(async()=>{
 if(!client&&!account)O(await api('options/'+parent))
 E(row)
 })}
 function submit(e:React.FormEvent<HTMLFormElement>){
 e.preventDefault()
 const values=Object.fromEntries(new FormData(e.currentTarget))
 perform(async()=>{
 if(!user){await api('login',values);setUser(await api('me'));return}
 await api(kind+(edit?.id?'/'+edit.id:''),{...values,amount:values.amount?Number(values.amount):null,parentId:values.parentId?Number(values.parentId):null,due:values.due||null},edit?.id?'PUT':'POST')
 E(null);V(v=>v+1)
 })
 }
 const warning=error&&<p role="alert">{error}</p>
 const brand=<h2><Layers/>Ledgerdesk</h2>
 const credentials=<><label>Email<input name="email" type="email" required autoComplete="username" defaultValue={user?'':'admin@example.test'}/></label><label>Password<input name="password" type="password" minLength={user?12:1} required autoComplete={user?'new-password':'current-password'}/></label></>
 if(!user)return <form className="login" onSubmit={submit}>{brand}<h1>Sign in</h1><p>Fictional demo workspace</p>{credentials}{warning}<button className="primary" disabled={busy}>Sign in</button><button disabled={busy} type="button" onClick={()=>perform(async()=>{await api('demo',{});setUser(await api('me'))})}>Explore read-only demo <ArrowUpRight/></button></form>
 const singular=kind.slice(0,-1)
 return <><aside>{brand}<nav>{Object.entries(nav).map(([k,Icon])=>(user.admin||!['accounts','activity'].includes(k))&&<button key={k} aria-current={kind===k} onClick={()=>go(k)}><Icon/>{cap(k)}</button>)}</nav><button onClick={()=>perform(async()=>{await api('logout',{});location.reload()})}><LogOut/>Sign out</button></aside>
 <main><header><span>Workspace / {cap(kind)}</span><span>{user.email} · {user.admin?'Admin':user.viewer?'Read only':'Member'}</span></header>
 <div className="row"><div><h1>{cap(kind)}</h1><small>Fictional business data · USD</small></div>{home?<button className="primary" onClick={()=>go('projects')}>View projects <ArrowUpRight/></button>:writable&&<button className="primary" onClick={()=>open({})}><Plus/>New {singular}</button>}</div>
 {!edit&&warning}
 {home?summary&&<Dashboard data={summary} go={go}/>:<>
 <section className="filters"><label><Search/><input type="search" placeholder={'Search '+kind} aria-label={'Search '+kind} maxLength={100} value={q} onChange={e=>{Q(e.target.value);P(1)}}/></label>{user.states[kind]&&<select aria-label="Filter by status" value={status} onChange={e=>{S(e.target.value);P(1)}}><option value="">All statuses</option>{user.states[kind].map(s=><option key={s}>{s}</option>)}</select>}</section>
 <article>{rows.map(x=><button key={x.id} className="row" disabled={account||!writable} onClick={()=>open(x)}><span><b>{x.name||x.action||x.email}</b><small>{audit?x.actor:client?x.email:x.parent} {x.due&&' · '+x.due}</small></span>{billing&&money(x.amount)}<span>{audit?new Date(x.at).toLocaleString():x.status||x.role}</span></button>)}{!rows.length&&<p>No matching records</p>}</article>
 <footer><button disabled={page===1} onClick={()=>P(page-1)}>Previous</button>{count} records · Page {page}<button disabled={page*10>=count} onClick={()=>P(page+1)}>Next</button></footer></>}
 {edit&&<dialog ref={x=>{if(x&&!x.open)x.showModal()}} onCancel={()=>E(null)}><form onSubmit={submit}><h2>{edit.id?'Edit':'New'} {singular}</h2>
 {account?<>{credentials}<label>Role<select name="role"><option>Member</option><option>Admin</option></select></label></>:<>
 <label>Name<input required name="name" maxLength={90} defaultValue={edit.name}/></label>
 {client?<label>Email<input type="email" required name="email" defaultValue={edit.email}/></label>:<label>{cap(parent.slice(0,-1))}<select required name="parentId" defaultValue={edit.parentId}><option value="">Choose…</option>{options.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
 <label>Status<select name="status" defaultValue={edit.status}>{user.states[kind].map(s=><option key={s}>{s}</option>)}</select></label>
 {billing&&<label>Amount (USD)<input type="number" step=".01" min=".01" required name="amount" defaultValue={edit.amount}/></label>}
 {!client&&<label>Due date<input type="date" name="due" required={billing} defaultValue={edit.due||''}/></label>}</>}
 {warning}<footer>{edit.id&&user.admin&&<button type="button" disabled={busy} onClick={()=>confirm('Delete this record?')&&perform(async()=>{await api(kind+'/'+edit.id,undefined,'DELETE');E(null);V(v=>v+1)})}>Delete</button>}<button type="button" onClick={()=>{E(null);F('')}}>Cancel</button><button disabled={busy} className="primary">Save</button></footer></form></dialog>}
 </main></>
}
createRoot(document.getElementById('root')!).render(<App/>)

import assert from 'node:assert/strict'
export default async function run(url,password){
 let cookie='',n=0
 async function call(path,body,code=200,method=body?'POST':'GET'){
 const res=await fetch(url+'/api/'+path,{method,headers:{cookie,'Content-Type':'application/json','X-Desk':'1'},body:JSON.stringify(body)})
 const text=await res.text()
 assert.equal(res.status,code,path+' '+text.slice(0,100));n++
 cookie=res.headers.get('set-cookie')?.split(';')[0]??cookie
 return text?JSON.parse(text):null
 }
 const admin={email:'admin@example.test',password}
 await call('overview',undefined,401)
 await call('login',{...admin,password:'invalid'},401)
 await call('login',admin)
 assert.ok((await call('me')).admin)
 const member={email:'staff@example.test',role:'Member',password}
 await call('accounts',member)
 await call('accounts',member,409)
 assert.equal((await call('accounts')).count,2)
 const client={name:'Demo Co',email:'demo@example.test',status:'Active'}
 await call('clients',{...client,email:'invalid'},400)
 let c=(await call('clients',client)).id
 let p=(await call('projects',{parentId:c,name:'Website',status:'Planned'})).id
 const task={name:'Portfolio',status:'Doing',parentId:p}
 await call('tasks',{...task,parentId:c},400)
 let t=(await call('tasks',task)).id
 assert.equal((await call('tasks?q=folio&status=Doing')).count,1)
 assert.equal((await call('tasks?page=2')).items.length,10)
 await call('tasks/'+t,{...task,status:'Done'},200,'PUT')
 const bill={parentId:c,name:'Invoice',amount:400,due:'2027-01-10',status:'Unpaid'}
 await call('invoices',{...bill,amount:-1},400)
 let i=(await call('invoices',bill)).id
 let before=await call('overview')
 await call('invoices/'+i,{...bill,status:'Paid'},200,'PUT')
 assert.equal((await call('overview')).paid,before.paid+400)
 await call('clients/'+c,undefined,409,'DELETE')
 assert.ok((await call('activity?q=Invoice')).count>=2)
 await call('logout',undefined,200,'POST')
 await call('me',undefined,401)
 await call('login',member)
 await call('accounts',member,403)
 await call('activity',undefined,403)
 await call('invoices',bill,403)
 await call('tasks/'+t,undefined,403,'DELETE')
 await call('login',admin)
 for(const route of ['tasks/'+t,'projects/'+p,'invoices/'+i,'clients/'+c])await call(route,undefined,200,'DELETE')
 await call('demo',{})
 await call('overview')
 await call('clients',client,403)
 await call('projects/'+p,undefined,403,'DELETE')
 console.log(n,'API checks passed')
}

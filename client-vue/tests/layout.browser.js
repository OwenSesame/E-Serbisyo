import {chromium} from 'playwright-core'
import {readFile,writeFile} from 'node:fs/promises'
import {resolve,extname} from 'node:path'
import assert from 'node:assert/strict'

const root=resolve(process.argv[2] || 'dist')
const record={request_id:1,resident_id:1,doc_type_id:1,first_name:'Maria Elena',middle_name:'Garcia',last_name:'Santos',full_name:'Maria Elena Santos',doc_name:'Barangay Clearance',base_fee:'60.00',amount_paid:'60.00',payment_date:'2026-12-10',staff_name:'Example Cashier',captain_name:'Example Captain',purpose:'School enrollment',addres_street:'123 Example Street',civil_status:'Single',status:'Released',daily_sequence_no:1,date_requested:'2026-12-09',pick_up_date:'2026-12-11',or_number:'TEST-2026-0001',email_address:'example@example.invalid',account_status:'Active',available:1}
const tasks=['Pending','Ready for Pickup','Waiting for Printing'].map((status,i)=>({...record,status,request_id:i+2,or_number:i===1?record.or_number:null}))
const chart=[{name:'School enrollment',value:3},{name:'Employment',value:2}]
const fixture={
  'admin/dashboard-stats':{totalResidents:20,activeQueue:3,awaitingApproval:1,frequentDocs:chart,topReasons:chart,badgeCounts:{pending:1,ready:2,residentApprovals:1}},
  'staff/dashboard-stats':{pending:1,ready:1,pickup:1,recentTasks:tasks,canReview:true},
  'staff/profile/1':{can_review:1},'staff/pending-requests':tasks,'staff/document-records':[record],
  'staff/receipt/1':record,'staff/print-data/1':record,'requests/history/1':[record,...tasks],
  'requests/available-dates':[{date:'2026-12-19',isClosed:false,isFull:false}],'requests/documents':[record],
  'auth/profile/1':record,'settings/daily-limit':{limit:50},'settings/date-limits':[],
  'admin/accounts':[{...record,id:1,account_type:'official',role:'Staff',username:'test'}],
  'admin/audit-logs':[{log_id:1,action_type:'Document Preview',user_name:'Sample Reviewer',user_role:'Staff',timestamp:'2026-12-11',details:'Request #1 (requirement)'}],
  'admin/document-templates':[record],'admin/pending-residents':[record],'admin/staff-list':[]
}
const routes={Resident:['resident-dashboard','document-request','profile'],Staff:['staff-home','staff-pending','staff-ready-to-print','document-records','print/1'],Admin:['admin-dashboard','audit-logs','system-settings','account-management','document-management','resident-approvals','document-records','staff-ready-to-print','print/1']}
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL || 'chrome',headless:true})
let checked=0
const problems=[]
try{
for(const [role,paths] of Object.entries(routes)){
  const page=await browser.newPage()
  let failReceipt=true
  if(role==='Admin')fixture['staff/print-data/1']={...record,purpose:'School enrollment and scholarship verification. '.repeat(5)}
  page.setDefaultTimeout(5000)
  page.on('pageerror',err=>problems.push([role,err.message]))
  await page.addInitScript(role=>{Object.assign(localStorage,{role,userRole:role,token:'fixture',userId:'1',activityAt:Date.now(),signedInAt:Date.now(),canReview:'1'})},role)
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url())
    if(u.hostname!=='fixture.invalid')return route.abort()
    const p=u.pathname.slice(1)
    if(p==='api/staff/receipt/1'&&failReceipt){failReceipt=false;return route.fulfill({status:503,json:{}})}
    if(p.startsWith('api/'))return route.fulfill({json:fixture[p.slice(4)]??[]})
    const file=p.startsWith('assets/')||p==='favicon.svg'?p:'index.html'
    return route.fulfill({body:await readFile(resolve(root,file)),contentType:({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[extname(file)]})
  })
  for(const path of paths){
    await page.goto('https://fixture.invalid/'+path)
    await page.waitForSelector('#app :is(h1,h2,h3)')
    await page.evaluate(()=>document.fonts.ready)
    for(const [width,height] of [[320,568],[360,740],[768,1024],[1024,600],[1280,720],[1366,768]]){
      await page.setViewportSize({width,height})
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
      if(width<1024&&role!=='Resident'&&path!=='print/1'){
        const menu=page.getByRole('button',{name:'Open navigation'})
        await menu.focus()
        await page.keyboard.press('Enter')
        await page.waitForSelector('dialog[open] a.sidebar-nav-item')
        assert(await page.getByText('Logout Account').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1))
        await page.keyboard.press('Escape')
        await page.waitForSelector('dialog[open]',{state:'hidden'})
        assert(await menu.evaluate(el=>el===document.activeElement))
      }
      const result=await page.evaluate(()=>{
        const issues=[]
        for(const td of document.querySelectorAll('.portal-workspace tbody tr:not(:has([colspan])) td')){
          if(!td.dataset.label || (innerWidth<1200 && getComputedStyle(td,'::before').content==='none'))issues.push('missing label')
        }
        const workspace=document.querySelector('#app > .h-screen > .overflow-y-auto, .portal-workspace')
        for(const el of [document.documentElement,workspace,...document.querySelectorAll('table')].filter(Boolean)){
          if(el.scrollWidth>el.clientWidth+3 && el.clientWidth)issues.push(el.tagName+' overflow '+(el.scrollWidth-el.clientWidth))
          if(el.tagName==='TABLE'&&el.offsetWidth>el.parentElement.clientWidth+3&&getComputedStyle(el.parentElement).overflowX==='hidden')issues.push('clipped table')
        }
        const logout=[...document.querySelectorAll('button')].find(b=>/Logout Account|Sign out/.test(b.textContent))
        if(logout&&innerWidth>=1024&&logout.getBoundingClientRect().bottom>innerHeight+1)issues.push('logout offscreen')
        return issues
      })
      if(result.length)problems.push([role,path,width,...result])
      checked++
    }
    if(path==='print/1'||path==='document-records'){
      if(path==='document-records'){
        await page.setViewportSize({width:360,height:568})
        await page.locator('[title="Click to view receipt"]').click()
        await page.getByText('Try again').click()
        await page.getByText('Print Slip',{exact:false}).scrollIntoViewIfNeeded()
        assert(await page.locator('.printable-receipt-slip').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.innerText.includes('60.00')))
      }
      await page.waitForSelector(path==='print/1'?'.certificate-footer':'.printable-receipt-slip h2')
      const pdf=await page.pdf({format:'A4',preferCSSPageSize:true,displayHeaderFooter:false})
      if(process.env.PRINT_TEST_DIR)await writeFile(resolve(process.env.PRINT_TEST_DIR,role+'-'+path.split('/')[0]+'.pdf'),pdf)
      const pages=pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length
      if(pages!==1)problems.push([role,path,'printed pages',pages])
    }
  }
  await page.close()
}
}finally{await browser.close()}
console.log('Viewport checks',checked,'Issues',JSON.stringify(problems))
assert.equal(problems.length,0)

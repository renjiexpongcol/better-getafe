import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { chromium } from 'playwright'
import { schoolHarness, schoolScenario } from './school-test-harness.mjs'

test('school sign-in, grade publication, and invitation acceptance work end to end', { timeout:60000 }, async t => {
  const harness = await schoolHarness()
  t.after(() => harness.close())
  const scenario = await schoolScenario(harness)
  const app = express()
  const dist = fileURLToPath(new URL('../dist/apps/resident-app/',import.meta.url))
  app.use(express.static(dist))
  app.get(['/app/school','/auth/login'],(_req,res) => res.sendFile('index.html',{root:dist}))
  const site = app.listen(0,'127.0.0.1')
  await once(site,'listening')
  t.after(() => new Promise(resolve => site.close(resolve)))
  const url = 'http://127.0.0.1:' + site.address().port + '/app/school'
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const errors = []
  async function signInAs(actor,width = 1280,throughLogin = false) {
    const page = await browser.newPage({viewport:{width,height:900}})
    page.setDefaultTimeout(7000)
    page.on('pageerror',error => errors.push(error.message))
    let signedIn = !throughLogin
    const user = {id:actor.user,name:actor.user,email:actor.user + '@example.test',role:'resident'}
    await page.route('**/api/**',async route => {
      const path = new URL(route.request().url()).pathname
      if (path.startsWith('/api/school/')) {
        const browserRequest = route.request()
        const address = new URL(browserRequest.url())
        const response = await fetch(harness.base + address.pathname + address.search,{
          method:browserRequest.method(),
          headers:{'Content-Type':'application/json','X-Test-Identity':actor.user,
            ...(browserRequest.headers()['x-school-role'] ? {'X-School-Role':browserRequest.headers()['x-school-role']} : {})},
          body:browserRequest.postData() || undefined,
        })
        return route.fulfill({status:response.status,json:await response.json()})
      }
      if (path === '/api/auth/login') {
        signedIn = true
        return route.fulfill({json:{user}})
      }
      if (path === '/api/auth/me') return route.fulfill({json:signedIn
        ? { user,session:{idleTimeoutEnabled:false,absoluteExpiresAt:Date.now()+3600000} }
        : {user:null}})
      if (path === '/api/auth/csrf') return route.fulfill({json:{token:'school-test-csrf'}})
      return route.fulfill({json:{}})
    })
    await page.goto(url)
    if (throughLogin) {
      await page.waitForURL('**/auth/login?returnUrl=%2Fapp%2Fschool')
      await page.getByLabel('Email address').fill(user.email)
      await page.getByLabel('Password',{exact:true}).fill('school-fixture-password')
      await page.getByRole('button',{name:'Sign in',exact:true}).click()
      await page.waitForURL('**/app/school')
    }
    await page.getByRole('heading',{name:'School Management',exact:true}).waitFor()
    return page
  }
  const teacher = await signInAs(scenario.teacher,1280,true)
  await teacher.getByRole('button',{name:'Open class'}).click()
  await teacher.getByLabel('Learner',{exact:true}).first().selectOption(scenario.learner.id)
  await teacher.getByLabel('Grading period').selectOption('Final')
  await teacher.getByLabel('Coursework score (%)').fill('80')
  await teacher.getByLabel('Exam score (%)').fill('90')
  await teacher.getByRole('button',{name:'Save grade',exact:true}).click()
  await teacher.getByRole('button',{name:'Submit for validation'}).click()
  await teacher.getByRole('cell',{name:'Submitted',exact:true}).waitFor()
  const learner = await signInAs(scenario.learner,375)
  await learner.getByRole('button',{name:'My grades'}).click()
  await learner.getByText('No records to display.').waitFor()
  const registrar = await signInAs(scenario.registrar)
  await registrar.getByRole('button',{name:'Finalize',exact:true}).click()
  await registrar.getByRole('button',{name:'Publish to learner'}).click()
  await registrar.getByRole('heading',{name:'Grade submissions'}).waitFor()
  await learner.reload()
  await learner.getByRole('button',{name:'My grades'}).click()
  await learner.getByRole('cell',{name:'86.00',exact:true}).waitFor()
  assert.ok(await learner.locator('html').evaluate(element => element.scrollWidth <= element.clientWidth))
  assert.equal(await learner.getByRole('button',{name:'Grade approvals'}).count(),0)
  const other = await signInAs(scenario.anotherLearner)
  await other.getByRole('button',{name:'My grades'}).click()
  await other.getByText('No records to display.').waitFor()

  const invitedUser = harness.identity('invited-learner')
  const { roles } = await scenario.asAdmin('roles')
  const { invitation } = await scenario.asAdmin('accounts',{
    entity:'learner',name:'Invited Learner',email:'invited-learner@example.test',
    roleId:roles.find(role => role.key === 'learner').id,studentId:'STU-INVITED',
  })
  const desktop = await signInAs({user:invitedUser})
  await desktop.getByRole('heading',{name:'Accept a school invitation'}).waitFor()
  if (process.env.GETAFE_INVITATION_DESKTOP_SCREENSHOT) await desktop.screenshot({path:process.env.GETAFE_INVITATION_DESKTOP_SCREENSHOT})
  await desktop.close()

  const invitationPage = await signInAs({user:invitedUser},375)
  const code = invitationPage.getByRole('textbox',{name:'Invitation code'})
  const accept = invitationPage.getByRole('button',{name:'Accept invitation',exact:true})
  let attempts = 0
  invitationPage.on('request',request => { if (request.url().endsWith('/api/school/activate')) attempts++ })
  await invitationPage.getByText('invited-learner@example.test').waitFor()
  await code.fill('2345675')
  await accept.click()
  await invitationPage.getByRole('alert').getByText('Paste the full 64-character invitation code.').waitFor()
  assert.equal(attempts,0)
  assert.equal(await code.getAttribute('aria-invalid'),'true')
  assert.ok(await invitationPage.locator('html').evaluate(element => element.scrollWidth <= element.clientWidth))
  if (process.env.GETAFE_INVITATION_MOBILE_SCREENSHOT) await invitationPage.screenshot({path:process.env.GETAFE_INVITATION_MOBILE_SCREENSHOT})
  await code.fill('a'.repeat(64))
  await accept.click()
  await invitationPage.getByRole('alert').getByText(/Check the code and sign-in email/).waitFor()
  assert.equal(await code.inputValue(),'a'.repeat(64))
  await code.fill(invitation.token.toUpperCase())
  await accept.click()
  await invitationPage.getByRole('button',{name:'My grades',exact:true}).waitFor()
  assert.deepEqual(errors,[])
  if (process.env.GETAFE_SCHOOL_SCREENSHOT) await learner.screenshot({path:process.env.GETAFE_SCHOOL_SCREENSHOT})
})

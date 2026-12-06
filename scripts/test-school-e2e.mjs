import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { chromium } from 'playwright'
import { schoolHarness, schoolScenario } from './school-test-harness.mjs'

test('school sign-in, grade publication, and invitation acceptance work end to end', { timeout:60000 }, async t => {
  const harness = await schoolHarness()
  let browser
  t.after(async () => {
    try { await browser?.close() }
    finally { await harness.close() }
  })
  const app = express()
  const dist = fileURLToPath(new URL('../dist/apps/resident-app/',import.meta.url))
  app.use(express.static(dist))
  app.get(['/app/school','/auth/login'],(_req,res) => res.sendFile('index.html',{root:dist}))
  const site = app.listen(0,'127.0.0.1')
  await once(site,'listening')
  t.after(() => new Promise(resolve => site.close(resolve)))
  const url = 'http://127.0.0.1:' + site.address().port + '/app/school'
  browser = await chromium.launch()
  const errors = []
  async function signInAs(actor,width = 1280,throughLogin = false) {
    const page = await browser.newPage({viewport:{width,height:900}})
    page.setDefaultTimeout(7000)
    page.on('pageerror',error => errors.push(error.message))
    let signedIn = !throughLogin
    let suppressBrowserPrompt = false
    const user = {id:actor.user,name:actor.user,email:actor.user + '@example.test',role:actor.municipalRole || 'resident'}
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
        const credentials = route.request().postDataJSON()
        assert.deepEqual(Object.keys(credentials.proofKey || {}).sort(), ['crv','kty','x','y'])
        assert.match(route.request().headers()['x-getafe-proof'] || '', /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
        if (actor.requireMfa) return route.fulfill({json:{mfaRequired:true,mfaChallengeId:'school-test-challenge'}})
        signedIn = true
        return route.fulfill({json:{user}})
      }
      if (path === '/api/auth/mfa/verify') {
        assert.match(route.request().headers()['x-getafe-proof'] || '', /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
        assert.equal(route.request().postDataJSON().offerTrustedBrowser,true)
        harness.identity(actor.user,'cms',true)
        signedIn = true
        return route.fulfill({json:{user,browserOffer:suppressBrowserPrompt ? null : 'fixture-browser-offer'}})
      }
      if (path === '/api/auth/mfa/browser') {
        if (actor.loseSessionAtChoice) {
          signedIn = false
          return route.fulfill({status:401,json:{error:'Authentication required.'}})
        }
        assert.deepEqual(route.request().postDataJSON(),{offerId:'fixture-browser-offer',remember:false,suppressPrompt:true})
        suppressBrowserPrompt = true
        return route.fulfill({json:{remembered:false,promptSuppressed:true}})
      }
      if (path === '/api/auth/logout') {
        signedIn = false
        return route.fulfill({json:{ok:true}})
      }
      if (path === '/api/account/mfa') return route.fulfill({json:{enabled:false}})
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

  const unenrolledUser = harness.identity('unenrolled-admin','cms')
  const unenrolled = await signInAs({user:unenrolledUser,municipalRole:'super_admin'})
  await unenrolled.getByRole('heading',{name:'Set up your authenticator'}).waitFor()
  assert.equal(await unenrolled.getByRole('button',{name:'Set up school administration'}).count(),0)
  await unenrolled.getByRole('button',{name:'Open account security'}).click()
  await unenrolled.getByRole('heading',{name:'Authenticator verification'}).waitFor()
  await unenrolled.getByRole('button',{name:'Back to School Management'}).click()
  await unenrolled.getByRole('heading',{name:'Set up your authenticator'}).waitFor()
  await unenrolled.close()

  const unverifiedUser = harness.identity('unverified-admin','cms',false,Date.now(),{mfaEnabled:true})
  const unverified = await signInAs({user:unverifiedUser,municipalRole:'super_admin',requireMfa:true})
  await unverified.getByRole('heading',{name:'Verify your sign-in'}).waitFor()
  assert.equal(await unverified.getByRole('button',{name:'Set up school administration'}).count(),0)
  await unverified.getByRole('button',{name:'Sign in again'}).click()
  await unverified.waitForURL('**/auth/login?returnUrl=%2Fapp%2Fschool')
  await unverified.getByLabel('Email address').fill(unverifiedUser + '@example.test')
  await unverified.getByLabel('Password',{exact:true}).fill('school-fixture-password')
  await unverified.getByRole('button',{name:'Sign in',exact:true}).click()
  await unverified.getByLabel('Authenticator or recovery code').fill('123456')
  await unverified.getByRole('button',{name:'Verify and sign in'}).click()
  await unverified.getByRole('heading',{name:'Stay signed in?'}).waitFor()
  const staySignedIn = unverified.getByRole('region',{name:'Stay signed in?'})
  await staySignedIn.getByText('Municipality of Getafe',{exact:true}).waitFor()
  await staySignedIn.getByText(unverifiedUser + '@example.test',{exact:true}).waitFor()
  assert.ok(unverified.url().includes('/auth/login'))
  if (process.env.GETAFE_BROWSER_PROMPT_SCREENSHOT) {
    await unverified.screenshot({path:process.env.GETAFE_BROWSER_PROMPT_SCREENSHOT,animations:'disabled'})
    await unverified.setViewportSize({width:375,height:812})
    await unverified.screenshot({path:process.env.GETAFE_BROWSER_PROMPT_SCREENSHOT.replace(/\.png$/,'-mobile.png'),animations:'disabled'})
    await unverified.setViewportSize({width:1280,height:900})
  }
  await unverified.getByRole('checkbox',{name:"Don't show this again"}).check()
  await unverified.getByRole('button',{name:'No',exact:true}).click()
  await unverified.waitForURL('**/app/school')
  await unverified.getByRole('button',{name:'Set up school administration'}).waitFor()
  await unverified.getByRole('button',{name:'Sign out',exact:true}).click()
  await unverified.waitForURL('**/auth/login')
  await unverified.goto(url)
  await unverified.waitForURL('**/auth/login?returnUrl=%2Fapp%2Fschool')
  await unverified.getByLabel('Email address').fill(unverifiedUser + '@example.test')
  await unverified.getByLabel('Password',{exact:true}).fill('school-fixture-password')
  await unverified.getByRole('button',{name:'Sign in',exact:true}).click()
  await unverified.getByLabel('Authenticator or recovery code').fill('123456')
  await unverified.getByRole('button',{name:'Verify and sign in'}).click()
  await unverified.waitForURL('**/app/school')
  await unverified.close()

  const lostSessionUser = harness.identity('closed-session-admin','cms',false,Date.now(),{mfaEnabled:true})
  const lostSession = await signInAs({user:lostSessionUser,municipalRole:'super_admin',requireMfa:true,loseSessionAtChoice:true})
  await lostSession.getByRole('button',{name:'Sign in again'}).click()
  await lostSession.waitForURL('**/auth/login?returnUrl=%2Fapp%2Fschool')
  await lostSession.getByLabel('Email address').fill(lostSessionUser + '@example.test')
  await lostSession.getByLabel('Password',{exact:true}).fill('school-fixture-password')
  await lostSession.getByRole('button',{name:'Sign in',exact:true}).click()
  await lostSession.getByLabel('Authenticator or recovery code').fill('123456')
  await lostSession.getByRole('button',{name:'Verify and sign in'}).click()
  await lostSession.getByRole('button',{name:'Yes',exact:true}).click()
  await lostSession.getByRole('alert').getByText(/This browser could not be verified/).waitFor()
  await lostSession.goto(url)
  await lostSession.waitForURL('**/auth/login?returnUrl=%2Fapp%2Fschool')
  await lostSession.close()

  const scenario = await schoolScenario(harness)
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
  const mobileAccount = learner.getByRole('button',{name:'Account options for learner',exact:true})
  await mobileAccount.press('Enter')
  await learner.getByRole('link',{name:'Better Getafe',exact:true}).waitFor()
  await learner.keyboard.press('Tab')
  await learner.getByRole('link',{name:'Better Getafe',exact:true}).and(learner.locator(':focus')).waitFor()
  await learner.keyboard.press('Escape')
  await mobileAccount.and(learner.locator(':focus')).waitFor()
  const menu = learner.getByRole('button',{name:'Open school navigation'})
  const drawer = learner.getByRole('dialog',{name:'School navigation'})
  await menu.click()
  await drawer.getByRole('button',{name:'Dashboard',exact:true}).waitFor()
  assert.equal(await drawer.getByRole('button',{name:'Grade approvals'}).count(),0)
  const closeDrawer = drawer.getByRole('button',{name:'Close dialog'})
  await closeDrawer.waitFor()
  if (process.env.GETAFE_SCHOOL_DRAWER_SCREENSHOT) await learner.screenshot({path:process.env.GETAFE_SCHOOL_DRAWER_SCREENSHOT})
  await learner.keyboard.press('Escape')
  await drawer.waitFor({state:'hidden'})
  await menu.and(learner.locator(':focus')).waitFor()
  await menu.click()
  await closeDrawer.click()
  await drawer.waitFor({state:'hidden'})
  await menu.click()
  await drawer.getByRole('button',{name:'My grades'}).click()
  await drawer.waitFor({state:'hidden'})
  await learner.getByText('No records to display.').waitFor()
  const registrar = await signInAs(scenario.registrar)
  await registrar.getByRole('button',{name:'Finalize',exact:true}).click()
  await registrar.getByRole('button',{name:'Publish to learner'}).click()
  await registrar.getByRole('heading',{name:'Grade submissions'}).waitFor()
  await learner.reload()
  await menu.click()
  await drawer.getByRole('button',{name:'My grades'}).click()
  await learner.getByRole('cell',{name:'86.00',exact:true}).waitFor()
  assert.ok(await learner.locator('html').evaluate(element => element.scrollWidth <= element.clientWidth))
  const other = await signInAs(scenario.anotherLearner)
  const sidebar = other.getByRole('navigation',{name:'School workspace'})
  const gradesLink = sidebar.getByRole('button',{name:'My grades'})
  await gradesLink.click()
  assert.equal(await gradesLink.getAttribute('aria-current'),'page')
  assert.equal(await sidebar.getByRole('button',{name:'Dashboard',exact:true}).getAttribute('aria-current'),null)
  await other.getByText('No records to display.').waitFor()
  assert.equal(await other.getByRole('link',{name:'Better Getafe',exact:true}).getAttribute('href'),'/app')
  await other.getByRole('button',{name:'Account options for another-learner',exact:true}).click()
  const settings = other.getByRole('link',{name:'Account settings',exact:true})
  await settings.waitFor()
  assert.equal(await settings.getAttribute('href'),'/app/settings')
  if (process.env.GETAFE_SCHOOL_DESKTOP_SCREENSHOT) await other.screenshot({path:process.env.GETAFE_SCHOOL_DESKTOP_SCREENSHOT})
  await other.getByRole('button',{name:'Sign out',exact:true}).click()
  await other.waitForURL('**/auth/login')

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
  await invitationPage.getByRole('heading',{name:'Dashboard',exact:true}).waitFor()
  assert.deepEqual(errors,[])
  if (process.env.GETAFE_SCHOOL_SCREENSHOT) await learner.screenshot({path:process.env.GETAFE_SCHOOL_SCREENSHOT})
})

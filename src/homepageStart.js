import { lazy } from 'react'
import { pageRoutes } from './routes'

const loadHeader = () => import('./components/Header')

export const publicHeader = { Component: lazy(loadHeader) }

// The homepage opens complete: no loading spinner, which React keeps on screen
// for about 300ms even when the page is ready, and no header arriving late and
// pushing the page down. Call this before the first render. On a slow connection
// it stops waiting, and the parts then load in turn as on any other page.
export async function prepareHomepage(waitMs = 4000) {
  const route = pageRoutes.find(({ path }) => path === '/')
  if (!route) return
  const parts = await Promise.race([
    Promise.all([route.load(), loadHeader()]).catch(() => null),
    new Promise(resolve => { setTimeout(resolve, waitMs) }),
  ])
  if (!parts?.every(part => part?.default)) return
  route.Component = parts[0].default
  publicHeader.Component = parts[1].default
}

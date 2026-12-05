import { useEffect, useState } from 'react'
import { requestJson } from '../../services/apiTransport.js'

export const entities = ['administrator','staff','teacher','learner']
export const label = value => String(value ?? '').replaceAll('_',' ').replace(/\b\w/, letter => letter.toUpperCase())
export const option = (id, name) => ({ id, name })
export const options = values => values.map(item => option(item,label(item)))
export const names = values => (values || []).map(item => option(item.id,item.full_name || item.name || item.subject))
export const shortDate = input => String(input ?? '').slice(0,10)

export async function schoolApi(resource, roleId, body, signal) {
  const result = await requestJson('/api/school/' + resource, {
    headers: roleId ? { 'X-School-Role': roleId } : {},
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    cache: 'no-store',
    signal,
  })
  return result.data
}

export function useSchoolData(resource, roleId, revision) {
  const [state,setState] = useState(null)
  const identity = [resource,roleId].join('/')
  useEffect(() => {
    if (!resource) return undefined
    const controller = new AbortController()
    schoolApi(resource,roleId,undefined,controller.signal)
      .then(data => { if (!controller.signal.aborted) setState({ identity,data }) })
      .catch(error => { if (!controller.signal.aborted) setState({ identity,error:error.message,status:error.status }) })
    return () => controller.abort()
  }, [resource,roleId,revision,identity])
  return state?.identity === identity ? state : { loading: Boolean(resource) }
}

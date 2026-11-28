import { Navigate } from 'react-router-dom'
import { getPublicService } from '../../data/publicServiceRegistry.js'

export default function BusinessTrade() {
  return <Navigate to={getPublicService('business-trade')?.href || '/services/directory'} replace />
}

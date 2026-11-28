import { Navigate } from 'react-router-dom'

// Keep the legacy services URL stable while using the static-first directory.
export default function Services() {
  return <Navigate to="/services/directory" replace />
}

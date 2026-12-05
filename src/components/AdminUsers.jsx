import AdminAccessManagement from './AdminAccessManagement';
import { Link } from 'react-router-dom';

// Both administrator entry points use the same transactional employee workflow.
export default function AdminUsers({ currentUser }) {
  return <>
    <Link className="ui-button ui-button--outline" to="/app/school">School user management</Link>
    <AdminAccessManagement currentUser={currentUser} initialTab="users" />
  </>;
}
